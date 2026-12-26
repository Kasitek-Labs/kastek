import * as React from "react";
import {Link,useLocation,useSearchParams} from "react-router";
import {toast} from "sonner";
import {Button} from "@kasitek-labs/ui/button";
import {Checkbox} from "@kasitek-labs/ui/checkbox";
import {Input} from "@kasitek-labs/ui/input";
import {useConfirmationDialog} from "@kasitek-labs/ui/confirmation-provider";
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from "@kasitek-labs/ui/select";
import {Sheet,SheetContent,SheetTitle,SheetDescription,SheetHeader} from "@kasitek-labs/ui/sheet";
import {Bot,FlaskConical} from "../icons";
import {useMarketingStore} from "./marketing-store";
import {CHANNEL_META} from "./marketing-fixtures";
import type {Actor,Outcome} from "./lab-state";
import type {ChannelFormat} from "./marketing-types";
import {processDue} from "./delivery-engine";
import {recordOutcome} from "./outcomes";
import {promoCodeCheck} from "./commerce";
import {MARKETING_PRESETS,seedMarketingPreset,type MarketingPresetId} from "./fixture-presets";
import {MarketingAssistant} from "./marketing-assistant";
import {AgentsLabControls} from "../agents/lab-controls";
import "./marketing-tools.css";

const EMPTY_VALUE="__empty__";

function OutcomeForm(){
 const {state,simulate}=useMarketingStore();
 const [kind,change]=React.useState<Outcome["kind"]>("booking");
 const [item,choose]=React.useState(state.delivery.attempts.at(-1)?.deliverableId??state.deliverables[0]?.id??"");
 const [contact,select]=React.useState(state.delivery.attempts.at(-1)?.contactId??state.delivery.contacts[0]?.id??"");
 const [reference,setReference]=React.useState("");
 const [note,setNote]=React.useState("");
 const [productId,setProductId]=React.useState(state.products[0]?.id??"");
 const [promoCode,setPromoCode]=React.useState("");
 const [amount,setAmount]=React.useState("0");
 const referenced=kind==="booking"||kind==="purchase";
 const itemContacts=new Set(state.delivery.attempts.filter(a=>a.deliverableId===item&&a.status==="delivered").map(a=>a.contactId));
 const promoCheck=promoCodeCheck(state,productId,promoCode,1);
 React.useEffect(()=>{
  setAmount(kind==="purchase"?(promoCheck.totalMinor/100).toFixed(2):"0");
 },[productId,promoCode,kind]);
 return <form className="marketing-fields" onSubmit={e=>{
 e.preventDefault();
 const input={kind,deliverableId:item,contactId:contact,amountMinor:Math.round(Number(amount||0)*100),reference,note,productId:kind==="purchase"?productId:undefined,promoCode:kind==="purchase"?promoCode.trim()||undefined:undefined};
 if(simulate("Recorded "+kind,d=>{recordOutcome(d,input);processDue(d)})){
  toast.success("Outcome recorded");
  setReference("");setNote("");setPromoCode("");
 }
 }}>
 <label>Outcome<Select value={kind} onValueChange={value=>change(value as Outcome["kind"])}><SelectTrigger className="w-full" aria-label="Outcome"><SelectValue /></SelectTrigger><SelectContent>{["booking","purchase","lead","reply","click"].map(k=><SelectItem key={k} value={k}>{k}</SelectItem>)}</SelectContent></Select></label>
 <label>Content<Select value={item} onValueChange={choose}><SelectTrigger className="w-full" aria-label="Content"><SelectValue /></SelectTrigger><SelectContent>{state.deliverables.map(i=><SelectItem key={i.id} value={i.id}>{i.title}</SelectItem>)}</SelectContent></Select></label>
 <label>Contact<Select value={contact} onValueChange={select}><SelectTrigger className="w-full" aria-label="Contact"><SelectValue /></SelectTrigger><SelectContent>{state.delivery.contacts.map(c=><SelectItem key={c.id} value={c.id}>{c.name}{itemContacts.has(c.id)?" · delivered":""}{c.booked?" · booked":""}{c.purchased?" · purchased":""}</SelectItem>)}</SelectContent></Select></label>
 {kind==="purchase"&&<><label>Product<Select value={productId} onValueChange={setProductId}><SelectTrigger className="w-full" aria-label="Product"><SelectValue /></SelectTrigger><SelectContent>{state.products.filter(p=>p.active).map(p=><SelectItem key={p.id} value={p.id}>{p.name} · R{(p.priceMinor/100).toFixed(2)}{p.stock>900?"":" · "+p.stock+" left"}</SelectItem>)}</SelectContent></Select></label>
 <label>Promo code<Input value={promoCode} onChange={e=>setPromoCode(e.target.value)} placeholder="WELCOME10"/></label>
 {promoCode.trim()&&!promoCheck.valid&&<p role="alert" className="text-destructive">{promoCheck.reason}</p>}
 {promoCode.trim()&&promoCheck.valid&&<p className="text-xs text-muted-foreground">Subtotal R{(promoCheck.subtotalMinor/100).toFixed(2)} · Discount -R{(promoCheck.discountMinor/100).toFixed(2)}</p>}</>}
 {kind!=="click"&&<label>Reference<Input value={reference} onChange={e=>setReference(e.target.value)} maxLength={80} required={referenced}/></label>}
 {referenced&&<label>Amount (ZAR)<Input value={amount} onChange={e=>setAmount(e.target.value)} type="number" min="0" step="0.01" required={kind==="purchase"}/></label>}
 <label>{kind==="reply"?"Message":"Note"}<Input value={note} onChange={e=>setNote(e.target.value)} required={kind==="reply"} maxLength={400}/></label>
 <Button size="sm" type="submit" disabled={kind==="purchase"&&Boolean(promoCode.trim())&&!promoCheck.valid}>Record outcome</Button></form>
}
function Simulation(){
 const {actor,simulate,mutate,state,simulateExternalRename,reconnectAccount,now,delivery,capacity,offline,activity,replace,scopeKey,insightsDisconnected,setInsightsDisconnected}=useMarketingStore();
 const [preset,setPreset]=React.useState<MarketingPresetId>("baseline");
 const {confirm}=useConfirmationDialog();
 const [format,setFormat]=React.useState<ChannelFormat>("whatsapp");
 const mode=offline.includes(format)?"offline":delivery.failures[format]??"connected";
 return <div className="space-y-5 divide-y [&>section]:pt-4">
 <div className="marketing-fields">
 <label>Act as<Select value={actor} onValueChange={value=>simulate("Switched to "+value,d=>{d.actor=value as Actor;d.actorOverride=true})}><SelectTrigger className="w-full" aria-label="Act as"><SelectValue /></SelectTrigger><SelectContent>{["owner","editor","reviewer","client"].map(r=><SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent></Select></label>
 <label>Open slots<Input type="number" value={capacity} min="0" max="999" onChange={e=>{const n=e.target.valueAsNumber;if(Number.isInteger(n)&&n>=0&&n<=999)simulate("Capacity changed",d=>{d.capacity=n})}}/></label></div>
 <section><h3>Demo clock</h3><p className="mb-3 text-sm">{new Date(now).toLocaleString("en-ZA",{timeZone:"Africa/Johannesburg"})} SAST</p>
 <div className="flex flex-wrap gap-2">{[1,60,1440,10080].map((mins,i)=><Button key={mins} variant="outline" size="sm" onClick={()=>simulate("Advanced clock "+mins+" minutes",d=>{d.offset+=mins*60000;d.now+=mins*60000;processDue(d)})}>{["+1 min","+1 hour","+1 day","+1 week"][i]}</Button>)}</div></section>
 <section><h3>Delivery conditions</h3><div className="marketing-fields">
 <label>Channel<Select value={format} onValueChange={value=>setFormat(value as ChannelFormat)}><SelectTrigger className="w-full" aria-label="Channel"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(CHANNEL_META).map(([k,v])=><SelectItem key={k} value={k}>{v.label}</SelectItem>)}</SelectContent></Select></label>
 <label>Connection<Select value={mode} onValueChange={value=>simulate(format+" · "+value,d=>{
 d.offline=d.offline.filter(x=>x!==format);delete d.delivery.failures[format];
 if(value==="offline")d.offline.push(format);else if(value==="fail"||value==="unknown")d.delivery.failures[format]=value;
 })}><SelectTrigger className="w-full" aria-label="Connection"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="connected">Connected</SelectItem><SelectItem value="offline">Disconnected</SelectItem><SelectItem value="fail">Delivery failure</SelectItem><SelectItem value="unknown">Missing receipt</SelectItem></SelectContent></Select></label></div>
 {(["soldOut","brokenCode"] as const).map(k=><label className="mt-3 flex items-center gap-2 text-sm" key={k}><Checkbox aria-label={k==="soldOut"?"Sold out":"Broken promo code"} checked={delivery[k]} onCheckedChange={checked=>simulate("Changed "+k,d=>{d.delivery[k]=checked===true})}/>{k==="soldOut"?"Sold out":"Broken promo code"}</label>)}
 <label className="mt-3 flex items-center gap-2 text-sm"><Checkbox aria-label="Simulate platform insights disconnected" checked={insightsDisconnected} onCheckedChange={checked=>setInsightsDisconnected(checked===true)}/>Simulate platform insights disconnected</label>
 <div className="mt-3 space-y-2 border-t pt-3">
 <div className="text-xs font-medium text-muted-foreground">Per-platform publishing failure</div>
 <div className="grid grid-cols-2 gap-2">
 {(["instagram","facebook","linkedin","tiktok"] as const).map(provider=>{
  const val=delivery.destinationFailures?.[provider]??"";
  return <label key={provider} className="grid gap-1 text-xs capitalize">{provider}
   <Select value={val||EMPTY_VALUE} onValueChange={value=>{
    const next=value===EMPTY_VALUE?"":value as ""|"fail"|"unknown";
    simulate(`Platform ${provider} · ${next||"normal"}`,d=>{
     d.delivery.destinationFailures??={};
     if(!next)delete d.delivery.destinationFailures[provider];
     else d.delivery.destinationFailures[provider]=next;
    });
   }}><SelectTrigger className="w-full" aria-label={provider}><SelectValue /></SelectTrigger><SelectContent><SelectItem value={EMPTY_VALUE}>Normal</SelectItem><SelectItem value="fail">Failure</SelectItem><SelectItem value="unknown">Unknown</SelectItem></SelectContent></Select>
  </label>
 })}
 </div>
 </div></section>
 <section><h3>Social accounts</h3>
 {state.socialAccounts.length===0?<p className="text-sm text-muted-foreground">No social accounts in this workspace.</p>:<div className="space-y-2">
 {state.socialAccounts.map(account=><div key={account.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm">
  <div className="min-w-0">
   <div className="font-medium">{account.providerLabel} · {account.handle}</div>
   <div className="text-xs text-muted-foreground">{account.status}{account.statusReason?` · ${account.statusReason}`:""}</div>
  </div>
  <div className="flex flex-wrap gap-2">
   {account.status!=="connected"&&<Button size="sm" variant="outline" onClick={()=>{const r=reconnectAccount(account.id);if(r.ok)toast.success("Account reconnected.");else toast.error(r.error)}}>Reconnect {account.handle}</Button>}
   <Button size="sm" variant="outline" onClick={()=>{const r=simulateExternalRename(account.id);if(r.ok)toast.success("External account changed.");else toast.error(r.error)}}>Rename {account.handle} externally</Button>
  </div>
 </div>)}
 </div>}
 </section>
 <section><h3>Customer activity</h3><OutcomeForm/></section>
 <section><h3>Workspace preset</h3><div className="marketing-fields">
 <label>Preset<Select value={preset} onValueChange={value=>setPreset(value as MarketingPresetId)}><SelectTrigger className="w-full" aria-label="Preset"><SelectValue /></SelectTrigger><SelectContent>{MARKETING_PRESETS.map(item=><SelectItem key={item.id} value={item.id}>{item.label}</SelectItem>)}</SelectContent></Select></label>
 <p className="text-xs text-muted-foreground">{MARKETING_PRESETS.find(item=>item.id===preset)?.description}</p>
 <Button size="sm" variant="outline" onClick={()=>{const label=MARKETING_PRESETS.find(item=>item.id===preset)?.label??preset;if(mutate("Loaded preset · "+label,d=>{const next=seedMarketingPreset(preset,d.now,scopeKey.split("kasitek-lab:marketing:")[1]??"growth:labs");const contentFixture=preset.startsWith("content-");Object.assign(d,next,{now:contentFixture?next.now:d.now,offset:contentFixture?next.offset:d.offset,actor:d.actor,actorOverride:d.actorOverride});}))toast.success("Preset loaded.")}}>Load preset</Button>
 </div></section>
 <section><h3>Agent activity log</h3>{activity.length===0&&<p>No activity yet</p>}{activity.slice(0,50).map((a,i)=><p key={i} className="mb-3 break-words text-sm">{a.label}<small className="block text-muted-foreground">{a.actor} · {new Date(a.at).toLocaleString()}</small></p>)}</section>
 <AgentsLabControls/>
 <section><Button variant="outline" size="sm" onClick={async()=>{if(await confirm({title:"Reset marketing data?",description:"All marketing changes in "+scopeKey.split(":").slice(-2).join(" / ")+" will be lost.",variant:"destructive",confirmLabel:"Reset"}))replace(true)}}>Reset marketing data</Button></section></div>
}

export function MarketingTools(){
 const {pathname}=useLocation();
 const [params]=useSearchParams();
 const {state,problem,replace}=useMarketingStore();
 const [panel,setPanel]=React.useState<"Simulation"|"Assistant"|null>(null);
 const campaignId=pathname.match(/\/campaigns\/([^/]+)/)?.[1];
 const simulationSurface=/^\/(growth|agency\/clients\/[^/]+)\/(campaigns|content|templates|analytics|connections|settings|overview|agents|work|tasks|inbox|contacts|bookings|sales|calendar|developers)(\/|$)/.test(pathname)||/^\/agency\/(agents|overview|clients|calendar|members|settings)(\/|$)/.test(pathname);
 if(!simulationSurface){
 const record=state.outcomes.find(o=>o.id===params.get("outcome"));
 if(!record)return null;
 const item=state.deliverables.find(i=>i.id===record.deliverableId);
 const contact=state.delivery.contacts.find(c=>c.id===record.contactId);
 const campaign=state.campaigns.find(c=>c.id===item?.campaignId);
 return <section className="lab-glass-card mb-3"><strong>Marketing · {record.kind} · {contact?.name}</strong><p>{record.reference} {record.note} {campaign?.plan?.product} {record.amountMinor>0&&"R"+(record.amountMinor/100).toFixed(2)}</p><Link to="/growth/analytics" className="underline">{item?.title} · View results</Link></section>
 }
 return <>
 <div className="mb-2 flex flex-wrap items-center justify-end gap-2">
 {problem&&<div role="alert" className="lab-glass-card flex flex-1 flex-wrap items-center gap-2 text-sm">{problem}<Button size="sm" variant="outline" onClick={()=>replace(false)}>Reload saved data</Button></div>}
 <Button variant="secondary" size="sm" onClick={()=>setPanel("Simulation")}><FlaskConical/>Simulation · {state.actor}</Button>
 {["owner","editor"].includes(state.actor)&&<Button size="sm" variant="secondary" onClick={()=>setPanel("Assistant")}><Bot/>Assistant</Button>}
 </div>
 <Sheet open={!!panel} onOpenChange={v=>{if(!v)setPanel(null)}}><SheetContent className="marketing-sheet w-full overflow-y-auto p-5 sm:max-w-[480px]">
 <SheetHeader className="p-0"><SheetTitle>{panel}</SheetTitle><SheetDescription>Local demo · No live sends or spend</SheetDescription></SheetHeader>
 {panel==="Simulation"?<Simulation/>:panel==="Assistant"?<MarketingAssistant campaignId={campaignId} close={()=>setPanel(null)}/>:null}
 </SheetContent></Sheet></>
}
