---
title: Approvals and reviews
description: Find pending approvals in Nexus and understand what happens after a decision.
---

# Approvals and reviews

Some agent actions wait for a person before they continue. Approvals appear in the shared Agent Server workspace so a reviewer can inspect the proposed action and decide.

## Prerequisites

- A connected Agent Server with an agent that requests review for an action.
- A workspace role that can review approvals on that server.

## Review a pending approval

1. Open the connected server workspace.
2. Select **Approvals**, or select the pending approvals card on the Overview.
3. Open the approval to see the requested action, the agent and the context the server recorded.
4. Approve or reject the action according to your team's policy.

**Expected result:** the approval leaves the pending list and the server continues or stops the run according to your decision.

## Before you approve

- Confirm the action, target and any external side effect match what you expect.
- Check the agent and workspace shown on the approval.
- If the request includes customer content or a payment, confirm your team is allowed to proceed.
- If something looks wrong, reject it and inspect the run in [Agents and runs](/nexus/agents-and-runs/).

## Recovery

| Symptom | What to check |
| --- | --- |
| No approvals are listed | The server may have none pending. Confirm the run is actually waiting for review on the Agent Server. |
| Approval decision fails | Check that you still have permission on the server and that the approval has not already been resolved or expired. |
| Run did not continue after approval | Open the run activity to see whether the next step failed or needs another input. |

Approvals are stored by the Agent Server. Nexus displays the server's approval queue and passes your decision back to it.
