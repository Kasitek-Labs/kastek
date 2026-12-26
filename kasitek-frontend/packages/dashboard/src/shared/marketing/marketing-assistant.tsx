import * as React from "react";
import {useLocation,useNavigate} from "react-router";
import {Button} from "@kasitek-labs/ui/button";
import {Checkbox} from "@kasitek-labs/ui/checkbox";
import {Input} from "@kasitek-labs/ui/input";
import {useConfirmationDialog} from "@kasitek-labs/ui/confirmation-provider";
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from "@kasitek-labs/ui/select";
import {Textarea} from "@kasitek-labs/ui/textarea";
import {toast} from "sonner";
import {dayAt,type LabState,type Proposal} from "./lab-state";
import {newCampaign} from "./campaign-brief";
import {applyPlan} from "./campaign-planning";
import {assessAudience} from "./delivery-audience";
import {batchPreview,enqueue,getReadiness,localInstant,prepareAudience,zoneFor} from "./delivery-engine";
import {canEdit,dayLabel,editPatch} from "./editorial";
import {useMarketingStore} from "./marketing-store";

const EMPTY_VALUE="__empty__";

function fingerprint(s:LabState,id?:string){
 return JSON.stringify([s.campaigns.find(c=>c.id===id),s.deliverables.filter(i=>i.campaignId===id),s.gates.filter(g=>g.campaignId===id),s.delivery.contacts,s.delivery.audiences[id??""],s.delivery.attempts.filter(a=>a.campaignId===id).map(a=>[a.id,a.status]),s.capacity,s.offline,s.library.policy]);
}
function discountError(body:string){
 return Array.from(body.matchAll(/(\d+(?:\.\d+)?)\s*%/g)).some(m=>Number(m[1])>15);
}
export function MarketingAssistant({campaignId,close}:{campaignId?:string;close:()=>void}){
 const {state:s,agentAction,mutate,workspaceTimeZone}=useMarketingStore();
 const {confirm}=useConfirmationDialog();
 const navigate=useNavigate();
 const base=useLocation().pathname.split(/\/(campaigns|content|analytics|templates|connections)(\/|$)/)[0]+"/campaigns";
 const campaign=s.campaigns.find(c=>c.id===campaignId);
 const items=s.deliverables.filter(i=>i.campaignId===campaign?.id);
 const editable=items.filter(canEdit);
 const [target,choose]=React.useState(editable[0]?.id??"");
 const selected=editable.find(i=>i.id===target);
 const [goal,setGoal]=React.useState(campaign?"Adapt campaign copy":"Fill appointments");
 const [topic,setTopic]=React.useState(campaign?.brief.offerSummary??"");
 const [discount,setDiscount]=React.useState(15);
 const pending=s.proposals.filter(p=>p.status==="proposed"&&p.requestedBy===s.actor);
 const [current,setCurrent]=React.useState(pending.find(p=>p.campaignId===campaign?.id)?.id);
 const proposal=pending.find(p=>p.id===current);
 const stale=proposal&&proposal.fingerprint!==fingerprint(s,proposal.campaignId);
 const booking=goal==="Fill appointments";
 function propose(){
 const item=goal==="Adapt campaign copy"?selected:undefined;
 if(booking&&(!s.capacity||discount<0||discount>15||!Number.isFinite(discount)))return toast.error("Check available slots and discount (0–15%).");
 const recipients=assessAudience(s,null,"whatsapp").filter(r=>!r.reason&&!r.contact.booked).map(r=>r.contact.id);
 const date=dayAt(s.now+7*86400000, workspaceTimeZone);
 const p:Proposal={id:crypto.randomUUID(),requestedBy:s.actor,instruction:goal,campaignId:item?.campaignId??undefined,itemId:item?.id,
 title:item?.title??(booking?"Open appointments":"Product launch")+(topic.trim()?" · "+topic.trim():""),
 body:item?[item.body,topic.trim(),campaign?.brief.promoCode?"Code "+campaign.brief.promoCode:"",campaign?.brief.landingUrl].filter(x=>x&&!item.body.includes(x)||x===item.body).join("\n\n"):
 booking?"Hi {{name}}, we have openings next week"+(topic.trim()?" for "+topic.trim():"")+". "+(discount?"Save "+discount+"% on your appointment. ":"")+"Reply to reserve your slot.":
 "Introducing "+(topic.trim()||"our newest collection")+". Explore the launch and reply for details.",
 contactIds:recipients,at:s.now,fingerprint:fingerprint(s,item?.campaignId??undefined),status:"proposed",scheduledDate:item?.scheduledDate||date};
 if(agentAction("Prepared "+p.title,d=>{d.proposals.unshift(p)}))setCurrent(p.id);
 }
 function apply(p:Proposal){
 let id=p.campaignId??"";
 const saved=agentAction("Applied proposal · "+p.title,d=>{
 const stored=d.proposals.find(row=>row.id===p.id);
 if(!stored||stored.status!=="proposed"||p.requestedBy!==d.actor||p.fingerprint!==fingerprint(d,p.campaignId))throw Error("Proposal changed. Prepare a fresh draft.");
 if(!p.title.trim()||!p.body.trim()||!p.scheduledDate)throw Error("Complete the title, copy and date.");
 if(p.itemId){
 const item=d.deliverables.find(i=>i.id===p.itemId);
 if(!item||!canEdit(item))throw Error("Content is no longer editable.");
 Object.assign(item,editPatch(item),{title:p.title,body:p.body,scheduledDate:p.scheduledDate,scheduledDayLabel:dayLabel(p.scheduledDate)});
 }else{
 const slots=p.instruction==="Fill appointments";
 if(slots&&discountError(p.body))throw Error("Maximum booking discount is 15%.");
 const c=newCampaign(slots?"quick_send":"multi_phase",undefined,workspaceTimeZone);
 id=c.id;
 c.name=p.title;c.channels=slots?["whatsapp"]:["whatsapp","social"];
 const plan={...c.plan!,metric:slots?"Confirmed bookings":"Orders",objective:slots?"Bookings" as const:"Sales" as const,target:slots?d.capacity:undefined,availability:slots?d.capacity:undefined,start:p.scheduledDate,end:dayAt(Date.parse(p.scheduledDate)+6*86400000,workspaceTimeZone),discount:slots?Number(p.body.match(/(\d+(?:\.\d+)?)\s*%/)?.[1]??0):undefined};
 d.campaigns.unshift(applyPlan(c,plan,{...c.brief,goal:p.instruction,offerSummary:p.title}));
 if(d.actor==="owner"&&p.contactIds.length)prepareAudience(d,id,p.contactIds);
 for(const format of c.channels){
 d.deliverables.unshift({id:crypto.randomUUID(),campaignId:id,phaseKey:"launch",format,channelLabel:format==="social"?"Facebook":"WhatsApp",title:p.title+" · "+format,body:p.body,templateName:format==="whatsapp"?(slots?"booking_offer":"product_launch"):undefined,version:1,status:"draft",owner:d.actor,scheduledDate:p.scheduledDate,scheduledDayLabel:dayLabel(p.scheduledDate),scheduledTime:"09:00",comments:[]})
 }
 }
 stored.status="applied";stored.campaignId=id;
 });
 if(saved){close();navigate(base+"/"+id+"?stage=Content")}
 }
 function update(p:Proposal,patch:Partial<Proposal>){
 mutate("",d=>{const row=d.proposals.find(r=>r.id===p.id);if(row)Object.assign(row,patch)})
 }
 return <div className="space-y-5">
 <section className="marketing-fields">
 <label>Task<Select value={goal} onValueChange={setGoal}><SelectTrigger className="w-full" aria-label="Task"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="Fill appointments">Fill appointments</SelectItem><SelectItem value="Plan product launch">Plan product launch</SelectItem>{campaign&&<SelectItem value="Adapt campaign copy">Adapt campaign copy</SelectItem>}</SelectContent></Select></label>
 {goal==="Adapt campaign copy"&&<label>Content<Select value={target} onValueChange={choose}><SelectTrigger className="w-full" aria-label="Content"><SelectValue /></SelectTrigger><SelectContent>{editable.map(i=><SelectItem key={i.id} value={i.id}>{i.title}</SelectItem>)}</SelectContent></Select></label>}
 <label>{booking?"Service":"Offer"}<Input maxLength={140} value={topic} onChange={e=>setTopic(e.target.value)}/></label>
 {booking&&<label>Discount (0–15%)<Input type="number" min="0" max="15" value={discount} onChange={e=>setDiscount(e.target.valueAsNumber)}/></label>}
 <Button size="sm" disabled={goal==="Adapt campaign copy"&&!selected} onClick={propose}>Prepare proposal</Button></section>
 {pending.length>0&&<div className="marketing-fields"><label>Saved proposals<Select value={proposal?.id||EMPTY_VALUE} onValueChange={value=>setCurrent(value===EMPTY_VALUE?"":value)}><SelectTrigger className="w-full" aria-label="Saved proposals"><SelectValue /></SelectTrigger><SelectContent><SelectItem value={EMPTY_VALUE}>Choose proposal</SelectItem>{pending.map(p=><SelectItem key={p.id} value={p.id}>{p.title}</SelectItem>)}</SelectContent></Select></label></div>}
 {proposal&&<section className="space-y-3 rounded-xl border p-4">
 <h3>{proposal.instruction}</h3>
 {stale&&<p role="alert">Source changed. Prepare a new proposal.</p>}
 <div className="marketing-fields grid-cols-1">
 <label>Title<Input value={proposal.title} onChange={e=>update(proposal,{title:e.target.value})}/></label>
 <label>Target day<Input type="date" value={proposal.scheduledDate} onChange={e=>update(proposal,{scheduledDate:e.target.value})}/></label>
 <label className="col-span-full">Draft<Textarea rows={5} value={proposal.body} onChange={e=>update(proposal,{body:e.target.value})}/></label></div>
 {!proposal.itemId&&<details><summary className="cursor-pointer text-sm">WhatsApp · {proposal.contactIds.length} eligible · R{(proposal.contactIds.length*.35).toFixed(2)} estimated</summary><p className="py-2 text-xs">Excludes bookings, opt-outs and duplicate or invalid numbers. {s.actor==="editor"?"Owner review required.":""}</p>{assessAudience(s,null,"whatsapp").filter(r=>!r.reason&&!r.contact.booked).map(({contact:c})=><label key={c.id} className="flex gap-2 py-1 text-sm"><Checkbox aria-label={c.name} checked={proposal.contactIds.includes(c.id)} onCheckedChange={checked=>update(proposal,{contactIds:checked===true?[...proposal.contactIds,c.id]:proposal.contactIds.filter(id=>id!==c.id)})}/>{c.name}</label>)}</details>}
 <div className="flex gap-2"><Button size="sm" disabled={stale} onClick={()=>apply(proposal)}>Apply draft</Button><Button variant="outline" size="sm" onClick={()=>mutate("Rejected proposal",d=>{d.proposals.find(x=>x.id===proposal.id)!.status="rejected"})}>Reject</Button></div>
 </section>}
 {campaign&&<section><h3>Campaign check</h3>
 {items.map(item=>{
 const issues=getReadiness(s,item);
 const attempts=s.delivery.attempts.filter(a=>a.deliverableId===item.id);
 const at=localInstant(item.scheduledDate+"T"+item.scheduledTime,zoneFor(campaign));
 const preview=batchPreview(s,item,at);
 return <div className="space-y-2 border-t py-3 text-sm" key={item.id}><strong>{item.title}</strong><p>{issues.join(" · ")||"Ready"} · {attempts.filter(a=>a.status==="failed").length} failed</p>
 {s.actor==="owner"&&item.status==="approved"&&at>s.now&&!preview.issues.length&&<Button size="sm" variant="outline" onClick={async()=>{
 const accepted=await confirm({title:"Schedule simulated delivery?",description:item.title+" · "+item.channelLabel+" · "+item.scheduledDate+" "+item.scheduledTime+" "+zoneFor(campaign)+" · "+preview.total+" destinations · R"+(preview.cost/100).toFixed(2),confirmLabel:"Schedule"});
 if(accepted&&agentAction("Scheduled "+item.title,d=>{
 if(d.actor!=="owner"||fingerprint(s,campaign.id)!==fingerprint(d,campaign.id))throw Error("Review the latest campaign.");
 enqueue(d,d.deliverables.find(i=>i.id===item.id)!,at,preview.total)
 }))toast.success("Scheduled")
 }}>Schedule approved content</Button>}</div>
 })}
 <Button variant="outline" size="sm" onClick={()=>{close();navigate(base+"/"+campaign.id+"?stage=Results")}}>View results</Button>
 </section>}
 </div>
}
