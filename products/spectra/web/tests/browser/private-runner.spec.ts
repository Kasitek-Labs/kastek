import { expect, test, type Page } from "@playwright/test";
import { apiJson, shot } from "./artifacts";

async function signIn(page: Page, email: string, name: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Display name").fill(name);
  await page.getByRole("button", { name: "Continue to workspace" }).click();
  await page.waitForURL("**/overview");
}

test("private runner boundary UI shows outbound inputs, returned results and partial revoke without managed fallback", async ({ page }) => {
  const stamp = Date.now();
  const runnerId = `partial-ui-runner-${stamp}`;
  await signIn(page, `private.runner.${stamp}@example.com`, "Private Runner Browser");
  const session = await apiJson<{ workspaces: Array<{ id: string }> }>(page, "/api/session");
  const workspaceId = session.body.workspaces[0]!.id;
  const base = `/api/workspaces/${workspaceId}`;
  const suites = await apiJson<{ suites: Array<{ id: string }> }>(page, `${base}/suites`);
  const targets = await apiJson<{ targets: Array<{ id: string; config?: { variant?: string } }> }>(page, `${base}/targets`);
  const suiteId = suites.body.suites[0]!.id;
  const goodTargetId = targets.body.targets.find((target) => target.config?.variant === "good")!.id;

  const createdRunner = await apiJson<{ pairingToken: string }>(page, `${base}/runners`, {
    method: "POST",
    body: { id: runnerId, name: "Partial UI runner" },
  });
  expect(createdRunner.status).toBe(201);
  const registered = await apiJson<{ grantToken: string; runnerId: string }>(page, "/api/runners/register", {
    method: "POST",
    body: { pairingToken: createdRunner.body.pairingToken, name: "Partial UI runner" },
  });
  expect(registered.status).toBe(200);
  const authHeader = { authorization: `Bearer ${registered.body.grantToken}` };

  const createdRun = await apiJson<{ run: { id: string } }>(page, `${base}/runs`, {
    method: "POST",
    body: { suiteId, targetId: goodTargetId, runnerId, idempotencyKey: `private-ui-${stamp}` },
  });
  expect(createdRun.status).toBe(201);
  const runId = createdRun.body.run.id;

  const firstPoll = await apiJson<{ job: Record<string, any> | null }>(page, "/api/runners/poll", {
    method: "POST",
    headers: authHeader,
    body: { runnerId },
  });
  expect(firstPoll.status).toBe(200);
  const firstJob = firstPoll.body.job!;
  expect(firstJob.trialId).toBeTruthy();
  expect(typeof firstJob.input).toBe("string");
  expect(firstJob.credentialMode).toBe("none");
  const firstResult = await apiJson(page, `/api/runners/jobs/${firstJob.trialId}/result`, {
    method: "POST",
    headers: authHeader,
    body: { runId, actual: firstJob.expected, latencyMs: 11, costUsd: 0.001 },
  });
  expect(firstResult.status).toBe(200, JSON.stringify(firstResult.body));

  // Simulate the runner disconnecting mid-run and being revoked before returning the rest.
  const revoked = await apiJson(page, `${base}/runners/${runnerId}/revoke`, {
    method: "POST",
    body: { reason: "Disconnected during browser rehearsal" },
  });
  expect(revoked.status).toBe(200);
  const rejectedPoll = await apiJson(page, "/api/runners/poll", {
    method: "POST",
    headers: authHeader,
    body: { runnerId },
  });
  expect(rejectedPoll.status).toBe(401);
  const partial = await apiJson<{ run: { status: string }; trials: Array<{ id: string; status: string }> }>(page, `${base}/runs/${runId}`);
  expect(partial.body.run.status).not.toBe("completed");
  expect(partial.body.trials.filter((trial) => trial.status === "passed")).toHaveLength(1);
  const queued = partial.body.trials.filter((trial) => trial.status === "queued");
  expect(queued).toHaveLength(2);
  const rejectedUpload = await apiJson(page, `/api/runners/jobs/${queued[0]!.id}/result`, {
    method: "POST",
    headers: authHeader,
    body: { runId, actual: "late result" },
  });
  expect(rejectedUpload.status).toBe(401);
  // Wait briefly: embedded managed workers must not claim the remaining private trials.
  await page.waitForTimeout(1200);
  const afterWait = await apiJson<{ run: { status: string }; trials: Array<{ status: string }> }>(page, `${base}/runs/${runId}`);
  expect(afterWait.body.trials.filter((trial) => trial.status === "queued")).toHaveLength(2);
  expect(afterWait.body.trials.filter((trial) => trial.status === "passed")).toHaveLength(1);

  await page.goto(`/runs/${runId}`);
  await page.getByTestId("private-runner-boundary").waitFor();
  const boundary = page.getByTestId("private-runner-boundary");
  const boundaryText = await boundary.innerText();
  expect(boundaryText).toContain(runnerId);
  expect(boundaryText).toContain("Inputs leaving the workspace");
  expect(boundaryText).toContain("Stays local to the runner");
  expect(boundaryText).toContain("Results returning");
  expect(boundaryText).toContain("No managed fallback");
  expect(boundaryText).toContain("SPECTRA_RUNNER_SECRET_*");
  await expect(page.locator(".trial-card.trial-passed")).toHaveCount(1);
  await page.reload();
  await page.getByTestId("private-runner-boundary").waitFor();
  await expect(page.locator(".trial-card.trial-passed")).toHaveCount(1);
  const afterReload = await apiJson<{ trials: Array<{ status: string }> }>(page, `${base}/runs/${runId}`);
  expect(afterReload.body.trials.filter((trial) => trial.status === "queued")).toHaveLength(2);
  await shot(page, "private-runner-01-boundary");

  await page.getByRole("link", { name: "Connections & runners" }).click();
  await page.waitForURL("**/connections");
  const runnerRow = page.locator(".data-table tbody tr", { hasText: runnerId });
  await runnerRow.waitFor();
  await runnerRow.getByText("revoked").first().waitFor();
  await runnerRow.getByRole("button", { name: "Inputs & results" }).click();
  const jobPanel = page.getByTestId(`runner-boundary-${runnerId}`);
  await jobPanel.waitFor();
  const jobsText = await jobPanel.innerText();
  expect(jobsText).toContain("Leaves the workspace");
  expect(jobsText).toContain("Stays local to the runner");
  expect(jobsText).toContain("Returns to the workspace");
  expect(jobsText).toContain("Leaving:");
  expect(jobsText).toContain("Returned:");
  expect(jobsText).toContain(String(firstJob.input));
  expect(jobsText).toContain("Hello! How can I help?");
  expect(jobsText).toContain("passed");
  expect(jobsText).toContain("Awaiting result from the runner");
  expect(jobsText).toContain("No managed fallback");
  expect(await jobPanel.locator("[data-testid='runner-job-returned']").count()).toBe(1);
  expect(await jobPanel.locator("[data-testid='runner-job-outbound']").count()).toBe(3);
  await shot(page, "private-runner-02-job-boundary");
});
