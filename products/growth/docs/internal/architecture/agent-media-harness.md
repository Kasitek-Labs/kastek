---
title: Agent media boundaries
owner: engineering
last_reviewed: 2026-10-23
---

# Agent media boundaries

Growth owns its ContentMediaAsset records and ordinary publishing/Inbox media operations.
An embedded execution task receives only product-authorized context and results through the
current typed Growth action API. A media ID or provider URL in model text is not access authority.

The old AgentResponse@1, installation media handlers and Growth customer-widget previews are
removed. Growth's text assistant does not silently expose personal uploads or customer attachments.

Agent Server owns its own artifact and customer-channel adapters in the independent
[`Kasitek-Labs/agents`](https://github.com/Kasitek-Labs/agents) repository. Its documentation
records current media and channel support; the former `products/agents/` source is retired from
this monorepo.
