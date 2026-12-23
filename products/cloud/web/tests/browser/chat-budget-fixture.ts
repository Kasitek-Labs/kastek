import { createServer } from "node:http";
import { sanitizeInferenceChatRequest } from "../../../api/src/inference/upstream.ts";

// Synthetic 135-operation catalogue, v1. Preserve the size skew without storing
// actual account metadata or Linear's production schemas.
const operations = [
  "ReadFile", "CreateFile", "CreateIssue", "PostComment", "ExtractImages",
  "RetrieveEntities", "GetRiskAssessment", "PrepareFileUpload", "ListProjects",
  "ListWorkspaceResources", "ListProjectUpdates", "ListReviewCriteria",
  "ListUsers", "ListDocuments", "ListIssueViews", "ListAutomations",
];
const sizes = [2058, 776, 11092, 5530, 332, 7802, 126, 1013, 4829, 126, 6446, 126, 3063, 4819, 3582, 2361];
const tools = Array.from({ length: 135 }, (_, i) => {
  const name = operations[i] ?? `OtherIntegrationOperation${i}`;
  const description = i < 8 ? `Linear ${name}` : name === "ListProjects" ? "List projects in the workspace" : name;
  const properties = Object.fromEntries(Array.from({ length: Math.ceil((sizes[i] ?? 3500) / 240) },
    (_, index) => [`filter${index}`, { type: "string", description: "Optional filter for this operation. ".repeat(6) }]));
  return { name, description, inputSchema: { type: "object", properties }, annotations: { readOnlyHint: name.startsWith("List") } };
});

export async function budgetFixture(Adapter: any) {
  const calls: string[] = [];
  const totals: number[] = [];
  const measurements: number[] = [];
  const rejected: string[] = [];
  const mcp = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    if (!body) { res.writeHead(400).end(); return; }
    const rpc = JSON.parse(body);
    if (rpc.method === "tools/call") {
      calls.push(rpc.params.name);
      totals.push(15 + calls.length);
    }
    // Mutate the synthetic total on each read so a cached reply cannot pass a recheck.
    const result = rpc.method === "tools/list" ? { tools }
      : { content: [{ type: "text", text: `Project Juniper, totalCount: ${15 + calls.length}` }] };
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result }));
  });
  await new Promise<void>((resolve) => mcp.listen(0, "127.0.0.1", resolve));
  const address = mcp.address();
  if (!address || typeof address === "string") throw new Error("No MCP port");
  const adapter = new Adapter({
    apiKey: "fixture",
    fetchImpl: async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      const checked = sanitizeInferenceChatRequest(body, { maxInputTokens: 16000, maxMessages: 128 } as any);
      if (!checked.ok) {
        rejected.push(checked.code);
        return Response.json({ error: checked }, { status: checked.status });
      }
      const step = measurements.length;
      measurements.push(checked.request.estimatedInputTokens);
      if (step >= 5) {
        const last = body.messages.at(-1);
        if (step > 6 && last?.role === "tool") {
          const count = /totalCount: (\d+)/.exec(JSON.stringify(last))?.[1];
          const content = count ? `You have ${count} projects in Linear.` : "Missing project count";
          return Response.json({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] });
        }
        const operation = step === 5
          ? { name: "search_tools", arguments: JSON.stringify({ query: "ListProjects" }) }
          : { name: "mcp_linear__ListProjects", arguments: "{}" };
        const call = { id: `call${step}`, type: "function", function: operation };
        return Response.json({ choices: [{ message: { role: "assistant", content: null, tool_calls: [call] }, finish_reason: "tool_calls" }] });
      }
      if (step === 4) {
        const retained = body.messages.some((m: any) => m.role === "assistant" && m.content?.includes("Found Project Juniper"));
        const content = retained ? "The previous project was Juniper" : "History missing";
        return Response.json({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] });
      }
      const names = body.tools?.map((t: any) => t.function.name) ?? [];
      const target = "mcp_linear__ListProjects";
      const name = step < 2 ? "search_tools" : target;
      const args = step < 2 ? { query: step ? "list projects linear workspace" : "linear" } : {};
      const result = body.messages.some((m: any) => m.role === "tool" && JSON.stringify(m).includes("Project Juniper"));
      const task = body.messages.some((m: any) => m.role === "user" && m.content.includes("List my Linear projects"));
      const invoke = step < 3 && names.includes(name);
      const message = invoke
        ? { role: "assistant", content: null, tool_calls: [{ id: `call${step}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] }
        : { role: "assistant", content: result && task ? "Found Project Juniper" : "Missing task, result or tool" };
      return Response.json({ choices: [{ message, finish_reason: invoke ? "tool_calls" : "stop" }] });
    },
  });
  return {
    url: `http://127.0.0.1:${address.port}`,
    stats: { calls, totals, measurements, rejected },
    close: () => mcp.close(),
    model: { id: adapter.id, generate: (request: any, options: any) =>
      request.systemInstructions?.includes("You name chat sessions")
        ? Promise.resolve({ content: "Projects", toolCalls: [], finishReason: "stop" })
        : adapter.generate(request, { signal: options?.signal }) },
  };
}
