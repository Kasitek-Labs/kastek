---
title: Usage and entitlements
description: Check metered usage and plan features for a Nexus workspace.
---

# Usage and entitlements

The **Usage** page shows metered usage for the current period and the plan attached to the workspace.

## What the page shows

**This period**

- Each recorded usage metric and its unit.
- The total for the period.
- The period start date when there is no usage yet.

**Plan**

- Whether the billing service is connected.
- The plan name, when configured.
- Enabled plan features, when configured.

## Check your usage

1. Open **Usage** from the Nexus navigation.
2. Review the metrics for the current period.
3. Compare the listed plan features with what your workspace expects.

If the plan panel says **Billing not configured**, Nexus is not connected to a billing service for this workspace. Usage may still be recorded, but plan entitlements are not available from Nexus.

## Common questions

**No usage recorded yet.** The period has no metered events, or usage aggregation has not received events from connected servers.

**Plan shows None.** The billing service is not connected or has not returned an entitlement snapshot for this workspace.

**Usage does not match the server.** Nexus aggregates usage reported by connected servers. Check the Agent Server's own usage view and confirm the server connection is healthy.

For billing changes, see [Platform billing and plans](/platform/billing/).
