---
title: Credentials and API keys
description: Create, scope, rotate and revoke product API keys and connection credentials safely.
---

# Credentials and API keys

Credentials are scoped to a product, workspace and permission set. Keep each credential limited to the task it serves.

## Ripple Developer API keys

Create keys in **Developers → API Keys**.

1. Open **Developers → API Keys** and choose to create a key.
2. Select only the scopes the integration needs:
   - `growth:read` — read authorized workspace records.
   - `growth:draft` — create drafts and media, and make reviewed changes to internal records.
   - `growth:publish` — publish and schedule content and send reviewed messages.
   - `growth:manage` — delete content and perform reviewed destructive or account-management operations.
3. Copy the raw key when it is shown. Ripple does not show it again.
4. Store it in a secret manager; never commit it or paste it into tickets or chat.

Rotation preserves the key's scopes. Revoke a key immediately if it leaks. Legacy `api:read` and `api:write` keys have narrower authority and never grant publication or destructive actions.

## Ripple MCP connections

OAuth MCP connections are created from an OAuth-capable client using the endpoint in **Developers → MCP**. Each connection is independently revocable from **Developers → MCP**. Access tokens expire after one hour; refresh tokens expire after 30 days and rotate on use. Reusing an old refresh token revokes the connection.

## Provider connections

Social, messaging, email and calling connections store provider credentials on the server. Reauthorise or grant additional access from the product's connection settings. If a provider credential is revoked, reconnect the account.

## Spectra API environments

Spectra stores API environment credentials server-side and never returns the secret to the browser. The credential needs the scopes required by the environment. Rotate or replace it in Spectra if the deployed product revokes it.

## Nexus server credentials

Nexus stores the optional bearer credential for an Agent Server encrypted. Updating or removing the connection removes the stored credential from Nexus; it does not change the Agent Server itself.

## Never share

Do not send credentials, tokens, prompts containing private data or customer records to support. If you must share an error, remove secrets first.
