// Dedicated disposable database only. No reset of existing data.
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { createServer } from "node:http";
import { createRequire, syncBuiltinESMExports } from "node:module";
const dns = createRequire(import.meta.url)("node:dns/promises");
const lookup = dns.lookup;
dns.lookup = async (host: string, options: { all?: boolean }) =>
  host === "inventory.example.com"
    ? options?.all ? [{address:"8.8.8.8",family:4}] : {address:"8.8.8.8",family:4}
    : lookup(host,options);
syncBuiltinESMExports();
const agentsDir = process.env.AGENTS_DIR;
const databaseUrl = process.env.TOOLS_E2E_DATABASE_URL;
if (!agentsDir || !databaseUrl) throw new Error("AGENTS_DIR and TOOLS_E2E_DATABASE_URL required");
const fromAgents = (p: string) => import(pathToFileURL(join(agentsDir, p)).href);
const { buildApp } = await fromAgents("apps/api/src/app.ts");
const { createDatabase, migrate } = await fromAgents("packages/db/src/db.ts");
const { seedIdentity } = await fromAgents("packages/core/src/auth.ts");
const { createScriptedModelAdapter } = await fromAgents("node_modules/@kasitek/runtime/dist/index.js");
const db = createDatabase(databaseUrl, 4);
await migrate(db);
for (const [principalId,role,key] of [
  ["principal-owner","admin","owner-key"],["principal-reader","user","reader-key"],
]) await seedIdentity(db, {
  tenantId:"tenant-tools-e2e", principalId, role, apiKey:key,
  grants: role === "admin" ? ["*"] : ["agents:read","tools:read"],
});
const requests: Array<Record<string,unknown>> = [];
let credential = "fixture-one";
let stock=8;
const destination = createServer(async(req,res)=>{
  const origin = `http://127.0.0.1:${(destination.address() as {port:number}).port}`;
  const url = new URL(req.url!,origin);
  let body=""; for await(const chunk of req) body+=chunk;
  if (url.pathname === "/mcp") {
    if (req.method === "DELETE") { res.writeHead(200).end(); return; }
    if (req.method !== "POST") { res.writeHead(405).end(); return; }
    const rpc=JSON.parse(body);
    res.setHeader("content-type","application/json");
    if(rpc.method==="initialize") res.end(JSON.stringify({jsonrpc:"2.0",id:rpc.id,result:{
      protocolVersion:rpc.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:"Inventory",version:"1"},
    }}));
    else if(rpc.method==="notifications/initialized") res.writeHead(202).end();
    else if(rpc.method==="tools/list") {
      const cursor=rpc.params?.cursor;
      res.end(JSON.stringify({jsonrpc:"2.0",id:rpc.id,result:{
        tools:[{name:cursor?"stock_lookup":"inventory_status",description:"Inventory lookup",inputSchema:{type:"object",properties:{}},annotations:{readOnlyHint:true}}],
        ...(!cursor?{nextCursor:"page-two"}:{}),
      }}));
    } else res.end(JSON.stringify({jsonrpc:"2.0",id:rpc.id,result:{content:[{type:"text",text:"In stock"}],structuredContent:{stock:8}}}));
    return;
  }
  if(url.pathname==="/__requests"){res.setHeader("content-type","application/json");res.end(JSON.stringify(requests));return}
  if(url.pathname==="/__credential" && req.method==="POST"){credential=JSON.parse(body).value;res.end("{}");return}
  requests.push({method:req.method,path:url.pathname,authorized:req.headers.authorization===`Bearer ${credential}`,body:body?JSON.parse(body):null});
  res.setHeader("content-type","application/json");
  if(req.headers.authorization!==`Bearer ${credential}`){res.writeHead(401).end('{"error":"Unauthorized"}');return}
  if(url.pathname==="/slow")await new Promise(resolve=>setTimeout(resolve,2500));
  if(req.method==="PATCH")stock=JSON.parse(body).stock;
  res.end(JSON.stringify({name:"Widget",stock,price:12,internalCost:3}));
});
await new Promise<void>(resolve=>destination.listen(0,"127.0.0.1",resolve));
const fixtureEndpoint = `http://127.0.0.1:${(destination.address() as {port:number}).port}`;
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input,init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if(url.hostname==="inventory.example.com") {
    return originalFetch(fixtureEndpoint+url.pathname+url.search,init);
  }
  return originalFetch(input,init);
};
const model = createScriptedModelAdapter([{content:"Ready"}]);
const app=buildApp({db,config:{
  port:0,databaseUrl,apiKey:"owner-key",tenantId:"tenant-tools-e2e",principalId:"principal-owner",
  executionMode:"inline",model:{apiKey:"",model:"scripted"},workerId:"tools-e2e",registrationMode:"invite",
  rateLimitPerMinute:100000,corsAllowedOrigins:[process.env.TOOLS_E2E_FIXTURE_ORIGIN ?? "http://127.0.0.1"],
  mcp:{enabled:true,catalogueEnabled:true,allowPrivateUrls:true,requestTimeoutMs:5000,maxConnectionsPerTenant:20,discoveryCacheTtlMs:60000},
},modelFactory:(config: any)=>config.metadata?.fixtureToolName
  ? createScriptedModelAdapter([
    {toolCalls:[{callId:"fixture-call",name:config.metadata.fixtureToolName,arguments:config.metadata.fixtureArgs??{}}]},
    {content:"Fixture complete"},
  ]) : model});
const seeded = await app.inject({
  method:"POST",url:"/v1/workspace/agents",headers:{authorization:"Bearer owner-key"},
  payload:{name:"Inventory agent",config:{instructions:"Keep these instructions",model:{model:"scripted"},builtinTools:["current_time"],metadata:{preserve:"fixture"}}},
});
if(seeded.statusCode!==201)throw Error("Agent seed failed: "+seeded.body);
const agentId=seeded.json().agentId;
await app.listen({port:0,host:"127.0.0.1"});
console.log(JSON.stringify({agentId,api:`http://127.0.0.1:${(app.server.address() as {port:number}).port}`, destination:"https://inventory.example.com",mcpDestination:fixtureEndpoint,fixtureEndpoint}));
const close=async()=>{await app.close();await new Promise<void>(resolve=>destination.close(()=>resolve()));await db.pool.end();process.exit(0)};
process.on("SIGTERM",()=>void close());
process.on("SIGINT",()=>void close());
