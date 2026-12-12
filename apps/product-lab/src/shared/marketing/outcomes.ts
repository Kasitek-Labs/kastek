import type {LabState,Outcome} from "./lab-state";
import {deliveryEvents} from "./delivery-engine";

export function recordOutcome(s:LabState,input:Omit<Outcome,"at"|"id">){
 const contact=s.delivery.contacts.find(c=>c.id===input.contactId);
 const item=s.deliverables.find(x=>x.id===input.deliverableId);
 if(!contact||!item)throw Error("Select a contact and content.");
 const reference=input.reference?.trim();
 if(["booking","purchase"].includes(input.kind)&&!reference)throw Error("Enter an order or booking reference.");
 if(reference&&s.outcomes.some(e=>e.kind===input.kind&&e.reference===reference))throw Error("Already recorded this reference.");
 if(!Number.isSafeInteger(input.amountMinor)||input.amountMinor<0)throw Error("Check the amount.");
 if(input.kind==="booking"){
 if(s.capacity<=0||contact.booked)throw Error("No availability or already booked.");
 contact.booked=true;s.capacity--;
 }
 if(input.kind==="purchase")contact.purchased=true;
 if(input.kind==="lead")contact.stage="Qualified";
 s.outcomes.unshift({...input,reference,at:s.now,id:crypto.randomUUID()});
}

export function attribution(s:LabState,event:Outcome){
 const match=deliveryEvents(s).some(a=>a.deliverableId===event.deliverableId&&
 (!a.contactId||a.contactId===event.contactId)&&["delivered","published","completed"].includes(a.status)&&
 a.at<=event.at&&event.at-a.at<=7*86400000);
 if(!match)return "Unattributed";
 return event.kind==="click"||event.kind==="reply"||event.reference?"Confirmed":"Inferred";
}
