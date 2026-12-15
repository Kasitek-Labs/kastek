import assert from 'node:assert/strict';
import test from 'node:test';
import { publicApiPolicy,toDirectActor,directUser,type Principal } from '../src/identity/principal.js';
import { optionalHeader,type RequestContext } from '../src/identity/request-context.js';

test('public principal matrix allows direct users and workspace Developer API keys',()=>{
  for(const kind of ['platform_admin','service_account'] as const){
    const p:Principal={kind,id:'x',clientId:null,subjectUserId:null};assert.throws(()=>publicApiPolicy(p));
  }
  const direct=directUser('u');
  assert.equal(publicApiPolicy(direct).actorKind,'direct_user');
  assert.deepEqual(toDirectActor(direct),{kind:'direct_user',id:'u',realm:'direct',authenticated_client_id:null,delegated_by:null});
  const key:Principal={kind:'workspace_api_key',id:'key',clientId:'key',subjectUserId:'u'};
  assert.equal(publicApiPolicy(key).actorKind,'api_client');
  assert.deepEqual(toDirectActor(key),{kind:'api_client',id:'key',realm:'direct',authenticated_client_id:'key',delegated_by:null});
});

test('trace headers ignore values over 256 bytes',()=>{
  const request={headers:{'x-correlation-id':'ok','x-causation-id':'x'.repeat(257)}} as never;
  assert.equal(optionalHeader(request,'x-correlation-id'),'ok');
  assert.equal(optionalHeader(request,'x-causation-id'),null);
});
