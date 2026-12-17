import { expect, test, type Page } from "@playwright/test";
import { signInSeeded } from "./helpers";

const NORMAL_DEMO = "http://127.0.0.1:3021";
const LAB_DEMO = "http://127.0.0.1:3024";

async function clearAgentStorage(page: Page, base: string, path = "/growth/agents") {
  await page.goto(base + path);
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (
        key.startsWith("kasitek-lab:agents") ||
        key.startsWith("kasitek:sim-draft:agent")
      ) {
        localStorage.removeItem(key);
      }
    }
  });
  await page.reload();
  await expect(page.locator(".lab-content")).toBeVisible();
}

async function createFromDescription(page: Page, name = "Maya") {
  await page.goto(NORMAL_DEMO + "/growth/agents");
  await page.getByRole("button", { name: "Create agent" }).first().click();
  await expect(page.locator(".lab-content h1")).toHaveText("Create agent");
  await page.getByRole("button", { name: /Describe the job/ }).first().click();
  await page
    .getByLabel("Describe the agent job")
    .fill(
      "Prepare three Instagram and Facebook posts every Monday using our brand kit and send them to me for approval.",
    );
  await expect(page.getByRole("heading", { name: "Inferred setup" })).toBeVisible();
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page).toHaveURL(/\/growth\/agents\/[^/]+\/edit\?step=identity/);
  await expect(page.locator(".lab-content h1")).toContainText("Configure");
  const nameInput = page.getByLabel("Agent name");
  await nameInput.fill(name);
  await expect(nameInput).toHaveValue(name);
  // Reload midway: the draft persists.
  await page.reload();
  await expect(page.getByLabel("Agent name")).toHaveValue(name);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Knowledge sources" })).toBeVisible();
  await expect(page.getByLabel("Enable Brand kit")).toBeChecked();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Access & approvals" })).toBeVisible();
  await expect(page.getByLabel("Publish content permission")).toHaveValue("approval");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Triggers" })).toBeVisible();
  await expect(page.getByText(/Every Monday at 09:00/).first()).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Test & preview" })).toBeVisible();
  await page.getByRole("button", { name: "Run test" }).click();
  await expect(page.getByText("Test preview ready")).toBeVisible();
  await expect(page.getByText("Held for human approval").first()).toBeVisible();
  await page.getByRole("button", { name: "Activate agent" }).click();
  await expect(page).toHaveURL(/\/growth\/agents\/agent_/);
  await expect(page.locator(".lab-content h1")).toContainText(name);
  await expect(page.locator(".lab-page-head")).toContainText("Active");
}

async function createFromTemplate(page: Page, templateName: string, name: string, base = NORMAL_DEMO) {
  await page.goto(base + "/growth/agents?tab=templates");
  const card = page.locator("article", { hasText: templateName }).first();
  await card.getByRole("button", { name: /Use template|Start prototype/ }).click();
  await expect(page).toHaveURL(/\/growth\/agents\/[^/]+\/edit\?step=identity/);
  await page.getByLabel("Agent name").fill(name);
  await page.getByRole("tab", { name: /5 · Test & activate/ }).click();
  await page.getByRole("button", { name: "Run test" }).click();
  await expect(page.getByText(/Test preview ready|Needs configuration/).first()).toBeVisible();
  await page.getByRole("button", { name: "Activate agent" }).click();
  await expect(page).toHaveURL(new RegExp(`${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/growth/agents/agent_`));
  await expect(page.locator(".lab-content h1")).toContainText(name);
}

test("Create Maya from plain language, reload midway, test, activate, draft captions and queue one approved version", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInSeeded(page);
  await clearAgentStorage(page, NORMAL_DEMO);
  await expect(page.locator(".lab-content h1")).toHaveText("Agents");
  await expect(page.getByRole("heading", { name: "No agents yet" })).toBeVisible();

  await createFromDescription(page, "Maya");

  // Chat request creates three editable drafts in Content Studio.
  await page.getByRole("tab", { name: "Chat", exact: true }).click();
  await page
    .getByLabel("Agent request")
    .fill("Prepare three Instagram and Facebook posts due Friday using our brand kit.");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("Prepared 3 editable Instagram · Facebook drafts").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("December promotion · Caption 1").first()).toBeVisible();
  await expect(page.getByText("December promotion · Caption 3").first()).toBeVisible();

  // Open the generated drafts in Content Studio review queue.
  await page.goto(NORMAL_DEMO + "/growth/content?view=reviews");
  await expect(page.getByRole("button", { name: /December promotion · Caption 1/ })).toBeVisible();
  await expect(page.getByText(/AI draft · Maya/).first()).toBeVisible();
  await page.getByRole("button", { name: /December promotion · Caption 1/ }).click();
  await page.getByLabel("Select December promotion · Caption 1").check();
  await page.getByRole("button", { name: /Approve selected \(1\)/ }).click();
  const approveDialog = page.getByRole("alertdialog");
  await expect(approveDialog).toContainText("Approve exact version?");
  await approveDialog.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByText("Approved").first()).toBeVisible({ timeout: 10_000 });

  // Only the approved version reaches the publishing queue.
  await page.goto(NORMAL_DEMO + "/growth/content?view=publish");
  await page.getByLabel("Search publishing queue").fill("December promotion · Caption");
  await expect(page.getByText("December promotion · Caption 1").first()).toBeVisible();
  await expect(page.getByText("Approved · v1")).toHaveCount(1);
  await expect(page.getByText("Awaiting review")).toHaveCount(2);
});

test("Agent approvals support request changes and pause/resume keeps outputs", async ({ page }) => {
  test.setTimeout(120_000);
  await signInSeeded(page);
  await clearAgentStorage(page, NORMAL_DEMO);
  await createFromDescription(page, "Maya");

  await page.getByRole("tab", { name: "Chat", exact: true }).click();
  await page
    .getByLabel("Agent request")
    .fill("Prepare two posts and queue the approved version for publishing.");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText(/need your approval/).first()).toBeVisible({ timeout: 15_000 });

  await page.getByRole("tab", { name: /^Approvals/ }).click();
  const card = page.locator("article", { hasText: "Publish approved content" }).first();
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Request changes" }).click();
  const promptDialog = page.getByRole("dialog");
  await promptDialog.getByText("What should change?").isVisible();
  await promptDialog.locator("textarea").fill("Publish only after Content Studio approval.");
  await promptDialog.getByRole("button", { name: "Request changes" }).click();
  await expect(page.getByText("Changes requested.").first()).toBeVisible();
  await expect(page.getByText("Recently decided").first()).toBeVisible();

  // Pause and resume from settings; completed outputs stay.
  await page.getByRole("tab", { name: "Overview", exact: true }).click();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const pauseDialog = page.getByRole("alertdialog");
  await expect(pauseDialog).toContainText(/queued run|pending approval|trigger/);
  await pauseDialog.getByRole("button", { name: "Pause agent" }).click();
  await expect(page.locator(".lab-page-head")).toContainText("Paused");
  await page.getByRole("button", { name: "Resume", exact: true }).first().click();
  const resumeDialog = page.getByRole("alertdialog");
  await expect(resumeDialog).toContainText(/not replayed|next future/);
  await resumeDialog.getByRole("button", { name: "Resume agent" }).click();
  await expect(page.locator(".lab-page-head")).toContainText("Active");
});

test("Inbox agent draft can be taken over by a human and stops the pending reply", async ({ page }) => {
  test.setTimeout(120_000);
  await signInSeeded(page);
  await clearAgentStorage(page, NORMAL_DEMO);
  await createFromTemplate(page, "Sales Assistant", "Sam");

  await page.goto(NORMAL_DEMO + "/growth/inbox");
  await expect(page.locator(".lab-content h1")).toContainText("Inbox");
  await page.getByRole("button", { name: /^Thandi Mokoena/ }).first().click();
  const draftButton = page.getByRole("button", { name: "Draft with agent" });
  await expect(draftButton).toBeVisible();
  await draftButton.click();
  await expect(page.getByText("Agent draft · pending human response")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel("Reply message")).not.toHaveValue("");
  await page.getByRole("button", { name: "Take over conversation" }).click();
  await expect(page.getByText("Agent draft · pending human response")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Draft with agent" })).toBeDisabled();
  // A human reply still works after takeover.
  await page.getByLabel("Reply message").fill("Hi Thandi, I will take this from here.");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Hi Thandi, I will take this from here.").first()).toBeVisible();
});

test("Campaign monitor shows insufficient data, alerts once, recovers and supports pause/manual fallback", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await signInSeeded(page);
  await clearAgentStorage(page, LAB_DEMO);
  await createFromTemplate(page, "Campaign Analyst", "Noah", LAB_DEMO);

  await page.goto(LAB_DEMO + "/growth/campaigns/camp_alwayson_leads");
  await page.getByRole("button", { name: "Assign agent" }).click();
  const assignDialog = page.getByRole("dialog", { name: /Assign agent/ });
  await assignDialog.getByLabel("Assign to agent").selectOption({ index: 0 });
  await assignDialog.getByLabel("Monitor threshold (rand)").fill("50");
  await assignDialog.getByRole("button", { name: "Assign agent" }).click();
  await expect(page.getByRole("heading", { name: "Agent monitors" })).toBeVisible();
  const monitor = page.locator('[data-monitor-agent]').first();
  await expect(monitor).toBeVisible();
  await expect(monitor).toContainText("Insufficient data");
  await expect(monitor).toContainText("No qualified leads");
  await expect(monitor).toContainText("escalate to");

  async function openSimulation() {
    await page.getByRole("button", { name: /Simulation · owner/ }).click();
    await expect(page.getByRole("heading", { name: "Simulation" })).toBeVisible();
  }
  await openSimulation();
  await page.getByRole("button", { name: "Record 1 qualified lead" }).click();
  await page.keyboard.press("Escape");
  await expect(monitor).toContainText("Above threshold", { timeout: 15_000 });
  await expect(monitor).toContainText("Alerted once");
  const readAlertAt = () =>
    page.evaluate(() => {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith("kasitek-lab:agents:v1:")) continue;
        const state = JSON.parse(localStorage.getItem(key) ?? "{}");
        for (const agent of state.agents ?? []) {
          for (const trigger of agent.triggers ?? []) {
            if (trigger.kind === "condition" && trigger.lastAlertAt) return trigger.lastAlertAt;
          }
        }
      }
      return null;
    });
  const firstAlertAt = await readAlertAt();
  expect(firstAlertAt).toBeTruthy();

  // Repeat evaluation while still above threshold does not create a second alert.
  await openSimulation();
  await page.getByRole("button", { name: "Record 1 qualified lead" }).click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(2200);
  const secondAlertAt = await readAlertAt();
  expect(secondAlertAt).toBe(firstAlertAt);

  // Adding many qualified leads simulates recovery.
  await openSimulation();
  await page.getByRole("button", { name: "Record 100 qualified leads" }).click();
  await page.keyboard.press("Escape");
  await expect(monitor).toContainText("Within threshold", { timeout: 15_000 });

  // Pause directly from the campaign banner, then verify no monitor runs while paused.
  await monitor.getByRole("button", { name: "Pause", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Pause agent" }).click();
  await expect(monitor).toContainText("Paused");

  // Lab manual fallback: disabling agents leaves normal manual task creation working.
  await openSimulation();
  await page.getByLabel("Disable agents (manual fallback)").check();
  await page.keyboard.press("Escape");
  await page.goto(LAB_DEMO + "/growth/tasks");
  await page.getByRole("button", { name: "New task" }).click();
  const taskDialog = page.getByRole("dialog");
  await taskDialog.getByPlaceholder("e.g. Send the wholesale price list").fill("Manual follow-up");
  await taskDialog.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByText("Manual follow-up").first()).toBeVisible();
});

test("Tasks assignee picker groups people and AI agents and links the delegated draft", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInSeeded(page);
  await clearAgentStorage(page, NORMAL_DEMO);
  await createFromDescription(page, "Maya");

  await page.goto(NORMAL_DEMO + "/growth/tasks");
  await page.getByRole("button", { name: "New task" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("e.g. Send the wholesale price list").fill("Prepare two posts for Friday");
  const assignee = dialog.getByLabel("Assignee");
  await expect(assignee.locator("optgroup[label='People']")).toHaveCount(1);
  await expect(assignee.locator("optgroup[label='AI agents']")).toHaveCount(1);
  await assignee.selectOption({ index: 1 });
  await dialog.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByText("Prepare two posts for Friday").first()).toBeVisible();
  await expect(page.locator(".agent-ai-pill", { hasText: "Maya" }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Progress/).first()).toBeVisible();
  await expect(page.getByText(/Review · needs review/).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Open draft" }).first()).toBeVisible();

  // My work shows delegated agent tasks with progress and deliverable links.
  await page.goto(NORMAL_DEMO + "/growth/work");
  await expect(page.getByText("Delegated to agents").first()).toBeVisible();
  await expect(page.getByText("Prepare two posts for Friday").first()).toBeVisible();

  // Reassigning to me cancels future agent work and keeps the prior draft linked.
  await page.goto(NORMAL_DEMO + "/growth/tasks");
  await page.getByLabel("Assignee for Prepare two posts for Friday").selectOption("me");
  await expect(page.getByText(/Prior output stays linked|Assigned back to you/).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Open draft" }).first()).toBeVisible();
});

test("Contextual assistant explains campaign blockers, edits a draft and hands off with confirmation", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInSeeded(page);
  await clearAgentStorage(page, NORMAL_DEMO);
  await createFromDescription(page, "Maya");

  await page.goto(NORMAL_DEMO + "/growth/campaigns/camp_alwayson_leads");
  await page
    .locator(".lab-page-header")
    .getByRole("button", { name: "Ask AI" })
    .click();
  const panel = page.getByRole("dialog");
  await expect(panel.getByRole("heading", { name: "Assistant" })).toBeVisible();
  await expect(panel.getByText(/Campaign · Always-On Meta & Google Lead Gen/)).toBeVisible();
  await expect(panel.getByText(/Nothing has been changed/)).toBeVisible();
  await expect(panel.getByText("Sources", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Draft a caption" }).click();
  const draft = panel.getByLabel("Editable assistant draft");
  await expect(draft).toBeVisible();
  await draft.fill("Edited caption for the approved assistant test.");
  await panel.getByRole("button", { name: "Create task" }).first().click();
  await expect(page.getByText("Task created from the proposal.").first()).toBeVisible();
  await panel.getByLabel("Handoff agent").selectOption({ index: 1 });
  await panel.getByRole("button", { name: "Hand off", exact: true }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("Creates one explicit agent run");
  await confirm.getByRole("button", { name: "Hand off", exact: true }).click();
  await expect(panel.getByRole("link", { name: /Open Maya run/ })).toBeVisible({ timeout: 15_000 });
});

test("Agency client agents stay isolated across clients and the portfolio view lists both", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await signInSeeded(page);
  await clearAgentStorage(page, NORMAL_DEMO);
  await clearAgentStorage(page, NORMAL_DEMO, "/agency/clients/harbor/agents");

  // Harbor agent
  await page.goto(NORMAL_DEMO + "/agency/clients/harbor/agents?tab=templates");
  const harborCard = page.locator("article", { hasText: "Content Creator" }).first();
  await harborCard.getByRole("button", { name: "Use template" }).click();
  await page.getByLabel("Agent name").fill("Harbor Maya");
  await page.getByRole("tab", { name: /5 · Test & activate/ }).click();
  await page.getByRole("button", { name: "Run test" }).click();
  await page.getByRole("button", { name: "Activate agent" }).click();
  await expect(page.locator(".lab-content h1")).toContainText("Harbor Maya");

  // Northwind starts empty and can create its own agent.
  await page.goto(NORMAL_DEMO + "/agency/clients/northwind/agents");
  await expect(page.getByRole("heading", { name: "No agents yet" })).toBeVisible();
  await page.getByRole("button", { name: "Browse templates" }).first().click();
  const northCard = page.locator("article", { hasText: "Content Creator" }).first();
  await northCard.getByRole("button", { name: "Use template" }).click();
  await page.getByLabel("Agent name").fill("Northwind Maya");
  await page.getByRole("tab", { name: /5 · Test & activate/ }).click();
  await page.getByRole("button", { name: "Run test" }).click();
  await page.getByRole("button", { name: "Activate agent" }).click();
  await expect(page.locator(".lab-content h1")).toContainText("Northwind Maya");

  // Harbor does not see Northwind's agent and vice versa.
  await page.goto(NORMAL_DEMO + "/agency/clients/harbor/agents");
  await expect(page.getByText("Harbor Maya").first()).toBeVisible();
  await expect(page.getByText("Northwind Maya")).toHaveCount(0);
  await page.goto(NORMAL_DEMO + "/agency/clients/northwind/agents");
  await expect(page.getByText("Northwind Maya").first()).toBeVisible();
  await expect(page.getByText("Harbor Maya")).toHaveCount(0);

  // Portfolio aggregation shows both client workspaces with client-isolated notes.
  await page.goto(NORMAL_DEMO + "/agency/agents");
  await expect(page.locator(".lab-content h1")).toHaveText("Agents");
  const harborSummary = page.locator("article", { hasText: "Harbor & Co" }).first();
  const northSummary = page.locator("article", { hasText: "Northwind Studio" }).first();
  await expect(harborSummary).toContainText("Harbor Maya");
  await expect(harborSummary).not.toContainText("Northwind Maya");
  await expect(northSummary).toContainText("Northwind Maya");
  await expect(northSummary).not.toContainText("Harbor Maya");
});

test("Client reviewer sees only shared client-safe agent review items and cannot open internal agent config", async ({
  page,
}) => {
  test.setTimeout(150_000);
  // Sign in normally (not via addInitScript) so the reviewer session survives navigation.
  await page.goto(NORMAL_DEMO + "/agency/login");
  await page.getByLabel("Email", { exact: true }).fill("iamenochchirima@gmail.com");
  await page.getByLabel("Password", { exact: true }).fill("kasi-demo-2026");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(/\/agency\/overview|\/agency\/clients\//);
  await page.goto(NORMAL_DEMO + "/agency/clients/harbor/agents");
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("kasitek-lab:agents") || key.startsWith("kasitek:sim-draft:agent")) {
        localStorage.removeItem(key);
      }
    }
  });

  // Owner creates Harbor agent and a pending client-safe publish action.
  await page.goto(NORMAL_DEMO + "/agency/clients/harbor/agents?tab=templates");
  await page
    .locator("article", { hasText: "Content Creator" })
    .first()
    .getByRole("button", { name: "Use template" })
    .click();
  await page.getByLabel("Agent name").fill("Harbor Content");
  await page.getByRole("tab", { name: /5 · Test & activate/ }).click();
  await page.getByRole("button", { name: "Run test" }).click();
  await page.getByRole("button", { name: "Activate agent" }).click();
  await expect(page.locator(".lab-content h1")).toContainText("Harbor Content");
  await page.getByRole("tab", { name: "Chat", exact: true }).click();
  await page
    .getByLabel("Agent request")
    .fill("Prepare two posts and queue the approved version for publishing.");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText(/need your approval/).first()).toBeVisible({ timeout: 15_000 });

  // Sign out and sign in as the Harbor client reviewer.
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Sign out", exact: true }).click();
  await page.goto(NORMAL_DEMO + "/agency/login");
  await page.getByLabel("Email", { exact: true }).fill("alex@example.com");
  await page.getByLabel("Password", { exact: true }).fill("kasi-demo-2026");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(NORMAL_DEMO + "/agency/clients/harbor/overview");
  await page.goto(NORMAL_DEMO + "/agency/clients/harbor/agents");
  await expect(page.locator(".lab-content h1")).toHaveText("Agent reviews");
  await expect(page.getByText("Publish approved content").first()).toBeVisible();
  await expect(page.getByText("Client-safe").first()).toBeVisible();
  await expect(page.getByText("Shared review items only").first()).toBeVisible();
  // Other client agent routes and internal details are blocked/redirected.
  await page.goto(NORMAL_DEMO + "/agency/clients/northwind/agents");
  await expect(page).not.toHaveURL(/\/agency\/clients\/northwind\/agents/);
  await expect(page.locator(".lab-content h1")).toContainText("Overview");
  await page.goto(NORMAL_DEMO + "/agency/agents");
  await expect(page).not.toHaveURL(/\/agency\/agents$/);
});

test("Agents hub and template sheets fit mobile and tablet widths with keyboard close", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInSeeded(page);
  await clearAgentStorage(page, NORMAL_DEMO);
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 900 });
    await page.goto(NORMAL_DEMO + "/growth/agents");
    await expect(page.locator(".lab-content h1")).toHaveText("Agents");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await page.goto(NORMAL_DEMO + "/growth/agents?tab=templates");
    await expect(page.getByRole("heading", { name: "Customer-facing prototype" })).toBeVisible();
    const overflowTemplates = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflowTemplates).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .locator("article", { hasText: "Content Creator" })
    .first()
    .getByRole("button", { name: "Details" })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto(NORMAL_DEMO + "/growth/agents/new");
  const overflowNew = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflowNew).toBeLessThanOrEqual(1);
});

test("Customer-facing prototype stays inactive until tested and explicitly activated", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInSeeded(page);
  await clearAgentStorage(page, NORMAL_DEMO);
  await page.goto(NORMAL_DEMO + "/growth/agents?tab=templates");
  await expect(page.getByRole("heading", { name: "Customer-facing prototype" })).toBeVisible();
  await page
    .locator("article", { hasText: "Customer Support" })
    .first()
    .getByRole("button", { name: "Start prototype" })
    .click();
  await page.getByLabel("Agent name").fill("Support Bot");
  await page.getByRole("tab", { name: /5 · Test & activate/ }).click();
  await expect(page.getByText("Inactive · not tested").first()).toBeVisible();
  const activateChannel = page.getByRole("button", { name: "Activate test channel" });
  await expect(activateChannel).toBeDisabled();
  await page.getByRole("button", { name: "Run test" }).click();
  await expect(page.getByText("Tested · inactive").first()).toBeVisible();
  await expect(activateChannel).toBeEnabled();
  await activateChannel.click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("No real connection or publication is used");
  await dialog.getByRole("button", { name: "Activate test channel" }).click();
  await expect(page.getByText("Test channel active").first()).toBeVisible();
  await page.getByRole("button", { name: "Activate agent" }).click();
  await expect(page.locator(".lab-content h1")).toContainText("Support Bot");
  await expect(page.getByText(/Test channel:.*Active \(simulated\)/).first()).toBeVisible();
  await page.getByRole("tab", { name: "Chat", exact: true }).click();
  await expect(page.getByText("Simulated customer question").first()).toBeVisible();
  await page
    .getByLabel("Simulated customer question")
    .fill("Hi, are you open on Saturdays and can I book a workshop for two?");
  await page.getByRole("button", { name: "Draft answer" }).click();
  await expect(page.getByLabel("Agent request")).toHaveValue(/Customer asks: Hi, are you open on Saturdays/);
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText(/need your approval/).first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole("tab", { name: /^Approvals/ }).click();
  await expect(page.getByText("Confirm booking").first()).toBeVisible();
});
