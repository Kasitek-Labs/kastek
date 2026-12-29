---
title: Tools and connections
description: Manage built-in tools, MCP servers and custom HTTP actions for agents on an Agent Server.
---

# Tools and connections

The **Tools** workspace configures what agents can call on a connected Agent Server. Nexus is the
control plane and UI; the Agent Server owns tool definitions, discovery, credentials, permissions
and execution. The workspace includes **Discover**, **Connected**, **My tools** and **Apps**.

## Supported Agent Server capabilities

Tool management uses Agent Server API v1 from the `agents` repository at commit `6571390`
(issue `#176` delivery, PR `#184`). The UI checks `GET /v1/capabilities` for a `tools` block rather
than comparing a server version string:

| Capability flag | UI use |
| --- | --- |
| `tools.httpConnections` and `tools.httpActionBuilder` | Named HTTP connections, the HTTP action editor and HTTP testing |
| `tools.httpImporters` | OpenAPI and cURL import tabs |
| `tools.mcpCatalogueSearch` | Recommended and Explore views using paginated catalogue search |
| `tools.builtinMetadata` | Built-in prerequisites, risk and metadata from the server |

When a flag is absent or false, Nexus shows an upgrade or setup message and keeps the remaining
sections usable. Missing catalogue search falls back to the curated `GET /v1/mcp/catalogue` list.
Missing HTTP capabilities show **HTTP tools unavailable** in the HTTP panel. Existing records stay
on the Agent Server and are not changed by a capability check. Upgrade the Agent Server before
using a feature that its capability response does not advertise. Package version `0.1.0` is not a
release identifier; check the installed Agent Server image or commit.

## Roles and read-only access

Changing tools, connections, MCP reviews and imports requires workspace tool-management
permission on the active Agent Server (`tools:write` or admin). Requesting a background MCP
catalogue refresh is available to any signed-in workspace member; configuring workspace OAuth apps
requires provider-management permission. Assigning a tool writes agent drafts and requires agent
author permission.

Read-only members can inspect the catalogue, connected status, saved built-in and HTTP tools, and
connection metadata, and can request a background catalogue refresh. They cannot connect, edit,
rotate, disable or delete connections, run HTTP validation or tests, accept or reject discovery
changes, assign tools or save drafts. The Agent Server remains the authority for every request.

## Discover

**Discover** shows built-in tool availability, the MCP server catalogue and entry points for custom
MCP and HTTP connections. **Apps** keeps registered application manifests accessible.

### Built-in tools

The six server-provided entries are Web search, Web fetch, System health, Current time, Calculator
and JSON extract. Nexus displays the label, description, risk and availability returned by
`GET /v1/tools/builtin`.

- Web search and Web fetch are available only after a web search provider is configured and
  enabled under **Providers → Web search**. Nexus shows the prerequisite and links to provider
  setup when the member has permission.
- System health depends on the server runtime health checker; other entries report availability
  from the server response.
- Built-in tools are not enabled globally from Discover. Select them per agent in the agent
  editor's **Tools** section. An unconfigured built-in cannot be newly selected; a previously
  selected unconfigured built-in is flagged so it can be unchecked or its prerequisite configured
  before deployment.
- Older servers without `tools.builtinMetadata` show availability as unknown and display an
  upgrade notice in the agent tool picker.

### MCP servers

MCP discovery currently shows recommended curated servers (`source=curated`). The full registry
Explore list is temporarily hidden while its presentation is reviewed. Registry syncing and
server-side registry search remain available; custom MCP connections are unchanged.

- Search, verification filter, method-and-tag filters and **Load more** pagination run against
  `GET /v1/mcp/catalogue/search`. Results are deduplicated by server identity (catalogue ID,
  registry name or normalized server URL). Sorted cards show publisher, destination, authentication
  and compatibility/readiness badges, verification status and any known account.

Opening a workspace against a connected Agent Server requests one background registry refresh for
that server for the life of the page. Cached results render immediately, and the Agent Server
coalesces overlapping requests from open clients. Remounting the workspace does not request another
refresh for the same server; switching servers clears prior sync state and can request one refresh
for the new server. There is no scheduled or recurring refresh timer.

The **Refresh** control is always available in the **MCP servers** header while registry discovery
is enabled, even when the catalogue is fresh. It requests the same background refresh and shows
**Refreshing…** while a sync is active. Nexus reads sync status only while the requested refresh is
running, with a finite bound, and reloads catalogue results when it finishes; status checks never
trigger another sync. Failures show an error and never report the catalogue as refreshed.

Nexus handles the server states explicitly:

- A stale index (more than 24 hours since the last successful sync) shows the last sync time and any
  last error. Use **Refresh** to request an update.
- An empty filtered result offers **Clear filters**; an empty registry offers **View Recommended**
  and a custom MCP connection.
- A failed refresh keeps already loaded results visible with a retry action.
- If registry sync is disabled (`MCP_REGISTRY_SYNC_ENABLED=false`), opening the workspace does not
  call the registry and Explore stays curated-only. If the catalogue is disabled
  (`MCP_CATALOGUE_ENABLED=false`), Nexus states that the catalogue is unavailable and keeps custom
  MCP and existing connections reachable.

Selecting a catalogue card opens **Connect**. Review publisher, destination, transport, risk,
authentication and setup notes before saving. The form supports:

- **OAuth 2.1** when the listing advertises OAuth, including dynamic client registration for
  providers that support it. Pre-registered providers show the configured workspace/deployment app
  source or the callback URL to register under **Settings → OAuth apps**.
- **Bearer token** for providers that accept a token, with a write-only token field and any
  required headers shown by the listing.
- **No authentication** when permitted by the listing.

Required headers from the listing are collected as write-only fields. Incompatible listings cannot
be submitted. A registry listing is saved with its expected metadata digest so a changed catalogue
entry is rejected instead of silently connecting a different destination.

**Custom MCP** accepts any server URL, `streamable_http` or `sse` transport, and no-auth, bearer or
OAuth authentication. For OAuth, an optional scope hint is available when the server does not
advertise scopes. The custom form does not expose arbitrary custom headers; use a catalogue entry's
required-header fields or a bearer token when a server needs a static header.

After authorization, Nexus discovers and connects the server's tools automatically.
A confirmation shows the number of tools available. No additional selection or
approval is required to finish connecting. The same flow applies to token and
unauthenticated connections. If discovery fails, Nexus reports the error rather
than claiming that tools are connected.

OAuth connections can require a callback: Nexus keeps a non-secret pending record (connection ID, name,
catalogue ID and start time) in tab session storage keyed to the active server and workspace.
After returning from authorization:

- **Resume authorization** retries the sign-in flow.
- **Cancel pending** removes the pending connection through the server.
- Closing the authorization tab or returning without completion shows a cancellation notice.
- Reconnect from **Connected**; **Disconnect** clears stored tokens after confirmation. Insufficient
  permission disables management controls and shows the server error if an action is attempted.

### Optional tool review in connection settings

The optional review action shows the connection account and each
tool's name, description and effect/risk pill. All tools from every discovery page are included.
Select the tools to accept and use **Accept selected**, or use **Reject pending**.

On later discoveries, Nexus shows the staged diff: added, changed, removed and unchanged counts,
removed tool names, and affected agents/deployments. A changed capability requires an explicit
**I reviewed changed tools** confirmation, and changed tools are removed from the prior selection
so they must be reviewed again. Refreshing after a failure keeps the staged snapshot and current
selection intact. Accepting a changed discovery does not widen existing grants automatically.

## Connected

**Connected** lists MCP connections for the active server with status, account, host, tool count,
authentication type, last error and any catalogue review warning. Members with permission can
reconnect or resume OAuth, disconnect OAuth, review tools or remove a connection.

Removing a connection uses a confirmation dialog. A connection referenced by tools or agents is
disabled by the server instead of being deleted; the dialog states that referenced connections are
disabled. OAuth disconnect clears stored tokens and requires reconnection to restore access.

## My tools

**My tools** contains the server's built-in availability section and the HTTP tools panel. HTTP
tools have four tabs: **Connections**, **Actions**, **Import** and **Test**. HTTP is custom only;
there is no separate HTTP provider catalogue.

### HTTP connections

A named connection is a reusable approved destination and authentication reference. Nexus shows:

- Name, base URL, authentication summary, status, verification state and last test result.
- Revision number and last health time.
- Masked credential status only; stored secret values are never returned.

Create or edit a connection with:

- A unique name and an `https://` base URL (`http://` is allowed only for loopback development
  hosts). Credentials must not be embedded in the URL.
- An optional health or test path starting with `/`. Health endpoints are not assumed.
- Authentication: **No authentication**, **Bearer token** (optional header name and value prefix),
  **API key** in a header or query parameter, **Basic**, or **Custom headers**. Protected transport
  headers and `Authorization` in custom headers are rejected. Secret values can be entered inline
  as write-only fields or reference an existing workspace secret reference ID. The UI placeholder
  shows `vault://…`, but the server checks for a workspace `secret_refs` row ID.

Saving clears inline secret fields from the form. Secrets are sent only to the active Agent Server
and are not kept in browser drafts, action exports or sample arguments.

Use **Test** to call `POST /v1/http-connections/:id/test` with the connection's saved health/test
path. The result distinguishes reachability from authenticated access: an unauthenticated 2xx
proves reachability; a 2xx with authentication proves authenticated access. A connection saved
without a test path is not probed and reports that no endpoint was tested. The test controls accept a one-off path and GET or HEAD method. A saved health path remains optional.

Editing sends the current revision and surfaces revision conflicts for retry. **Rotate** first
shows dependent tools, agents and deployments and the connection revision, then accepts replacement
credentials and an optional verification path. Existing dependent tools keep using the same
connection. **Disable / delete** also loads dependencies first; the server deletes an unreferenced
connection or disables one still referenced by tools. Rotating a `none` connection is rejected in
the UI.

HTTP actions can configure request signing in the action editor's optional collapsed **Request signing**
section by selecting an existing named workspace secret reference or creating one through
`/v1/secret-refs`. Only the secret reference ID (`signingSecretRef`) is stored in the action draft;
the Agent Server resolves the value at execution time and signs requests with HMAC-SHA256
`x-signature` and `x-timestamp`. Connection authentication is unchanged and does not expose signing;
legacy inline HTTP signing (`signingSecret`) remains preserved by the Agent Server for older tools.

### Manual HTTP actions

**Actions** lists saved HTTP tools with latest version, method, risk, approval state and connection
name. **New action** opens the same editor used by imports. The editor provides:

- Action name, description, named connection or absolute URL, HTTP method (`GET`, `POST`, `PUT`,
  `PATCH`, `DELETE`) and path/URL template with `{placeholder}` path parameters.
- Risk selection (automatic default by method or explicit read/write/destructive/external/
  financial/admin), retry behavior and approval flag. Non-read actions require either manual
  reconciliation (which requires approval) or deduplicated retry with an idempotency header.
- Optional collapsed **Request signing** control to select a named secret reference or create one
  via `/v1/secret-refs`; only the reference ID is stored in the draft, never the secret value, and
  live tests resolve the same signing credential as runtime execution.
- Typed inputs: string, number, integer, boolean, array and object, with required and description
  fields.
- Request mappings for path, query, headers, JSON body and form body. Each value comes from an
  input, a fixed value or server context (`tenantId`, `principalId`, `runId`, `callId`). JSON body
  keys accept dot paths for nested objects; form bodies are URL-encoded.
- Collapsible sections for response root path, projected output fields, output JSON Schema and
  preview bytes; cursor pagination (GET only); timeout, response byte limit, total deadline,
  allowed hosts and explicit URL override.
- **Builder** and **Advanced JSON** modes. **Validate** runs server compilation and shows errors and
  inferred path parameters. **Save & publish tool** or **Publish new version** validates and saves.
  **Send to test** copies the draft to the Test tab. **Assign** opens the agent assignment dialog
  for a saved tool.

Limitations in the current editor:

- Path placeholders are not turned into input rows automatically. Declare a matching input (and
  map the path parameter if needed) before validating; the server reports `MISSING_PATH_INPUT`
  otherwise.
- Drafts with nested object/array input schemas, enums or defaults open in **Advanced JSON**.
  Switching to **Builder** and saving drops those schema details because simple input rows store
  only name, type, required and description. Keep such drafts in Advanced JSON.
- The connection selector lists existing named connections only. Create a connection in
  **Connections** first; there is no inline connection dialog in the action editor.
- Edits create a new immutable tool version. Existing published agent versions keep their bound
  tool version until a new agent version is published/deployed.

### OpenAPI import

The **Import** tab accepts an OpenAPI 3.0 or 3.1 document by pasted JSON/YAML, uploaded file
(JSON/YAML under the browser's 5 MB read limit) or URL passed to the server importer. The server
fetches URLs through its destination guards and requires HTTPS unless private URLs are enabled on
the server.

The preview shows the document title/version, servers, supported and unsupported security schemes,
name collisions, warnings and a re-import diff against existing HTTP tools. Operations are grouped
by primary tag and can be filtered by text, method and tag. Individual operations, a tag group or
all shown operations can be selected; non-read operations are unselected by default. Each
operation exposes unresolved mappings, warnings, risk, approval state and an **Open in editor**
action. Unsupported security schemes are flagged for manual handling.

Select a destination connection or leave it unset to keep absolute URLs, choose write retry
behavior for non-read operations, then **Commit selected** to create new tools or new tool
versions for existing names. The destination selector lists existing connections only; create a
connection in **Connections** first. Imports do not include credentials in the action definition.

### cURL import

The **Import** tab also accepts a cURL command parsed on the server as data; shell expansion,
command substitution, file access and unsupported flags are rejected by the parser. The preview
shows the masked request, the method and URL, risk and approval state, warnings, and detected
credential metadata (type, location and name only; secret values are removed and never shown).

Example literals found in path segments, query parameters, headers and body fields are listed with
redacted values. Select literals and provide input names to **Promote** them into typed inputs on a
new preview. Use **Open in editor** to continue in the action editor, or commit the import with an
existing destination connection and write retry settings.

Limitations in the current cURL flow:

- Detected credentials are informational. The UI does not prompt for credential values or create a
  connection from the cURL command; create or select a named connection in **Connections** and
  choose it as the destination. Leaving the destination unset keeps the absolute URL and omits
  authentication from the action.
- Only remaining example literals are listed for promotion; the full extracted request mapping is
  not displayed as a separate parameter table before preview/editor use.

### Test and previews

Open **Test** from an action editor with **Send to test**, or select **Test** on a saved tool.
Enter sample arguments as JSON (defaults are generated from the input schema), then:

- **Validate draft** checks server compilation and reports field errors and inferred path
  parameters.
- **Preview request** compiles and masks the request without network traffic.
- **Run live test** sends the request to the approved destination. A live write opens a confirmation
  dialog and sends `confirmWrite: true`; read requests run without that dialog.
- Results show status, duration, output validation, masked request, redacted raw response preview
  and the projected agent-visible output. Projected output fields can be selected, copied and
  previewed as a selected JSON object. Sample arguments are not stored.

The test endpoint executes directly against the destination. Its live-write confirmation is a UI
confirmation plus the `confirmWrite` flag, not the saved tool's approval queue; the panel states
that a saved tool still requires server approval when approval is enforced. A timeout or failed
write displays the server error code and message, but the panel does not provide a separate
reconciliation workflow or guard against running the same live write test again. Check the
destination before retrying an uncertain write.

## Assignments and publishing

In the agent editor, **Tools** groups external tools by named MCP or HTTP connection and lists
built-in tools separately. Each group shows connection status, risk, account label and host; each
tool shows source (MCP, OpenAPI, cURL, Manual, HTTP or Custom), method/path when known, current
workspace version, approval state, risk, and any other agents using it. A missing or unavailable
connection is shown as unavailable instead of falling back to another account. Built-in tools are
selected per agent in this section.

**Assign** from an HTTP tool opens a dialog that writes selected agent drafts. It loads each agent's
current draft before saving and rejects the operation if the active server changed. Saving stops if
the server changes mid-loop.

The agent **Deploy** dialog includes a **Tool permissions** review with the draft's account
grouping, required grants, risk, approval state and a diff against the live version configuration:
added/removed tools and built-ins, grants, approval changes, risk changes and account changes. It
warns when a publish expands tool access. The live review uses exact published tool bindings returned by the Agent Server.
The draft review shows the selected current tool versions. Servers that do not return
exact bindings show an unavailable live baseline. An existing published agent keeps
its pinned tool version after a tool edit until a new agent version is published.

## Server switching and cached state

Tool views, catalogue results, connection lists, action drafts and test drafts are scoped to the
active Agent Server and workspace. Switching server or workspace resets cached results and drafts,
aborts in-flight requests and discards stale responses. Credentials are sent only to the active
server through the current Nexus transport. OAuth pending state is the only tool-discovery value
kept in tab session storage and contains no tokens or secrets.

## Current limits and verification status

This UI is under active verification. Not yet verified end to end through Nexus:

- Full manual/cURL/OpenAPI lookups parity, tool version retention on a published agent, and
  comparison with the headless API.
- Shared named connection write and approval journeys (inventory update, denied write, single
  approval, credential rotation once across two tools, and a second independent account).
- Keyboard traversal and focus return, error recovery, server-switching flows, and all
  responsive breakpoints beyond the 390 px overflow check.
- MCP OAuth redirect/cancellation/reconnect journeys in a browser.

The current source includes focused helper tests for tool bindings, discovery helpers, HTTP helpers
and HTTP API mapping, plus a real Agent Server browser fixture covering custom MCP creation and
later-page action review, HTTP connection creation, manual action save and assignment, projected
inventory output, read-only control state and 390 px overflow. Those checks do not close the full
journey above. Full evidence and decisions are recorded in the repository's operations record.

## Rollback and recovery

The frontend stores no tool definitions, connections or credentials. To roll back the UI, deploy a
previous Nexus frontend build without deleting or changing Agent Server tools, connections, tool
versions or credential records. Existing published agent versions keep their pinned tool
versions. If the Agent Server also needs rollback, use its own release record; keep its database
volumes and rotations/revocations intact, and never restore revoked credentials or permissions by
rolling back an action definition.

For help with connection failures, permissions, discovery states or missing tools, see
[Troubleshooting](/nexus/troubleshooting/), [Agents and runs](/nexus/agents-and-runs/),
[Approvals and reviews](/nexus/approvals/) and [Workspaces and settings](/nexus/workspaces/).


### Manage web search from Tools

Select the Web search or Web fetch card in Discover or My tools to open the
shared web search management dialog. Use Replace key to update credentials and
Test connection to check the saved key or a replacement before saving.
Both cards use the same provider settings. These actions require web search
management permission; Providers exposes the same settings.
