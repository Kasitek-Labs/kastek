import type {LabState,Outcome} from "./lab-state";
import {deliveryEvents} from "./delivery-engine";
import {queueRuleRuns} from "./automation";
import {orderFromOutcome, promoCodeByValue, promoCodeCheck, productById} from "./commerce";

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
 if(input.kind==="purchase"){
  const product=productById(s,input.productId);
  if(product&&product.stock<=0)throw Error("Out of stock");
  if(input.promoCode){
   const check=promoCodeCheck(s,input.productId,input.promoCode,1);
   if(!check.valid)throw Error(check.reason??"Promo code unavailable");
  }
  contact.purchased=true;
 }
 if(input.kind==="lead")contact.stage="Qualified";
 const recorded={...input,reference,at:s.now,id:crypto.randomUUID()};
 if(recorded.kind==="purchase"){
  const product=productById(s,recorded.productId);
  if(product)product.stock-=1;
  const promo=promoCodeByValue(s,recorded.promoCode);
  if(promo)promo.used+=1;
  s.orders.unshift(orderFromOutcome(s,recorded));
 }
 s.outcomes.unshift(recorded);
 queueRuleRuns(s,recorded);
}

export function attribution(s:LabState,event:Outcome){
 const match=deliveryEvents(s).some(a=>a.deliverableId===event.deliverableId&&
 (!a.contactId||a.contactId===event.contactId)&&["delivered","published","completed"].includes(a.status)&&
 a.at<=event.at&&event.at-a.at<=7*86400000);
 if(!match)return "Unattributed";
 if(event.kind==="click"||event.kind==="reply")return "Inferred";
 return event.reference?"Confirmed":"Inferred";
}
