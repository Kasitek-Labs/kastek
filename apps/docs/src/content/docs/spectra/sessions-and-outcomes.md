---
title: Sessions and outcomes
description: Understand interactive sessions and saved business outcomes recorded by Spectra.
---

# Sessions and outcomes

Spectra records interactive sessions and saved business outcomes that happen inside evaluation environments.

## Sessions

Open **Sessions** to see interactive conversations across sandboxes. A session row shows its environment, agent and status. Open a session to see:

- Task references.
- Turn states.
- Input and output digests.

Transcript text and customer records stay in the product runtime. Spectra stores references and digests, not a copy of production customer data.

## Outcomes

Open **Outcomes** to see saved business results across sandboxes. Each row shows:

- Outcome ID and status.
- Sandbox.
- Kind.
- Product outcome ID.
- Task reference.
- Creation time.

Outcomes link evaluation activity to a product result without copying the full product record into Spectra.

## Sandbox tabs

On a sandbox detail page:

- **Sessions** lists conversations recorded for that sandbox.
- **Outcomes** lists saved results linked to that sandbox.
- **Published** lists agents currently published in the product workspace and opens them in a chat page.

## Common questions

**Why is a session empty?** Interactive sessions only appear after a conversation is recorded. For an API environment, open an agent to create a run and recorded turns.

**Where is the full transcript?** In the product runtime that owns the conversation. Spectra keeps session references and digests, while job evidence keeps the transcripts recorded for evaluation runs.

**Can I delete a session or outcome?** They are evidence records for the environment. Delete the sandbox or API environment only when you no longer need its records; deletion is permanent.
