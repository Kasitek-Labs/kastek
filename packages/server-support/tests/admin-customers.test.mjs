import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCustomerOperation,parseCustomerPage,customerOperationDigest,customerActionEnabled,customerOperationsEnabled} from '../dist/admin-customers.js';
import {requiredAdminCapability,createAdminAuthority,verifyAdminAuthority} from '../dist/admin-authority.js';
const request={operationId:'operation-1234',action:'client.suspend',targetId:'client-1',expected:{state:'active'},reason:'Suspend client access'};
test('validates bounded requests and normalizes display text without trusting input',()=>{
 assert.equal(parseCustomerOperation({...request,label:'fake'}).label,'Suspend client');
 for(const change of [{action:'task.cancel'},{action:'ingress.retry'},{expected:{state:null}},{reason:'x'},{operationId:'../unsafe'},{arbitrary:'field'}])assert.throws(()=>parseCustomerOperation({...request,...change}));
 assert.throws(()=>parseCustomerOperation({...request,selection:['a']}));
 assert.throws(()=>parseCustomerOperation({...request,selection:['a','a']}));
 assert.deepEqual(parseCustomerPage({}),{limit:50,cursor:null});
 for(const q of [{limit:'101'},{limit:['2']},{limit:'1e2'},{cursor:['a']},{organizationId:'other'}])assert.throws(()=>parseCustomerPage(q));
});
test('idempotency binds actor product customer and complete request, independent of expected key ordering',()=>{
 const multi={...request,expected:{state:'active',generation:2}};
 const normalized=parseCustomerOperation(multi);
 const d=customerOperationDigest('operator','agency','org',normalized);
 assert.equal(d,customerOperationDigest('operator','agency','org',{...normalized,expected:{generation:2,state:'active'}}));
 for(const [a,p,c,r] of [['other','agency','org',normalized],['operator','growth','org',normalized],['operator','agency','else',normalized],['operator','agency','org',{...normalized,reason:'Different reason'}],['operator','agency','org',{...normalized,targetId:'client-2'}]])assert.notEqual(d,customerOperationDigest(a,p,c,r));
});
test('metadata and actions have independent development gates',()=>{
 const env={NODE_ENV:'development',KASITEK_CUSTOMER_OPERATIONS:'1',KASITEK_CUSTOMER_ACTIONS:'client.suspend, client.resume'};
 assert.equal(customerOperationsEnabled(env),true);assert.equal(customerActionEnabled('client.suspend',env),true);assert.equal(customerActionEnabled('client.resume',env),true);assert.equal(customerActionEnabled('webhook.replay',env),false);
 assert.equal(customerActionEnabled('client.suspend',{...env,NODE_ENV:'production'}),false);
 assert.equal(customerOperationsEnabled({}),false);
 assert.equal(customerOperationsEnabled({...env,NODE_ENV:undefined}),false);
 assert.equal(customerOperationsEnabled({...env,ENVIRONMENT:"production"}),false);
});
test('customer reads and commands require exact authority and correct capability',()=>{
 const path='/api/admin/customers/customer/operations';
 assert.equal(requiredAdminCapability('GET',path),'admin:read');assert.equal(requiredAdminCapability('POST',path+'/preview'),'admin:operate');
 const input={secret:'x'.repeat(40),audience:'agency',method:'POST',path,body:JSON.stringify(request)};
 assert.throws(()=>createAdminAuthority({...input,actor:{id:'viewer',role:'viewer'}}));
 const token=createAdminAuthority({...input,actor:{id:'operator',role:'operator'}});
 assert.equal(verifyAdminAuthority(token,input).capability,'admin:operate');
 assert.throws(()=>verifyAdminAuthority(token,{...input,path:path+'/other'}));
 assert.throws(()=>verifyAdminAuthority(token,{...input,body:'{}'}));
});
