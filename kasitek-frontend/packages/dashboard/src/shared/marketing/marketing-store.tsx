import * as React from "react";
import {useLocation} from "react-router";
import {toast} from "sonner";
import {useDemoStore} from "../store/demo-store";
import {resolveTimeZone} from "../lib/timezone";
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
export type ChangeResult = { ok: boolean; error?: string; id?: string };
type Change=(draft:LabState)=>void;
type Write=(label:string,change:Change)=>boolean;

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
 };
 },[state,viewState,effectiveActor,scopeKey,workspaceTimeZone,problem,generation,replace,mutate,simulate,agentAction,activeCampaignId,saveStatus,saveError,savedAt,commitSocial,retrySave,overwriteConflict,reloadLatest])
}

const Context=React.createContext<ReturnType<typeof useLab>|null>(null);
function Scope({scopeKey,workspaceTimeZone,enforcedActor,children}:{scopeKey:string;workspaceTimeZone:string;enforcedActor:Actor|null;children:React.ReactNode}){
 const value=useLab(scopeKey,workspaceTimeZone,enforcedActor);
 return <Context.Provider value={value}><React.Fragment key={value.generation}>{children}</React.Fragment></Context.Provider>
}
export function MarketingStoreProvider({children}:{children:React.ReactNode}){
 const {activeOrg,sim,session,account,activeMembership}=useDemoStore();
 const {pathname}=useLocation();
 const client=pathname.match(/^\/agency\/clients\/([^/]+)/)?.[1];
 const agency = pathname === "/agency" || pathname.startsWith("/agency/");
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
