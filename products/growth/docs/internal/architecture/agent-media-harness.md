---
title: Agent media boundaries
owner: engineering
last_reviewed: 2026-10-23
---

> **Superseded (2026-12-15).** This document describes the legacy in-repo Agents/Evals
> integration retired by Plan 01. Its services, routes, MCP/OAuth endpoints and runtime bindings
> are no longer in this repository. The independent Agents platform owns its own implementation.
> Retain this file as historical evidence; see [Agents and Evals retirement](../../../../docs/operations/agents-evals-retirement.md).

# Agent media boundaries

Growth owns its ContentMediaAsset records and ordinary publishing/Inbox media operations.
An embedded execution task receives only product-authorized context and results through the
current typed Growth action API. A media ID or provider URL in model text is not access authority.

The old AgentResponse@1, installation media handlers and Growth customer-widget previews are
removed. Growth's text assistant does not silently expose personal uploads or customer attachments.

Standalone Agents owns its own artifact and customer-channel adapters. Current support is
recorded in its [source boundary](https://github.com/Kasitek-Labs/kastek/blob/main/products/agents/docs/source-boundary.md).
