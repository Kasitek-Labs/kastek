---
title: Customer conversation ownership
owner: engineering
last_reviewed: 2026-10-23
---

# Customer conversation ownership

Agent Server deployments from the independent
[`Kasitek-Labs/agents`](https://github.com/Kasitek-Labs/agents) repository own customer agent
deployments and automation/human ownership in their shared Inbox. Its documentation describes the
supported handoff transitions and delivery checks.

Growth's human Inbox remains a Growth business function. Its provider ingress, messages,
attachments, receipts and staff replies do not dispatch agent work through the removed
installation bridge. Connect customer automation through an explicit Agent Server deployment
instead. The former standalone `products/agents/` source is retired from this monorepo.

The Growth general assistant is a staff feature with Growth-scoped permissions. It does not
automatically join a customer conversation or inherit a customer channel's authority.
