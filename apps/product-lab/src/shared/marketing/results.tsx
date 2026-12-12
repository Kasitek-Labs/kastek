import * as React from "react";
import {Link,useLocation} from "react-router";
import {Button} from "@kasitek-labs/ui/button";
import {LabStatCard} from "../components/lab-page";
import {money} from "./campaign-planning";
import {deliveryEvents} from "./delivery-engine";
import {useMarketingStore} from "./marketing-store";
import {CHANNEL_META} from "./marketing-fixtures";
import {attribution} from "./outcomes";
import {dayAt,type Outcome} from "./lab-state";

export function Results({campaignId}:{campaignId?:string}){
 const {state:s}=useMarketingStore();
 const {pathname}=useLocation();
 const base=pathname.split(/\/(campaigns|analytics|content)(\/|$)/)[0];
 const [scope,setScope]=React.useState(campaignId??"");
 const [channel,setChannel]=React.useState("");
 const [since,setSince]=React.useState("");
 const [until,setUntil]=React.useState("");
 const [selected,setSelected]=React.useState("");
 const id=campaignId??scope;
 const campaign=s.campaigns.find(c=>c.id===id);
 const within=(ms:number)=>(!since||dayAt(ms)>=since)&&(!until||dayAt(ms)<=until);
 const items=s.deliverables.filter(i=>(!id||(id==="standalone"?!i.campaignId:i.campaignId===id))&&(!channel||channel===i.format));
 const visible=items.filter(i=>!selected||i.id===selected);
 const ids=new Set(visible.map(i=>i.id));
 const events=deliveryEvents(s).filter(a=>ids.has(a.deliverableId)&&within(a.at));
 const outcomes=s.outcomes.filter(o=>ids.has(o.deliverableId)&&within(o.at)).map(o=>({...o,match:attribution(s,o)}));
 const confirmed=outcomes.filter(o=>o.match==="Confirmed");
 const count=(kind:Outcome["kind"])=>confirmed.filter(o=>o.kind===kind).length;
 const value=confirmed.reduce((sum,o)=>sum+o.amountMinor,0);
 const spend=events.reduce((sum,a)=>sum+a.costMinor,0);
 const sent=events.filter(a=>["delivered","published","completed"].includes(a.status));
 const metric=campaign?.plan?.metric;
 const actual=metric?new Map([["Orders",count("purchase")],["Confirmed bookings",count("booking")],["Delivered messages",sent.filter(a=>a.status==="delivered").length],["Qualified leads",count("lead")]]).get(metric):undefined;
 const rows=visible.map(item=>{
 const attributed=confirmed.filter(o=>o.deliverableId===item.id);
 return {title:item.title,id:item.id,channel:item.channelLabel,delivered:sent.filter(a=>a.deliverableId===item.id).length,clicks:attributed.filter(o=>o.kind==="click").length,conversions:attributed.filter(o=>["purchase","lead","booking"].includes(o.kind)).length,revenueMinor:attributed.reduce((sum,o)=>sum+o.amountMinor,0)}
 }).filter(r=>events.some(e=>e.deliverableId===r.id)||outcomes.some(o=>o.deliverableId===r.id)).sort((a,b)=>b.conversions-a.conversions||b.clicks-a.clicks);
 function download(){
 const url=URL.createObjectURL(new Blob([JSON.stringify({scope:id,channel,since,until,rows,outcomes,spendMinor:spend},null,2)],{type:"application/json"}));
 const a=document.createElement("a");a.href=url;a.download="marketing-results.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 return <div className="lab-section-stack">
 <div className="lab-glass-card space-y-3">
 <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Performance</h2><div className="flex gap-2">{campaign&&<Button size="sm" variant="outline" asChild><Link to={base+"/campaigns?duplicate="+campaign.id}>Duplicate</Link></Button>}<Button size="sm" variant="outline" onClick={download}>Export JSON</Button></div></div>
 <div className="marketing-fields">
 {!campaignId&&<label>Campaign<select value={scope} onChange={e=>{setScope(e.target.value);setSelected("")}}><option value="">All campaigns and content</option><option value="standalone">Standalone</option>{s.campaigns.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
 <label>Channel<select value={channel} onChange={e=>{setChannel(e.target.value);setSelected("")}}><option value="">All channels</option>{Object.entries(CHANNEL_META).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}</select></label>
 <label>Content<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">All content</option>{items.map(i=><option key={i.id} value={i.id}>{i.title}</option>)}</select></label>
 <label>From<input type="date" max={until} value={since} onChange={e=>setSince(e.target.value)}/></label><label>Until<input type="date" min={since} value={until} onChange={e=>setUntil(e.target.value)}/></label>
 </div>
 {campaign?.plan&&<p>{metric||"Target"} · {actual??"Unavailable"} / {campaign.plan.target??"No target"}</p>}
 </div>
 <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
 <LabStatCard label="Delivered / published" value={events.length?String(sent.length):"—"} hint={events.filter(a=>a.status==="failed").length+" failed"}/>
 <LabStatCard label="Clicks" value={String(count("click"))} hint={count("reply")+" replies"}/>
 <LabStatCard label="Revenue" value={count("purchase")+count("booking")?money(value):"—"} hint={count("purchase")+" orders · "+count("booking")+" bookings"}/>
 <LabStatCard label="Delivery cost" value={events.length?money(spend):"—"} hint={spend&&value?"Return "+(value/spend).toFixed(2)+"×":"Return unavailable"}/>
 </div>
 <div className="lab-glass-card space-y-3">
 <h2 className="font-semibold">Content performance</h2>
 {!rows.length&&<p className="text-muted-foreground">No activity in this period</p>}
 {rows.map(r=><button key={r.id} className="flex w-full flex-wrap justify-between gap-2 border-t py-3 text-left text-sm" onClick={()=>setSelected(r.id)}><span>{r.title}<small className="block text-muted-foreground">{r.channel}</small></span><span>{r.delivered} delivered · {r.clicks} clicks · {r.conversions} conversions</span></button>)}
 {rows.length>0&&<p className="text-sm">{rows[0].conversions>0?"Most confirmed conversions · "+rows[0].title:events.some(e=>e.status==="failed")?"Review failed deliveries before the next batch.":"No confirmed conversions yet."}</p>}
 <p className="text-xs text-muted-foreground">{count("lead")} qualified leads · Cost per lead {count("lead")&&spend?money(Math.round(spend/count("lead"))):"—"} · Cost per booking {count("booking")&&spend?money(Math.round(spend/count("booking"))):"—"}</p>
 </div>
 <div className="lab-glass-card space-y-3"><h2 className="font-semibold">Outcome history</h2>
 <p className="text-xs text-muted-foreground">Seven days from delivery or publication. Only matching clicks, replies and referenced outcomes count toward totals.</p>
 {!outcomes.length&&<p>No outcomes yet</p>}
 {outcomes.map(o=><div key={o.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm"><div><strong>{o.kind} · {s.delivery.contacts.find(c=>c.id===o.contactId)?.name??"Removed contact"}</strong><p>{o.reference} {o.note} · {o.match}</p><small>{new Date(o.at).toLocaleString()} · {visible.find(i=>i.id===o.deliverableId)?.title}</small></div>
 {base==="/growth"&&o.kind!=="click"&&<Link className="underline" to={o.kind==="lead"?"/growth/contacts?contact="+o.contactId:"/growth/"+({booking:"bookings",reply:"inbox",purchase:"catalog"}[o.kind])+"?outcome="+o.id}>View record</Link>}</div>)}
 </div></div>
}
