import { expect, test, type Page } from "@playwright/test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { apiJson, shot } from "./artifacts";
import { signIn } from "./auth";
import { selectSharedOption } from "./shared-controls";

type JsonRecord = Record<string, unknown>;

async function apiOk<T>(page: Page, url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await apiJson<T>(page, url, init);
  expect(response.status, `${init?.method ?? "GET"} ${url}`).toBeLessThan(300);
  return response.body;
}

interface MockAgentServer {
  baseUrl: string;
  token: string;
  agentId: string;
  versionId: string;
  deploymentId: string;
  requests: Array<{ method: string; url: string }>;
  close(): Promise<void>;
}

/**
 * Minimal local Agent Server fixture used to make the managed readiness
 * inspection resolve. It exposes one ready tool, one ready knowledge
 * collection, one approval policy and native capabilities so requirements can
 * be evaluated as ready; a requirement for an undeployed tool stays missing so
 * one task is blocked while another is compatible.
 */
async function startMockAgentServer(): Promise<MockAgentServer> {
  const token = "native-smoke-agent-token-4f2a91";
  const agentId = "agent-native-smoke";
  const versionId = "version-native-smoke-3";
  const deploymentId = "deployment-native-smoke-1";
  const requests: Array<{ method: string; url: string }> = [];
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    try {
      if (raw) JSON.parse(raw);
    } catch {
      // The readiness inspection is read-only; ignore unparseable request bodies.
    }
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const path = url.pathname;
    const method = request.method ?? "GET";
    requests.push({ method, url: `${path}${url.search}` });
    const json = (status: number, payload: unknown) => {
      response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      response.end(JSON.stringify(payload));
    };
    if (path === "/health") return json(200, { status: "ok" });
    if (request.headers.authorization !== `Bearer ${token}`) {
      return json(401, { error: { message: "unauthorized" } });
    }
    if (path === "/v1/auth/me" && method === "GET") {
      return json(200, {
        tenantId: "tenant-native-smoke",
        principalId: "principal-native-smoke",
        role: "owner",
        serverVersion: "4.0.0",
      });
    }
    if (path === "/v1/agents" && method === "GET") {
      return json(200, {
        agents: [
          {
            id: agentId,
            name: "Native Smoke Agent",
            latest_version: 3,
            latest_version_id: versionId,
            deployment_id: deploymentId,
          },
        ],
      });
    }
    if (path === `/v1/agents/${agentId}` && method === "GET") {
      return json(200, {
        agent: { id: agentId, name: "Native Smoke Agent" },
        versions: [
          {
            id: versionId,
            version: 3,
            published: true,
            config_hash: "config-hash-native-smoke",
            config: {
              model: { model: "served-model" },
              toolIds: ["tool-refund"],
              knowledgeBaseIds: ["kb-refund-policy"],
            },
            bindings: [{ toolId: "tool-refund", toolVersionId: "tv-refund-2", version: 2 }],
          },
        ],
        deployments: [{ id: deploymentId, name: "production", version_id: versionId }],
      });
    }
    if (path === `/v1/agents/${agentId}/knowledge-bases` && method === "GET") {
      return json(200, {
        versionId: url.searchParams.get("versionId"),
        knowledgeBases: [{ kb_id: "kb-refund-policy", name: "Refund policy", required: true }],
      });
    }
    if (path === "/v1/tools" && method === "GET") {
      return json(200, {
        tools: [
          {
            id: "tool-refund",
            name: "refund_order",
            kind: "custom",
            source: "custom",
            latest_version: 2,
          },
        ],
      });
    }
    if (path === "/v1/tools/tool-refund" && method === "GET") {
      return json(200, {
        tool: { id: "tool-refund", name: "refund_order", kind: "custom", source: "custom" },
        versions: [
          {
            id: "tv-refund-2",
            version: 2,
            schema: {
              type: "object",
              required: ["orderId"],
              properties: { orderId: { type: "string" } },
            },
            config: {
              risk: "financial",
              requiresApproval: true,
              requiredGrants: ["refunds:write"],
            },
          },
        ],
      });
    }
    if (path === "/v1/knowledge-bases/kb-refund-policy" && method === "GET") {
      return json(200, {
        knowledgeBase: {
          id: "kb-refund-policy",
          name: "Refund policy",
          status: "ready",
          active_index_version: 2,
          content_revision: "rev-2",
          document_count: 3,
          chunk_count: 12,
        },
        stats: { documents: 3, chunks: 12 },
      });
    }
    if (path === "/v1/approval-policies" && method === "GET") {
      return json(200, {
        policies: [
          {
            scope_type: "agent",
            scope_id: agentId,
            mode: "custom",
            version: 1,
            rules: [{ id: "refund-ask", match: { tool: "refund_order" }, action: "ask" }],
          },
        ],
      });
    }
    if (path === "/v1/mcp/connections" && method === "GET") return json(200, { connections: [] });
    return json(404, { error: { message: `unexpected ${method} ${url.pathname}` } });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    token,
    agentId,
    versionId,
    deploymentId,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const REQUIREMENTS: JsonRecord[] = [
  {
    id: "refund-tool",
    kind: "tool",
    label: "Refund tool",
    criteria: {
      toolId: "tool-refund",
      toolVersion: 2,
      requiredPermissions: ["refunds:write"],
      inputSchema: {
        type: "object",
        required: ["orderId"],
        properties: { orderId: { type: "string" } },
      },
    },
  },
  {
    id: "policy-kb",
    kind: "knowledge",
    label: "Refund policy",
    criteria: { knowledgeBaseId: "kb-refund-policy", requiredIndexVersion: 2 },
  },
  {
    id: "refund-approval",
    kind: "approval_policy",
    label: "Refund approval",
    criteria: { toolId: "tool-refund", action: "ask" },
  },
  {
    id: "tool-evidence",
    kind: "evidence_capability",
    label: "Tool call evidence",
    criteria: { capability: "tool_calls" },
  },
  {
    id: "missing-tool",
    kind: "tool",
    label: "Missing tool",
    criteria: { toolId: "tool-not-deployed" },
  },
];

const TASKS: JsonRecord[] = [
  {
    id: "refund-task",
    title: "Refund order",
    turns: [{ content: "Refund order A-1." }],
    graders: [{ type: "text", op: "contains", value: "refund", label: "mentions refund" }],
    requirementIds: ["refund-tool", "missing-tool"],
  },
  {
    id: "policy-answer",
    title: "Policy answer",
    turns: [{ content: "What is the refund policy?" }],
    graders: [{ type: "text", op: "contains", value: "30 days", label: "policy answer" }],
    requirementIds: ["policy-kb", "refund-approval", "tool-evidence"],
  },
];

async function expectNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth, `${label}: document horizontal overflow`).toBeLessThanOrEqual(overflow.innerWidth);
}

test("native suite editor renders tasks, staged edits, requirements, readiness, compatible tasks and versions at desktop and narrow widths", async ({ page }) => {
  const mock = await startMockAgentServer();
  try {
    const stamp = Date.now();
    const email = `native-suite.browser.${stamp}@example.com`;
    const suiteName = `Native suite smoke ${stamp}`;

    await test.step("sign in and seed controlled native suite data through the API", async () => {
      await signIn(page, email, "Native Suite Browser");
      await page.waitForURL("**/overview");
      const session = await apiOk<{ workspaces: Array<{ id: string }> }>(page, "/api/session");
      const workspaceId = session.workspaces[0]!.id;
      const base = `/api/workspaces/${workspaceId}`;

      const connection = await apiOk<{ connection: { id: string } }>(page, `${base}/connections/agent-servers`, {
        method: "POST",
        body: { baseUrl: mock.baseUrl, apiKey: mock.token, label: "Native smoke agent server" },
      });
      const target = await apiOk<{ target: { id: string } }>(page, `${base}/targets`, {
        method: "POST",
        body: {
          name: "Native smoke agent",
          kind: "nexus",
          config: {
            connectionId: connection.connection.id,
            agentId: mock.agentId,
            versionId: mock.versionId,
            deploymentId: mock.deploymentId,
          },
        },
      });
      expect(target.target.id).toBeTruthy();

      const suite = await apiOk<{ suite: { id: string; name: string; requirements?: JsonRecord[]; tasks?: JsonRecord[] } }>(
        page,
        `${base}/suites`,
        {
          method: "POST",
          body: {
            name: suiteName,
            description: "Browser smoke fixture for native requirements, tasks and readiness.",
            requirements: REQUIREMENTS,
            tasks: TASKS,
          },
        },
      );
      expect(suite.suite.id).toBeTruthy();
      expect(suite.suite.requirements).toHaveLength(REQUIREMENTS.length);
      expect(suite.suite.tasks).toHaveLength(TASKS.length);

      await page.goto(`/suites/${suite.suite.id}`);
      await expect(page.getByRole("heading", { name: suiteName, level: 1 })).toBeVisible();
      await expect(page.getByRole("tab", { name: "Tasks", exact: true })).toBeVisible();
      await expect(page.getByRole("tab", { name: "Requirements (5)", exact: true })).toBeVisible();
      await expect(page.getByRole("tab", { name: "Versions", exact: true })).toBeVisible();
    });

    const taskNav = page.locator("aside.suite-case-nav");
    const firstTaskButton = taskNav.locator(".suite-case-button").first();
    const secondTaskButton = taskNav.locator(".suite-case-button").nth(1);

    await test.step("tasks tab renders the seeded tasks at desktop width", async () => {
      await page.setViewportSize({ width: 1360, height: 900 });
      await expect(taskNav).toBeVisible();
      await expect(taskNav.getByText("2 tasks", { exact: true })).toBeVisible();
      await expect(firstTaskButton).toContainText("Refund order");
      await expect(firstTaskButton).toContainText("1 turn · 1 grader");
      await expect(secondTaskButton).toContainText("Policy answer");
      await expect(page.getByText("Staged changes · not published")).toHaveCount(0);
      await expectNoHorizontalOverflow(page, "tasks desktop");
      await shot(page, "native-suite-01-tasks-desktop");
    });

    await test.step("task editor opens with requirement refs and Cancel discards staged edits", async () => {
      await firstTaskButton.click();
      const dialog = page.getByRole("dialog", { name: "Edit task" });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByLabel("Task title")).toHaveValue("Refund order");
      const refundToolRef = dialog.locator("label.field-check-inline", { hasText: "Refund tool" }).getByRole("checkbox");
      const policyKbRef = dialog.locator("label.field-check-inline", { hasText: "Refund policy" }).getByRole("checkbox");
      await expect(refundToolRef).toBeChecked();
      await expect(policyKbRef).not.toBeChecked();
      await expect(dialog.getByRole("heading", { name: "Requirements", exact: true })).toBeVisible();
      await shot(page, "native-suite-02-task-editor-desktop");

      await dialog.getByLabel("Task title").fill("Refund order edited");
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(firstTaskButton).toContainText("Refund order");
      await expect(firstTaskButton).not.toContainText("edited");
      await expect(page.getByText("Staged changes · not published")).toHaveCount(0);
    });

    await test.step("staged task Save updates the task list and shows unpublished state", async () => {
      await firstTaskButton.click();
      const dialog = page.getByRole("dialog", { name: "Edit task" });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel("Task title").fill("Refund order updated");
      await dialog.getByRole("button", { name: "Save task", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(firstTaskButton).toContainText("Refund order updated");
      await expect(page.getByText("Staged changes · not published")).toBeVisible();
      await expect(page.getByRole("button", { name: "Publish revision", exact: true })).toBeVisible();
      await shot(page, "native-suite-03-staged-desktop");
    });

    await test.step("requirements tab renders every requirement kind and draft readiness", async () => {
      await page.getByRole("tab", { name: "Requirements (5)", exact: true }).click();
      const cards = page.locator("article.panel").filter({ has: page.locator('input[id^="requirement-id-"]') });
      await expect(cards).toHaveCount(5);

      const toolCard = cards.filter({ has: page.locator("#requirement-id-0") });
      await expect(toolCard.locator("#requirement-id-0")).toHaveValue("refund-tool");
      await expect(toolCard.locator("#requirement-label-0")).toHaveValue("Refund tool");
      await expect(toolCard.locator("#requirement-identity-0")).toHaveValue("tool-refund");
      await expect(toolCard.locator("#requirement-version-0")).toHaveValue("2");
      await expect(toolCard.locator("#requirement-permissions-0")).toHaveValue("refunds:write");
      await expect(toolCard.locator("#requirement-schema-0")).toHaveValue(/"orderId"/);

      const knowledgeCard = cards.filter({ has: page.locator("#requirement-id-1") });
      await expect(knowledgeCard.locator("#requirement-identity-1")).toHaveValue("kb-refund-policy");
      await expect(knowledgeCard.locator("#requirement-knowledge-revision-1")).toHaveValue("2");

      const approvalCard = cards.filter({ has: page.locator("#requirement-id-2") });
      await expect(approvalCard.locator("#requirement-identity-2")).toHaveValue("tool-refund");
      await expect(approvalCard.locator("#requirement-behavior-2")).toHaveValue("ask");

      const evidenceCard = cards.filter({ has: page.locator("#requirement-id-3") });
      await expect(evidenceCard.locator("#requirement-identity-3")).toHaveValue("tool_calls");

      const missingCard = cards.filter({ has: page.locator("#requirement-id-4") });
      await expect(missingCard.locator("#requirement-label-4")).toHaveValue("Missing tool");
      await expect(missingCard.locator("#requirement-identity-4")).toHaveValue("tool-not-deployed");

      await expect(page.getByRole("heading", { name: "Target resources and readiness", exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Selected deployment resources", exact: true })).toBeVisible();
      await selectSharedOption(page, "Readiness target", /Native smoke agent/);
      const draftPanel = page.getByTestId("readiness-panel");
      await expect(draftPanel).toBeVisible({ timeout: 20_000 });
      await expect(draftPanel.getByRole("heading", { name: "Draft readiness", exact: true })).toBeVisible();
      await expect(draftPanel.getByText("1 eligible task", { exact: true })).toBeVisible();
      await expect(draftPanel.getByText("1 blocked", { exact: true })).toBeVisible();
      await expect(draftPanel.getByText("4 ready requirements", { exact: true })).toBeVisible();
      await expect(draftPanel.getByText("1 missing", { exact: true })).toBeVisible();
      await expect(draftPanel.getByRole("heading", { name: "Task compatibility", exact: true })).toBeVisible();
      const compatibilityList = draftPanel.locator("li.small");
      const refundCompatibility = compatibilityList.filter({ hasText: "Refund order updated" });
      await expect(refundCompatibility).toContainText("blocked");
      await expect(refundCompatibility).toContainText("Missing tool");
      const policyCompatibility = compatibilityList.filter({ hasText: "Policy answer" });
      await expect(policyCompatibility).toContainText("ready");
      await expect(policyCompatibility).toContainText("no blockers");
      await expectNoHorizontalOverflow(page, "requirements desktop");
      await shot(page, "native-suite-04-requirements-desktop");
    });

    const requirementsPanel = page
      .locator("section.panel")
      .filter({ has: page.getByRole("heading", { name: "Requirements", exact: true }) });
    const addRequirementButton = requirementsPanel.getByRole("button", { name: "Add requirement", exact: true });

    await test.step("requirement add, edit and remove update the draft requirement count", async () => {
      await addRequirementButton.click();
      await expect(page.getByRole("tab", { name: "Requirements (6)", exact: true })).toBeVisible();
      await expect(page.locator("#requirement-id-5")).toHaveValue("requirement-6");
      await page.locator("#requirement-label-5").fill("Added tool");
      await page.locator("#requirement-identity-5").fill("tool-added");
      const addedCard = page.locator("article.panel").filter({ has: page.locator("#requirement-id-5") });
      await expect(addedCard).toContainText("Added tool");
      await expect(addedCard).toContainText("requirement-6");
      await addedCard.getByRole("button", { name: "Remove", exact: true }).click();
      await expect(page.getByRole("tab", { name: "Requirements (5)", exact: true })).toBeVisible();
      await expect(page.locator("#requirement-id-5")).toHaveCount(0);
    });

    await test.step("run suite modal shows target readiness and Run compatible tasks", async () => {
      await page.getByRole("button", { name: "Run suite", exact: true }).click();
      const runDialog = page.getByRole("dialog", { name: "Run suite" });
      await expect(runDialog).toBeVisible();
      const runPanel = runDialog.getByTestId("readiness-panel");
      await expect(runPanel).toBeVisible({ timeout: 20_000 });
      await expect(runPanel.getByRole("heading", { name: "Target readiness", exact: true })).toBeVisible();
      await expect(runPanel.getByText("1 eligible task", { exact: true })).toBeVisible();
      await expect(runPanel.getByText("1 blocked", { exact: true })).toBeVisible();
      await expect(runDialog.getByRole("button", { name: "Run this suite", exact: true })).toBeDisabled();
      const compatibleButton = runDialog.getByRole("button", { name: "Run compatible tasks (1)", exact: true });
      await expect(compatibleButton).toBeVisible();
      await expect(compatibleButton).toBeEnabled();
      await expectNoHorizontalOverflow(page, "run modal desktop");
      await shot(page, "native-suite-05-run-modal-desktop");
      await runDialog.getByRole("button", { name: "Close", exact: true }).click();
      await expect(runDialog).toHaveCount(0);
    });

    await test.step("versions tab renders revision history", async () => {
      await page.getByRole("tab", { name: "Versions", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Revision history", exact: true })).toBeVisible();
      await expect(page.getByText("1 revision", { exact: true })).toBeVisible();
      await expect(page.getByText("Current", { exact: true })).toBeVisible();
      await expect(page.getByText("v1", { exact: true })).toBeVisible();
      await expectNoHorizontalOverflow(page, "versions desktop");
      await shot(page, "native-suite-06-versions-desktop");
    });

    await test.step("narrow 390px viewport keeps tasks, task editor, requirements and versions inside the viewport", async () => {
      await page.setViewportSize({ width: 390, height: 900 });
      await expectNoHorizontalOverflow(page, "versions narrow");
      await shot(page, "native-suite-07-versions-narrow");

      await page.getByRole("tab", { name: "Tasks", exact: true }).click();
      await expect(taskNav).toBeVisible();
      await expect(firstTaskButton).toContainText("Refund order updated");
      await expectNoHorizontalOverflow(page, "tasks narrow");
      await shot(page, "native-suite-08-tasks-narrow");

      await firstTaskButton.click();
      const narrowDialog = page.getByRole("dialog", { name: "Edit task" });
      await expect(narrowDialog).toBeVisible();
      await expect(narrowDialog.getByLabel("Task title")).toHaveValue("Refund order updated");
      const dialogOverflow = await narrowDialog.evaluate((element) => ({
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      }));
      expect(dialogOverflow.scrollWidth, "task editor dialog horizontal overflow at 390px").toBeLessThanOrEqual(dialogOverflow.clientWidth + 1);
      await expectNoHorizontalOverflow(page, "task editor narrow");
      await shot(page, "native-suite-09-task-editor-narrow");
      await narrowDialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(narrowDialog).toHaveCount(0);

      await page.getByRole("tab", { name: "Requirements (5)", exact: true }).click();
      const narrowCards = page.locator("article.panel").filter({ has: page.locator('input[id^="requirement-id-"]') });
      await expect(narrowCards).toHaveCount(5);
      await expect(page.getByTestId("readiness-panel")).toBeVisible({ timeout: 20_000 });
      await expectNoHorizontalOverflow(page, "requirements narrow");
      await shot(page, "native-suite-10-requirements-narrow");

      await page.getByRole("button", { name: "Run suite", exact: true }).click();
      const narrowRunDialog = page.getByRole("dialog", { name: "Run suite" });
      await expect(narrowRunDialog).toBeVisible();
      const narrowRunPanel = narrowRunDialog.getByTestId("readiness-panel");
      await expect(narrowRunPanel).toBeVisible({ timeout: 20_000 });
      await expect(narrowRunDialog.getByRole("button", { name: "Run compatible tasks (1)", exact: true })).toBeVisible();
      await expect(narrowRunDialog.getByRole("button", { name: "Run this suite", exact: true })).toBeDisabled();
      const narrowDialogOverflow = await narrowRunDialog.evaluate((element) => ({
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      }));
      expect(narrowDialogOverflow.scrollWidth, "run suite dialog horizontal overflow at 390px").toBeLessThanOrEqual(
        narrowDialogOverflow.clientWidth + 1,
      );
      await expectNoHorizontalOverflow(page, "run modal narrow");
      await shot(page, "native-suite-10b-run-modal-narrow");
      await narrowRunDialog.getByRole("button", { name: "Close", exact: true }).click();
      await expect(narrowRunDialog).toHaveCount(0);

      await page.setViewportSize({ width: 1360, height: 900 });
    });

    await test.step("invalid evidence capability is rejected with visible feedback on Requirements", async () => {
      await addRequirementButton.click();
      await expect(page.getByRole("tab", { name: "Requirements (6)", exact: true })).toBeVisible();
      await page.locator("#requirement-kind-5").click();
      await page.getByRole("option", { name: "Evidence capability", exact: true }).click();
      await page.locator("#requirement-label-5").fill("Invalid evidence capability");
      await page.locator("#requirement-identity-5").fill("not_a_capability");
      await page.getByRole("button", { name: "Publish revision", exact: true }).click();

      const validationResults = page.getByRole("region", { name: "Validation results" });
      const confirmDialog = page.getByRole("dialog", { name: "Publish suite revision?" });
      await expect(confirmDialog).toHaveCount(0);

      const localNotice = page.getByText("Fix these issues before publishing:", { exact: true });
      await expect(localNotice, "invalid evidence capability should produce a local validation error").toBeVisible();
      await expect(validationResults, "validation feedback should be visible on the Requirements tab").toBeVisible();
      await shot(page, "native-suite-11-invalid-requirement-requirements-tab");

      await page.getByRole("tab", { name: "Tasks", exact: true }).click();
      const alert = page.getByRole("alert").filter({ hasText: /capability|transcript|must be one of/i });
      await expect(alert.first()).toBeVisible();
      await shot(page, "native-suite-12-invalid-requirement-error-on-tasks-tab");
    });
  } finally {
    await mock.close();
  }
});
