import {LabPage} from "../components/lab-page";
import type {MarketingWorkspaceContext} from "./marketing-types";
import {Results} from "./results";

export function MarketingAnalyticsView({context}:{context:MarketingWorkspaceContext}){
 return <LabPage title="Analytics" description={context.workspaceName}><Results/></LabPage>
}
