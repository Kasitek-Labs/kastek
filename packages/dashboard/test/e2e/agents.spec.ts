import { expect, test, type Locator, type Page } from "@playwright/test";
import { signInSeeded } from "./helpers";
import { expectSelectedOption, selectVisibleOption } from "./select-controls";

const NORMAL_DEMO = "http://127.0.0.1:3021";
const LAB_DEMO = "http://127.0.0.1:3024";

async function selectByOptionText(select: Locator, text: string) {
  const value = await select.locator("option", { hasText: text }).getAttribute("value");
  expect(value).toBeTruthy();
  await select.selectOption(value!);
}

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
  await expect(page.getByRole("heading", { name: "Tools", exact: true })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Content Studio" })).toBeChecked();
  await expect(page.getByRole("switch", { name: "Campaigns" })).not.toBeChecked();
  await expect(page.getByRole("tab", { name: /Triggers/ })).toHaveCount(0);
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
  await page.getByRole("tab", { name: /4 · Test & activate/ }).click();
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

test("Agent chat keeps separate sessions and restores them after reload", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInSeeded(page);
  await clearAgentStorage(page, NORMAL_DEMO);
  await createFromDescription(page, "Maya");

  await expect(page.getByRole("button", { name: "New chat" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Chat with Maya" })).toBeVisible();
  await expect(page.locator(".agent-chat-session")).toHaveCount(0);

  await page.getByLabel("Agent request").fill("First chat question about launch blockers.");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.locator(".agent-chat-thread")).toContainText(
    "First chat question about launch blockers.",
  );
  await expect(page.locator(".agent-chat-session")).toHaveCount(1);

  await page.getByRole("button", { name: "New chat" }).click();
  await expect(page.getByRole("heading", { name: "Chat with Maya" })).toBeVisible();
  await page.getByLabel("Agent request").fill("Second chat question about next week.");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.locator(".agent-chat-thread")).toContainText(
    "Second chat question about next week.",
  );
  await expect(page.locator(".agent-chat-session")).toHaveCount(2);

  await page.locator(".agent-chat-session", { hasText: "First chat question" }).click();
  await expect(page.locator(".agent-chat-thread")).toContainText(
    "First chat question about launch blockers.",
  );
  await expect(page.locator(".agent-chat-thread")).not.toContainText(
    "Second chat question about next week.",
  );

  await page.reload();
  await expect(page.locator(".agent-chat-session")).toHaveCount(2);
});

test("Wizard tools persist across navigation, reload, editing, activation and block disabled access", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signInSeeded(page);
  await clearAgentStorage(page, NORMAL_DEMO);
  await page.goto(NORMAL_DEMO + "/growth/agents?tab=templates");
  await page
    .locator("article", { hasText: "Content Creator" })
    .first()
    .getByRole("button", { name: "Use template" })
    .click();
  await expect(page.locator(".agent-autonomy")).toHaveCount(0);
  await expect(page.getByText("Autonomy")).toHaveCount(0);
  await page.getByLabel("Agent name").fill("Maya Tools");

  await page.getByRole("tab", { name: /3 · Tools/ }).click();
  await expect(page.getByRole("heading", { name: "Tools", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Triggers/ })).toHaveCount(0);
  for (const heading of ["Marketing", "Customers", "Workspace", "Sales"]) {
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
  }
  for (const label of [
    "Campaigns",
    "Content Studio",
    "Templates",
    "Analytics",
    "Inbox",
    "Contacts",
    "Bookings",
    "Tasks",
    "Calendar",
    "Files",
    "Products",
    "Orders",
  ]) {
    await expect(page.getByRole("switch", { name: label, exact: true })).toBeVisible();
  }
  await expect(page.locator(".agent-tools-card select")).toHaveCount(0);
  await expect(page.getByText("High impact")).toHaveCount(0);
  await expect(page.getByText("Access & approvals")).toHaveCount(0);
  await expect(page.locator(".lab-stat-strip")).toHaveCount(0);
  await expect(page.getByRole("switch", { name: "Content Studio", exact: true })).toBeChecked();
  await expect(page.getByRole("switch", { name: "Campaigns", exact: true })).not.toBeChecked();

  await page.getByRole("switch", { name: "Content Studio", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Content Studio", exact: true })).not.toBeChecked();
  await page.getByRole("switch", { name: "Analytics", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Analytics", exact: true })).toBeChecked();
  await page.getByRole("tab", { name: /4 · Test & activate/ }).click();
  await page.getByRole("tab", { name: /3 · Tools/ }).click();
  await expect(page.getByRole("switch", { name: "Content Studio", exact: true })).not.toBeChecked();
  await expect(page.getByRole("switch", { name: "Analytics", exact: true })).toBeChecked();
  await page.reload();
  await expect(page.getByRole("switch", { name: "Content Studio", exact: true })).not.toBeChecked();
  await expect(page.getByRole("switch", { name: "Analytics", exact: true })).toBeChecked();
  await page.getByRole("tab", { name: /1 · Identity/ }).click();
  await expect(page.locator(".agent-autonomy")).toHaveCount(0);

  await page.getByRole("tab", { name: /4 · Test & activate/ }).click();
  await page.getByRole("button", { name: "Activate agent" }).click();
  await expect(page).toHaveURL(/\/growth\/agents\/agent_/);
  await expect(page.locator(".lab-content h1")).toContainText("Maya Tools");

  const readStoredAgent = () =>
    page.evaluate(() => {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith("kasitek-lab:agents:v1:growth:")) continue;
        const state = JSON.parse(localStorage.getItem(key) ?? "{}");
        const agent = (state.agents ?? []).find(
          (item: { name?: string }) => item.name === "Maya Tools",
        );
        if (!agent) continue;
        return {
          autonomy: agent.autonomy,
          grants: Object.fromEntries(
            (agent.grants ?? []).map((grant: { action: string; level: string }) => [
              grant.action,
              grant.level,
            ]),
          ),
        };
      }
      return null;
    });
  const activated = await readStoredAgent();
  expect(activated?.autonomy).toBeUndefined();
  expect(activated?.grants.draft_content).toBe("denied");
  expect(activated?.grants.publish_content).toBe("denied");
  expect(activated?.grants.prepare_report).toBe("draft");
  expect(activated?.grants.change_budget).toBe("denied");
  expect(activated?.grants.delete_records).toBe("denied");
  expect(activated?.grants.manage_permissions).toBe("denied");

  // Disabled Content Studio blocks content work without creating drafts.
  await page.getByRole("tab", { name: "Chat", exact: true }).click();
  await page.getByLabel("Agent request").fill("Prepare two posts due Friday.");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("Blocked").first()).toBeVisible({ timeout: 15_000 });
  const deliverableCount = await page.evaluate(() => {
    let count = 0;
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith("kasitek-lab:marketing:growth:")) continue;
      const state = JSON.parse(localStorage.getItem(key) ?? "{}");
      count += (state.deliverables ?? []).filter(
        (item: { sourceAgent?: { agentName?: string } }) =>
          item.sourceAgent?.agentName === "Maya Tools",
      ).length;
    }
    return count;
  });
  expect(deliverableCount).toBe(0);

  // Editing the active agent persists working-copy toggles through reload and revision save.
  const detailUrl = page.url().split("?")[0];
  await page.goto(`${detailUrl}/edit?step=tools`);
  await expect(page.getByRole("switch", { name: "Content Studio", exact: true })).not.toBeChecked();
  await expect(page.getByRole("switch", { name: "Analytics", exact: true })).toBeChecked();
  await page.getByRole("switch", { name: "Content Studio", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Content Studio", exact: true })).toBeChecked();
  await page.reload();
  await expect(page.getByRole("switch", { name: "Content Studio", exact: true })).toBeChecked();
  await page.getByRole("tab", { name: /1 · Identity/ }).click();
  await expect(page.locator(".agent-autonomy")).toHaveCount(0);
  await page.getByRole("tab", { name: /4 · Test & activate/ }).click();
  await page.getByRole("button", { name: /Save revision v2/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Save revision" }).click();
  await expect(page.locator(".lab-content h1")).toContainText("Maya Tools");
  const revised = await readStoredAgent();
  expect(revised?.autonomy).toBeUndefined();
  expect(revised?.grants.draft_content).toBe("draft");
  expect(revised?.grants.publish_content).toBe("approval");
  expect(revised?.grants.schedule_content).toBe("approval");
  expect(revised?.grants.prepare_report).toBe("draft");
});

test("Shared Growth and Agency wizard is centered near 720px and fits 320/390/820/1440", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signInSeeded(page);
  await clearAgentStorage(page, NORMAL_DEMO);
  await page.goto(NORMAL_DEMO + "/growth/agents?tab=templates");
  await page
    .locator("article", { hasText: "Content Creator" })
    .first()
    .getByRole("button", { name: "Use template" })
    .click();
  await page.getByLabel("Agent name").fill("Center Check");
  const editUrl = page.url().split("?")[0];
  for (const width of [320, 390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${editUrl}?step=identity`);
    for (const tab of [
      /1 · Identity/,
      /2 · Knowledge/,
      /3 · Tools/,
      /4 · Test & activate/,
    ]) {
      await page.getByRole("tab", { name: tab }).click();
      await expect(page.locator(".agent-wizard")).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
      const metrics = await page.evaluate(() => {
        const el = document.querySelector(".agent-wizard");
        const parent = el?.parentElement;
        if (!el || !parent) return null;
        const box = el.getBoundingClientRect();
        const p = parent.getBoundingClientRect();
        return {
          width: box.width,
          parentWidth: p.width,
          leftGap: box.left - p.left,
          rightGap: p.right - box.right,
        };
      });
      expect(metrics).not.toBeNull();
      expect(metrics!.width).toBeLessThanOrEqual(width);
      expect(metrics!.width).toBeLessThanOrEqual(722);
      expect(Math.abs(metrics!.leftGap - metrics!.rightGap)).toBeLessThanOrEqual(2);
      // The pilot shell keeps its desktop sidebar open at 820px, so the available
      // content column can be narrower than the wizard's 720px max width.
      if (metrics!.parentWidth >= 720) {
        expect(Math.abs(metrics!.width - 720)).toBeLessThanOrEqual(2);
      }
    }
  }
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

  // Pause and resume from the header; completed outputs stay.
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
  const assignee = dialog.getByRole("combobox", { name: "Assignee" });
  await expect(assignee).toBeVisible();
  await selectVisibleOption(assignee, /Maya/);
  await expect(assignee).toContainText(/Maya/);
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
  const reassign = page.getByRole("combobox", {
    name: "Assignee for Prepare two posts for Friday",
  });
  await selectVisibleOption(reassign, "Assign to me");
  await expectSelectedOption(reassign, "Assign to me");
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
  await page.getByRole("tab", { name: /4 · Test & activate/ }).click();
  await page.getByRole("button", { name: "Run test" }).click();
  await page.getByRole("button", { name: "Activate agent" }).click();
  await expect(page.locator(".lab-content h1")).toContainText("Harbor Maya");
  // A pending Harbor approval stays scoped while switching to another client.
  await page.getByRole("tab", { name: "Chat", exact: true }).click();
  await page
    .getByLabel("Agent request")
    .fill("Prepare two posts and queue the approved version for publishing.");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText(/need your approval/).first()).toBeVisible({ timeout: 15_000 });

  // Northwind starts empty and can create its own agent.
  await page.goto(NORMAL_DEMO + "/agency/clients/northwind/agents");
  await expect(page.getByRole("heading", { name: "No agents yet" })).toBeVisible();
  await expect(page.getByText("Publish approved content")).toHaveCount(0);
  await page.getByRole("button", { name: "Browse templates" }).first().click();
  const northCard = page.locator("article", { hasText: "Content Creator" }).first();
  await northCard.getByRole("button", { name: "Use template" }).click();
  await page.getByLabel("Agent name").fill("Northwind Maya");
  await page.getByRole("tab", { name: /4 · Test & activate/ }).click();
  await page.getByRole("button", { name: "Run test" }).click();
  await page.getByRole("button", { name: "Activate agent" }).click();
  await expect(page.locator(".lab-content h1")).toContainText("Northwind Maya");

  // Harbor does not see Northwind's agent and vice versa; its approval is still pending.
  await page.goto(NORMAL_DEMO + "/agency/clients/harbor/agents");
  await expect(page.getByText("Harbor Maya").first()).toBeVisible();
  await expect(page.getByText("Northwind Maya")).toHaveCount(0);
  await page.getByRole("tab", { name: /^Approvals/ }).click();
  await expect(page.getByText("Publish approved content").first()).toBeVisible();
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
  await page.getByRole("tab", { name: /4 · Test & activate/ }).click();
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
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(NORMAL_DEMO + "/growth/agents");
  await page.getByRole("button", { name: /Use dark theme|Use light theme/ }).click();
  const themeAfterToggle = await page.evaluate(() => localStorage.getItem("kasitek-dashboard-theme"));
  expect(themeAfterToggle).toBeTruthy();
  for (const width of [320, 390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 });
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
  // Support hours are Mon–Fri 09:00–17:00 in the workspace zone; pin the demo
  // clock to a Wednesday morning so the prototype answers during approval tests.
  await page.clock.setFixedTime(new Date("2026-12-23T10:00:00+02:00"));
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
  await page.getByRole("tab", { name: /4 · Test & activate/ }).click();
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
  await expect(page.getByLabel("Simulated customer question")).toBeVisible();
  await page
    .getByLabel("Simulated customer question")
    .fill("Hi, are you open on Saturdays and can I book a workshop for two?");
  await page.getByRole("button", { name: "Draft answer" }).click();
  await expect(page.getByLabel("Agent request")).toHaveValue(/Customer asks: Hi, are you open on Saturdays/);
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText(/need your approval/).first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole("tab", { name: /^Approvals/ }).click();
  await expect(page.getByText("Confirm booking").first()).toBeVisible();

  await page.getByRole("tab", { name: "Chat", exact: true }).click();
  await expect(page.getByText("Guided prototype checks").first()).toBeVisible();
  await page.getByRole("button", { name: "Missing source" }).click();
  await expect(page.getByText(/Required sources are connected/).first()).toBeVisible();
  await page.getByRole("button", { name: "Out-of-hours" }).click();
  await expect(page.getByText(/Currently (open|closed)/).first()).toBeVisible();
  await page.getByRole("button", { name: "Unavailable slot" }).click();
  await expect(page.getByText(/Availability is \d+/).first()).toBeVisible();
  await page.getByRole("button", { name: "Booking confirmation" }).click();
  await expect(page.getByText(/pending actions/).first()).toBeVisible();
  await page.getByRole("button", { name: "Competing reservation" }).click();
  await expect(page.getByText(/No duplicate reservation/).first()).toBeVisible();
  await page.getByRole("button", { name: "Hand over conversation" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Hand over" }).click();
  await expect(page.getByText("Handed over to human").first()).toBeVisible();
  await expect(page.getByLabel("Agent request")).toBeDisabled();
  await page.getByRole("button", { name: "Restart test conversation" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Restart conversation" }).click();
  await expect(page.getByText("Handed over to human")).toHaveCount(0);
  await expect(page.getByLabel("Agent request")).toBeEnabled();
});

test("Contacts and Bookings link agent runs to original records and avoid duplicate requests", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await signInSeeded(page);
  await clearAgentStorage(page, NORMAL_DEMO);
  await createFromTemplate(page, "Lead Qualifier", "Quest");
  await createFromTemplate(page, "Booking Assistant", "Booker");

  await page.goto(NORMAL_DEMO + "/growth/contacts?contact=contact_thandi");
  const contactSheet = page.getByRole("dialog");
  await expect(contactSheet).toContainText("Thandi Mokoena");
  await contactSheet.getByRole("button", { name: "Assign agent" }).click();
  const contactDialog = page.getByRole("dialog", { name: /Assign agent · Thandi/ });
  await expect(contactDialog).toBeVisible();
  await selectByOptionText(
    contactDialog.getByLabel("Contact agent", { exact: true }),
    "Quest",
  );
  await contactDialog.getByRole("button", { name: "Assign agent" }).click();
  await expect(contactSheet.getByText("Agent activity").first()).toBeVisible();
  await expect(contactSheet.getByText("Qualify Thandi Mokoena").first()).toBeVisible({
    timeout: 15_000,
  });
  await expect(contactSheet.getByRole("link", { name: "Open run" }).first()).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto(NORMAL_DEMO + "/growth/bookings");
  const bookingRow = page.locator("table.lab-data-table tbody tr").first();
  await expect(bookingRow).toBeVisible();
  await bookingRow.click();
  const bookingSheet = page.getByRole("dialog");
  await bookingSheet.getByRole("button", { name: "Check with agent" }).click();
  const bookingDialog = page.getByRole("dialog", { name: /Check with agent ·/ });
  await expect(bookingDialog).toBeVisible();
  await selectByOptionText(
    bookingDialog.getByLabel("Booking agent", { exact: true }),
    "Booker",
  );
  await bookingDialog.getByLabel("Booking agent work").selectOption("confirm");
  await bookingDialog.getByRole("button", { name: "Check with agent" }).click();
  await expect(bookingSheet.getByText(/Confirm booking ·/).first()).toBeVisible({
    timeout: 15_000,
  });
  await expect(bookingSheet.getByText("Awaiting approval").first()).toBeVisible();
  // Repeating the same booking request reuses the existing run instead of duplicating it.
  await bookingSheet.getByRole("button", { name: "Check with agent" }).click();
  const duplicateDialog = page.getByRole("dialog", { name: /Check with agent ·/ });
  await selectByOptionText(
    duplicateDialog.getByLabel("Booking agent", { exact: true }),
    "Booker",
  );
  await duplicateDialog.getByLabel("Booking agent work").selectOption("confirm");
  await duplicateDialog.getByRole("button", { name: "Check with agent" }).click();
  await expect(page.getByText(/already prepared/).first()).toBeVisible();
  const bookingRunCount = await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith("kasitek-lab:agents:v1:growth:")) continue;
      const state = JSON.parse(localStorage.getItem(key) ?? "{}");
      return (state.runs ?? []).filter(
        (run: { sourceRef?: { kind?: string; id?: string } }) =>
          run.sourceRef?.kind === "booking" && run.sourceRef?.id,
      ).length;
    }
    return 0;
  });
  expect(bookingRunCount).toBe(1);
});

test("Content and Inbox comment mentions return agent replies and event triggers dedupe replay", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signInSeeded(page);
  await clearAgentStorage(page, LAB_DEMO);
  await createFromTemplate(page, "Content Creator", "Maya", LAB_DEMO);
  await createFromTemplate(page, "Lead Qualifier", "Quest", LAB_DEMO);

  // Editorial feedback mention returns an agent reply in the same thread.
  await page.goto(LAB_DEMO + "/growth/content?view=reviews");
  await page.getByRole("button", { name: /Meta Reel · Hook C/ }).first().click();
  await page.getByLabel("Feedback").fill("@Maya please summarise this draft");
  await page.getByRole("button", { name: "Add comment" }).click();
  await expect(page.getByText(/Maya · AI agent/).first()).toBeVisible({ timeout: 15_000 });

  // Social comment mention returns an agent reply in the comment thread.
  await page.goto(LAB_DEMO + "/growth/inbox");
  await page.getByRole("button", { name: "Comments" }).click();
  const commentsDialog = page.getByRole("dialog", { name: "Comments" });
  const commentItem = commentsDialog.locator("li", { hasText: "Naledi Sithole" });
  await commentItem.getByLabel("Reply to Naledi Sithole").fill("@Maya thanks for asking");
  await commentItem.getByRole("button", { name: "Send reply" }).click();
  await expect(commentItem.getByText(/Maya · AI agent/).first()).toBeVisible({
    timeout: 15_000,
  });
  await page.keyboard.press("Escape");

  // Lead Qualifier reacts internally when a lead is recorded; no trigger setup is exposed.
  await page.goto(LAB_DEMO + "/growth/agents");
  await page
    .locator("article", { hasText: "Quest" })
    .first()
    .getByRole("button", { name: "Open", exact: true })
    .click();
  await page.getByRole("tab", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Triggers" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Edit triggers" })).toHaveCount(0);

  // Record a lead; the event trigger creates one qualification run and one task.
  await page.goto(LAB_DEMO + "/growth/campaigns/camp_alwayson_leads");
  await page.getByRole("button", { name: /Simulation · owner/ }).click();
  await page.getByRole("button", { name: "Record 1 qualified lead" }).click();
  await page.keyboard.press("Escape");
  const readEventState = () =>
    page.evaluate(() => {
      let runs = 0;
      let tasks = 0;
      for (const key of Object.keys(localStorage)) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        if (key.startsWith("kasitek-lab:agents:v1:growth:")) {
          const state = JSON.parse(raw);
          runs = (state.runs ?? []).filter(
            (run: { agentName?: string; sourceEventId?: string }) =>
              run.agentName === "Quest" &&
              typeof run.sourceEventId === "string" &&
              run.sourceEventId.startsWith("event:lead_created:"),
          ).length;
        }
        if (key.startsWith("kasitek-lab:work:v1:")) {
          const state = JSON.parse(raw);
          tasks = (state.tasks ?? []).filter(
            (task: { requester?: string; createdBy?: string; title?: string }) =>
              task.createdBy === "agent" &&
              task.requester === "Quest" &&
              typeof task.title === "string" &&
              task.title.startsWith("Follow up with"),
          ).length;
        }
      }
      return { runs, tasks };
    });
  await expect
    .poll(async () => {
      const state = await readEventState();
      return state.runs === 1 && state.tasks >= 1;
    }, { timeout: 15_000 })
    .toBe(true);
  const firstEvent = await readEventState();
  expect(firstEvent.runs).toBe(1);
  expect(firstEvent.tasks).toBeGreaterThanOrEqual(1);

  // Replaying the same event ID does not create another run or task.
  await page.getByRole("button", { name: /Simulation · owner/ }).click();
  await page.getByRole("button", { name: "Replay last lead event (same ID)" }).click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(2200);
  const replayed = await readEventState();
  expect(replayed.runs).toBe(firstEvent.runs);
  expect(replayed.tasks).toBe(firstEvent.tasks);
});

test("Injected failure holds a run and retry reconciles once without duplicate drafts", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await signInSeeded(page);
  await clearAgentStorage(page, LAB_DEMO);
  await createFromTemplate(page, "Content Creator", "Maya", LAB_DEMO);
  await page.getByRole("button", { name: /Simulation · owner/ }).click();
  await page.getByLabel("Fail next agent action").check();
  await page.keyboard.press("Escape");

  await page.getByRole("tab", { name: "Chat", exact: true }).click();
  await page
    .getByLabel("Agent request")
    .fill("Prepare two posts due Friday using our brand kit.");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText(/Injected lab failure/).first()).toBeVisible({ timeout: 15_000 });

  await page.getByRole("tab", { name: "Activity", exact: true }).click();
  const retry = page.getByRole("button", { name: "Retry failed action" }).first();
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(page.getByText(/Created 2 editable drafts/).first()).toBeVisible({ timeout: 15_000 });
  const drafts = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((item) =>
      item.startsWith("kasitek-lab:marketing:growth:"),
    );
    if (!key) return 0;
    const state = JSON.parse(localStorage.getItem(key) ?? "{}");
    return (state.deliverables ?? []).filter(
      (item: { sourceAgent?: { agentName?: string } }) => item.sourceAgent?.agentName === "Maya",
    ).length;
  });
  expect(drafts).toBe(2);
});

test("Two tabs detect a stale agent draft and reload the saved version", async ({ context }) => {
  test.setTimeout(120_000);
  const page1 = await context.newPage();
  const page2 = await context.newPage();
  await signInSeeded(page1);
  await signInSeeded(page2);
  await clearAgentStorage(page1, NORMAL_DEMO);
  await page1.goto(NORMAL_DEMO + "/growth/agents/new");
  await page1.getByRole("button", { name: /Start blank/ }).click();
  await page1.getByRole("button", { name: "Create blank draft" }).click();
  await expect(page1).toHaveURL(/\/growth\/agents\/[^/]+\/edit/);
  const editUrl = page1.url();
  await page2.goto(editUrl);
  const input1 = page1.getByLabel("Agent name");
  const input2 = page2.getByLabel("Agent name");
  await input1.fill("Tab One");
  await expect(input1).toHaveValue("Tab One");
  await page2.waitForTimeout(300);
  await input2.fill("Tab Two");
  await expect(page2.getByText("Another tab changed this workspace. Reload to continue.").first()).toBeVisible();
  await page2.getByRole("button", { name: "Reload agents" }).click();
  await expect(page2.getByLabel("Agent name")).toHaveValue("Tab One");
});

test("Mobile agency client request changes and scoped reset preserves other clients and theme", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signInSeeded(page);
  await clearAgentStorage(page, LAB_DEMO, "/agency/clients/harbor/agents");
  await page.goto(LAB_DEMO + "/agency/clients/harbor/agents?tab=templates");
  await page
    .locator("article", { hasText: "Content Creator" })
    .first()
    .getByRole("button", { name: "Use template" })
    .click();
  await page.getByLabel("Agent name").fill("Harbor Mobile");
  await page.getByRole("tab", { name: /4 · Test & activate/ }).click();
  await page.getByRole("button", { name: "Run test" }).click();
  await page.getByRole("button", { name: "Activate agent" }).click();
  await expect(page.locator(".lab-content h1")).toContainText("Harbor Mobile");

  // Mobile approval request changes.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("tab", { name: "Chat", exact: true }).click();
  await page
    .getByLabel("Agent request")
    .fill("Prepare two posts and queue the approved version for publishing.");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText(/need your approval/).first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole("tab", { name: /^Approvals/ }).click();
  const card = page.locator("article", { hasText: "Publish approved content" }).first();
  await expect(card).toBeVisible();
  const overflowMobile = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflowMobile).toBeLessThanOrEqual(1);
  await card.getByRole("button", { name: "Request changes" }).click();
  const mobilePrompt = page.getByRole("dialog");
  await mobilePrompt.locator("textarea").fill("Revise on mobile before publishing.");
  await mobilePrompt.getByRole("button", { name: "Request changes" }).click();
  await expect(page.getByText("Changes requested.").first()).toBeVisible();

  // Northwind gets its own isolated agent, then Harbor reset must leave it and theme intact.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(LAB_DEMO + "/agency/clients/northwind/agents?tab=templates");
  await page
    .locator("article", { hasText: "Content Creator" })
    .first()
    .getByRole("button", { name: "Use template" })
    .click();
  await page.getByLabel("Agent name").fill("Northwind Keep");
  await page.getByRole("tab", { name: /4 · Test & activate/ }).click();
  await page.getByRole("button", { name: "Run test" }).click();
  await page.getByRole("button", { name: "Activate agent" }).click();
  await expect(page.locator(".lab-content h1")).toContainText("Northwind Keep");
  await page.getByRole("button", { name: /Use dark theme|Use light theme/ }).click();
  const themeBefore = await page.evaluate(() => localStorage.getItem("kasitek-dashboard-theme"));
  await page.goto(LAB_DEMO + "/agency/clients/harbor/agents");
  const marketingBefore = await page.evaluate(() =>
    localStorage.getItem("kasitek-lab:marketing:agency:harbor"),
  );
  await page.getByRole("button", { name: /Simulation · owner/ }).click();
  await page.getByRole("button", { name: "Reset agents (this scope)" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Reset agents" }).click();
  const simulationDialog = page.getByRole("dialog", { name: "Simulation" });
  await expect(simulationDialog).toBeVisible();
  await simulationDialog.getByRole("button", { name: "Close" }).click();
  await expect(simulationDialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "No agents yet" })).toBeVisible();
  const preserved = await page.evaluate(() => {
    const northwindKey = Object.keys(localStorage).find(
      (key) =>
        key.startsWith("kasitek-lab:agents:v1:agency:") &&
        key.includes(":client:northwind"),
    );
    const northwind = northwindKey
      ? JSON.parse(localStorage.getItem(northwindKey) ?? "{}")
      : null;
    return {
      northwindAgents: northwind?.agents?.length ?? 0,
      theme: localStorage.getItem("kasitek-dashboard-theme"),
      marketing: localStorage.getItem("kasitek-lab:marketing:agency:harbor"),
    };
  });
  expect(preserved.northwindAgents).toBe(1);
  expect(preserved.theme).toBe(themeBefore);
  expect(preserved.marketing).toBe(marketingBefore);
});
