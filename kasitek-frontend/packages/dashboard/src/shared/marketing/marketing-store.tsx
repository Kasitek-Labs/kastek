import * as React from "react";
import {useLocation} from "react-router";
import {toast} from "sonner";
import {
 ApiClientError,
 LiveCapabilityUnavailableError,
 setLiveApiMode,
 type MarketingAudienceSnapshotDto,
 type MarketingContactDto,
 type MarketingInsightsDto,
 type MarketingOccurrenceDto,
} from "../api";
import {useOptionalRealAuth} from "../auth/real-auth";
import {useDemoStore} from "../store/demo-store";
import {resolveTimeZone} from "../lib/timezone";
import {
 createAgencyLiveMarketingAdapter,
 createGrowthLiveMarketingAdapter,
 emptyLiveLabState,
 mapCampaignDtoToDomain,
 mapCampaignPatchToApi,
 mapCampaignToApiInput,
 mapMarketingContactToRecipient,
 mapMarketingInsightsToSummaries,
 mapMarketingJobsToAttempts,
 mapMarketingOutcomeToDomain,
 mapPublishJobsToAttempts,
 mapSocialPostToDeliverable,
 type LiveWorkspaceSnapshot,
 type MarketingBackendAdapter,
 type MarketingInsightFilters,
 type ReconciledInsightSummary,
} from "./live-adapter";
import {campaignPlaybooks} from "./marketing-fixtures";
import {defaultDestinations,parseLab,seedLab,syncConnectionsToState,type LabState} from "./lab-state";
import {defaultConfig,enqueue,processDue,wallTime,type Attempt} from "./delivery-engine";
import {reviewKey,reviewStagesForPolicy,revision,type Library} from "./editorial";
import {reviewContent} from "./editorial-reviews";
import {
 socialAccountLabel,
 newSocialCreative,
 resolvedSocialTargets,
 socialReviewNeedsRefresh,
 socialScheduleBlockers,
 socialScheduleInstant,
 socialActorLabel,
 socialCanEdit,
 socialCanReview,
 socialContentBlockers,
 syncSocialDestinations,
} from "./social-studio";
import type {
 AgencyCommitment,
 CampaignBrief,
 ContentItemMeta,
 ContentMediaMeta,
 EditorialSeries,
 MarketingCampaign,
 MarketingDeliverable,
 OperationalGate,
 RecurringScheduleItem,
 SharedMediaAsset,
 SocialAccount,
 WorkspaceConnection,
} from "./marketing-types";
import type {Actor} from "./lab-state";

export type NewDeliverableInput = Pick<MarketingDeliverable,"campaignId"|"title"|"format"|"channelLabel"|"body"> & Partial<MarketingDeliverable>;
export type SaveStatus = "idle" | "saving" | "saved" | "failed" | "conflict";
export type ChangeResult = { ok: boolean; error?: string; id?: string; occurrenceId?: string };
export type ChangeOutcome = ChangeResult | boolean;
export type AwaitableChange = ChangeOutcome | Promise<ChangeOutcome>;
export async function awaitChange(result: AwaitableChange): Promise<ChangeResult> {
 const value = await result;
 return typeof value === "boolean" ? { ok: value } : value;
}
export type LiveMediaUploadResult = ChangeResult & {
 asset?: SharedMediaAsset;
 meta?: ContentMediaMeta;
 url?: string;
};
export type LiveSaveDraftResult = ChangeResult & {
 revision?: string;
 deliverable?: MarketingDeliverable;
};
type Change=(draft:LabState)=>void;
type Write=(label:string,change:Change)=>boolean;
const EMPTY_LIVE_INSIGHTS: Record<string, ReconciledInsightSummary> = {};
const EMPTY_LIVE_ERRORS: string[] = [];
const EMPTY_LIVE_OCCURRENCES: MarketingOccurrenceDto[] = [];
const EMPTY_LIVE_CONTACTS: MarketingContactDto[] = [];

function liveErrorText(error: unknown, fallback: string): string {
 if (error instanceof ApiClientError || error instanceof LiveCapabilityUnavailableError) {
  return error.message;
 }
 return error instanceof Error && error.message.trim() ? error.message : fallback;
}

export function readScopeSnapshot(scopeKey:string):LabState{
 try{
  const raw=localStorage.getItem(scopeKey);
  return raw===null?seedLab(undefined,scopeKey):parseLab(raw,scopeKey);
 }catch{
  return seedLab(undefined,scopeKey);
 }
}

function openScope(key:string){
 let raw:string|null=null;
 try{
 raw=localStorage.getItem(key);
 const data=raw===null?seedLab(undefined,key):parseLab(raw,key);
 if(raw===null){raw=JSON.stringify(data);localStorage.setItem(key,raw)}
 return {data,raw,error:""};
 }catch{
 return {data:seedLab(undefined,key),raw,error:"Marketing storage unavailable or incompatible. Saved data has not been replaced."}
 }
}

function assertActorChange(current:LabState,next:LabState,origin:string){
 if(origin!=="user"&&origin!=="agent")return;
 if(next.actor==="client"||next.actor==="reviewer"){
  for(const key of ["campaigns","delivery","media","gates","schedules","series","commitments","connections","socialAccounts","mediaMeta","workspaceMeta","insightsDisconnected","clientReports","outcomes","offline","proposals","templates","segments","rules","ruleRuns","followUps","inboxAssignments","products","promoCodes","orders"] as const){
   if(JSON.stringify(current[key as keyof LabState])!==JSON.stringify(next[key as keyof LabState]))throw Error("Review access only.");
  }
  if(JSON.stringify(current.library)!==JSON.stringify(next.library))throw Error("Review access only.");
  if(next.deliverables.length!==current.deliverables.length)throw Error("Review access only.");
  for(const [i,item] of next.deliverables.entries()){
   const before=current.deliverables[i];
   const {comments,status,editorial,...rest}=item;
   const {comments:_c,status:_s,editorial:_e,...old}=before;
   if(JSON.stringify(rest)!==JSON.stringify(old)|| (before.status!==status && !["approved","changes_requested","needs_review"].includes(status)))throw Error("Review access only.");
   const {reviewKey:_rk,decisions:_d,targetApprovals:_ta,...restEditorial}=editorial??{};
   const {reviewKey:_ork,decisions:_od,targetApprovals:_ota,...oldEditorial}=before.editorial??{};
   if(JSON.stringify(restEditorial)!==JSON.stringify(oldEditorial))throw Error("Review access only.");
  }
 }
}

function pushRevision(item:MarketingDeliverable){
 const snapshot=revision(item);
 (item.editorial??={}).history=[...(item.editorial?.history??[]),{...snapshot,version:item.version}].slice(-20);
}

function useLab(scopeKey:string,workspaceTimeZone:string,enforcedActor:Actor|null=null){
 const [snapshot,setSnapshot]=React.useState(()=>openScope(scopeKey));
 const ref=React.useRef(snapshot);
 const [activeCampaignId,setActiveCampaignId]=React.useState(snapshot.data.campaigns[0]?.id??"");
 const [problem,setProblem]=React.useState(snapshot.error);
 const [generation,setGeneration]=React.useState(0);
 const [saveStatus,setSaveStatus]=React.useState<SaveStatus>("idle");
 const saveStatusRef=React.useRef<SaveStatus>("idle");
 saveStatusRef.current=saveStatus;
 const [saveError,setSaveError]=React.useState("");
 const [savedAt,setSavedAt]=React.useState<number|null>(null);
 const saveTimer=React.useRef<number|null>(null);
 const clearSaveTimer=React.useCallback(()=>{
  if(saveTimer.current!==null){window.clearTimeout(saveTimer.current);saveTimer.current=null;}
 },[]);
 const markSaving=React.useCallback((at:number)=>{
  clearSaveTimer();
  setSavedAt(at);setSaveStatus("saving");setSaveError("");
  saveTimer.current=window.setTimeout(()=>{
   if(saveStatusRef.current==="saving")setSaveStatus("saved");
  },220);
 },[clearSaveTimer]);
 React.useEffect(()=>()=>clearSaveTimer(),[clearSaveTimer]);
 const replace=React.useCallback((reset:boolean)=>{
 try{
 if(reset){
 if(localStorage.getItem(scopeKey)!==ref.current.raw)throw Error("Reload the latest workspace before resetting.");
 const data=seedLab(undefined,scopeKey);
 const raw=JSON.stringify(data);
 localStorage.setItem(scopeKey,raw);
 ref.current={data,raw,error:""};
 }else ref.current=openScope(scopeKey);
 setSnapshot(ref.current);setProblem(ref.current.error);setGeneration(n=>n+1);
 setActiveCampaignId(ref.current.data.campaigns[0]?.id??"");
 setSaveStatus("idle");setSaveError("");setSavedAt(null);clearSaveTimer();
 }catch(e){setProblem(String(e))}
 },[scopeKey,clearSaveTimer]);
 const commit=React.useCallback((label:string,change:Change,origin:"user"|"clock"|"agent"|"simulation"="user")=>{
 const current=ref.current;
 try{
 if(current.error)throw Error(current.error);
 if(localStorage.getItem(scopeKey)!==current.raw){
 setProblem("Another tab changed this workspace. Reload to continue.");
 return false;
 }
 const d=structuredClone(current.data);
 d.now=Date.now()+d.offset;
 if(d.workspaceMeta&&!d.workspaceMeta.fixtureId)d.workspaceMeta.timezone=workspaceTimeZone;
 const baseActor=!d.actorOverride&&enforcedActor?enforcedActor:d.actor;
 d.actor=baseActor;
 change(d);
 if(origin==="clock"){
 const previous=current.data.now;
 const now=d.now; d.now=previous;
 if(JSON.stringify(d)===current.raw)return true;
 d.now=now;
 }
 if(origin==="user"||origin==="agent"){
 if(d.actor!==baseActor)throw Error("Switch roles in Simulation.");
 assertActorChange(current.data,d,origin);
 }
 d.revision++;
 if(label)d.activity.unshift({actor:origin==="clock"?"Scheduler":origin==="agent"?"Assistant · "+d.actor:current.data.actor,at:d.now,label});
 d.activity=d.activity.slice(0,500);
 const raw=JSON.stringify(d);
 localStorage.setItem(scopeKey,raw);
 ref.current={raw,data:d,error:""};
 setSnapshot(ref.current);setProblem("");return true;
 }catch(error){
 const message=error instanceof DOMException?"Storage unavailable or full. Changes were not saved.":error instanceof Error?error.message:"Could not save changes.";
 if(error instanceof DOMException)setProblem(message);
 if(origin!=="clock")toast.error(message);
 return false;
 }
 },[scopeKey,enforcedActor,workspaceTimeZone]);
 const commitSocial=React.useCallback((label:string,change:Change,options:{log?:boolean}={}):ChangeResult=>{
 const current=ref.current;
 try{
  if(current.error)throw Error(current.error);
  const d=structuredClone(current.data);
  d.now=Date.now()+d.offset;
  if(d.workspaceMeta&&!d.workspaceMeta.fixtureId)d.workspaceMeta.timezone=workspaceTimeZone;
  const baseActor=!d.actorOverride&&enforcedActor?enforcedActor:d.actor;
  d.actor=baseActor;
  change(d);
  if(d.actor!==baseActor)throw Error("Switch roles in Simulation.");
  assertActorChange(current.data,d,"user");
  d.revision++;
  if(label&&options.log!==false)d.activity.unshift({actor:current.data.actor,at:d.now,label});
  d.activity=d.activity.slice(0,500);
  ref.current={raw:current.raw,data:d,error:""};
  setSnapshot(ref.current);
  let stored:string|null;
  try{stored=localStorage.getItem(scopeKey)}catch(error){
   clearSaveTimer();
   setSaveStatus("failed");
   setSaveError(error instanceof DOMException?"Storage unavailable or full. Draft kept in this tab.":"Could not save changes.");
   return {ok:true};
  }
  if(stored!==current.raw){
   clearSaveTimer();
   setSaveStatus("conflict");
   setSaveError("Another tab changed this workspace. Your edits are kept in this tab.");
   return {ok:true};
  }
  try{
   const raw=JSON.stringify(d);
   localStorage.setItem(scopeKey,raw);
   ref.current={raw,data:d,error:""};
   setProblem("");markSaving(d.now);
   return {ok:true};
  }catch(error){
   clearSaveTimer();
   setSaveStatus("failed");
   setSaveError(error instanceof DOMException?"Storage unavailable or full. Draft kept in this tab.":"Could not save changes.");
   return {ok:true};
  }
 }catch(error){
  return {ok:false,error:error instanceof Error?error.message:"Could not save changes."};
 }
 },[scopeKey,enforcedActor,workspaceTimeZone,clearSaveTimer,markSaving]);
 const retrySave=React.useCallback(()=>{
  const current=ref.current;
  clearSaveTimer();
  try{
   const raw=JSON.stringify(current.data);
   localStorage.setItem(scopeKey,raw);
   ref.current={raw,data:current.data,error:""};
   markSaving(current.data.now);
  }catch(error){
   setSaveStatus("failed");
   setSaveError(error instanceof DOMException?"Storage unavailable or full. Draft kept in this tab.":"Could not save changes.");
  }
 },[scopeKey,clearSaveTimer,markSaving]);
 const overwriteConflict=React.useCallback(()=>{
  const current=ref.current;
  clearSaveTimer();
  try{
   const raw=JSON.stringify(current.data);
   localStorage.setItem(scopeKey,raw);
   ref.current={raw,data:current.data,error:""};
   setSavedAt(current.data.now);setSaveStatus("saved");setSaveError("");
  }catch(error){
   setSaveStatus("failed");
   setSaveError(error instanceof DOMException?"Storage unavailable or full. Draft kept in this tab.":"Could not save changes.");
  }
 },[scopeKey,clearSaveTimer]);
 const reloadLatest=React.useCallback(()=>{
  clearSaveTimer();
  const next=openScope(scopeKey);
  ref.current=next;
  setSnapshot(next);setProblem(next.error);
  setSaveStatus("idle");setSaveError("");setSavedAt(null);
  setActiveCampaignId(next.data.campaigns[0]?.id??"");
 },[scopeKey,clearSaveTimer]);
 React.useEffect(()=>{
 function sync(e:StorageEvent){
  if(e.key===scopeKey||e.key===null){
   setProblem("Workspace changed in another tab. Reload to continue.");
   if(ref.current.data&&e.key===scopeKey&&e.newValue!==ref.current.raw){
    setSaveStatus("conflict");
    setSaveError("Another tab changed this workspace. Your edits are kept in this tab.");
   }
  }
 }
 function tick(){if(!ref.current.error)commit("Processed scheduled work",processDue,"clock")}
 window.addEventListener("storage",sync);
 tick();
 const timer=setInterval(tick,2000);
 return ()=>{clearInterval(timer);window.removeEventListener("storage",sync)};
 },[scopeKey,commit]);
 const mutate:Write=React.useCallback((label,fn)=>commit(label,fn),[commit]);
 const simulate:Write=React.useCallback((label,fn)=>commit(label,fn,"simulation"),[commit]);
 const agentAction:Write=React.useCallback((label,fn)=>commit(label,fn,"agent"),[commit]);
 const state=snapshot.data;
 const effectiveActor:Actor=!state.actorOverride&&enforcedActor?enforcedActor:state.actor;
 const baseViewState=state.actor===effectiveActor?state:{...state,actor:effectiveActor};
 const viewState=baseViewState.workspaceMeta&&!baseViewState.workspaceMeta.fixtureId&&baseViewState.workspaceMeta.timezone!==workspaceTimeZone?{...baseViewState,workspaceMeta:{...baseViewState.workspaceMeta,timezone:workspaceTimeZone}}:baseViewState;
 return React.useMemo(()=>{
 function patch<T extends {id:string}>(list:T[],id:string,fields:Partial<T>){
 const row=list.find(x=>x.id===id);if(!row)throw Error("Record no longer available.");
 Object.assign(row,fields,{id});
 }
 function updateCampaign(id:string,fields:Partial<MarketingCampaign>){
 return mutate("Updated campaign",d=>patch(d.campaigns,id,fields))
 }
 function updateDeliverable(id:string,fields:Partial<MarketingDeliverable>){
 return mutate("Updated content · "+(fields.title??state.deliverables.find(x=>x.id===id)?.title??id),d=>patch(d.deliverables,id,fields))
 }
 const ACTIVE_ATTEMPT_STATUSES=["queued","processing","accepted","held","unknown","failed"];
 function contentHasActiveWork(d:LabState,item:MarketingDeliverable){
  if(["scheduled","preloaded","live","published"].includes(item.status))return true;
  return d.delivery.attempts.some((attempt)=>attempt.deliverableId===item.id&&ACTIVE_ATTEMPT_STATUSES.includes(attempt.status));
 }
 function linkItemToCampaign(itemId:string,campaignId:string,phaseKey?:MarketingDeliverable["phaseKey"]):ChangeResult{
  const current=ref.current.data;
  if(!socialCanEdit(viewState.actor))return {ok:false,error:"Editing access required."};
  const item=current.deliverables.find((entry)=>entry.id===itemId);
  const campaign=current.campaigns.find((entry)=>entry.id===campaignId);
  if(!item)return {ok:false,error:"Content is not available in this workspace."};
  if(!campaign)return {ok:false,error:"Campaign is not available in this workspace."};
  if(item.campaignId===campaignId)return {ok:true,id:item.id};
  if(item.campaignId)return {ok:false,error:"Content is already linked to "+((current.campaigns.find((entry)=>entry.id===item.campaignId)?.name)??"another campaign")+". Copy it to this campaign instead."};
  if(contentHasActiveWork(current,item))return {ok:false,error:"Content has active delivery or scheduling work. Resolve that work before linking it to a campaign."};
  return commitSocial("Linked content · "+(item.title||"Untitled draft"),(d)=>{
   const target=d.deliverables.find((entry)=>entry.id===itemId)!;
   const parent=d.campaigns.find((entry)=>entry.id===campaignId)!;
   target.campaignId=parent.id;
   target.phaseKey=phaseKey??parent.phases.find((phase)=>phase.key===target.phaseKey)?.key??parent.phases[0]?.key;
   d.itemMeta[itemId]={updatedAt:d.now,updatedBy:socialActorLabel(d,d.actor)};
  });
 }
 function unlinkItemFromCampaign(itemId:string):ChangeResult{
  const current=ref.current.data;
  if(!socialCanEdit(viewState.actor))return {ok:false,error:"Editing access required."};
  const item=current.deliverables.find((entry)=>entry.id===itemId);
  if(!item)return {ok:false,error:"Content is not available in this workspace."};
  if(!item.campaignId)return {ok:true,id:item.id};
  if(contentHasActiveWork(current,item))return {ok:false,error:"Content has active delivery or scheduling work. Resolve that work before unlinking it."};
  return commitSocial("Unlinked content · "+(item.title||"Untitled draft"),(d)=>{
   const target=d.deliverables.find((entry)=>entry.id===itemId)!;
   target.campaignId=null;
   target.phaseKey=undefined;
   d.itemMeta[itemId]={updatedAt:d.now,updatedBy:socialActorLabel(d,d.actor)};
  });
 }
 function copyItemToCampaign(itemId:string,campaignId:string,phaseKey?:MarketingDeliverable["phaseKey"]):ChangeResult{
  const current=ref.current.data;
  if(!socialCanEdit(viewState.actor))return {ok:false,error:"Editing access required."};
  const item=current.deliverables.find((entry)=>entry.id===itemId);
  const campaign=current.campaigns.find((entry)=>entry.id===campaignId);
  if(!item)return {ok:false,error:"Content is not available in this workspace."};
  if(!campaign)return {ok:false,error:"Campaign is not available in this workspace."};
  const id=crypto.randomUUID();
  let copied:MarketingDeliverable|undefined;
  const result=commitSocial("Copied content · "+(item.title||"Untitled draft"),(d)=>{
   const source=d.deliverables.find((entry)=>entry.id===itemId)!;
   const parent=d.campaigns.find((entry)=>entry.id===campaignId)!;
   const {reviewKey:_reviewKey,decisions:_decisions,history:_history,...editorialRest}=source.editorial??{};
   const copy:MarketingDeliverable={
    id,
    campaignId:parent.id,
    phaseKey:phaseKey??parent.phases[0]?.key,
    title:source.title?source.title+" · Copy":"Untitled draft",
    format:source.format,
    channelLabel:source.channelLabel,
    body:source.body,
    headline:source.headline,
    thumbnail:source.thumbnail,
    ctaLabel:source.ctaLabel,
    destinationUrl:source.destinationUrl,
    utmTag:source.utmTag,
    owner:source.owner,
    seriesId:source.seriesId,
    version:1,
    comments:[],
    status:"draft",
    scheduledDate:"",
    scheduledTime:"",
    scheduledDayLabel:"Unscheduled",
    editorial:{
     ...structuredClone(editorialRest),
     targets:source.editorial?.targets?structuredClone(source.editorial.targets):undefined,
     reviewKey:undefined,
     decisions:undefined,
     history:undefined,
    },
    destinations:source.destinations?structuredClone(source.destinations):undefined,
   };
   if(copy.format==="social")syncSocialDestinations(d,copy);
   d.deliverables.unshift(copy);
   d.itemMeta[id]={updatedAt:d.now,updatedBy:socialActorLabel(d,d.actor)};
   copied=copy;
  });
  return result.ok&&copied?{ok:true,id}:{ok:result.ok,error:result.error??"Could not copy content."};
 }
 return {...viewState,state:viewState,scopeKey,workspaceTimeZone,problem,generation,replace,mutate,simulate,agentAction,
 playbooks:campaignPlaybooks,activeCampaignId,setActiveCampaignId,updateCampaign,
 createCampaign:(campaign:MarketingCampaign)=>mutate("Created "+campaign.name,d=>{d.campaigns.unshift(campaign)}),
 linkItemToCampaign,unlinkItemFromCampaign,copyItemToCampaign,
 updateCampaignBrief:(id:string,fields:Partial<CampaignBrief>)=>mutate("Edited brief",d=>{const c=d.campaigns.find(c=>c.id===id);if(c)Object.assign(c.brief,fields)}),
 toggleGate:(id:string)=>mutate("Changed checkpoint",d=>{const g=d.gates.find(g=>g.id===id);if(g)g.done=!g.done}),
 addGate:(input:Omit<OperationalGate,"id"|"done"|"blocking">&Partial<OperationalGate>)=>mutate("Added "+input.title,d=>{d.gates.push({id:crypto.randomUUID(),done:false,blocking:true,...input})}),
 updateGate:(id:string,fields:Partial<OperationalGate>)=>mutate("Edited task",d=>patch(d.gates,id,fields)),
 removeGate:(id:string)=>mutate("Removed task",d=>{d.gates=d.gates.filter(g=>g.id!==id)}),
 addRecurringSchedule:(input:Omit<RecurringScheduleItem,"id"|"active">&Partial<RecurringScheduleItem>)=>mutate("Added "+input.title,d=>{d.schedules.push({id:crypto.randomUUID(),active:true,...input})}),
 toggleScheduleActive:(id:string)=>mutate("Changed recurrence",d=>{const r=d.schedules.find(s=>s.id===id);if(r)r.active=!r.active}),
 updateSchedule:(id:string,fields:Partial<RecurringScheduleItem>)=>mutate("Edited schedule",d=>patch(d.schedules,id,fields)),
 createSeries:(input:Omit<EditorialSeries,"id"|"createdAt">&Partial<EditorialSeries>)=>mutate("Created series · "+input.name,d=>{d.series.unshift({id:crypto.randomUUID(),createdAt:new Date(d.now).toISOString(),...input})}),
 updateSeries:(id:string,fields:Partial<EditorialSeries>)=>mutate("Updated series",d=>patch(d.series,id,fields)),
 toggleSeries:(id:string)=>mutate("Changed series",d=>{const s=d.series.find(s=>s.id===id);if(s)s.active=!s.active}),
 updateCommitment:(id:string,fields:Partial<AgencyCommitment>)=>mutate("Updated commitment",d=>patch(d.commitments,id,fields)),
 updateConnection:(id:string,fields:Partial<WorkspaceConnection>)=>mutate("Updated connection",d=>{
  const conn=d.connections.find(c=>c.id===id);
  if(!conn)throw Error("Connection unavailable.");
  Object.assign(conn,fields,{id,lastChecked:"just now"});
  if(conn.status==="connected")conn.reason=undefined;
  else if(conn.status==="expired"&&!conn.reason)conn.reason="Access expired · Reconnect to publish";
  else if(conn.status==="disconnected")conn.reason="Account disconnected";
  syncConnectionsToState(d);
 }),
 setInsightsDisconnected:(disconnected:boolean)=>simulate(disconnected?"Simulated insights disconnected":"Restored insights connection",d=>{
  d.insightsDisconnected=disconnected;
  if(!disconnected)d.insightsRefreshedAt=d.now;
 }),
 refreshInsights:()=>mutate("Refreshed insights",d=>{
  if(d.insightsDisconnected)throw Error("Reconnect insights before refreshing.");
  d.insightsRefreshedAt=d.now;
 }),
 signOffClientReport:(period:string,note:string,snapshot?:unknown)=>mutate("Signed off client report · "+period,d=>{
  if(!["owner","editor"].includes(d.actor))throw Error("Account lead permission required.");
  d.clientReports.unshift({id:crypto.randomUUID(),period,signedOffBy:d.actor==="owner"?"Account lead":d.actor,signedOffAt:d.now,note,snapshot});
 }),
 setDestinationHealth:(itemId:string,destinationId:string,health:"connected"|"attention"|"disconnected")=>mutate("Changed destination health",d=>{const item=d.deliverables.find(i=>i.id===itemId);const destination=item?.destinations?.find(x=>x.id===destinationId);if(destination)destination.health=health}),
 pauseCampaign:(id:string, expectedRevision?:number)=>mutate("Paused campaign",d=>{
  if(expectedRevision!=null&&d.revision!==expectedRevision)throw Error("Campaign changed. Review again.");
  const c=d.campaigns.find(c=>c.id===id);if(!c)throw Error("Campaign unavailable.");c.status="paused";c.emergencyPaused=true;
 }),
 resumeCampaign:(id:string, skipMissed=true, rescheduleDates?:Record<string,number>, scheduleReschedules?:Record<string,number>, expectedRevision?:number)=>mutate("Resumed campaign",d=>{
  if(expectedRevision!=null&&d.revision!==expectedRevision)throw Error("Campaign changed. Review again.");
  const c=d.campaigns.find(c=>c.id===id);
  if(!c)throw Error("Campaign unavailable.");
  c.emergencyPaused=false;
  for(const a of d.delivery.attempts){
   if(a.campaignId!==id||!["held","queued","processing"].includes(a.status))continue;
   const targetDue=rescheduleDates?.[a.id];
   if(targetDue&&targetDue>d.now){
    a.due=targetDue;
    a.status="queued";
    a.at=d.now;
    a.history.push({actor:d.actor,status:"queued",at:d.now,reason:"Rescheduled on resume"});
   }else if(skipMissed){
    const wasHeld=a.status==="held"||a.due<=d.now;
    a.status="cancelled";
    a.at=d.now;
    a.history.push({actor:d.actor,status:"cancelled",at:d.now,reason:wasHeld?"Missed work skipped on resume":"Stopped while paused"});
   }
  }
  for(const schedule of d.schedules){
   if(schedule.campaignId!==id||!schedule.active||!schedule.nextAt||schedule.nextAt>d.now)continue;
   const zone=schedule.timezone||workspaceTimeZone;
   const targetDue=scheduleReschedules?.[schedule.id];
   if(targetDue&&targetDue>d.now){
    schedule.nextAt=targetDue;
    schedule.anchorAt=targetDue;
    schedule.nextRunLabel=wallTime(targetDue,zone).replace("T"," ");
    schedule.history=[{at:d.now,note:"Missed occurrence rescheduled on resume"},...(schedule.history??[])].slice(0,100);
   }else if(skipMissed){{
    let next=schedule.nextAt;
    const step=(schedule.everyDays??0)*86400000;
    if(step>0){while(next<=d.now)next+=step;}
    else next=NaN;
    if(Number.isFinite(next)){
     schedule.nextAt=next;
     schedule.anchorAt=next;
     schedule.nextRunLabel=wallTime(next,zone).replace("T"," ");
    }else{
     schedule.nextAt=undefined;
     schedule.nextRunLabel="Set next run";
    }
    schedule.history=[{at:d.now,note:"Missed occurrence skipped on resume"},...(schedule.history??[])].slice(0,100);
   }}
  }
  c.status=c.mode==="ongoing"?"ongoing":"scheduled";
 }),
 closeCampaign:(id:string,note:string,expectedRevision?:number)=>mutate("Closed campaign · "+note,d=>{
  if(expectedRevision!=null&&d.revision!==expectedRevision)throw Error("Campaign changed. Review again.");
  const c=d.campaigns.find(c=>c.id===id);if(!c)throw Error("Campaign unavailable.");c.status="completed";c.emergencyPaused=true;c.closedAt=d.now;c.closureNote=note;for(const a of d.delivery.attempts){if(a.campaignId===id&&["queued","processing","held"].includes(a.status)){a.status="cancelled";a.at=d.now;a.history.push({actor:d.actor,status:"cancelled",at:d.now,reason:"Campaign closed"})}}}),
 updateLibrary:(library:Library)=>mutate("Updated library",d=>{d.library=library}),
 updateMedia:(id:string,fields:Partial<SharedMediaAsset>)=>mutate("Edited media",d=>patch(d.media,id,fields)),
 createDeliverable:(input:NewDeliverableInput)=>{
 const existing=state.deliverables.find(d=>input.id&&d.id===input.id);
 if(existing)return existing;
 const id=input.id??crypto.randomUUID();
 const baseItem:MarketingDeliverable={scheduledDate:"",scheduledDayLabel:"Unscheduled",scheduledTime:"",status:"draft",owner:state.actor,version:1,comments:[],...input,id};
 if(!baseItem.destinations&&baseItem.format!=="whatsapp"&&baseItem.format!=="email"){
  baseItem.destinations=defaultDestinations(baseItem,baseItem.editorial?.account||"Workspace",state.connections);
 }
 return mutate("Created "+baseItem.title,d=>{if(d.deliverables.some(item=>item.id===id))throw Error("Content already exists.");d.deliverables.unshift(baseItem)})?baseItem:undefined
 },updateDeliverable,
 addComment:(id:string,author:string,role:string,body:string)=>mutate("Added feedback",d=>{d.deliverables.find(x=>x.id===id)?.comments.push({id:crypto.randomUUID(),author,role,body,createdAt:new Date(d.now).toISOString()})}),
 saveStatus,saveError,savedAt,retrySave,overwriteConflict,reloadLatest,
 createDraft:(context?:{date?:string;seriesId?:string;campaignId?:string})=>newSocialCreative({...ref.current.data,workspaceMeta:viewState.workspaceMeta},viewState.actor,context),
 saveItem:(item:MarketingDeliverable,options:{label?:string;log?:boolean}={}):ChangeResult=>{
  const current=ref.current.data;
  if(!socialCanEdit(viewState.actor))return {ok:false,error:"Review access only."};
  const existing=current.deliverables.find((entry)=>entry.id===item.id);
  if(existing&&!["draft","needs_review","changes_requested","approved"].includes(existing.status))
   return {ok:false,error:"This content is already " + existing.status.replace(/_/g," ") + "."};
  return commitSocial(options.label??"",(d)=>{
   if(!socialCanEdit(d.actor))throw Error("Review access only.");
   const copy=structuredClone(item);
   copy.editorial={...(copy.editorial??{})};
   if(existing&&existing.comments?.length)copy.comments=structuredClone(existing.comments);
   syncSocialDestinations(d,copy);
   const index=d.deliverables.findIndex((entry)=>entry.id===copy.id);
   if(index>=0)d.deliverables[index]=copy;
   else d.deliverables.unshift(copy);
   d.itemMeta[copy.id]={updatedAt:d.now,updatedBy:socialActorLabel(d,d.actor)};
  },{log:options.log??false});
 },
 requestReview:(id:string):ChangeResult=>{
  const current={...ref.current.data,actor:viewState.actor,workspaceMeta:viewState.workspaceMeta};
  if(!socialCanEdit(current.actor))return {ok:false,error:"Review access only."};
  const item=current.deliverables.find((entry)=>entry.id===id);
  if(!item)return {ok:false,error:"Content not found."};
  if(item.status==="needs_review"&&!socialReviewNeedsRefresh(current,item))return {ok:true};
  if(["scheduled","published","live","preloaded"].includes(item.status))
   return {ok:false,error:"This content is already scheduled or published."};
  const blockers=socialContentBlockers(current,item);
  if(blockers.length)return {ok:false,error:blockers.join(" · ")};
  return commitSocial("Submitted for review · "+(item.title||"Untitled draft"),(d)=>{
   const target=d.deliverables.find((entry)=>entry.id===id)!;
   pushRevision(target);
   target.version+=1;
   target.status="needs_review";
   target.editorial??={};
   target.editorial.reviewStages=reviewStagesForPolicy(d.library.policy);
   if(target.editorial){delete target.editorial.reviewKey;delete target.editorial.decisions;}
   d.itemMeta[id]={updatedAt:d.now,updatedBy:socialActorLabel(d,d.actor)};
  });
 },
 approve:(id:string):ChangeResult=>{
  const current={...ref.current.data,actor:viewState.actor,workspaceMeta:viewState.workspaceMeta};
  const item=current.deliverables.find((entry)=>entry.id===id);
  if(!item)return {ok:false,error:"Content not found."};
  if(!socialCanReview(current,item))return {ok:false,error:"Review permission required."};
  if(item.status!=="needs_review")return {ok:false,error:"Submit a revision first."};
  if(socialReviewNeedsRefresh(current,item))return {ok:false,error:"Content changed. Resubmit for review."};
  const blockers=socialContentBlockers(current,item);
  if(blockers.length)return {ok:false,error:blockers.join(" · ")};
  return commitSocial("Approved · "+(item.title||"Untitled draft"),(d)=>{
   const target=d.deliverables.find((entry)=>entry.id===id)!;
   reviewContent(d,[target]);
   d.itemMeta[id]={updatedAt:d.now,updatedBy:socialActorLabel(d,d.actor)};
  });
 },
 requestChanges:(id:string,reason:string):ChangeResult=>{
  const current={...ref.current.data,actor:viewState.actor,workspaceMeta:viewState.workspaceMeta};
  const item=current.deliverables.find((entry)=>entry.id===id);
  if(!item)return {ok:false,error:"Content not found."};
  if(!socialCanReview(current,item))return {ok:false,error:"Review permission required."};
  if(!reason.trim())return {ok:false,error:"Add a reason for changes."};
  if(item.status!=="needs_review")return {ok:false,error:"Submit a revision first."};
  return commitSocial("Requested changes · "+(item.title||"Untitled draft"),(d)=>{
   const target=d.deliverables.find((entry)=>entry.id===id)!;
   reviewContent(d,[target],reason.trim());
   d.itemMeta[id]={updatedAt:d.now,updatedBy:socialActorLabel(d,d.actor)};
  });
 },
 schedule:(id:string):ChangeResult=>{
  const current={...ref.current.data,actor:viewState.actor,workspaceMeta:viewState.workspaceMeta};
  if(current.actor!=="owner")return {ok:false,error:"Owner permission required to schedule."};
  const item=current.deliverables.find((entry)=>entry.id===id);
  if(!item)return {ok:false,error:"Content not found."};
  if(item.status==="scheduled"||current.delivery.attempts.some((attempt)=>attempt.deliverableId===id&&attempt.occurrence==="once"))
   return {ok:true};
  const blockers=socialScheduleBlockers(current,item,workspaceTimeZone);
  if(blockers.length)return {ok:false,error:blockers.join(" · ")};
  return commitSocial("Scheduled · "+(item.title||"Untitled draft"),(d)=>{
   const targetItem=d.deliverables.find((entry)=>entry.id===id)!;
   const resolved=resolvedSocialTargets(d,targetItem);
   if(!resolved.length)throw Error("Select at least one account.");
   const dues=resolved.map((entry)=>{
    const due=socialScheduleInstant(d,targetItem,entry.target,workspaceTimeZone);
    if(!Number.isFinite(due)||due<=d.now)throw Error("Choose a future date and time.");
    return due;
   });
   const uniform=dues.every((due)=>due===dues[0]);
   if(uniform){
    enqueue(d,targetItem,dues[0],resolved.length);
   }else{
    const campaign=d.campaigns.find((entry)=>entry.id===targetItem.campaignId);
    const fingerprint=JSON.stringify([reviewKey(targetItem,campaign),d.delivery.config[targetItem.id]??defaultConfig()]);
    for(const [index,entry] of resolved.entries()){
     const attempt:Attempt={
      id:JSON.stringify([targetItem.id,"once","acct:"+entry.target.accountId]),
      deliverableId:targetItem.id,
      campaignId:targetItem.campaignId,
      occurrence:"once",
      destinationId:"acct:"+entry.target.accountId,
      provider:entry.target.provider,
      destination:socialAccountLabel(entry.account,entry.target.boundHandle),
      message:entry.caption,
      at:d.now,
      due:dues[index],
      status:"queued",
      costMinor:0,
      version:targetItem.version,
      fingerprint,
      history:[{actor:socialActorLabel(d,d.actor),status:"queued",at:d.now,reason:"Launch confirmed"}],
     };
     d.delivery.attempts.push(attempt);
    }
    targetItem.status="scheduled";
   }
   d.itemMeta[id]={updatedAt:d.now,updatedBy:socialActorLabel(d,d.actor)};
  });
 },
 reconnectAccount:(accountId:string):ChangeResult=>{
  const current={...ref.current.data,actor:viewState.actor,workspaceMeta:viewState.workspaceMeta};
  if(!socialCanEdit(current.actor))return {ok:false,error:"Review access only."};
  return commitSocial("Reconnected account",(d)=>{
   const account=d.socialAccounts.find((entry)=>entry.id===accountId);
   if(!account)throw Error("Account unavailable.");
   account.status="connected";account.statusReason=undefined;
   const connection=d.connections.find((entry)=>entry.id===account.connectionId);
   if(connection){connection.status="connected";connection.reason=undefined;connection.lastChecked="just now";}
   for(const item of d.deliverables)syncSocialDestinations(d,item);
  });
 },
 simulateExternalRename:(accountId:string):ChangeResult=>{
  const current={...ref.current.data,actor:viewState.actor,workspaceMeta:viewState.workspaceMeta};
  if(!socialCanEdit(current.actor))return {ok:false,error:"Review access only."};
  return commitSocial("Simulated external account rename",(d)=>{
   const account=d.socialAccounts.find((entry)=>entry.id===accountId);
   if(!account)throw Error("Account unavailable.");
   if(!account.handle.endsWith(".moved")){
    account.handle=account.handle+".moved";
    account.externalId=account.externalId+"_moved";
   }
   for(const item of d.deliverables)syncSocialDestinations(d,item);
  });
 },
 confirmAccountIdentity:(itemId:string,accountId:string):ChangeResult=>{
  const current={...ref.current.data,actor:viewState.actor,workspaceMeta:viewState.workspaceMeta};
  if(!socialCanEdit(current.actor))return {ok:false,error:"Review access only."};
  return commitSocial("Confirmed changed external account",(d)=>{
   const item=d.deliverables.find((entry)=>entry.id===itemId);
   const account=d.socialAccounts.find((entry)=>entry.id===accountId);
   if(!item||!account)throw Error("Account or content unavailable.");
   const target=item.editorial?.targets?.find((entry)=>entry.accountId===accountId);
   if(!target||(target.boundExternalId===account.externalId&&target.boundHandle===account.handle))
    throw Error("Account identity has not changed.");
   target.boundExternalId=account.externalId;
   target.boundHandle=account.handle;
   syncSocialDestinations(d,item);
  });
 },
 addMedia:(asset:SharedMediaAsset,meta:ContentMediaMeta,fileData?:string):ChangeResult=>{
  const current={...ref.current.data,actor:viewState.actor,workspaceMeta:viewState.workspaceMeta};
  if(!socialCanEdit(current.actor))return {ok:false,error:"Review access only."};
  return commitSocial("Uploaded media · "+asset.name,(d)=>{
   d.media.unshift(asset);
   d.mediaMeta[asset.id]=meta;
   if(fileData)d.library.files[asset.id]=fileData;
  });
 },
 updateMediaMeta:(mediaId:string,patch:Partial<ContentMediaMeta>):ChangeResult=>{
  const current={...ref.current.data,actor:viewState.actor,workspaceMeta:viewState.workspaceMeta};
  if(!socialCanEdit(current.actor))return {ok:false,error:"Review access only."};
  return commitSocial("",(d)=>{
   d.mediaMeta[mediaId]={...(d.mediaMeta[mediaId]??{}),...patch};
  },{log:false});
 },
 archiveMedia:(mediaId:string,archive:boolean):ChangeResult=>{
  const current={...ref.current.data,actor:viewState.actor,workspaceMeta:viewState.workspaceMeta};
  if(!socialCanEdit(current.actor))return {ok:false,error:"Review access only."};
  return commitSocial(archive?"Archived media":"Restored media",(d)=>{
   if(archive){
    if(!d.library.archived.includes(mediaId))d.library.archived.push(mediaId);
   }else d.library.archived=d.library.archived.filter((id)=>id!==mediaId);
  });
 },
 isLiveMode: false as boolean,
 liveLoading: false as boolean,
 liveAdapter: undefined as MarketingBackendAdapter | undefined,
 liveInsights: EMPTY_LIVE_INSIGHTS,
 liveInsightsRaw: null as MarketingInsightsDto | null,
 livePartialErrors: EMPTY_LIVE_ERRORS,
 liveOccurrences: [] as MarketingOccurrenceDto[],
 liveContacts: [] as MarketingContactDto[],
 uploadLiveMedia: undefined as ((file: File) => Promise<LiveMediaUploadResult>) | undefined,
 savePostDraftLive: undefined as ((item: MarketingDeliverable, opts?: { idempotencyKey?: string; expectedRevision?: string }) => Promise<LiveSaveDraftResult>) | undefined,
 refreshLiveOperations: undefined as (() => Promise<void>) | undefined,
 liveOccurrenceAction: undefined as ((id: string, action: "hold" | "resume" | "cancel") => Promise<ChangeResult>) | undefined,
 liveDispatchOccurrence: undefined as ((id: string) => Promise<ChangeResult>) | undefined,
 liveRetryDeliveryJob: undefined as ((id: string) => Promise<ChangeResult>) | undefined,
 liveReconcileDeliveryJob: undefined as ((id: string, outcome: "confirmed" | "failed", externalId?: string) => Promise<ChangeResult>) | undefined,
 liveCreateContact: undefined as ((input: Record<string, unknown>) => Promise<ChangeResult>) | undefined,
 liveUpdateContact: undefined as ((id: string, patch: Record<string, unknown>, ifMatch?: number) => Promise<ChangeResult>) | undefined,
 liveCreateAudienceSnapshot: undefined as ((input: Record<string, unknown>) => Promise<LiveAudienceResult>) | undefined,
 liveRecheckAudienceSnapshot: undefined as ((id: string, confirmDynamic?: boolean) => Promise<LiveAudienceResult>) | undefined,
 liveCreateOutcome: undefined as ((input: Record<string, unknown>) => Promise<ChangeResult>) | undefined,
 liveExportInsights: undefined as ((filters?: MarketingInsightFilters) => Promise<LiveExportResult>) | undefined,
 };
 },[state,viewState,effectiveActor,scopeKey,workspaceTimeZone,problem,generation,replace,mutate,simulate,agentAction,activeCampaignId,saveStatus,saveError,savedAt,commitSocial,retrySave,overwriteConflict,reloadLatest])
}

export type LiveAudienceResult = ChangeResult & {
 snapshot?: MarketingAudienceSnapshotDto;
 summary?: Record<string, unknown>;
 recheck?: Record<string, unknown>;
};
export type LiveExportResult = { ok: boolean; csv?: string; error?: string };

type MarketingStoreValue = Omit<
 ReturnType<typeof useLab>,
 | "updateCampaign"
 | "createCampaign"
 | "updateCampaignBrief"
 | "linkItemToCampaign"
 | "unlinkItemFromCampaign"
 | "copyItemToCampaign"
 | "pauseCampaign"
 | "resumeCampaign"
 | "closeCampaign"
 | "requestReview"
 | "approve"
 | "requestChanges"
 | "schedule"
 | "saveItem"
 | "refreshInsights"
> & {
 updateCampaign: (id: string, fields: Partial<MarketingCampaign> & { settings?: Record<string, unknown>; clientId?: string | null }) => AwaitableChange;
 createCampaign: (campaign: MarketingCampaign) => AwaitableChange;
 updateCampaignBrief: (id: string, fields: Partial<CampaignBrief>) => AwaitableChange;
 linkItemToCampaign: (
  itemId: string,
  campaignId: string,
  phaseKey?: MarketingDeliverable["phaseKey"],
 ) => AwaitableChange;
 unlinkItemFromCampaign: (itemId: string) => AwaitableChange;
 copyItemToCampaign: (
  itemId: string,
  campaignId: string,
  phaseKey?: MarketingDeliverable["phaseKey"],
 ) => AwaitableChange;
 pauseCampaign: (id: string, expectedRevision?: number) => AwaitableChange;
 resumeCampaign: (
  id: string,
  skipMissed?: boolean,
  rescheduleDates?: Record<string, number>,
  scheduleReschedules?: Record<string, number>,
  expectedRevision?: number,
 ) => AwaitableChange;
 closeCampaign: (id: string, note: string, expectedRevision?: number) => AwaitableChange;
 requestReview: (id: string) => AwaitableChange;
 approve: (id: string) => AwaitableChange;
 requestChanges: (id: string, reason: string) => AwaitableChange;
 schedule: (id: string) => AwaitableChange;
 saveItem: (item: MarketingDeliverable, options?: { label?: string; log?: boolean }) => ChangeResult;
 refreshInsights: (filters?: MarketingInsightFilters, opts?: { silent?: boolean }) => boolean | Promise<boolean>;
};

function useLiveMarketingStore(
 product: "growth" | "agency",
 scopeKey: string,
 workspaceTimeZone: string,
 enforcedActor: Actor | null = null,
 loadEnabled = true,
): MarketingStoreValue {
 const actor: Actor = enforcedActor ?? "owner";
 const adapter = React.useMemo<MarketingBackendAdapter>(
  () =>
   product === "agency"
    ? createAgencyLiveMarketingAdapter()
    : createGrowthLiveMarketingAdapter(),
  [product],
 );
 const [state, setState] = React.useState<LabState>(() =>
  emptyLiveLabState(scopeKey, workspaceTimeZone, actor),
 );
 const stateRef = React.useRef<LabState>(state);
 stateRef.current = state;
 const revisionsRef = React.useRef<Record<string, string>>({});
 const campaignRevisionsRef = React.useRef<Record<string, number>>({});
 const idAliasesRef = React.useRef<Record<string, string>>({});
 const idempotencyKeysRef = React.useRef<Record<string, string>>({});
 const scheduleKeysRef = React.useRef<Record<string, string>>({});
 const lifecycleKeysRef = React.useRef<Record<string, string>>({});
 const lastDirtyItemRef = React.useRef<MarketingDeliverable | null>(null);
 const saveRequestIdRef = React.useRef(0);
 const mountedRef = React.useRef(true);
 React.useEffect(() => {
  mountedRef.current = true;
  return () => {
   mountedRef.current = false;
  };
 }, []);

 const [activeCampaignId, setActiveCampaignId] = React.useState("");
 const [problem, setProblem] = React.useState("");
 const [generation, setGeneration] = React.useState(0);
 const [saveStatus, setSaveStatus] = React.useState<SaveStatus>("idle");
 const [saveError, setSaveError] = React.useState("");
 const [savedAt, setSavedAt] = React.useState<number | null>(null);
 const [liveLoading, setLiveLoading] = React.useState(loadEnabled);
 const [liveInsights, setLiveInsights] = React.useState<Record<string, ReconciledInsightSummary>>(
  EMPTY_LIVE_INSIGHTS,
 );
 const [liveInsightsRaw, setLiveInsightsRaw] = React.useState<MarketingInsightsDto | null>(null);
 const [livePartialErrors, setLivePartialErrors] = React.useState<string[]>(EMPTY_LIVE_ERRORS);
 const [liveOccurrences, setLiveOccurrences] = React.useState<MarketingOccurrenceDto[]>(
  EMPTY_LIVE_OCCURRENCES,
 );
 const [liveContacts, setLiveContacts] = React.useState<MarketingContactDto[]>(
  EMPTY_LIVE_CONTACTS,
 );

 const applySnapshot = React.useCallback(
  (snapshot: LiveWorkspaceSnapshot, nextActor: Actor) => {
   const next = emptyLiveLabState(scopeKey, workspaceTimeZone, nextActor);
   next.socialAccounts = snapshot.accounts;
   next.connections = snapshot.connections;
   next.deliverables = snapshot.deliverables;
   next.delivery.attempts = snapshot.attempts;
   next.templates = snapshot.templates;
   next.campaigns = snapshot.campaigns;
   next.whatsappCampaigns = snapshot.whatsappCampaigns as unknown as Array<Record<string, unknown>>;
   next.media = snapshot.media;
   next.mediaMeta = snapshot.mediaMeta;
   next.delivery.contacts = snapshot.contacts.map(mapMarketingContactToRecipient);
   next.outcomes = snapshot.outcomes.map(mapMarketingOutcomeToDomain);
   next.insightsDisconnected =
    snapshot.marketingInsights?.availability === "unavailable" ||
    snapshot.partialErrors.some((entry) => entry.startsWith("Insights:"));
   next.insightsRefreshedAt = Object.keys(snapshot.insights).length ? next.now : 0;
   revisionsRef.current = { ...snapshot.revisions };
   campaignRevisionsRef.current = { ...snapshot.campaignRevisions };
   stateRef.current = next;
   setState(next);
   setLiveInsights(snapshot.insights);
   setLiveInsightsRaw(snapshot.marketingInsights);
   setLivePartialErrors(snapshot.partialErrors);
   setLiveOccurrences(snapshot.occurrences);
   setLiveContacts(snapshot.contacts);
   setActiveCampaignId((current) =>
    current && snapshot.campaigns.some((campaign) => campaign.id === current)
     ? current
     : (next.campaigns[0]?.id ?? ""),
   );
  },
  [scopeKey, workspaceTimeZone],
 );

 const loadLiveSnapshot = React.useCallback(async () => {
  setLiveApiMode(true);
  setLiveLoading(true);
  try {
   const snapshot = await adapter.loadWorkspaceSnapshot();
   if (!mountedRef.current) return;
   applySnapshot(snapshot, actor);
   setProblem("");
   setSaveError("");
   setSaveStatus("idle");
  } catch (error) {
   if (!mountedRef.current) return;
   const message =
    error instanceof LiveCapabilityUnavailableError || error instanceof ApiClientError
     ? error.message
     : error instanceof Error
       ? error.message
       : "Could not load live marketing data.";
   // LI03: Never populate seeded fixtures on live API failure.
   setProblem(message);
   setSaveError(message);
  } finally {
   if (mountedRef.current) setLiveLoading(false);
  }
 }, [adapter, actor, applySnapshot]);

 React.useEffect(() => {
  if (!loadEnabled) {
   setLiveLoading(false);
   return;
  }
  void loadLiveSnapshot();
 }, [loadEnabled, loadLiveSnapshot]);

 const applyLocal = React.useCallback(
  (change: Change): boolean => {
   try {
    const next = structuredClone(stateRef.current);
    next.now = Date.now();
    next.actor = actor;
    if (next.workspaceMeta) next.workspaceMeta.timezone = workspaceTimeZone;
    change(next);
    next.revision += 1;
    stateRef.current = next;
    setState(next);
    return true;
   } catch (error) {
    const message = error instanceof Error ? error.message : "Could not update workspace.";
    toast.error(message);
    return false;
   }
  },
  [actor, workspaceTimeZone],
 );

 const savePostDraftLive = React.useCallback(
  async (
   item: MarketingDeliverable,
   opts?: { idempotencyKey?: string; expectedRevision?: string },
  ): Promise<LiveSaveDraftResult> => {
   if (!socialCanEdit(actor)) {
    const error = "Review access only.";
    setSaveError(error);
    return { ok: false, error };
   }
   setLiveApiMode(true);
   lastDirtyItemRef.current = structuredClone(item);
   const requestId = ++saveRequestIdRef.current;
   setSaveStatus("saving");
   setSaveError("");

   const expectedRevision = opts?.expectedRevision ?? revisionsRef.current[item.id];
   const idempotencyKey =
    opts?.idempotencyKey ??
    (!expectedRevision
     ? (idempotencyKeysRef.current[item.id] ??= crypto.randomUUID())
     : undefined);

   try {
    const result = await adapter.savePostDraft(item, {
     idempotencyKey,
     expectedRevision,
    });
    if (result.revision) {
     revisionsRef.current[result.deliverable.id] = result.revision;
    }
    if (result.deliverable.id !== item.id) {
     idAliasesRef.current[item.id] = result.deliverable.id;
    }
    delete idempotencyKeysRef.current[item.id];
    if (!mountedRef.current) {
     return { ok: true, id: result.deliverable.id, revision: result.revision, deliverable: result.deliverable };
    }
    if (requestId === saveRequestIdRef.current) {
     applyLocal((draft) => {
      const idx = draft.deliverables.findIndex(
       (entry) => entry.id === item.id || entry.id === result.deliverable.id,
      );
      const savedCopy = structuredClone(result.deliverable);
      syncSocialDestinations(draft, savedCopy);
      if (idx >= 0) draft.deliverables[idx] = savedCopy;
      else draft.deliverables.unshift(savedCopy);
      draft.itemMeta[savedCopy.id] = {
       updatedAt: draft.now,
       updatedBy: socialActorLabel(draft, draft.actor),
      };
     });
     lastDirtyItemRef.current = null;
     setSavedAt(Date.now());
     setSaveStatus("saved");
     setSaveError("");
     setProblem("");
    }
    return {
     ok: true,
     id: result.deliverable.id,
     revision: result.revision,
     deliverable: result.deliverable,
    };
   } catch (error) {
    const message =
     error instanceof ApiClientError || error instanceof LiveCapabilityUnavailableError
      ? error.message
      : error instanceof Error
        ? error.message
        : "Could not save changes.";
    if (mountedRef.current && requestId === saveRequestIdRef.current) {
     // LI04: On 409 conflict or save error, keep user's in-progress draft edits intact.
     if (error instanceof ApiClientError && error.status === 409) {
      setSaveStatus("conflict");
     } else {
      setSaveStatus("failed");
     }
     setSaveError(message);
     setProblem(message);
    }
    return { ok: false, error: message };
   }
  },
  [actor, adapter, applyLocal],
 );

 const uploadLiveMedia = React.useCallback(
  async (file: File): Promise<LiveMediaUploadResult> => {
   if (!socialCanEdit(actor)) {
    const error = "Review access only.";
    setSaveError(error);
    return { ok: false, error };
   }
   setLiveApiMode(true);
   try {
    const uploaded = await adapter.uploadMedia(file);
    if (!mountedRef.current) {
     return { ok: true, id: uploaded.asset.id, ...uploaded };
    }
    applyLocal((draft) => {
     draft.media.unshift(uploaded.asset);
     draft.mediaMeta[uploaded.asset.id] = uploaded.meta;
    });
    return { ok: true, id: uploaded.asset.id, ...uploaded };
   } catch (error) {
    const message =
     error instanceof ApiClientError || error instanceof LiveCapabilityUnavailableError
      ? error.message
      : error instanceof Error
        ? error.message
        : "Could not upload media.";
    // LI05: Preserve user's draft copy when upload fails (413/415/403/etc).
    if (mountedRef.current) {
     setProblem(message);
     setSaveError(message);
    }
    toast.error(message);
    return { ok: false, error: message };
   }
  },
  [actor, adapter, applyLocal],
 );

 const refreshInsights = React.useCallback(
  async (filters?: MarketingInsightFilters, opts?: { silent?: boolean }) => {
   try {
    const raw = await adapter.getInsights(filters);
    if (!mountedRef.current) return true;
    setLiveInsightsRaw(raw);
    setLiveInsights(mapMarketingInsightsToSummaries(raw));
    setState((previous) => ({
     ...previous,
     insightsDisconnected: raw.availability === "unavailable",
     insightsRefreshedAt: Date.now(),
    }));
    setProblem("");
    return true;
   } catch (error) {
    const message = liveErrorText(error, "Could not refresh insights.");
    if (mountedRef.current) setProblem(message);
    if (!opts?.silent) toast.error(message);
    return false;
   }
  },
  [adapter],
 );

 const refreshLiveOperations = React.useCallback(async () => {
  const [occurrencesResult, contactsResult, insightsResult, outcomesResult] = await Promise.allSettled([
   adapter.listOccurrences(),
   adapter.listContacts(),
   adapter.getInsights(),
   adapter.listOutcomes(),
  ]);
  if (!mountedRef.current) return;
  if (occurrencesResult.status === "fulfilled") setLiveOccurrences(occurrencesResult.value);
  if (contactsResult.status === "fulfilled") {
   setLiveContacts(contactsResult.value);
   setState((previous) => ({
    ...previous,
    delivery: {
     ...previous.delivery,
     contacts: contactsResult.value.map(mapMarketingContactToRecipient),
    },
   }));
  }
  if (outcomesResult.status === "fulfilled") {
   setState((previous) => ({
    ...previous,
    outcomes: outcomesResult.value.map(mapMarketingOutcomeToDomain),
   }));
  }
  if (insightsResult.status === "fulfilled") {
   const raw = insightsResult.value;
   setLiveInsightsRaw(raw);
   setLiveInsights(mapMarketingInsightsToSummaries(raw));
   setState((previous) => ({
    ...previous,
    insightsDisconnected: raw.availability === "unavailable",
    insightsRefreshedAt: Date.now(),
   }));
  }
 }, [adapter]);

 const applyCampaign = React.useCallback(
  (campaign: MarketingCampaign, revision?: number) => {
   if (revision != null) campaignRevisionsRef.current[campaign.id] = revision;
   else campaignRevisionsRef.current[campaign.id] ??= 1;
   applyLocal((draft) => {
    const index = draft.campaigns.findIndex((entry) => entry.id === campaign.id);
    if (index >= 0) draft.campaigns[index] = campaign;
    else draft.campaigns.unshift(campaign);
   });
  },
  [applyLocal],
 );

 const ensureItemPersisted = React.useCallback(
  async (item: MarketingDeliverable): Promise<LiveSaveDraftResult> => {
   const saved = await savePostDraftLive(item);
   if (!saved.ok || !saved.id) return saved;
   const deliverable = saved.deliverable ?? { ...item, id: saved.id };
   return { ...saved, id: saved.id, deliverable };
  },
  [savePostDraftLive],
 );

 const reloadLatest = React.useCallback(() => {
  void loadLiveSnapshot();
 }, [loadLiveSnapshot]);

 const retrySave = React.useCallback(() => {
  const dirty = lastDirtyItemRef.current;
  if (dirty) {
   void savePostDraftLive(dirty);
  } else {
   void loadLiveSnapshot();
  }
 }, [loadLiveSnapshot, savePostDraftLive]);

 const overwriteConflict = React.useCallback(() => {
  const dirty = lastDirtyItemRef.current;
  if (!dirty) return;
  void (async () => {
   try {
    const latest = await adapter.loadWorkspaceSnapshot();
    if (!mountedRef.current) return;
    const latestRevision = latest.revisions[dirty.id];
    if (latestRevision) {
     revisionsRef.current[dirty.id] = latestRevision;
     await savePostDraftLive(dirty, { expectedRevision: latestRevision });
    } else {
     await savePostDraftLive(dirty);
    }
   } catch (error) {
    const message = error instanceof Error ? error.message : "Could not overwrite conflict.";
    if (mountedRef.current) {
     setSaveStatus("conflict");
     setSaveError(message);
     setProblem(message);
    }
   }
  })();
 }, [adapter, savePostDraftLive]);

 const mutate: Write = React.useCallback(
  (_label, change) => applyLocal(change),
  [applyLocal],
 );
 const simulate: Write = React.useCallback(() => {
  const message = "Simulation actions are unavailable in live mode.";
  setProblem(message);
  toast.error(message);
  return false;
 }, []);
 const agentAction: Write = React.useCallback(
  (_label, change) => applyLocal(change),
  [applyLocal],
 );
 const replace = React.useCallback(() => {
  void loadLiveSnapshot();
 }, [loadLiveSnapshot]);

 const viewState = React.useMemo<LabState>(() => {
  const next = state.actor === actor ? state : { ...state, actor };
  if (next.workspaceMeta && next.workspaceMeta.timezone !== workspaceTimeZone) {
   return { ...next, workspaceMeta: { ...next.workspaceMeta, timezone: workspaceTimeZone } };
  }
  return next;
 }, [actor, state, workspaceTimeZone]);

 return React.useMemo<MarketingStoreValue>(() => {
  function patch<T extends { id: string }>(list: T[], id: string, fields: Partial<T>) {
   const row = list.find((entry) => entry.id === id);
   if (!row) throw Error("Record no longer available.");
   Object.assign(row, fields, { id });
  }
  function updateDeliverable(id: string, fields: Partial<MarketingDeliverable>) {
   let updated: MarketingDeliverable | undefined;
   const ok = applyLocal((draft) => {
    const row = draft.deliverables.find((entry) => entry.id === id);
    if (!row) throw Error("Record no longer available.");
    Object.assign(row, fields, { id });
    updated = structuredClone(row);
   });
   if (ok && updated) {
    void savePostDraftLive(updated);
   }
   return ok;
  }
  const resolveId = (id: string) => idAliasesRef.current[id] ?? id;
  const reportLiveError = (error: unknown, fallback: string) => {
   const message = liveErrorText(error, fallback);
   if (mountedRef.current) {
    setProblem(message);
    setSaveError(message);
   }
   return { ok: false as const, error: message };
  };
  return {
   ...viewState,
   state: viewState,
   scopeKey,
   workspaceTimeZone,
   problem,
   generation,
   replace,
   mutate,
   simulate,
   agentAction,
   playbooks: [],
   activeCampaignId,
   setActiveCampaignId,
   updateCampaign: async (id: string, fields: Partial<MarketingCampaign>) => {
    if (!socialCanEdit(viewState.actor)) return { ok: false, error: "Editing access required." };
    try {
     const result = await adapter.updateCampaign(id, mapCampaignPatchToApi(fields), {
      ifMatch: campaignRevisionsRef.current[id] ?? null,
      idempotencyKey: crypto.randomUUID(),
     });
     applyCampaign(result.campaign, result.revision);
     return { ok: true, id };
    } catch (error) {
     return reportLiveError(error, "Could not update campaign.");
    }
   },
   createCampaign: async (campaign: MarketingCampaign) => {
    if (!socialCanEdit(viewState.actor)) return { ok: false, error: "Editing access required." };
    try {
     const result = await adapter.createCampaign(mapCampaignToApiInput(campaign), {
      idempotencyKey: crypto.randomUUID(),
     });
     applyCampaign(result.campaign, result.revision);
     setActiveCampaignId(result.campaign.id);
     return { ok: true, id: result.campaign.id };
    } catch (error) {
     return reportLiveError(error, "Could not create campaign.");
    }
   },
   linkItemToCampaign: async (
    itemId: string,
    campaignId: string,
    phaseKey?: MarketingDeliverable["phaseKey"],
   ) => {
    if (!socialCanEdit(viewState.actor)) return { ok: false, error: "Editing access required." };
    const item = stateRef.current.deliverables.find(
     (entry) => entry.id === itemId || entry.id === resolveId(itemId),
    );
    if (!item) return { ok: false, error: "Content is not available in this workspace." };
    const campaign = stateRef.current.campaigns.find((entry) => entry.id === campaignId);
    if (!campaign) return { ok: false, error: "Campaign is not available in this workspace." };
    if (item.campaignId === campaignId) return { ok: true, id: item.id };
    if (item.campaignId)
     return { ok: false, error: "Content is already linked to another campaign." };
    const persisted = await ensureItemPersisted(item);
    if (!persisted.ok || !persisted.id) return persisted;
    const postId = persisted.id;
    try {
     const result = await adapter.linkContent(
      campaignId,
      {
       postId,
       phaseKey: phaseKey ?? campaign.phases[0]?.key ?? null,
       expectedRevision: campaignRevisionsRef.current[campaignId] ?? undefined,
      },
      { idempotencyKey: crypto.randomUUID() },
     );
     applyCampaign(result.campaign, result.revision);
     applyLocal((draft) => {
      const target = draft.deliverables.find((entry) => entry.id === postId);
      if (target) {
       target.campaignId = campaignId;
       target.phaseKey = phaseKey ?? campaign.phases[0]?.key;
       draft.itemMeta[postId] = { updatedAt: draft.now, updatedBy: socialActorLabel(draft, draft.actor) };
      }
     });
     await loadLiveSnapshot();
     return { ok: true, id: postId };
    } catch (error) {
     return reportLiveError(error, "Could not link content.");
    }
   },
   unlinkItemFromCampaign: async (itemId: string) => {
    if (!socialCanEdit(viewState.actor)) return { ok: false, error: "Editing access required." };
    const item = stateRef.current.deliverables.find(
     (entry) => entry.id === itemId || entry.id === resolveId(itemId),
    );
    if (!item) return { ok: false, error: "Content is not available in this workspace." };
    if (!item.campaignId) return { ok: true, id: item.id };
    const persisted = await ensureItemPersisted(item);
    if (!persisted.ok || !persisted.id) return persisted;
    const postId = persisted.id;
    const campaignId = item.campaignId;
    try {
     const result = await adapter.unlinkContent(campaignId, postId, {
      ifMatch: campaignRevisionsRef.current[campaignId] ?? null,
     });
     applyCampaign(result.campaign, result.revision);
     applyLocal((draft) => {
      const target = draft.deliverables.find((entry) => entry.id === postId);
      if (target) {
       target.campaignId = null;
       target.phaseKey = undefined;
      }
     });
     await loadLiveSnapshot();
     return { ok: true, id: postId };
    } catch (error) {
     return reportLiveError(error, "Could not unlink content.");
    }
   },
   copyItemToCampaign: async (
    itemId: string,
    campaignId: string,
    phaseKey?: MarketingDeliverable["phaseKey"],
   ) => {
    if (!socialCanEdit(viewState.actor)) return { ok: false, error: "Editing access required." };
    const item = stateRef.current.deliverables.find(
     (entry) => entry.id === itemId || entry.id === resolveId(itemId),
    );
    if (!item) return { ok: false, error: "Content is not available in this workspace." };
    const campaign = stateRef.current.campaigns.find((entry) => entry.id === campaignId);
    if (!campaign) return { ok: false, error: "Campaign is not available in this workspace." };
    const persisted = await ensureItemPersisted(item);
    if (!persisted.ok || !persisted.id) return persisted;
    try {
     const result = await adapter.copyContentToCampaign(campaignId, {
      postId: persisted.id,
      phaseKey: phaseKey ?? campaign.phases[0]?.key ?? null,
      expectedRevision: campaignRevisionsRef.current[campaignId] ?? undefined,
     });
     applyCampaign(result.campaign, result.revision);
     await loadLiveSnapshot();
     return { ok: true, id: result.postId };
    } catch (error) {
     return reportLiveError(error, "Could not copy content.");
    }
   },
   updateCampaignBrief: async (id: string, fields: Partial<CampaignBrief>) => {
    if (!socialCanEdit(viewState.actor)) return { ok: false, error: "Editing access required." };
    try {
     const result = await adapter.updateCampaign(
      id,
      { brief: fields },
      {
       ifMatch: campaignRevisionsRef.current[id] ?? null,
       idempotencyKey: crypto.randomUUID(),
      },
     );
     applyCampaign(result.campaign, result.revision);
     return { ok: true, id };
    } catch (error) {
     return reportLiveError(error, "Could not update campaign brief.");
    }
   },
   toggleGate: (id: string) =>
    mutate("Changed checkpoint", (draft) => {
     const gate = draft.gates.find((entry) => entry.id === id);
     if (gate) gate.done = !gate.done;
    }),
   addGate: (input) =>
    mutate("Added " + input.title, (draft) => {
     draft.gates.push({ id: crypto.randomUUID(), done: false, blocking: true, ...input });
    }),
   updateGate: (id: string, fields: Partial<OperationalGate>) =>
    mutate("Edited task", (draft) => patch(draft.gates, id, fields)),
   removeGate: (id: string) =>
    mutate("Removed task", (draft) => {
     draft.gates = draft.gates.filter((entry) => entry.id !== id);
    }),
   addRecurringSchedule: (input) =>
    mutate("Added " + input.title, (draft) => {
     draft.schedules.push({ id: crypto.randomUUID(), active: true, ...input });
    }),
   toggleScheduleActive: (id: string) =>
    mutate("Changed recurrence", (draft) => {
     const schedule = draft.schedules.find((entry) => entry.id === id);
     if (schedule) schedule.active = !schedule.active;
    }),
   updateSchedule: (id: string, fields: Partial<RecurringScheduleItem>) =>
    mutate("Edited schedule", (draft) => patch(draft.schedules, id, fields)),
   createSeries: (input) =>
    mutate("Created series · " + input.name, (draft) => {
     draft.series.unshift({
      id: crypto.randomUUID(),
      createdAt: new Date(draft.now).toISOString(),
      ...input,
     });
    }),
   updateSeries: (id: string, fields: Partial<EditorialSeries>) =>
    mutate("Updated series", (draft) => patch(draft.series, id, fields)),
   toggleSeries: (id: string) =>
    mutate("Changed series", (draft) => {
     const series = draft.series.find((entry) => entry.id === id);
     if (series) series.active = !series.active;
    }),
   updateCommitment: (id: string, fields: Partial<AgencyCommitment>) =>
    mutate("Updated commitment", (draft) => patch(draft.commitments, id, fields)),
   updateConnection: () => {
    toast.error("Manage connections from the Connections page.");
    return false;
   },
   setInsightsDisconnected: () => {
    toast.error("Simulation actions are unavailable in live mode.");
    return false;
   },
   refreshInsights,
   signOffClientReport: () => false,
   setDestinationHealth: () => false,
   pauseCampaign: async (id: string, expectedRevision?: number) => {
    if (viewState.actor !== "owner" && viewState.actor !== "editor") {
     return { ok: false, error: "Account lead permission required." };
    }
    const revision = campaignRevisionsRef.current[id] ?? expectedRevision;
    const key = `${id}:pause:${revision ?? 0}`;
    try {
     const result = await adapter.campaignLifecycle(
      id,
      { action: "pause", expectedRevision: revision },
      { idempotencyKey: (lifecycleKeysRef.current[key] ??= crypto.randomUUID()) },
     );
     delete lifecycleKeysRef.current[key];
     applyCampaign(result.campaign, result.revision);
     await loadLiveSnapshot();
     return { ok: true, id };
    } catch (error) {
     return reportLiveError(error, "Could not pause campaign.");
    }
   },
   resumeCampaign: async (
    id: string,
    skipMissed = true,
    rescheduleDates?: Record<string, number>,
    scheduleReschedules?: Record<string, number>,
    expectedRevision?: number,
   ) => {
    if (viewState.actor !== "owner" && viewState.actor !== "editor") {
     return { ok: false, error: "Account lead permission required." };
    }
    const revision = campaignRevisionsRef.current[id] ?? expectedRevision;
    const reschedules: Record<string, number> = {
     ...(scheduleReschedules ?? {}),
     ...(rescheduleDates ?? {}),
    };
    const key = `${id}:resume:${revision ?? 0}:${JSON.stringify(reschedules)}:${skipMissed}`;
    try {
     const result = await adapter.campaignLifecycle(
      id,
      {
       action: "resume",
       expectedRevision: revision,
       skipMissed,
       ...(Object.keys(reschedules).length ? { reschedules } : {}),
      },
      { idempotencyKey: (lifecycleKeysRef.current[key] ??= crypto.randomUUID()) },
     );
     delete lifecycleKeysRef.current[key];
     applyCampaign(result.campaign, result.revision);
     await loadLiveSnapshot();
     return { ok: true, id };
    } catch (error) {
     return reportLiveError(error, "Could not resume campaign.");
    }
   },
   closeCampaign: async (id: string, note: string, expectedRevision?: number) => {
    if (viewState.actor !== "owner" && viewState.actor !== "editor") {
     return { ok: false, error: "Account lead permission required." };
    }
    const revision = campaignRevisionsRef.current[id] ?? expectedRevision;
    const key = `${id}:close:${revision ?? 0}:${note}`;
    try {
     const result = await adapter.campaignLifecycle(
      id,
      { action: "close", expectedRevision: revision, note },
      { idempotencyKey: (lifecycleKeysRef.current[key] ??= crypto.randomUUID()) },
     );
     delete lifecycleKeysRef.current[key];
     applyCampaign(result.campaign, result.revision);
     await loadLiveSnapshot();
     return { ok: true, id };
    } catch (error) {
     return reportLiveError(error, "Could not close campaign.");
    }
   },
   updateLibrary: (library: Library) =>
    mutate("Updated library", (draft) => {
     draft.library = library;
    }),
   updateMedia: (id: string, fields: Partial<SharedMediaAsset>) =>
    mutate("Edited media", (draft) => patch(draft.media, id, fields)),
   createDeliverable: (input: NewDeliverableInput) => {
    const id = input.id ?? crypto.randomUUID();
    const baseItem: MarketingDeliverable = {
     scheduledDate: "",
     scheduledDayLabel: "Unscheduled",
     scheduledTime: "",
     status: "draft",
     owner: viewState.actor,
     version: 1,
     comments: [],
     ...input,
     id,
    };
    const ok = applyLocal((draft) => {
     draft.deliverables.unshift(baseItem);
    });
    if (ok) void savePostDraftLive(baseItem);
    return ok ? baseItem : undefined;
   },
   updateDeliverable,
   addComment: (id: string, author: string, role: string, body: string) =>
    mutate("Added feedback", (draft) => {
     draft.deliverables
      .find((entry) => entry.id === id)
      ?.comments.push({
       id: crypto.randomUUID(),
       author,
       role,
       body,
       createdAt: new Date(draft.now).toISOString(),
      });
    }),
   saveStatus,
   saveError,
   savedAt,
   retrySave,
   overwriteConflict,
   reloadLatest,
   createDraft: (context?: { date?: string; seriesId?: string; campaignId?: string }) =>
    newSocialCreative(
     { ...stateRef.current, workspaceMeta: viewState.workspaceMeta },
     viewState.actor,
     context,
    ),
   saveItem: (item: MarketingDeliverable, options?: { label?: string; log?: boolean }): ChangeResult => {
    if (!socialCanEdit(viewState.actor)) return { ok: false, error: "Review access only." };
    const copy = structuredClone(item);
    copy.editorial = { ...(copy.editorial ?? {}) };
    lastDirtyItemRef.current = structuredClone(copy);
    const ok = applyLocal((draft) => {
     syncSocialDestinations(draft, copy);
     const index = draft.deliverables.findIndex((entry) => entry.id === copy.id);
     if (index >= 0) draft.deliverables[index] = copy;
     else draft.deliverables.unshift(copy);
     draft.itemMeta[copy.id] = {
      updatedAt: draft.now,
      updatedBy: socialActorLabel(draft, draft.actor),
     };
    });
    if (ok && options?.log === true) {
     void savePostDraftLive(copy);
    }
    return { ok, id: copy.id };
   },
   requestReview: async (id: string) => {
    const current = stateRef.current;
    if (!socialCanEdit(current.actor)) return { ok: false, error: "Review access only." };
    const item = current.deliverables.find(
     (entry) => entry.id === id || entry.id === resolveId(id),
    );
    if (!item) return { ok: false, error: "Content not found." };
    if (["scheduled", "published", "live", "preloaded"].includes(item.status))
     return { ok: false, error: "This content is already scheduled or published." };
    const blockers = socialContentBlockers(current, item);
    if (blockers.length) return { ok: false, error: blockers.join(" · ") };
    const persisted = await ensureItemPersisted(item);
    if (!persisted.ok || !persisted.id) return persisted;
    const postId = persisted.id;
    try {
     const review = await adapter.submitReview(postId, {
      policy: current.library.policy,
      campaignId: item.campaignId ?? undefined,
     });
     applyLocal((draft) => {
      const target = draft.deliverables.find((entry) => entry.id === postId);
      if (target) target.status = "needs_review";
      draft.itemMeta[postId] = {
       updatedAt: draft.now,
       updatedBy: socialActorLabel(draft, draft.actor),
      };
     });
     if (review.revision) {
      /* review revision tracked by the server on decision */
     }
     await loadLiveSnapshot();
     return { ok: true, id: postId };
    } catch (error) {
     return reportLiveError(error, "Could not submit for review.");
    }
   },
   approve: async (id: string) => {
    const current = stateRef.current;
    if (!socialCanReview({ ...current, actor: viewState.actor })) {
     return { ok: false, error: "Review permission required." };
    }
    const postId = resolveId(id);
    const item = current.deliverables.find(
     (entry) => entry.id === id || entry.id === postId,
    );
    if (!item) return { ok: false, error: "Content not found." };
    try {
     const reviews = await adapter.listReviews({ postId });
     const review = reviews.find((entry) => entry.status === "NEEDS_REVIEW");
     if (!review) return { ok: false, error: "Submit a revision first." };
     await adapter.decideReview(review.id, {
      decision: "approve",
      expectedRevision: review.revision,
     });
     await loadLiveSnapshot();
     return { ok: true, id: postId };
    } catch (error) {
     return reportLiveError(error, "Could not approve content.");
    }
   },
   requestChanges: async (id: string, reason: string) => {
    if (!reason.trim()) return { ok: false, error: "Add a reason for changes." };
    const current = stateRef.current;
    if (!socialCanReview({ ...current, actor: viewState.actor })) {
     return { ok: false, error: "Review permission required." };
    }
    const postId = resolveId(id);
    const item = current.deliverables.find(
     (entry) => entry.id === id || entry.id === postId,
    );
    if (!item) return { ok: false, error: "Content not found." };
    try {
     const reviews = await adapter.listReviews({ postId });
     const review = reviews.find((entry) => entry.status === "NEEDS_REVIEW");
     if (!review) return { ok: false, error: "Submit a revision first." };
     await adapter.decideReview(review.id, {
      decision: "request_changes",
      expectedRevision: review.revision,
      reason: reason.trim(),
     });
     await loadLiveSnapshot();
     return { ok: true, id: postId };
    } catch (error) {
     return reportLiveError(error, "Could not request changes.");
    }
   },
   schedule: async (id: string) => {
    if (viewState.actor !== "owner") {
     return { ok: false, error: "Owner permission required to schedule." };
    }
    const current = stateRef.current;
    const item = current.deliverables.find(
     (entry) => entry.id === id || entry.id === resolveId(id),
    );
    if (!item) return { ok: false, error: "Content not found." };
    if (item.status === "scheduled") return { ok: true, id: item.id };
    const blockers = socialScheduleBlockers(current, item, workspaceTimeZone);
    if (blockers.length) return { ok: false, error: blockers.join(" · ") };
    const persisted = await ensureItemPersisted(item);
    if (!persisted.ok || !persisted.id) return persisted;
    const postId = persisted.id;
    try {
     const resolved = resolvedSocialTargets(current, item);
     const dues = resolved.map((entry) =>
      socialScheduleInstant(current, item, entry.target, workspaceTimeZone),
     );
     if (!dues.length) return { ok: false, error: "Select at least one account." };
     if (dues.some((due) => !Number.isFinite(due) || due <= Date.now())) {
      return { ok: false, error: "Choose a future date and time." };
     }
     const scheduledFor = new Date(Math.min(...dues)).toISOString();
     const input: Record<string, unknown> = {
      scheduledFor,
      timezone: workspaceTimeZone,
      ...(item.campaignId ? { campaignId: item.campaignId } : {}),
     };
     const preflight = await adapter.preflightPost(postId, input);
     if (!preflight.ok) {
      const rawBlockers = Array.isArray(preflight.blockers) ? preflight.blockers : [];
      const messages = rawBlockers
       .map((entry) =>
        entry && typeof entry === "object" && "message" in entry
         ? String((entry as { message?: unknown }).message ?? "")
         : "",
       )
       .filter(Boolean);
      const message = messages.join(" · ") || "Preflight failed.";
      if (mountedRef.current) {
       setProblem(message);
       setSaveError(message);
      }
      return { ok: false, error: message };
     }
     const scheduleKey = `${postId}:${item.version}:${scheduledFor}`;
     const idempotencyKey = (scheduleKeysRef.current[scheduleKey] ??= crypto.randomUUID());
     const result = await adapter.schedulePost(postId, input, { idempotencyKey });
     delete scheduleKeysRef.current[scheduleKey];
     if (!mountedRef.current) return { ok: true, id: postId };
     setLiveOccurrences((previous) => {
      const index = previous.findIndex((entry) => entry.id === result.occurrence.id);
      if (index >= 0) {
       const next = previous.slice();
       next[index] = result.occurrence;
       return next;
      }
      return [...previous, result.occurrence];
     });
     applyLocal((draft) => {
      const target = draft.deliverables.find((entry) => entry.id === postId);
      if (target) {
       target.status = "scheduled";
       target.scheduledDate = item.scheduledDate;
       target.scheduledTime = item.scheduledTime;
       target.scheduledDayLabel = item.scheduledDayLabel;
      }
      const jobs = result.occurrence.jobs ?? [];
      const mappedAttempts = mapMarketingJobsToAttempts(jobs, draft.deliverables);
      const ids = new Set(mappedAttempts.map((attempt) => attempt.id));
      draft.delivery.attempts = [
       ...draft.delivery.attempts.filter((attempt) => !ids.has(attempt.id)),
       ...mappedAttempts,
      ];
     });
     await loadLiveSnapshot();
     return { ok: true, id: postId, occurrenceId: result.occurrence.id };
    } catch (error) {
     return reportLiveError(error, "Could not schedule content.");
    }
   },
   refreshLiveOperations,
   liveOccurrenceAction: async (id: string, action: "hold" | "resume" | "cancel") => {
    try {
     const result = await adapter.occurrenceAction(id, action);
     if (mountedRef.current) {
      setLiveOccurrences((previous) => {
       const index = previous.findIndex((entry) => entry.id === id);
       if (index >= 0) {
        const next = previous.slice();
        next[index] = result.occurrence;
        return next;
       }
       return [...previous, result.occurrence];
      });
     }
     await loadLiveSnapshot();
     return { ok: true, id };
    } catch (error) {
     return reportLiveError(error, "Could not update scheduled occurrence.");
    }
   },
   liveDispatchOccurrence: async (id: string) => {
    try {
     await adapter.dispatchOccurrence(id);
     await loadLiveSnapshot();
     return { ok: true, id };
    } catch (error) {
     return reportLiveError(error, "Could not dispatch scheduled occurrence.");
    }
   },
   liveRetryDeliveryJob: async (id: string) => {
    try {
     await adapter.retryJob(id);
     await loadLiveSnapshot();
     return { ok: true, id };
    } catch (error) {
     return reportLiveError(error, "Could not retry delivery job.");
    }
   },
   liveReconcileDeliveryJob: async (
    id: string,
    outcome: "confirmed" | "failed",
    externalId?: string,
   ) => {
    try {
     await adapter.reconcileJob(id, { outcome, ...(externalId ? { externalId } : {}) });
     await loadLiveSnapshot();
     return { ok: true, id };
    } catch (error) {
     return reportLiveError(error, "Could not reconcile delivery job.");
    }
   },
   liveCreateContact: async (input: Record<string, unknown>) => {
    if (!socialCanEdit(viewState.actor)) return { ok: false, error: "Editing access required." };
    try {
     const contact = await adapter.createContact(input);
     if (mountedRef.current) {
      setLiveContacts((previous) => [contact, ...previous.filter((entry) => entry.id !== contact.id)]);
     }
     return { ok: true, id: contact.id };
    } catch (error) {
     return reportLiveError(error, "Could not save contact.");
    }
   },
   liveUpdateContact: async (id: string, patchFields: Record<string, unknown>, ifMatch?: number) => {
    if (!socialCanEdit(viewState.actor)) return { ok: false, error: "Editing access required." };
    try {
     const contact = await adapter.updateContact(id, patchFields, { ifMatch });
     if (mountedRef.current) {
      setLiveContacts((previous) =>
       previous.map((entry) => (entry.id === contact.id ? contact : entry)),
      );
     }
     return { ok: true, id: contact.id };
    } catch (error) {
     return reportLiveError(error, "Could not update contact.");
    }
   },
   liveCreateAudienceSnapshot: async (input: Record<string, unknown>) => {
    if (!socialCanEdit(viewState.actor)) return { ok: false, error: "Editing access required." };
    try {
     const result = await adapter.createAudienceSnapshot(input);
     return { ok: true, id: result.snapshot.id, snapshot: result.snapshot, summary: result.summary };
    } catch (error) {
     return reportLiveError(error, "Could not create audience snapshot.");
    }
   },
   liveRecheckAudienceSnapshot: async (id: string, confirmDynamic?: boolean) => {
    if (!socialCanEdit(viewState.actor)) return { ok: false, error: "Editing access required." };
    try {
     const result = await adapter.recheckAudienceSnapshot(id, {
      ...(confirmDynamic ? { confirmDynamic: true } : {}),
     });
     return {
      ok: true,
      id: result.snapshot.id,
      snapshot: result.snapshot,
      recheck: {
       changed: result.changed,
       outsideSnapshot: result.outsideSnapshot,
       added: result.added,
       requiresConfirmation: result.requiresConfirmation,
      },
     };
    } catch (error) {
     return reportLiveError(error, "Could not recheck audience snapshot.");
    }
   },
   liveCreateOutcome: async (input: Record<string, unknown>) => {
    if (!socialCanEdit(viewState.actor)) return { ok: false, error: "Editing access required." };
    try {
     const result = await adapter.createOutcome(input);
     await refreshLiveOperations();
     return { ok: true, id: result.outcome.id };
    } catch (error) {
     return reportLiveError(error, "Could not record outcome.");
    }
   },
   liveExportInsights: async (filters?: MarketingInsightFilters) => {
    try {
     const csv = await adapter.exportInsights(filters);
     return { ok: true, csv };
    } catch (error) {
     return { ok: false, error: liveErrorText(error, "Could not export insights.") };
    }
   },
   reconnectAccount: (): ChangeResult => ({
    ok: false,
    error: "Reconnect accounts from the Connections page.",
   }),
   simulateExternalRename: (): ChangeResult => ({
    ok: false,
    error: "Simulation actions are unavailable in live mode.",
   }),
   confirmAccountIdentity: (): ChangeResult => ({
    ok: false,
    error: "Account identity confirmation is managed via Connections in live mode.",
   }),
   addMedia: (asset: SharedMediaAsset, meta: ContentMediaMeta, fileData?: string): ChangeResult => {
    if (!socialCanEdit(viewState.actor)) return { ok: false, error: "Review access only." };
    const ok = applyLocal((draft) => {
     draft.media.unshift(asset);
     draft.mediaMeta[asset.id] = meta;
     if (fileData) draft.library.files[asset.id] = fileData;
    });
    return { ok, id: asset.id };
   },
   updateMediaMeta: (mediaId: string, metaPatch: Partial<ContentMediaMeta>): ChangeResult => {
    if (!socialCanEdit(viewState.actor)) return { ok: false, error: "Review access only." };
    const ok = applyLocal((draft) => {
     draft.mediaMeta[mediaId] = { ...(draft.mediaMeta[mediaId] ?? {}), ...metaPatch };
    });
    return { ok, id: mediaId };
   },
   archiveMedia: (mediaId: string, archive: boolean): ChangeResult => {
    if (!socialCanEdit(viewState.actor)) return { ok: false, error: "Review access only." };
    const ok = applyLocal((draft) => {
     if (archive) {
      if (!draft.library.archived.includes(mediaId)) draft.library.archived.push(mediaId);
     } else {
      draft.library.archived = draft.library.archived.filter((id) => id !== mediaId);
     }
    });
    return { ok, id: mediaId };
   },
   isLiveMode: true,
   liveLoading,
   liveAdapter: adapter,
   liveInsights,
   liveInsightsRaw,
   livePartialErrors,
   liveOccurrences,
   liveContacts,
   uploadLiveMedia,
   savePostDraftLive,
  };
 }, [
  activeCampaignId,
  adapter,
  agentAction,
  applyLocal,
  applyCampaign,
  ensureItemPersisted,
  generation,
  liveContacts,
  liveInsights,
  liveInsightsRaw,
  liveLoading,
  liveOccurrences,
  livePartialErrors,
  loadLiveSnapshot,
  mutate,
  overwriteConflict,
  problem,
  refreshInsights,
  refreshLiveOperations,
  reloadLatest,
  replace,
  retrySave,
  saveError,
  savePostDraftLive,
  saveStatus,
  savedAt,
  scopeKey,
  simulate,
  uploadLiveMedia,
  viewState,
  workspaceTimeZone,
 ]);
}

const Context=React.createContext<MarketingStoreValue|null>(null);
function Scope({scopeKey,workspaceTimeZone,enforcedActor,children}:{scopeKey:string;workspaceTimeZone:string;enforcedActor:Actor|null;children:React.ReactNode}){
 const value=useLab(scopeKey,workspaceTimeZone,enforcedActor);
 return <Context.Provider value={value}><React.Fragment key={value.generation}>{children}</React.Fragment></Context.Provider>
}
function LiveScope({product,scopeKey,workspaceTimeZone,enforcedActor,loadEnabled,children}:{product:"growth"|"agency";scopeKey:string;workspaceTimeZone:string;enforcedActor:Actor|null;loadEnabled:boolean;children:React.ReactNode}){
 const value=useLiveMarketingStore(product,scopeKey,workspaceTimeZone,enforcedActor,loadEnabled);
 return <Context.Provider value={value}><React.Fragment key={value.generation}>{children}</React.Fragment></Context.Provider>
}
export function MarketingStoreProvider({children}:{children:React.ReactNode}){
 const {activeOrg,sim,session,account,activeMembership}=useDemoStore();
 const realAuth=useOptionalRealAuth();
 const isRealMode=realAuth?.mode==="real";
 const {pathname}=useLocation();
 React.useLayoutEffect(()=>{
  setLiveApiMode(isRealMode);
 },[isRealMode]);
 const client=pathname.match(/^\/agency\/clients\/([^/]+)/)?.[1];
 const agency = pathname === "/agency" || pathname.startsWith("/agency/");
 if(isRealMode && realAuth){
  const product: "growth" | "agency" = realAuth.product === "agency" ? "agency" : "growth";
  const activeRealWorkspace = realAuth.workspaces.find((w) => w.id === realAuth.activeWorkspaceId);
  const liveScopeKey = "kasitek-live:" + product + ":" + (realAuth.activeWorkspaceId ?? "none");
  const liveTimeZone = resolveTimeZone(activeRealWorkspace?.timezone ?? activeOrg.timezone);
  const loadEnabled = !realAuth.loading && Boolean(realAuth.user);
  let liveActor: Actor = "client";
  if (!realAuth.user) liveActor = "client";
  else if (activeRealWorkspace?.role === "reviewer") liveActor = "client";
  else if (activeRealWorkspace?.role === "member") liveActor = "editor";
  else if (activeRealWorkspace) liveActor = "owner";
  return <LiveScope key={liveScopeKey} product={product} scopeKey={liveScopeKey} workspaceTimeZone={liveTimeZone} enforcedActor={liveActor} loadEnabled={loadEnabled}>{children}</LiveScope>;
 }
 const scopeKey = "kasitek-lab:marketing:" + (agency
   ? "agency:" + (client ?? "portfolio")
   : "growth:" + activeOrg.id);
 const clientRecord = agency && client
   ? sim.clients.find((item) => item.id === client && item.workspaceId === activeOrg.id)
   : undefined;
 const workspaceTimeZone = resolveTimeZone(clientRecord?.timezone ?? activeOrg.timezone);
 let enforcedActor: Actor | null = null;
 if (session.status !== "signed-in" || !account) enforcedActor = "client";
 else if (activeMembership?.role === "reviewer") enforcedActor = "client";
 else if (activeMembership?.role === "member") enforcedActor = "editor";
 else if (activeMembership) enforcedActor = "owner";
 else enforcedActor = "client";
 return <Scope key={scopeKey} scopeKey={scopeKey} workspaceTimeZone={workspaceTimeZone} enforcedActor={enforcedActor}>{children}</Scope>
}
export function useMarketingStore(){
 const store=React.useContext(Context);
 if(!store)throw Error("Missing MarketingStoreProvider");
 return store
}
