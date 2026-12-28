import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:http";
import {fileURLToPath} from "node:url";
import {join,resolve} from "node:path";
import test from "node:test";
import {chromium} from "playwright";
const root=fileURLToPath(new URL("../../",import.meta.url));
async function port(){
 const s=createServer();await new Promise(r=>s.listen(0,"127.0.0.1",r));
 const n=s.address().port;await new Promise(r=>s.close(r));return n;
}
async function until(fn,child){
 const end=Date.now()+30000;
 while(Date.now()<end){
  if(child?.exitCode!==null && child?.exitCode!==undefined)throw Error("Fixture process exited");
  try{const v=await fn();if(v)return v}catch{}
  await new Promise(r=>setTimeout(r,75));
 }throw Error("Fixture startup timeout");
}
test("Tools author and assign HTTP actions, import APIs and review paginated MCP tools",{
 skip:!process.env.TOOLS_E2E_DATABASE_URL && "Set TOOLS_E2E_DATABASE_URL to a disposable database",
 timeout:90000,
},async()=>{
 const vp=await port(),origin=`http://127.0.0.1:${vp}`;
 const agents=process.env.AGENTS_DIR??resolve(root,"../../../../agents");
 let browser,page; let stderr=""; const children=[];
 try{
 const api=spawn(process.execPath,["--import","tsx","tests/browser/tools-test-server.ts"],{
 cwd:root,env:{...process.env,AGENTS_DIR:agents,TOOLS_E2E_FIXTURE_ORIGIN:origin},stdio:["ignore","pipe","pipe"],
 });children.push(api);
 let stdout="";
 api.stdout.on("data",b=>stdout+=String(b));api.stderr.on("data",b=>stderr+=String(b));
 const config=await until(()=>{for(const l of stdout.split("\n")){try{const v=JSON.parse(l);if(v.api)return v}catch{}}},api).catch(e=>{throw Error(e.message+" "+stderr)});
 const vite=spawn(process.execPath,[join(root,"node_modules/vite/bin/vite.js"),"--host","127.0.0.1","--port",String(vp),"--strictPort"],{cwd:root,stdio:"ignore"});
 children.push(vite);await until(async()=> (await fetch(origin)).ok,vite);
 browser=await chromium.launch({headless:true});page=await browser.newPage();page.setDefaultTimeout(10000);
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(origin+"/tests/fixtures/tools/index.html?"+new URLSearchParams({api:config.api}));
 await page.getByRole("tab",{name:"Discover",exact:true}).waitFor();
 await page.getByRole("button",{name:"Custom MCP",exact:true}).click();
 const dialog=page.getByRole("dialog",{name:"Custom MCP connection"});
 await dialog.getByLabel("Name",{exact:true}).fill("Inventory");
 await dialog.getByLabel("Server URL",{exact:true}).fill(config.mcpDestination+"/mcp");
 // Authentication defaults to OAuth, so choose a local unauthenticated fixture explicitly.
 const auth=dialog.getByRole("combobox",{name:"Authentication",exact:true});
 await auth.click();await page.getByRole("option",{name:/^(None|No authentication)$/}).click();
 await dialog.getByRole("button",{name:"Add header",exact:true}).click();
 await dialog.getByLabel("Header name",{exact:true}).fill("X-Fixture-Key");
 await dialog.getByLabel("Header value",{exact:true}).fill("mcp-private-fixture");
 await dialog.getByRole("button",{name:/^Connect$/}).click();
 await dialog.waitFor({state:"hidden"});
 const review=page.getByRole("dialog",{name:"Review tools · Inventory",exact:true});
 await review.waitFor();
 await review.getByText("stock_lookup",{exact:true}).waitFor();
 await review.getByRole("checkbox").first().check();
 // Select all visible actions through the review, including the later-page tool.
 for(const checkbox of await review.getByRole("checkbox").all()){
   if(await checkbox.isEnabled() && !await checkbox.isChecked()) await checkbox.check();
 }
 await review.getByRole("button",{name:/^Accept selected/}).click();
 const response=await fetch(config.api+"/v1/mcp/connections",{headers:{authorization:"Bearer owner-key"}});
 const connections=(await response.json()).connections;
 assert.equal(connections.length,1);
 assert.ok(!JSON.stringify(connections).includes("mcp-private-fixture"));
 assert.ok(!(await page.evaluate(()=>JSON.stringify({...localStorage,...sessionStorage}))).includes("mcp-private-fixture"));
 const state=await fetch(config.api+`/v1/mcp/connections/${connections[0].id}/discovery`,{headers:{authorization:"Bearer owner-key"}});
 assert.deepEqual((await state.json()).discovery.accepted.tools.map(t=>t.name).sort(),["inventory_status","stock_lookup"]);
 await page.keyboard.press("Escape");
 await page.getByRole("tab",{name:/^Connected/}).click();
 await page.getByText("Inventory",{exact:true}).first().waitFor();
 await page.getByRole("tab",{name:"My tools",exact:true}).click();
 await page.getByRole("button",{name:"New connection",exact:true}).first().click();
 await page.getByLabel("Connection name",{exact:true}).fill("Stock API");
 await page.getByLabel("Base URL",{exact:true}).fill(config.destination);
 await page.getByLabel("Authentication type",{exact:true}).selectOption("bearer");
 await page.getByLabel("Token",{exact:true}).fill("fixture-one");
 await page.getByRole("button",{name:"Create connection",exact:true}).click();
 await page.getByText("Stock API",{exact:true}).first().waitFor();
 const headers={authorization:"Bearer owner-key"};
 const cs=await fetch(config.api+"/v1/http-connections",{headers});
 const connection=(await cs.json()).connections.find(c=>c.name==="Stock API");
 assert.ok(connection?.id);
 await page.getByRole("tab",{name:/^Actions/}).click();
 await page.getByRole("button",{name:"New action",exact:true}).first().click();
 await page.getByLabel("Action name",{exact:true}).fill("Preserved draft");
 await page.getByRole("button",{name:"New connection",exact:true}).and(page.locator(":visible")).first().click();
 const inlineDialog=page.getByRole("dialog",{name:"New HTTP connection",exact:true});
 await inlineDialog.waitFor();
 await page.keyboard.press("Escape");
 await inlineDialog.waitFor({state:"hidden"});
 assert.equal(await page.getByLabel("Action name",{exact:true}).inputValue(),"Preserved draft");
 await page.getByRole("button",{name:"Advanced JSON",exact:true}).click();
 const draft={name:"stock_lookup",connectionId:connection.id,allowedHosts:["inventory.example.com"],
 httpAction:{method:"GET",pathTemplate:"/products/{sku}/stock",
 inputs:[{name:"sku",type:"string",required:true}],
 response:{fields:{name:"name",stock:"stock",price:"price"}}}};
 await page.getByLabel("HttpActionDraft JSON",{exact:true}).fill(JSON.stringify(draft));
 await page.getByRole("button",{name:"Save & publish tool",exact:true}).click();
 await page.getByText("stock_lookup",{exact:true}).first().waitFor();
 const ts=await fetch(config.api+"/v1/tools",{headers});
 const saved=(await ts.json()).tools.find(t=>t.name==="stock_lookup");
 assert.ok(saved?.id);
 await page.getByRole("button",{name:"Assign",exact:true}).and(page.locator(":enabled")).first().click();
 const assign=page.getByRole("dialog",{name:"Assign stock_lookup",exact:true});
 await assign.getByRole("checkbox",{name:"Inventory agent",exact:true}).check();
 await assign.getByRole("button",{name:"Save assignments",exact:true}).click();
 await assign.getByText("Draft assignments saved.",{exact:true}).waitFor();
 await assign.getByRole("button",{name:"Close",exact:true}).first().click();
 const assigned=await fetch(config.api+"/v1/workspace/agents/"+config.agentId,{headers});
 const assignedState=await assigned.json();
 assert.ok(JSON.stringify(assignedState).includes(saved.id));
 assert.ok(JSON.stringify(assignedState).includes("Keep these instructions"));
 const tested=await fetch(config.api+"/v1/tools/http/test",{method:"POST",headers:{...headers,"content-type":"application/json"},body:JSON.stringify({draft,sampleArgs:{sku:"widget"},executeLive:true,confirmWrite:false})});
 assert.equal(tested.status,200);
 const output=await tested.json();
 assert.equal(output.ok,true,JSON.stringify(output));
 assert.deepEqual(output.projectedOutput,{name:"Widget",stock:8,price:12});
 assert.equal(JSON.stringify(output).includes('"internalCost":3'),false);
 await page.getByRole("tab",{name:"Import",exact:true}).click();
 await page.getByRole("button",{name:"cURL",exact:true}).click();
 await page.getByLabel("cURL command",{exact:true}).fill(`curl '${config.destination}/products/widget/stock'`);
 await page.getByLabel("Action name (optional override)",{exact:true}).fill("curl_stock");
 await page.getByRole("button",{name:"Analyze command",exact:true}).click();
 await page.getByRole("button",{name:"Import “curl_stock”",exact:true}).waitFor();
 for(const check of await page.getByRole("checkbox",{name:/^Promote /}).all())if(await check.isChecked())await check.uncheck();
 await page.getByRole("checkbox",{name:"Promote Path segment 1",exact:true}).check();
 await page.getByLabel("Input name for 1",{exact:true}).fill("sku");
 await page.getByRole("button",{name:"Promote selected 1 to inputs",exact:true}).click();
 await page.getByText("Promoted 1 literal into declared inputs on the action draft.",{exact:false}).waitFor();
 await page.getByLabel("Destination connection",{exact:true}).and(page.locator(":visible")).selectOption(connection.id);
 const [curlCommit]=await Promise.all([
   page.waitForResponse(r=>r.url().endsWith("/v1/tools/http/import/commit") && r.request().method()==="POST"),
   page.getByRole("button",{name:"Import “curl_stock”",exact:true}).click(),
 ]);
 assert.equal(curlCommit.status(),200,await curlCommit.text());
 const curlList=await fetch(config.api+"/v1/tools",{headers});
 assert.ok((await curlList.json()).tools.some(t=>t.name==="curl_stock"));
 await page.getByRole("button",{name:"OpenAPI",exact:true}).click();
 const spec={openapi:"3.0.3",info:{title:"Inventory",version:"1"},servers:[{url:config.destination}],
 paths:{"/products/{sku}/stock":{get:{operationId:"openapi_stock",parameters:[{name:"sku",in:"path",required:true,schema:{type:"string"}}],responses:{"200":{description:"Stock",content:{"application/json":{schema:{type:"object"}}}}}}}}};
 await page.getByLabel("OpenAPI document (JSON or YAML)",{exact:true}).fill(JSON.stringify(spec));
 await page.getByRole("button",{name:"Preview operations",exact:true}).click();
 await page.getByRole("checkbox",{name:"Select operation openapi_stock",exact:true}).check();
 await page.getByLabel("Destination connection",{exact:true}).and(page.locator(":visible")).selectOption(connection.id);
 const [openapiCommit]=await Promise.all([
   page.waitForResponse(r=>r.url().endsWith("/v1/tools/http/import/commit") && r.request().method()==="POST"),
   page.getByRole("button",{name:/^Commit selected 1 tool$/}).click(),
 ]);
 assert.equal(openapiCommit.status(),200,await openapiCommit.text());
 const imported=await fetch(config.api+"/v1/tools",{headers});
 assert.ok((await imported.json()).tools.some(t=>t.name==="openapi_stock"));
 const request=async(method,path,body)=>{
   const r=await fetch(config.api+path,{method,headers:{...headers,...(body!==undefined?{"content-type":"application/json"}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
   const data=await r.json();assert.ok(r.ok,JSON.stringify(data));return data;
 };
 let publishedHttp;
 const latestTools=(await request("GET","/v1/tools")).tools;
 const mcpTool=latestTools.find(t=>t.kind==="mcp");
 assert.ok(mcpTool?.id);
 for(const [name,selection,fixtureToolName,fixtureArgs,expected] of [
   ["HTTP",{toolIds:[saved.id]},"stock_lookup",{sku:"widget"},{name:"Widget",stock:8,price:12}],
   ["cURL",{toolIds:[latestTools.find(t=>t.name==="curl_stock").id]},"curl_stock",{sku:"widget"},null],
   ["OpenAPI",{toolIds:[latestTools.find(t=>t.name==="openapi_stock").id]},"openapi_stock",{sku:"widget"},null],
   ["MCP",{toolIds:[mcpTool.id]},mcpTool.config.mcp.prefix+"stock_lookup",{}, {stock:8}],
   ["Builtin",{builtinTools:["calculate"]},"calculate",{expression:"2+3"},null],
 ]){
   const created=await request("POST","/v1/workspace/agents",{name:"Parity "+name,config:{
     instructions:"Invoke the selected tool",model:{model:"scripted"},...selection,
     metadata:{fixtureToolName,fixtureArgs},
   }});
   await request("POST","/v1/workspace/agents/"+created.id+"/deploy",{});
   if(name==="HTTP"){
     publishedHttp=created;
     const published=await request("GET","/v1/agents/"+created.id);
     const binding=published.versions[0].bindings.find(b=>b.toolId===saved.id);
     assert.equal(binding.version,1);
     assert.ok(binding.toolVersionId);
   }
   const session=await request("POST","/v1/sessions",{agentId:created.id});
   const turn=await request("POST","/v1/sessions/"+(session.sessionId??session.id)+"/messages",{content:"Call tool"});
   assert.equal(turn.status,"completed",JSON.stringify(turn));
   const events=(await request("GET","/v1/runs/"+turn.runId+"/events")).events;
   const complete=events.find(e=>e.type==="tool.completed");
   assert.ok(complete,JSON.stringify(events));
   assert.equal(complete.data.isError,false,JSON.stringify(complete));
   if(expected)assert.deepEqual(complete.data.result,expected);
   if(name==="cURL"||name==="OpenAPI"){
     const value=complete.data.result;
     assert.equal(value.stock,8);assert.equal(value.name,"Widget");assert.equal(value.price,12);
   }
   assert.ok(!JSON.stringify(events).includes("fixture-one"));
 }
 const original=(await request("GET","/v1/tools/"+saved.id)).versions[0];
 const altered={...draft.httpAction,response:{fields:{name:"name"}}};
 const next=await request("POST","/v1/tools/"+saved.id+"/versions",{
   schema:original.schema,config:original.config,connectionId:connection.id,httpAction:altered,
 });
 assert.equal(next.version,2);
 const exact=await request("GET","/v1/agents/"+publishedHttp.id);
 assert.equal(exact.versions[0].bindings.find(b=>b.toolId===saved.id).version,1);
 const fresh=await request("POST","/v1/sessions",{agentId:publishedHttp.id});
 const oldTurn=await request("POST","/v1/sessions/"+(fresh.sessionId??fresh.id)+"/messages",{content:"Read original version"});
 const oldEvents=(await request("GET","/v1/runs/"+oldTurn.runId+"/events")).events;
 assert.deepEqual(oldEvents.find(e=>e.type==="tool.completed").data.result,{name:"Widget",stock:8,price:12});
 const beforePromote=await request("GET","/v1/workspace/agents/"+publishedHttp.id);
 await request("PUT","/v1/workspace/agents/"+publishedHttp.id+"/draft",{
   config:beforePromote.draft.config,revision:beforePromote.draft.revision,
 });
 await request("POST","/v1/workspace/agents/"+publishedHttp.id+"/deploy",{});
 const currentPublished=await request("GET","/v1/agents/"+publishedHttp.id);
 assert.equal(currentPublished.versions[0].bindings.find(b=>b.toolId===saved.id).version,2);
 await request("POST","/v1/workspace/agents/"+publishedHttp.id+"/rollback",{
   toVersionId:exact.versions[0].id,
 });
 const restored=await request("GET","/v1/workspace/agents/"+publishedHttp.id);
 assert.equal(restored.live.versionId,exact.versions[0].id);
 const write=await request("POST","/v1/tools",{
   name:"update_stock",kind:"http",connectionId:connection.id,
   retry:{mode:"manual"},config:{requiresApproval:true},
   httpAction:{method:"PATCH",pathTemplate:"/products/{sku}",inputs:[
     {name:"sku",type:"string",required:true},{name:"stock",type:"integer",required:true}],
     body:{mode:"json",fields:{stock:{source:"input",input:"stock"}}},
     response:{fields:{stock:"stock"}}},
 });
 const writeAgent=await request("POST","/v1/workspace/agents",{name:"Write parity",config:{
   instructions:"Update inventory only after approval",model:{model:"scripted"},toolIds:[write.id],
   approvalPolicy:{mode:"ask"},metadata:{fixtureToolName:"update_stock",fixtureArgs:{sku:"widget",stock:9}},
 }});
 await request("POST","/v1/workspace/agents/"+writeAgent.id+"/deploy",{});
 const countWrites=async()=> (await (await fetch(config.fixtureEndpoint+"/__requests")).json()).filter(r=>r.method==="PATCH").length;
 const initialWrites=await countWrites();
 for(const approved of [false,true]){
   const session=await request("POST","/v1/sessions",{agentId:writeAgent.id});
   const turn=await request("POST","/v1/sessions/"+(session.sessionId??session.id)+"/messages",{content:"Update stock"});
   assert.equal(turn.status,"waiting",JSON.stringify(turn));
   assert.equal(await countWrites(),initialWrites);
   await request("POST","/v1/runs/"+turn.runId+"/approve",{approved});
 }
 assert.equal(await countWrites(),initialWrites+1);
 const connectionsNow=(await request("GET","/v1/http-connections")).connections;
 const current=connectionsNow.find(c=>c.id===connection.id);
 const independent=await request("POST","/v1/http-connections",{name:"Independent",baseUrl:config.destination,auth:{authType:"bearer",secret:"fixture-two"}});
 await fetch(config.fixtureEndpoint+"/__credential",{method:"POST",body:JSON.stringify({value:"fixture-two"})});
 const rotated=await request("POST","/v1/http-connections/"+connection.id+"/rotate",{
   revision:current.revision,auth:{authType:"bearer",secret:"fixture-two"},
 });
 for(const action of [draft,{...draft,name:"second_read",httpAction:{...draft.httpAction,pathTemplate:"/products/{sku}/stock"}}]){
  const tested=await request("POST","/v1/tools/http/test",{draft:action,sampleArgs:{sku:"widget"},executeLive:true});
  assert.equal(tested.ok,true,JSON.stringify(tested));
  assert.equal(tested.projectedOutput.stock,9);
 }
 const disabled=await request("DELETE","/v1/http-connections/"+connection.id);
 assert.equal(disabled.disabled,true,JSON.stringify(disabled));
 const blocked=await fetch(config.api+"/v1/tools/http/test",{method:"POST",headers:{...headers,"content-type":"application/json"},
 body:JSON.stringify({draft,sampleArgs:{sku:"widget"},executeLive:true})});
 const blockedPayload=await blocked.json();assert.ok(!blocked.ok||blockedPayload.ok===false,JSON.stringify(blockedPayload));
 const other=await request("POST","/v1/tools/http/test",{draft:{...draft,connectionId:independent.connection.id},sampleArgs:{sku:"widget"},executeLive:true});
 assert.equal(other.ok,true,JSON.stringify(other));
 await page.getByRole("tab",{name:"My tools",exact:true}).click();
 await page.getByRole("tab",{name:/^Actions/}).click();
 await page.getByRole("button",{name:"New action",exact:true}).first().click();
 await page.getByRole("button",{name:"Advanced JSON",exact:true}).click();
 await page.getByLabel("HttpActionDraft JSON",{exact:true}).fill(JSON.stringify({
   ...draft,name:"slow_lookup",connectionId:independent.connection.id,
   httpAction:{method:"GET",pathTemplate:"/slow",inputs:[]},
 }));
 await page.getByRole("button",{name:"Send to test",exact:true}).and(page.locator(":visible")).first().click();
 await page.getByRole("button",{name:"Run live test",exact:true}).click();
 await page.getByRole("button",{name:"Cancel test",exact:true}).click();
 await page.getByText("Test cancelled.",{exact:true}).waitFor();
 await page.evaluate(()=>window.__switchChatIdentity("reader-key","principal-reader"));
 await page.getByRole("tab",{name:"Discover",exact:true}).click();
 assert.equal(await page.getByRole("button",{name:"Custom MCP",exact:true}).isEnabled(),false);
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
 await page.screenshot({path:process.env.TOOLS_E2E_SCREENSHOT??"/tmp/nexus161-tools-mobile.png",fullPage:true});
 const unreachable = "http://127.0.0.1:" + await port();
 await page.evaluate(url=>window.__switchChatIdentity("reader-key","principal-reader",url),unreachable);
 await page.getByRole("tab",{name:"Connected",exact:false}).click();
 await until(async()=>await page.getByText("Inventory",{exact:true}).count()===0);
 assert.equal(await page.getByText("Inventory",{exact:true}).count(),0);
 assert.deepEqual(errors,[]);
 }catch(error){
  console.error("API stderr",stderr);
  console.error(await page?.locator("body").innerText().catch(()=>"No page"));
  throw error;
 }finally{
  await browser?.close();
  for(const child of children.reverse()){
   if(child.exitCode===null){child.kill("SIGTERM");await Promise.race([new Promise(r=>child.once("exit",r)),new Promise(r=>setTimeout(r,3000))]);if(child.exitCode===null)child.kill("SIGKILL")}
  }
 }
});
