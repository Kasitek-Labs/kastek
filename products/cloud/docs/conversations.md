# Nexus Conversations — observability and basic management

**Agreed product plan · 1 January 2027 · First release covers phases 1–4**

Nexus is where you manage your AI workforce. Ripple is where you manage customer relationships and bring your team into conversations alongside AI.

A business owner who deploys a support agent on a website, WhatsApp or Messenger should be able to open Nexus and understand who is talking to the agent, what customers need, where the agent struggles and what it costs to serve them. They should be able to do this without connecting Ripple or learning how to read an execution trace.

This document records the agreed direction, including ideas for later releases. The examples use illustrative data.

## 1. Nexus navigation

Give **Conversations** its own top-level navigation item. A customer might exchange a dozen messages with an agent in a single conversation. The business owner should see that exchange as one thread and be able to investigate individual runs when needed.

| Section | Purpose |
| --- | --- |
| Agents | Build and configure agents |
| Conversations | Understand and review customer interactions |
| Activity | Inspect runs, execution traces and operational issues |
| Knowledge | Manage what agents know |
| Connections | Manage integrations |

Each agent also gets a **Conversations** tab that opens the same experience scoped to that agent.

## 2. The conversations experience

Start with **Overview** and **All conversations**. Add **Insights** in phase 5.

### Overview

Give operators a date range selector and filters for agent and channel. Show the current scope clearly so they can tell whether they're looking at one agent or the whole workspace.

| Metric | What it tells the operator |
| --- | --- |
| Total conversations | How many customer threads had activity in the selected period? |
| Unique visitors | How many distinct visitors can we identify within the limits of each channel? |
| Messages exchanged | How much interaction happened inside those threads? |
| Median first response time | How long did customers typically wait for the first response? |
| Unanswered conversations | Where might a customer still be waiting for a reply? |
| Failed deliveries | Where did a reply fail to reach the customer? |
| Average cost per conversation | What does it cost to handle a customer thread? |
| Handover requests | How often do customers need human help? Add when request tracking is reliable. |

Below the headline metrics, show conversation volume over time, channel distribution with product logos, a comparison of agents, busiest days and hours, and recent conversations requiring attention.

Make the dashboard interactive. Selecting **Unanswered conversations** should open those exact threads in **All conversations**, preserving the date range, agent and channel filters. Selecting a channel or an agent should let the operator narrow the same view.

Before shipping, define the waiting threshold for unanswered messages, the timestamps used for first response and the coverage of cost data. Keep missing data distinct from zero. Anonymous website visitors may be identifiable only within a session. Avoid counting them as verified individuals across channels.

### All conversations

Use a familiar messaging layout with a searchable list, a transcript and a collapsible details panel.

```text
 Conversations                         All agents ▾   Last 7 days ▾

 Overview    All conversations    Insights

 ┌───────────────────────┬────────────────────────────┬──────────────────┐
 │ Search conversations  │ Website visitor #284       │ Details          │
 │                       │ Lina · Website             │                  │
 │ All  ·  Needs review  │                            │ Agent            │
 │                       │                            │ Lina             │
 │ Website visitor #284  │  Hi, do you build custom   │                  │
 │ Do you build custom…  │  AI agents?                │ Channel          │
 │ Lina           2m     │                            │ Website          │
 │                       │      Yes, we do. What kind │                  │
 │ WhatsApp              │      of workflow are you   │ Messages         │
 │ I'm having trouble…   │      looking to automate?  │ 12               │
 │ Support        8m     │                            │                  │
 │                       │  Customer support for my   │ Response time    │
 │ Messenger             │  online store.             │ 1.8s             │
 │ What are your prices? │                            │                  │
 │ Sales         14m     │                            │ Cost             │
 │                       │                            │ $0.024           │
 │                       │                            │                  │
 │                       │                            │ View runs ↗      │
 └───────────────────────┴────────────────────────────┴──────────────────┘
```

Let operators search and filter by agent, channel, specific channel connection, date range, conversation status, delivery failure, unanswered messages and review flags. A team with two Facebook Pages should be able to isolate one Page.

Show the customer-facing exchange in order, with timestamps, available attachments and delivery indicators. If a reply failed, make that clear so the operator knows what the customer may have missed.

Give each assistant response a discreet **Inspect run** action. An authorized operator should be able to move from a poor answer to its execution trace, knowledge retrieval and tool calls. **View runs** opens the execution history for the whole conversation.

### Insights — phase 5

Help operators find patterns across conversations and act on them.

- What are customers asking most frequently? Which topics are growing?
- Which questions couldn't the agent answer? What knowledge is missing?
- Which conversations went poorly? Where does the agent repeatedly fail?
- Which conversations suggest a sales opportunity?

For example, an insight might say:

> 23 customers asked about international shipping this week. Your agent couldn't provide a definitive answer in 16 of those conversations. Consider adding your international shipping policy to its knowledge base.

Offer **Review conversations** and **Add knowledge** alongside the finding. Operators can check the underlying exchanges before changing what the agent knows. AI-generated summaries can help them prioritize longer threads.

## 3. Basic conversation management

Nexus should let operators manage review work independently. Ripple should handle the work of serving customers as a team.

| Capability | Nexus | Ripple |
| --- | :---: | :---: |
| View conversations | ✓ | ✓ |
| Search and filter | ✓ | ✓ |
| Conversation analytics | ✓ | ✓ |
| Flag for review | ✓ | ✓ |
| Mark reviewed | ✓ | ✓ |
| Archive conversations | ✓ | ✓ |
| Inspect AI execution | ✓ | — |
| Analyse knowledge gaps | ✓ | — |
| Inspect costs and token usage | ✓ | — |
| Pause and resume automation, once supported | ✓ | ✓ |
| Human takeover and replies | — | ✓ |
| Team assignments | — | ✓ |
| Shared team inbox | — | ✓ |
| Internal notes and mentions | — | ✓ |
| Customer profiles and CRM | — | ✓ |
| SLA management | — | ✓ |
| Follow-ups and campaigns | — | ✓ |
| Team performance analytics | — | ✓ |

This table describes intended product scope. **Reviewed** means an operator examined the conversation. The customer may still need help. Keep review state separate from customer resolution, delivery status and who controls the conversation.

## 4. Per-agent observability

Within an agent, use **Chat · Configure · Channels · Conversations · Activity · Versions**.

The Conversations tab should reuse the global overview and browser with the agent already selected. Show the agent's conversations across connected channels, channel breakdown, response times, failure rates, conversation costs and flagged interactions.

Later, compare deployed versions. After publishing a change, an operator should be able to investigate whether customer interactions improved. Preserve the link from a response to the version that produced it. A problematic exchange should eventually become a Spectra evaluation case so the team can test the fix before deploying again.

## 5. How Ripple fits commercially

A business starts with Nexus, deploys a support agent on its website and WhatsApp, and monitors the results. As customer traffic grows, employees may need to take over conversations, assign customers to colleagues, manage leads, follow up, coordinate support across channels and run marketing campaigns.

Introduce **Open in Ripple** when the workspace is connected. Offer **Connect Ripple** when an operator asks for team inbox functionality. Keep everyday Nexus workflows free of locked controls and repeated upgrade prompts.

The transition should preserve conversation context so staff can understand what the customer has already asked and what the agent has already said.

## 6. Architecture and data ownership

**Agent Server remains the source of truth for agent-managed conversations.** Nexus should consume a dedicated, permission-aware API through its existing paired-server access model. Avoid copying complete transcript histories into the control plane for analytics.

The existing foundation includes:

- Channel conversations linked to sessions, with channel and agent associations, timestamps and session transcripts.
- Execution runs that can explain how an agent produced a response.
- Channel delivery events, including attempts, retries, failures and provider receipts where available.
- Website, WhatsApp, Facebook Messenger, Instagram and Telegram channel types.
- A `paused_handoff` conversation status. This alone does not establish a working human takeover workflow.

Ripple already has its own human inbox. Before enabling handovers, define an explicit integration between the two systems covering conversation identity, transfer of context, who may reply, when automation pauses and how it resumes. Prevent the agent and a team member from replying independently during a transfer.

### Guardrails

- Keep customer conversations separate from playground sessions and internal agent chats.
- Enforce workspace and agent scope on lists, searches, metrics and detail views. Control transcript access independently from agent configuration access.
- Mask sensitive customer identifiers by default. Keep internal reasoning, secrets and raw tool payloads out of customer transcripts. Check permissions again when opening traces.
- Distinguish a generated reply from one sent, delivered or read. Only claim delivery states the channel can establish.
- Report resolution rates and satisfaction scores only when reliable evidence exists. Run completion and review flags cannot establish either outcome.

See [control-plane architecture](architecture/control-plane.md), [persistent chat](architecture/persistent-chat.md), [secure server pairing](secure-server-pairing.md) and [Ripple conversation ownership](../../growth/docs/internal/architecture/customer-handoff.md).

## 7. Roadmap

| Phase | Deliverable | Timing |
| --- | --- | --- |
| 1 | Agent Server conversation APIs, permissions, pagination and search | First release |
| 2 | Global conversation browser, transcript viewer, run links and per-agent conversations | First release |
| 3 | Dashboard, interactive metrics, channel breakdowns, agent comparisons, response times, costs and failures | First release |
| 4 | Flagging, marking reviewed, archiving and attention filters | First release |
| 5 | AI-generated summaries, topics, knowledge gaps and quality insights | Next |
| 6 | Spectra evaluation creation from real conversations | Next |
| 7 | Ripple integration, human handovers and team workflows | Later |

**First-release walkthrough.** A business owner filters to Lina's website conversations for the past week, selects unanswered threads, reads a customer exchange, checks whether a reply failed, inspects the relevant run if authorized and flags the thread. After investigating, they can mark it reviewed or archive it. This entire workflow should work without Ripple.

**Longer-term direction.** Deploy an agent in Nexus, learn from real customer interactions, identify problems in Nexus, evaluate improvements in Spectra and deploy a better version. When customers need a person, bring the team into the conversation through Ripple.
