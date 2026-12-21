import {growthContacts,type GrowthContact,growthTemplates,type GrowthTemplate} from "../../products/growth/data/growth-data";
import {resolveTimeZone} from "../lib/timezone";
import {seedDelivery, type DeliveryState} from "./delivery-engine";
import {emptyLibrary, reviewKey, reviewStagesForPolicy, type Library} from "./editorial";
import {seedAutomationRules, type AutomationRule, type FollowUpTask, type InboxAssignment, type RuleRun} from "./automation";
import {evaluateNode, seedSegments, type MarketingSegment} from "./segments";
import {orderFromOutcome, promoCodeByValue, promoCodeCheck, productById, seedCommerceProducts, seedPromoCodes, type CommerceOrder, type CommerceProduct, type PromoCode} from "./commerce";
import {initialCampaigns, initialDeliverables, initialGates, initialSchedules, initialSharedMedia} from "./marketing-fixtures";
import {seedSocialAccounts, workspaceReviewer} from "./social-accounts";
import {syncAllSocialDestinations, syncSocialDestinations} from "./social-studio";
import type {
  AgencyCommitment,
  ChannelFormat,
  ClientReportSignOff,
  ConnectionHealth,
  ContentItemMeta,
  ContentMediaMeta,
  EditorialSeries,
  MarketingCampaign,
  MarketingDeliverable,
  OperationalGate,
  PublicationDestination,
  RecurringScheduleItem,
  SharedMediaAsset,
  SocialAccount,
  WorkspaceConnection,
} from "./marketing-types";

export type Actor = "owner"|"editor"|"reviewer"|"client";
export type Outcome = {id:string; kind:"booking"|"purchase"|"lead"|"reply"|"click";contactId:string;deliverableId:string;at:number;amountMinor:number; reference?:string; note?:string; productId?:string; promoCode?:string; refundedAt?:number; reminderReopenedAt?:number};
export type Proposal = {
 id:string; requestedBy:Actor; instruction:string; campaignId?:string; itemId?:string;
 title:string; body:string; contactIds:string[]; at:number; fingerprint:string;
 status:"proposed"|"applied"|"rejected"; scheduledDate:string;
};
export type LabState = {
 contacts:GrowthContact[]; templates:GrowthTemplate[]; schema:1; revision:number; now:number; offset:number; actor:Actor;
 campaigns:MarketingCampaign[]; deliverables:MarketingDeliverable[]; gates:OperationalGate[]; whatsappCampaigns?:Array<Record<string,unknown>>;
 schedules:RecurringScheduleItem[]; media:SharedMediaAsset[]; library:Library;
 series:EditorialSeries[]; commitments:AgencyCommitment[];
 connections:WorkspaceConnection[];
 socialAccounts:SocialAccount[];
 mediaMeta:Record<string,ContentMediaMeta>;
 itemMeta:Record<string,ContentItemMeta>;
 workspaceMeta:{reviewerName:string;reviewerEmail:string;fixtureId?:string;timezone?:string};
 actorOverride?:boolean;
 insightsDisconnected:boolean;
 insightsRefreshedAt:number;
 clientReports:ClientReportSignOff[];
 delivery:DeliveryState; offline:ChannelFormat[]; outcomes:Outcome[]; capacity:number;
 segments:MarketingSegment[]; rules:AutomationRule[]; ruleRuns:RuleRun[]; followUps:FollowUpTask[]; inboxAssignments:InboxAssignment[];
 assignedTeam?:string[];
 products:CommerceProduct[]; promoCodes:PromoCode[]; orders:CommerceOrder[];
 activity:{at:number;actor:string;label:string}[]; proposals:Proposal[];
};

export function dayAt(ms:number,zone="Africa/Johannesburg"){
 return new Intl.DateTimeFormat("sv-SE",{timeZone:resolveTimeZone(zone,"Africa/Johannesburg"),year:"numeric",month:"2-digit",day:"2-digit"}).format(ms)
}

function scopeAccount(scopeKey:string){
 if(scopeKey==="growth:labs")return "Fieldwork Coffee";
 if(scopeKey.includes("harbor"))return "Harbor & Co";
 if(scopeKey.includes("northwind"))return "Northwind Studio";
 if(scopeKey.includes("e2e"))return "E2E Studio";
 const suffix=scopeKey.replace(/^[^:]+:/,"").replace(/^agency:/,"");
 if(suffix&&suffix!=="labs"&&suffix!=="portfolio")return suffix.split(/[-_:]+/).filter(Boolean).map((part)=>part.charAt(0).toUpperCase()+part.slice(1)).join(" ");
 return "Fieldwork Coffee";
}

function hasSeededMarketingFixture(scopeKey:string){
 return scopeKey==="growth:labs" || scopeKey.endsWith(":labs") || scopeKey.includes("harbor") || scopeKey.includes("northwind") || scopeKey.includes("e2e");
}

export function seedConnections(scopeKey="growth:labs"):WorkspaceConnection[]{
 const isHarbor=scopeKey.includes("harbor");
 const isNorthwind=scopeKey.includes("northwind");
 const isAgency=scopeKey.includes("agency:");
 if(isHarbor){
  return [
   {id:"conn_instagram",provider:"instagram",name:"Instagram",kind:"Social",format:"social",status:"connected",selectedAccount:"@harborandco",availableAccounts:["@harborandco","@harbor.atelier"],lastChecked:"2m ago"},
   {id:"conn_facebook",provider:"facebook",name:"Facebook",kind:"Social",format:"social",status:"connected",selectedAccount:"Harbor & Co Page",availableAccounts:["Harbor & Co Page","Harbor Boutique"],lastChecked:"2m ago"},
   {id:"conn_linkedin",provider:"linkedin",name:"LinkedIn",kind:"Social",format:"social",status:"expired",selectedAccount:"Harbor & Co Studio",availableAccounts:["Harbor & Co Studio","Harbor Careers"],lastChecked:"18m ago",reason:"Access expired · Reconnect to publish"},
   {id:"conn_tiktok",provider:"tiktok",name:"TikTok",kind:"Social",format:"social",status:"disconnected",selectedAccount:"@harborandco",availableAccounts:["@harborandco"],lastChecked:"—"},
   {id:"conn_whatsapp",provider:"whatsapp",name:"WhatsApp",kind:"Messaging",format:"whatsapp",status:"connected",selectedAccount:"Harbor & Co · +27 21 555 0192",availableAccounts:["Harbor & Co · +27 21 555 0192"],lastChecked:"1m ago"},
   {id:"conn_email",provider:"email",name:"Email",kind:"Messaging",format:"email",status:"connected",selectedAccount:"studio@harborandco.co.za",availableAccounts:["studio@harborandco.co.za","news@harborandco.co.za"],lastChecked:"4m ago"},
  ];
 }
 if(isNorthwind){
  return [
   {id:"conn_instagram",provider:"instagram",name:"Instagram",kind:"Social",format:"social",status:"connected",selectedAccount:"@northwind.studio",availableAccounts:["@northwind.studio","@northwind.lab"],lastChecked:"1m ago"},
   {id:"conn_facebook",provider:"facebook",name:"Facebook",kind:"Social",format:"social",status:"connected",selectedAccount:"Northwind Studio Page",availableAccounts:["Northwind Studio Page"],lastChecked:"1m ago"},
   {id:"conn_linkedin",provider:"linkedin",name:"LinkedIn",kind:"Social",format:"social",status:"connected",selectedAccount:"Northwind Studio",availableAccounts:["Northwind Studio"],lastChecked:"3m ago"},
   {id:"conn_tiktok",provider:"tiktok",name:"TikTok",kind:"Social",format:"social",status:"connected",selectedAccount:"@northwindstudio",availableAccounts:["@northwindstudio"],lastChecked:"5m ago"},
   {id:"conn_whatsapp",provider:"whatsapp",name:"WhatsApp",kind:"Messaging",format:"whatsapp",status:"connected",selectedAccount:"Northwind · +27 11 555 0188",availableAccounts:["Northwind · +27 11 555 0188"],lastChecked:"1m ago"},
   {id:"conn_email",provider:"email",name:"Email",kind:"Messaging",format:"email",status:"connected",selectedAccount:"team@northwind.studio",availableAccounts:["team@northwind.studio"],lastChecked:"2m ago"},
  ];
 }
 if(isAgency){
  const label=scopeAccount(scopeKey);
  const slug=label.toLowerCase().replace(/[^a-z0-9]+/g,"");
  return [
   {id:"conn_instagram",provider:"instagram",name:"Instagram",kind:"Social",format:"social",status:"connected",selectedAccount:"@"+slug,availableAccounts:["@"+slug,"@"+slug+".studio"],lastChecked:"2m ago"},
   {id:"conn_facebook",provider:"facebook",name:"Facebook",kind:"Social",format:"social",status:"connected",selectedAccount:label+" Page",availableAccounts:[label+" Page"],lastChecked:"2m ago"},
   {id:"conn_linkedin",provider:"linkedin",name:"LinkedIn",kind:"Social",format:"social",status:"connected",selectedAccount:label,availableAccounts:[label],lastChecked:"5m ago"},
   {id:"conn_tiktok",provider:"tiktok",name:"TikTok",kind:"Social",format:"social",status:"disconnected",selectedAccount:"@"+slug,availableAccounts:["@"+slug],lastChecked:"—"},
   {id:"conn_whatsapp",provider:"whatsapp",name:"WhatsApp",kind:"Messaging",format:"whatsapp",status:"connected",selectedAccount:label+" · +27 21 555 0100",availableAccounts:[label+" · +27 21 555 0100"],lastChecked:"2m ago"},
   {id:"conn_email",provider:"email",name:"Email",kind:"Messaging",format:"email",status:"connected",selectedAccount:"hello@"+slug+".co.za",availableAccounts:["hello@"+slug+".co.za"],lastChecked:"3m ago"},
  ];
 }
 return [
  {id:"conn_instagram",provider:"instagram",name:"Instagram",kind:"Social",format:"social",status:"connected",selectedAccount:"@fieldwork.coffee",availableAccounts:["@fieldwork.coffee","@fieldwork.roastery"],lastChecked:"2m ago"},
  {id:"conn_facebook",provider:"facebook",name:"Facebook",kind:"Social",format:"social",status:"connected",selectedAccount:"Fieldwork Coffee Page",availableAccounts:["Fieldwork Coffee Page","Fieldwork Roastery Events"],lastChecked:"4m ago"},
  {id:"conn_linkedin",provider:"linkedin",name:"LinkedIn",kind:"Social",format:"social",status:"expired",selectedAccount:"Fieldwork Coffee Co.",availableAccounts:["Fieldwork Coffee Co.","Fieldwork Wholesale"],lastChecked:"12m ago",reason:"Access expired · Reconnect to publish"},
  {id:"conn_tiktok",provider:"tiktok",name:"TikTok",kind:"Social",format:"social",status:"disconnected",selectedAccount:"@fieldworkcoffee",availableAccounts:["@fieldworkcoffee"],lastChecked:"—"},
  {id:"conn_whatsapp",provider:"whatsapp",name:"WhatsApp",kind:"Messaging",format:"whatsapp",status:"connected",selectedAccount:"Fieldwork Coffee · +27 21 555 0140",availableAccounts:["Fieldwork Coffee · +27 21 555 0140","Fieldwork Events · +27 21 555 0141"],lastChecked:"just now"},
  {id:"conn_email",provider:"email",name:"Email",kind:"Messaging",format:"email",status:"connected",selectedAccount:"hello@fieldwork.coffee",availableAccounts:["hello@fieldwork.coffee","orders@fieldwork.coffee"],lastChecked:"2m ago"},
 ];
}

export function connectionToDestinationHealth(status:ConnectionHealth):PublicationDestination["health"]{
 if(status==="connected")return "connected";
 if(status==="expired")return "attention";
 return "disconnected";
}

export function syncConnectionsToState(state:LabState){
 const byProvider=new Map(state.connections.map((c)=>[c.provider,c]));
 for(const conn of state.connections){
  for(const account of state.socialAccounts??[]){
   if(account.connectionId!==conn.id)continue;
   if(conn.status==="connected"){
    if(account.status!=="connected"&&account.statusReason!=="Access expired · Reconnect to publish"){
     account.status="connected";account.statusReason=undefined;
    }
   }else{
    account.status=conn.status;
    account.statusReason=conn.reason??(conn.status==="expired"?"Access expired · Reconnect to publish":"Account disconnected");
   }
  }
 }
 for(const item of state.deliverables){
  if(item.format==="social"&&Array.isArray(item.editorial?.targets)){
   syncSocialDestinations(state,item);
   continue;
  }
  if(!item.destinations)continue;
  for(const dest of item.destinations){
   const conn=byProvider.get(dest.provider);
   if(!conn)continue;
   dest.account=conn.selectedAccount;
   dest.health=connectionToDestinationHealth(conn.status);
  }
 }
 syncAllSocialDestinations(state);
 const offline=new Set<ChannelFormat>(state.offline.filter((f)=>f!=="whatsapp"&&f!=="email"&&f!=="social"));
 const wa=byProvider.get("whatsapp");
 if(wa&&wa.status!=="connected")offline.add("whatsapp");
 const em=byProvider.get("email");
 if(em&&em.status!=="connected")offline.add("email");
 const socialConns=state.connections.filter((c)=>c.format==="social");
 if(socialConns.length&&socialConns.every((c)=>c.status!=="connected"))offline.add("social");
 state.offline=[...offline];
}

export function seedLab(now=Date.now(), scopeKey="growth:labs"):LabState{
 const seeded=hasSeededMarketingFixture(scopeKey);
 const connections=seedConnections(scopeKey);
 const socialAccounts=seedSocialAccounts(scopeKey,connections);
 const workspaceInfo=workspaceReviewer(scopeKey);
 const offline:ChannelFormat[]=connections
  .filter((c)=>(c.format==="email"||c.format==="whatsapp")&&c.status!=="connected")
  .map((c)=>c.format);
 const delivery=seedDelivery();
 if(!seeded)delivery.contacts=[];
 const data:LabState=structuredClone({
 contacts:seeded?growthContacts:[],templates:growthTemplates,schema:1,revision:0,now,offset:0,actor:"owner",
 campaigns:seeded?initialCampaigns:[],deliverables:seeded?initialDeliverables:[],
 gates:seeded?initialGates:[],schedules:seeded?initialSchedules:[],media:seeded?initialSharedMedia:[],
 library:{...emptyLibrary,policy:scopeKey.includes("agency:")?"internal_client":"internal",brand:{},files:{},archived:[],notes:[]},
 delivery,
 series:seeded?seedSeries(now, scopeKey):[], commitments:seeded?seedCommitments(scopeKey,now):[],
 connections, socialAccounts, mediaMeta:{}, itemMeta:{}, workspaceMeta:{...workspaceInfo,timezone:"Africa/Johannesburg"},
 actorOverride:false, insightsDisconnected:false, insightsRefreshedAt:now, clientReports:[],
 offline,outcomes:[],capacity:4,segments:seeded?seedSegments():[],rules:seedAutomationRules(now),ruleRuns:[],followUps:[],inboxAssignments:[],
 products:seedCommerceProducts(),promoCodes:seedPromoCodes(now),orders:[],activity:[],proposals:[],
 });
 if(seeded){
  for(const c of data.contacts){
   data.delivery.contacts.push({id:c.id,name:c.name,email:c.email,phone:c.phone,consent:c.optIn&&!c.excluded,tags:[c.list,...c.tags],city:c.location,stage:c.tags.includes("lead")?"Lead":"Customer",booked:false,purchased:false})
  }
 }
 const base = Date.parse("2026-11-24T00:00:00Z");
 for(const item of data.deliverables){
  const date=Date.parse(item.scheduledDate);
  if(!Number.isFinite(date))continue;
  item.scheduledDate=dayAt(now+date-base);
  item.scheduledDayLabel=new Date(item.scheduledDate).toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short",timeZone:"UTC"});
 }
 const normalized=normalizeLab(data,scopeKey);
 for(const segment of normalized.segments){
  const ids=normalized.delivery.contacts.filter((contact)=>evaluateNode(normalized,contact,segment.definition).matched).map((contact)=>contact.id);
  if(segment.mode==="fixed")segment.fixedContactIds??=ids;
  segment.lastSnapshotIds??=ids;
 }
 return normalized;
}

function nextWeekday(now:number, weekday:number){
 const today=new Date(dayAt(now)+"T00:00:00Z").getUTCDay();
 let delta=(weekday-today+7)%7;
 if(delta===0)delta=7;
 return dayAt(now+delta*86400000);
}

function seedSeries(now:number, scopeKey="growth:labs"):EditorialSeries[]{
 const account=scopeAccount(scopeKey);
 return [
  {id:"series_menu",name:"Monday Menu",objective:"Publish the weekly menu",format:"social",channelLabel:"Instagram · Facebook",account,owner:"Maya",cadenceDays:7,nextDate:nextWeekday(now,1),scheduledTime:"09:00",timezone:"Africa/Johannesburg",campaignId:null,active:true,createdAt:new Date(now).toISOString()},
  {id:"series_pour",name:"The Thursday Pour",objective:"Send the weekly newsletter",format:"email",channelLabel:"Newsletter",account,owner:"Maya",cadenceDays:7,nextDate:nextWeekday(now,4),scheduledTime:"10:00",timezone:"Africa/Johannesburg",campaignId:null,active:true,createdAt:new Date(now).toISOString()},
  {id:"series_rotation",name:"Lead Gen Creative Rotation",objective:"Refresh fatigued lead generation creative",format:"ad",channelLabel:"Meta Ads",account:"Meta Ads",owner:"Nadia",cadenceDays:21,nextDate:dayAt(now+14*86400000),scheduledTime:"08:00",timezone:"Africa/Johannesburg",campaignId:"camp_alwayson_leads",active:true,createdAt:new Date(now).toISOString()},
 ];
}

function seedCommitments(scopeKey:string, now:number):AgencyCommitment[]{
 if(!scopeKey.includes("agency:"))return [];
 const match=scopeKey.match(/agency:([^:]+)/);
 const clientId=match?.[1]??"client";
 const promised=clientId==="harbor"?8:12;
 const period=dayAt(now).slice(0,7);
 const [year,month]=period.split("-").map(Number);
 const dueDate=new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);
 return [
  {id:"commit_posts_"+period,period,unit:"Accepted creative",promised,dueDate,acceptanceRule:"Client-approved exact version. One creative counts once, however many destinations publish it.",owner:"Elena",reviewer:"Client lead",campaignId:null,carryOver:0},
  {id:"commit_report_"+period,period,unit:"Monthly report",promised:1,dueDate,acceptanceRule:"Account lead sign-off and handover.",owner:"Elena",reviewer:"Client lead",campaignId:null,carryOver:0},
 ];
}

function destinationProvider(label:string){
 const value=label.toLowerCase();
 for(const key of ["instagram","facebook","linkedin","tiktok","threads","bluesky","youtube","pinterest","telegram","whatsapp","email","meta","google","blog","website","newsletter"]){
  if(value.includes(key))return key;
 }
 return value.replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"destination";
}

export function defaultDestinations(item:MarketingDeliverable, account:string, connections?:WorkspaceConnection[]):PublicationDestination[]{
 if(item.format==="whatsapp"||item.format==="email")return [];
 const labels=item.channelLabel.split("·").map((label)=>label.trim()).filter(Boolean);
 const byProvider=new Map((connections??[]).map((c)=>[c.provider,c]));
 return labels.map((label)=>{
  const provider=destinationProvider(label);
  const conn=byProvider.get(provider);
  return {
   id:item.id+":"+provider,
   provider,
   label,
   account:conn?.selectedAccount||account,
   accountId:provider+"-"+item.id.slice(0,8),
   health:conn?connectionToDestinationHealth(conn.status):"connected",
  };
 });
}

function seriesForTitle(title:string){
 if(/thursday pour/i.test(title))return "series_pour";
 if(/a little ritual|menu/i.test(title))return "series_menu";
 if(/meta|google search|creative/i.test(title))return "series_rotation";
 return "";
}

export function normalizeLab(state:LabState, scopeKey="growth:labs"):LabState{
 const account=scopeAccount(scopeKey);
 state.series??=[];
 state.commitments??=seedCommitments(scopeKey,state.now);
 state.connections??=seedConnections(scopeKey);
 state.socialAccounts??=seedSocialAccounts(scopeKey,state.connections);
 state.mediaMeta??={};
 state.itemMeta??={};
 state.workspaceMeta??={...workspaceReviewer(scopeKey),timezone:"Africa/Johannesburg"};
 state.actorOverride??=false;
 state.insightsDisconnected??=false;
 state.insightsRefreshedAt??=state.now;
 state.clientReports??=[];
 state.segments??=seedSegments();
 state.rules??=seedAutomationRules(state.now);
 state.ruleRuns??=[];
 state.followUps??=[];
 state.inboxAssignments??=[];
 state.products??=seedCommerceProducts();
 state.promoCodes??=seedPromoCodes(state.now);
 state.orders??=[];
 state.delivery.destinationFailures??={};
 for(const c of state.campaigns){
  c.duration??=c.mode==="ongoing"?"open":"fixed";
  c.brief.intendedAudience??=c.brief.segments?.map((segment)=>segment.name).join(" · ")??"";
  c.brief.measurement??=c.brief.targetRevenue||"";
  if(c.status==="ongoing"&&!c.nextReviewAt)c.nextReviewAt=state.now+3*86400000;
 }
 for(const item of state.deliverables){
  if(item.format==="social"){
   if(Array.isArray(item.editorial?.targets)){
    syncSocialDestinations(state,item);
   }else if(!item.destinations){
    // Ambiguous legacy social records keep their draft and require explicit reselection.
    item.destinations=[];
   }
  }else if(!item.destinations&&item.format!=="whatsapp"&&item.format!=="email"){
   item.destinations=defaultDestinations(item,account,state.connections);
  }
  if(!item.seriesId)item.seriesId=seriesForTitle(item.title)||undefined;
  if(!Array.isArray(item.comments))item.comments=[];
  if(["needs_review","changes_requested"].includes(item.status)&&!item.editorial?.reviewStages){
   item.editorial??={};
   item.editorial.reviewStages=reviewStagesForPolicy(state.library?.policy??"internal");
   if(item.editorial.reviewKey){
    const campaign=state.campaigns.find((entry)=>entry.id===item.campaignId);
    item.editorial.reviewKey=reviewKey(item,campaign);
   }
  }
  state.itemMeta[item.id]??={updatedAt:state.now,updatedBy:item.owner||account};
 }
 for(const accountRecord of state.socialAccounts){
  if(!accountRecord.workspaceId)accountRecord.workspaceId="ws_default";
 }
 return state;
}

export function parseLab(raw:string, scopeKey="growth:labs"):LabState {
 const state=JSON.parse(raw);
 if(state?.schema!==1 || !Number.isSafeInteger(state.revision) || !Number.isFinite(state.offset) ||
 !["owner","editor","reviewer","client"].includes(state.actor) ||
 !state.delivery?.audiences || !state.delivery.config || !Array.isArray(state.delivery.attempts) || !Array.isArray(state.contacts) || !state.library || !Array.isArray(state.delivery?.contacts) ||
 !["templates","campaigns","deliverables","schedules","gates","media","outcomes","proposals","activity","offline"].every(k=>Array.isArray(state[k])) ||
 (state.series!==undefined&&!Array.isArray(state.series)) ||
 (state.commitments!==undefined&&!Array.isArray(state.commitments)) ||
 (state.connections!==undefined&&!Array.isArray(state.connections)) ||
 (state.socialAccounts!==undefined&&(!Array.isArray(state.socialAccounts)||!state.socialAccounts.every((a:SocialAccount)=>a?.id&&a.connectionId&&["instagram","facebook","linkedin"].includes(a.provider)&&typeof a.externalId==="string"&&typeof a.handle==="string"))) ||
 (state.mediaMeta!==undefined&&(typeof state.mediaMeta!=="object"||state.mediaMeta===null||Array.isArray(state.mediaMeta))) ||
 (state.itemMeta!==undefined&&(typeof state.itemMeta!=="object"||state.itemMeta===null||Array.isArray(state.itemMeta))) ||
 (state.workspaceMeta!==undefined&&(typeof state.workspaceMeta!=="object"||state.workspaceMeta===null||Array.isArray(state.workspaceMeta))) ||
 (state.segments!==undefined&&!Array.isArray(state.segments)) ||
 (state.rules!==undefined&&!Array.isArray(state.rules)) ||
 (state.ruleRuns!==undefined&&!Array.isArray(state.ruleRuns)) ||
 (state.followUps!==undefined&&!Array.isArray(state.followUps)) ||
 (state.inboxAssignments!==undefined&&!Array.isArray(state.inboxAssignments)) ||
 (state.products!==undefined&&!Array.isArray(state.products)) ||
 (state.promoCodes!==undefined&&!Array.isArray(state.promoCodes)) ||
 (state.orders!==undefined&&!Array.isArray(state.orders)) ||
 (state.assignedTeam!==undefined&&!Array.isArray(state.assignedTeam)) ||
 !state.campaigns.every((c:MarketingCampaign)=>c?.id && c.brief && Array.isArray(c.phases)) ||
 !state.deliverables.every((d:MarketingDeliverable)=>d?.id && d.format && Array.isArray(d.comments) &&
  (d.editorial?.targets===undefined||(Array.isArray(d.editorial.targets)&&d.editorial.targets.every((t)=>t&&typeof t.accountId==="string"&&["instagram","facebook","linkedin"].includes(t.provider)&&t.overrides&&typeof t.overrides==="object"&&!Array.isArray(t.overrides))))))
 throw Error("Unsupported or damaged marketing data");
 return normalizeLab(state,scopeKey)
}
