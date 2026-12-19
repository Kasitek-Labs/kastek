import * as React from "react";
import {useLocation} from "react-router";
import {toast} from "sonner";
import {useDemoStore} from "../store/demo-store";
import {resolveTimeZone} from "../lib/timezone";
import {campaignPlaybooks} from "./marketing-fixtures";
import {defaultDestinations,parseLab,seedLab,syncConnectionsToState,type LabState} from "./lab-state";
import {processDue} from "./delivery-engine";
import type {
 AgencyCommitment,
 CampaignBrief,
 EditorialSeries,
 MarketingCampaign,
 MarketingDeliverable,
 OperationalGate,
 RecurringScheduleItem,
 SharedMediaAsset,
 WorkspaceConnection,
} from "./marketing-types";
import type {Library} from "./editorial";
import type {Actor} from "./lab-state";

export type NewDeliverableInput = Pick<MarketingDeliverable,"campaignId"|"title"|"format"|"channelLabel"|"body"> & Partial<MarketingDeliverable>;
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

function useLab(scopeKey:string,workspaceTimeZone:string,enforcedActor:Actor|null=null){
 const [snapshot,setSnapshot]=React.useState(()=>openScope(scopeKey));
 const ref=React.useRef(snapshot);
 const [activeCampaignId,setActiveCampaignId]=React.useState(snapshot.data.campaigns[0]?.id??"");
 const [problem,setProblem]=React.useState(snapshot.error);
 const [generation,setGeneration]=React.useState(0);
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
 }catch(e){setProblem(String(e))}
 },[scopeKey]);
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
 if(d.actor==="client"||d.actor==="reviewer"){
 for(const key of ["campaigns","delivery","media","gates","schedules","series","commitments","connections","insightsDisconnected","clientReports","outcomes","offline","proposals","templates","segments","rules","ruleRuns","followUps","inboxAssignments","products","promoCodes","orders"] as const){
 if(JSON.stringify(current.data[key as keyof typeof current.data])!==JSON.stringify(d[key as keyof typeof d]))throw Error("Review access only.");
 }
 if(JSON.stringify(current.data.library)!==JSON.stringify(d.library))throw Error("Review access only.");
 if(d.deliverables.length!==current.data.deliverables.length)throw Error("Review access only.");
 for(const [i,item] of d.deliverables.entries()){
 const before=current.data.deliverables[i];
 const {comments,status,editorial,...rest}=item;
 const {comments:_c,status:_s,editorial:_e,...old}=before;
 if(JSON.stringify(rest)!==JSON.stringify(old)|| (before.status!==status && !["approved","changes_requested","needs_review"].includes(status)))throw Error("Review access only.");
 const {reviewKey:_rk,decisions:_d,...restEditorial}=editorial??{};
 const {reviewKey:_ork,decisions:_od,...oldEditorial}=before.editorial??{};
 if(JSON.stringify(restEditorial)!==JSON.stringify(oldEditorial))throw Error("Review access only.");
 }
 }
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
 },[scopeKey,enforcedActor]);
 React.useEffect(()=>{
 function sync(e:StorageEvent){if(e.key===scopeKey||e.key===null)setProblem("Workspace changed in another tab. Reload to continue.")}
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
 const viewState=state.actor===effectiveActor?state:{...state,actor:effectiveActor};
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
 return {...viewState,state:viewState,scopeKey,workspaceTimeZone,problem,generation,replace,mutate,simulate,agentAction,
 playbooks:campaignPlaybooks,activeCampaignId,setActiveCampaignId,updateCampaign,
 createCampaign:(campaign:MarketingCampaign)=>mutate("Created "+campaign.name,d=>{d.campaigns.unshift(campaign)}),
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
 pauseCampaign:(id:string)=>mutate("Paused campaign",d=>{const c=d.campaigns.find(c=>c.id===id);if(!c)throw Error("Campaign unavailable.");c.status="paused";c.emergencyPaused=true}),
 resumeCampaign:(id:string, skipMissed=true, rescheduleDates?:Record<string,number>)=>mutate("Resumed campaign",d=>{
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
  c.status=c.mode==="ongoing"?"ongoing":"scheduled";
 }),
 closeCampaign:(id:string,note:string)=>mutate("Closed campaign · "+note,d=>{const c=d.campaigns.find(c=>c.id===id);if(!c)throw Error("Campaign unavailable.");c.status="completed";c.emergencyPaused=true;c.closedAt=d.now;c.closureNote=note;for(const a of d.delivery.attempts){if(a.campaignId===id&&["queued","processing","held"].includes(a.status)){a.status="cancelled";a.at=d.now;a.history.push({actor:d.actor,status:"cancelled",at:d.now,reason:"Campaign closed"})}}}),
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
 };
 },[state,viewState,effectiveActor,scopeKey,workspaceTimeZone,problem,generation,replace,mutate,simulate,agentAction,activeCampaignId])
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
