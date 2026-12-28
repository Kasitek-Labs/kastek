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
test("Tools use real managed MCP endpoints and preserve read-only inspection",{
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
 await dialog.getByLabel("Server URL",{exact:true}).fill(config.destination+"/mcp");
 // Authentication defaults to OAuth, so choose a local unauthenticated fixture explicitly.
 const auth=dialog.getByRole("combobox",{name:"Authentication",exact:true});
 await auth.click();await page.getByRole("option",{name:/^(None|No authentication)$/}).click();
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
 const state=await fetch(config.api+`/v1/mcp/connections/${connections[0].id}/discovery`,{headers:{authorization:"Bearer owner-key"}});
 assert.deepEqual((await state.json()).discovery.accepted.tools.map(t=>t.name).sort(),["inventory_status","stock_lookup"]);
 await page.keyboard.press("Escape");
 await page.getByRole("tab",{name:/^Connected/}).click();
 await page.getByText("Inventory",{exact:true}).first().waitFor();
 await page.evaluate(()=>window.__switchChatIdentity("reader-key","principal-reader"));
 await page.getByRole("tab",{name:"Discover",exact:true}).click();
 assert.equal(await page.getByRole("button",{name:"Custom MCP",exact:true}).isEnabled(),false);
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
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
