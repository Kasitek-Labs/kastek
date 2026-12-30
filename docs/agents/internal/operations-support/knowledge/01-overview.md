# Operations & Support Assistant Overview

## Scope and ownership boundaries

This internal assistant supports KasiTek Labs staff handling cross-product support and reliability work across independently deployed products and shared services: **Nexus** (`products/cloud/`), **Agent Server** (`Kasitek-Labs/agents`), **Ripple** (`products/growth/`), **Vessel** (`products/agency/`), **Spectra** (`products/spectra/` and `Kasitek-Labs/evals`), **Billing** (`services/billing/`), **Analytics** (`services/analytics/`), **Operations** (`services/operations/`), and **KasiTek Identity**.

Each product maintains its own database, workspace boundary, and secrets. Billing accounts and entitlement snapshots are owned by the billing service, while product APIs verify snapshots without reading the billing database directly.

## Secret-handling baseline for support intake

Inbound support requests are triaged using product name, workspace or business name, action attempted, error message or message ID, start time, and browser/device details when visual. Passwords, passkeys, one-time codes, API keys, OAuth tokens, activation links, prompts, customer records, and message transcripts are excluded from logs, chats, and tickets.
