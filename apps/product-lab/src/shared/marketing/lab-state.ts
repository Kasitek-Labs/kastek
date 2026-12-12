import {growthContacts,type GrowthContact,growthTemplates,type GrowthTemplate} from "../../products/growth/data/growth-data";
import {seedDelivery, type DeliveryState} from "./delivery-engine";
import {emptyLibrary, type Library} from "./editorial";
import {initialCampaigns, initialDeliverables, initialGates, initialSchedules, initialSharedMedia} from "./marketing-fixtures";
import type {MarketingCampaign, MarketingDeliverable, ChannelFormat, OperationalGate, RecurringScheduleItem,SharedMediaAsset} from "./marketing-types";

export type Actor = "owner"|"editor"|"reviewer"|"client";
export type Outcome = {id:string; kind:"booking"|"purchase"|"lead"|"reply"|"click";contactId:string;deliverableId:string;at:number;amountMinor:number; reference?:string; note?:string};
export type Proposal = {
 id:string; requestedBy:Actor; instruction:string; campaignId?:string; itemId?:string;
 title:string; body:string; contactIds:string[]; at:number; fingerprint:string;
 status:"proposed"|"applied"|"rejected"; scheduledDate:string;
};
export type LabState = {
 contacts:GrowthContact[]; templates:GrowthTemplate[]; schema:1; revision:number; now:number; offset:number; actor:Actor;
 campaigns:MarketingCampaign[]; deliverables:MarketingDeliverable[]; gates:OperationalGate[];
 schedules:RecurringScheduleItem[]; media:SharedMediaAsset[]; library:Library;
 delivery:DeliveryState; offline:ChannelFormat[]; outcomes:Outcome[]; capacity:number;
 activity:{at:number;actor:string;label:string}[]; proposals:Proposal[];
};

export function dayAt(ms:number,zone="Africa/Johannesburg"){
 return new Intl.DateTimeFormat("sv-SE",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).format(ms)
}

export function seedLab(now=Date.now()):LabState{
 const data:LabState=structuredClone({
 contacts:growthContacts,templates:growthTemplates,schema:1,revision:0,now,offset:0,actor:"owner",campaigns:initialCampaigns,deliverables:initialDeliverables,
 gates:initialGates,schedules:initialSchedules,media:initialSharedMedia,library:emptyLibrary,delivery:seedDelivery(),
 offline:["email"],outcomes:[],capacity:4,activity:[],proposals:[],
 });
 for(const c of data.contacts){
 data.delivery.contacts.push({id:c.id,name:c.name,email:c.email,phone:c.phone,consent:c.optIn&&!c.excluded,tags:[c.list,...c.tags],city:c.location,stage:c.tags.includes("lead")?"Lead":"Customer",booked:false,purchased:false})
 }
 const base = Date.parse("2026-11-24T00:00:00Z");
 for(const item of data.deliverables){
  const date=Date.parse(item.scheduledDate);
  if(!Number.isFinite(date))continue;
  item.scheduledDate=dayAt(now+date-base);
  item.scheduledDayLabel=new Date(item.scheduledDate).toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short",timeZone:"UTC"});
 }
 return data
}

export function parseLab(raw:string):LabState {
 const state=JSON.parse(raw);
 if(state?.schema!==1 || !Number.isSafeInteger(state.revision) || !Number.isFinite(state.offset) ||
 !["owner","editor","reviewer","client"].includes(state.actor) ||
 !state.delivery?.audiences || !state.delivery.config || !Array.isArray(state.delivery.attempts) || !Array.isArray(state.contacts) || !state.library || !Array.isArray(state.delivery?.contacts) ||
 !["templates","campaigns","deliverables","schedules","gates","media","outcomes","proposals","activity","offline"].every(k=>Array.isArray(state[k])) ||
 !state.campaigns.every((c:MarketingCampaign)=>c?.id && c.brief && Array.isArray(c.phases)) ||
 !state.deliverables.every((d:MarketingDeliverable)=>d?.id && d.format && Array.isArray(d.comments)))
 throw Error("Unsupported or damaged marketing data");
 return state
}
