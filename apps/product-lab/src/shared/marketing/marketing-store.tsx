import * as React from "react";
import {useLocation} from "react-router";
import {toast} from "sonner";
import {useDemoStore} from "../store/demo-store";
import {campaignPlaybooks} from "./marketing-fixtures";
import {parseLab,seedLab,type LabState} from "./lab-state";
import {processDue} from "./delivery-engine";
import type {CampaignBrief,MarketingCampaign,MarketingDeliverable,OperationalGate,RecurringScheduleItem,SharedMediaAsset} from "./marketing-types";
import type {Library} from "./editorial";

export type NewDeliverableInput = Pick<MarketingDeliverable,"campaignId"|"title"|"format"|"channelLabel"|"body"> & Partial<MarketingDeliverable>;
type Change=(draft:LabState)=>void;
type Write=(label:string,change:Change)=>boolean;

function openScope(key:string){
 let raw:string|null=null;
 try{
 raw=localStorage.getItem(key);
 const data=raw===null?seedLab():parseLab(raw);
 if(raw===null){raw=JSON.stringify(data);localStorage.setItem(key,raw)}
 return {data,raw,error:""};
 }catch{
 return {data:seedLab(),raw,error:"Marketing storage unavailable or incompatible. Saved data has not been replaced."}
 }
}

function useLab(scopeKey:string){
 const [snapshot,setSnapshot]=React.useState(()=>openScope(scopeKey));
 const ref=React.useRef(snapshot);
 const [activeCampaignId,setActiveCampaignId]=React.useState(snapshot.data.campaigns[0]?.id??"");
 const [problem,setProblem]=React.useState(snapshot.error);
 const [generation,setGeneration]=React.useState(0);
 const replace=React.useCallback((reset:boolean)=>{
 try{
 if(reset){
 if(localStorage.getItem(scopeKey)!==ref.current.raw)throw Error("Reload the latest workspace before resetting.");
 const data=seedLab();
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
 change(d);
 if(origin==="clock"){
 const previous=current.data.now;
 const now=d.now; d.now=previous;
 if(JSON.stringify(d)===current.raw)return true;
 d.now=now;
 }
 if(origin==="user"||origin==="agent"){
 if(d.actor!==current.data.actor)throw Error("Switch roles in Simulation.");
 if(d.actor==="client"||d.actor==="reviewer"){
 for(const key of ["campaigns","delivery","media","gates","schedules","outcomes","offline","proposals","templates"] as const){
 if(JSON.stringify(current.data[key])!==JSON.stringify(d[key]))throw Error("Review access only.");
 }
 const {notes:currentNotes,...previousLibrary}=current.data.library; const {notes:nextNotes,...nextLibrary}=d.library; if(JSON.stringify(previousLibrary)!==JSON.stringify(nextLibrary))throw Error("Review access only.");
 if(d.deliverables.length!==current.data.deliverables.length)throw Error("Review access only.");
 for(const [i,item] of d.deliverables.entries()){
 const before=current.data.deliverables[i];
 const {comments,status,editorial,...rest}=item;
 const {comments:_c,status:_s,editorial:_e,...old}=before;
 if(JSON.stringify(rest)!==JSON.stringify(old)|| (before.status!==status && !["approved","changes_requested","needs_review"].includes(status)))throw Error("Review access only.");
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
 },[scopeKey]);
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
 return {...state,state,scopeKey,problem,generation,replace,mutate,simulate,agentAction,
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
 updateLibrary:(library:Library)=>mutate("Updated library",d=>{d.library=library}),
 updateMedia:(id:string,fields:Partial<SharedMediaAsset>)=>mutate("Edited media",d=>patch(d.media,id,fields)),
 createDeliverable:(input:NewDeliverableInput)=>{
 const item:MarketingDeliverable={scheduledDate:"",scheduledDayLabel:"Unscheduled",scheduledTime:"",status:"draft",owner:state.actor,version:1,comments:[],...input,id:crypto.randomUUID()};
 return mutate("Created "+item.title,d=>{d.deliverables.unshift(item)})?item:undefined
 },updateDeliverable,
 addComment:(id:string,author:string,role:string,body:string)=>mutate("Added feedback",d=>{d.deliverables.find(x=>x.id===id)?.comments.push({id:crypto.randomUUID(),author,role,body,createdAt:new Date(d.now).toISOString()})}),
 };
 },[state,scopeKey,problem,generation,replace,mutate,simulate,agentAction,activeCampaignId])
}

const Context=React.createContext<ReturnType<typeof useLab>|null>(null);
function Scope({scopeKey,children}:{scopeKey:string;children:React.ReactNode}){
 const value=useLab(scopeKey);
 return <Context.Provider value={value}><React.Fragment key={value.generation}>{children}</React.Fragment></Context.Provider>
}
export function MarketingStoreProvider({children}:{children:React.ReactNode}){
 const {activeOrg}=useDemoStore();
 const {pathname}=useLocation();
 const client=pathname.match(/^\/agency\/clients\/([^/]+)/)?.[1];
 const scopeKey="kasitek-lab:marketing:"+(client?"agency:"+client:"growth:"+activeOrg.id);
 return <Scope key={scopeKey} scopeKey={scopeKey}>{children}</Scope>
}
export function useMarketingStore(){
 const store=React.useContext(Context);
 if(!store)throw Error("Missing MarketingStoreProvider");
 return store
}
