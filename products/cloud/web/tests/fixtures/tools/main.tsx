import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../../../src/styles/nexus.css";
import { FixtureFoundation } from "../foundation";
import { AgentsUiRuntimeProvider } from "../../../src/nexus-ui/store";
import { useAgentsUi } from "../../../src/nexus-ui/context";
import { AgentsRouteView } from "../../../src/nexus-ui/routes";
import { setNexusTransport } from "../../../src/nexus-ui/api";

const params = new URLSearchParams(location.search);
const initialApi = params.get("api") ?? "http://127.0.0.1:3100";
function View() {
  const { route, connectionState, loadError } = useAgentsUi();
  return <><div role="status">{connectionState === "offline" ? loadError : null}</div><AgentsRouteView route={route} /></>;
}
function ToolsFixture() {
  const [identity,setIdentity] = useState({api:initialApi,key:params.get("key")??"owner-key",generation:0});
  useEffect(()=>{
    const win=window as unknown as {__switchChatIdentity?: (key:string,principal:string,api?:string)=>void};
    win.__switchChatIdentity=(key,_principal,api)=>{
      const next={api:api??initialApi,key,generation:identity.generation+1};
      install(next);setIdentity(next);
    };
    return ()=>{delete win.__switchChatIdentity;};
  },[identity]);
  function install(value:{api:string;key:string}) {
    setNexusTransport({
      apiUrl:path=>value.api+path,uiUrl:path=>value.api+path,
      headers:()=>({authorization:`Bearer ${value.key}`}),credentials:"omit",
    });
  }
  // Bind before the production store's initial auth and data effects.
  useState(()=>{install(identity);return true});
  return <FixtureFoundation>
    <AgentsUiRuntimeProvider key={identity.generation} mode="live" authMode="host" routeMode="memory" initialRoute="/applications">
      <View />
    </AgentsUiRuntimeProvider>
  </FixtureFoundation>;
}
const root=document.getElementById("root");
if(!root)throw Error("Missing fixture root");
createRoot(root).render(<ToolsFixture />);
