import { createHmac, timingSafeEqual } from "node:crypto";
import { createId } from "@paralleldrive/cuid2";
import { generateToken, sha256Base64Url } from "@kasitek-labs/server-support/crypto";
import { canonicalJson, parseSerdeValueJson, SerdeFloat } from "@kasitek-labs/server-support/json";
import {
  bad,
  bearerHeaders,
  buildUrl,
  fetchJson,
  formRequest,
  INSTAGRAM_GRAPH,
  LINKEDIN_VERSION,
  META_GRAPH,
  object,
  optionalStrings,
  profile,
  THREADS_GRAPH,
  TIKTOK_TOKEN_URL,
  tokens,
  valueAsIdentifier,
} from "./http.js";
import {
  instagramScopesForRequest,
  metaScopesForRequest,
  requiredScopes,
  threadsScopesForRequest,
  tiktokScopesForRequest,
} from "./permissions.js";
import {
  ChannelProviderError,
  type HttpFetch,
  type LinkedInPage,
  type MetaPageAccount,
  type Profile,
  type Tokens,
} from "./types.js";

const META_TOKEN_URL = `${META_GRAPH}/oauth/access_token`;
const PAGE_FIELDS =
  "messages,message_echoes,messaging_postbacks,message_deliveries,message_reads";
const INSTAGRAM_FIELDS =
  "messages,messaging_postbacks,messaging_seen,message_reactions";

export function createPKCEOAuthState() {
  const verifier = generateToken(48);
  return { state: generateToken(24), verifier, challenge: sha256Base64Url(verifier) };
}

export function createOpaqueOAuthState(): string {
  return createId().replaceAll("-", "");
}

// ---------------------------------------------------------------------------
// X (Twitter)
// ---------------------------------------------------------------------------

export function buildXAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  requestedCapabilities?: string[];
  fallbackScopes?: string | null;
}): string {
  const scopes = input.requestedCapabilities?.length
    ? requiredScopes("X", input.requestedCapabilities)
    : null;
  if (scopes) {
    for (const baseline of ["tweet.read", "users.read", "offline.access"]) {
      if (!scopes.includes(baseline)) scopes.push(baseline);
    }
  }
  return buildUrl("https://twitter.com/i/oauth2/authorize", [
    ["response_type", "code"],
    ["client_id", input.clientId],
    ["redirect_uri", input.redirectUri],
    ["scope", scopes?.join(" ") ?? input.fallbackScopes ?? "tweet.read tweet.write users.read offline.access"],
    ["state", input.state],
    ["code_challenge", input.codeChallenge],
    ["code_challenge_method", "S256"],
  ]);
}

export async function exchangeXCodeForTokens(
  input: {
    clientId: string;
    clientSecret?: string | null;
    redirectUri: string;
    code: string;
    codeVerifier: string;
  },
  http: HttpFetch = fetch,
): Promise<Tokens> {
  const options = formRequest({
    code: input.code,
    grant_type: "authorization_code",
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    code_verifier: input.codeVerifier,
  });
  if (input.clientSecret) {
    options.headers = {
      ...options.headers,
      Authorization: `Basic ${Buffer.from(`${input.clientId}:${input.clientSecret}`).toString("base64")}`,
    };
  }
  const result = tokens(
    await fetchJson("https://api.x.com/2/oauth2/token", options, "X OAuth exchange failed", http),
  );
  if (result.access_token == null) bad("X OAuth exchange did not return an access token");
  return result;
}

export async function refreshXToken(
  input: {
    clientId: string;
    clientSecret?: string | null;
    refreshToken: string;
  },
  http: HttpFetch = fetch,
): Promise<Tokens> {
  const options = formRequest({
    grant_type: "refresh_token",
    refresh_token: input.refreshToken,
    client_id: input.clientId,
  });
  if (input.clientSecret) {
    options.headers = {
      ...options.headers,
      Authorization: `Basic ${Buffer.from(`${input.clientId}:${input.clientSecret}`).toString("base64")}`,
    };
  }
  return tokens(
    await fetchJson("https://api.x.com/2/oauth2/token", options, "X token refresh failed", http),
  );
}

export async function fetchXMe(
  token: string,
  http: HttpFetch = fetch,
): Promise<Profile & { id: string }> {
  const response = object(
    await fetchJson(
      "https://api.x.com/2/users/me?user.fields=id,name,username,profile_image_url",
      { headers: bearerHeaders(token) },
      "Failed to fetch X profile",
      http,
    ),
  );
  if (response.data == null) bad("X account lookup did not return a user");
  return profile(response.data, true) as Profile & { id: string };
}

// ---------------------------------------------------------------------------
// LinkedIn
// ---------------------------------------------------------------------------

export function buildLinkedinAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  requestedCapabilities?: string[];
  organization?: boolean;
  configuredScopes?: string | null;
}): string {
  const requested = input.requestedCapabilities ?? [];
  let scopes: string[];
  if (!requested.length) {
    scopes = (input.configuredScopes ?? "").split(/\s+/).filter(Boolean);
    for (const baseline of ["openid", "profile", "email", "w_member_social"]) {
      if (!scopes.includes(baseline)) scopes.push(baseline);
    }
  } else {
    scopes = requiredScopes(
      input.organization ? "LinkedInOrganization" : "LinkedInMember",
      requested,
    );
    for (const baseline of ["openid", "profile", "email"]) {
      if (!scopes.includes(baseline)) scopes.unshift(baseline);
    }
  }
  return buildUrl("https://www.linkedin.com/oauth/v2/authorization", [
    ["response_type", "code"],
    ["client_id", input.clientId],
    ["redirect_uri", input.redirectUri],
    ["state", input.state],
    ["scope", scopes.join(" ")],
  ]);
}

export async function exchangeLinkedinCodeForTokens(
  input: {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    code: string;
  },
  http: HttpFetch = fetch,
): Promise<Tokens> {
  const result = tokens(
    await fetchJson(
      "https://www.linkedin.com/oauth/v2/accessToken",
      formRequest({
        grant_type: "authorization_code",
        code: input.code,
        client_id: input.clientId,
        client_secret: input.clientSecret,
        redirect_uri: input.redirectUri,
      }),
      "LinkedIn OAuth exchange failed",
      http,
    ),
  );
  if (result.access_token == null) bad("LinkedIn OAuth exchange did not return an access token");
  return result;
}

export async function fetchLinkedinProfile(token: string, http: HttpFetch = fetch): Promise<Profile> {
  const result = profile(
    await fetchJson(
      "https://api.linkedin.com/v2/userinfo",
      { headers: bearerHeaders(token) },
      "Failed to fetch LinkedIn profile",
      http,
    ),
  );
  if (result.sub == null) bad("LinkedIn profile lookup did not return a member identifier");
  return result;
}

const linkedinRank = (role: string) =>
  role === "ADMINISTRATOR"
    ? 4
    : ["CONTENT_ADMIN", "CONTENT_ADMINISTRATOR"].includes(role)
      ? 3
      : role === "DIRECT_SPONSORED_CONTENT_POSTER"
        ? 2
        : 0;

export async function fetchLinkedinPages(
  token: string,
  http: HttpFetch = fetch,
): Promise<LinkedInPage[]> {
  const headers = {
    ...bearerHeaders(token),
    "Linkedin-Version": LINKEDIN_VERSION,
    "X-Restli-Protocol-Version": "2.0.0",
    "content-type": "application/json",
  };
  const roles = new Map<string, string>();
  let start = 0;
  while (true) {
    const response = object(
      await fetchJson(
        buildUrl("https://api.linkedin.com/rest/organizationAcls", [
          ["q", "roleAssignee"],
          ["state", "APPROVED"],
          ["count", "100"],
          ["start", String(start)],
        ]),
        { headers },
        "Failed to load LinkedIn Pages",
        http,
      ),
    );
    const elements = response.elements ?? [];
    if (!Array.isArray(elements)) {
      throw new ChannelProviderError(500, "internal_error", "Failed to decode provider response");
    }
    for (const raw of elements) {
      const access = object(raw);
      optionalStrings(access, ["organization", "organizationTarget", "role", "state"]);
      const role = typeof access.role === "string" ? access.role : "";
      if (access.state !== "APPROVED" || !linkedinRank(role)) continue;
      const urn = access.organization ?? access.organizationTarget;
      if (typeof urn !== "string" || !urn.startsWith("urn:li:organization:")) continue;
      if (linkedinRank(role) > linkedinRank(roles.get(urn) ?? "")) roles.set(urn, role);
    }
    const total =
      response.paging && typeof response.paging === "object"
        ? (response.paging as Record<string, unknown>).total
        : null;
    if (elements.length < 100 || (typeof total === "number" && start + elements.length >= total)) {
      break;
    }
    start += elements.length;
  }

  const pages: LinkedInPage[] = [];
  for (const [urn, role] of roles) {
    const id = urn.slice("urn:li:organization:".length);
    const response = object(
      await fetchJson(
        buildUrl("https://api.linkedin.com/rest/organizationsLookup", [["ids", `List(${id})`]]),
        { headers },
        "Failed to load LinkedIn Page details",
        http,
      ),
    );
    const results =
      response.results && typeof response.results === "object"
        ? (response.results as Record<string, unknown>)
        : {};
    const raw = results[id];
    if (raw == null) bad(`LinkedIn did not return details for Page ${id}`);
    const details = object(raw);
    const nameObj =
      details.name && typeof details.name === "object"
        ? (details.name as Record<string, unknown>)
        : {};
    const localized =
      nameObj.localized && typeof nameObj.localized === "object"
        ? (nameObj.localized as Record<string, unknown>)
        : {};
    pages.push({
      id,
      urn,
      role,
      name:
        typeof details.localizedName === "string"
          ? details.localizedName
          : typeof localized.en_US === "string"
            ? localized.en_US
            : "LinkedIn Page",
      vanity_name: typeof details.vanityName === "string" ? details.vanityName : null,
    });
  }
  return pages.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

// ---------------------------------------------------------------------------
// Threads
// ---------------------------------------------------------------------------

export function buildThreadsAuthorizeUrl(input: {
  appId: string;
  redirectUri: string;
  state: string;
  requestedCapabilities?: string[];
  fallbackScopes?: string | null;
}): string {
  return buildUrl("https://www.threads.com/oauth/authorize", [
    ["client_id", input.appId],
    ["redirect_uri", input.redirectUri],
    [
      "scope",
      threadsScopesForRequest(input.requestedCapabilities ?? [], input.fallbackScopes).join(","),
    ],
    ["response_type", "code"],
    ["state", input.state],
  ]);
}

export async function exchangeThreadsCodeForToken(
  input: {
    appId: string;
    appSecret: string;
    redirectUri: string;
    code: string;
  },
  http: HttpFetch = fetch,
): Promise<Tokens> {
  const short = tokens(
    await fetchJson(
      "https://graph.threads.com/oauth/access_token",
      formRequest({
        client_id: input.appId,
        client_secret: input.appSecret,
        grant_type: "authorization_code",
        redirect_uri: input.redirectUri,
        code: input.code,
      }),
      "Threads OAuth exchange failed",
      http,
    ),
  );
  if (short.access_token == null) bad("Threads did not return an access token");
  return tokens(
    await fetchJson(
      buildUrl("https://graph.threads.com/access_token", [
        ["grant_type", "th_exchange_token"],
        ["client_secret", input.appSecret],
        ["access_token", short.access_token!],
      ]),
      {},
      "Threads long-lived token exchange failed",
      http,
    ),
  );
}

export async function refreshThreadsToken(
  accessToken: string,
  http: HttpFetch = fetch,
): Promise<Tokens> {
  return tokens(
    await fetchJson(
      buildUrl("https://graph.threads.com/refresh_access_token", [
        ["grant_type", "th_refresh_token"],
        ["access_token", accessToken],
      ]),
      {},
      "Threads token refresh failed",
      http,
    ),
  );
}

export async function fetchThreadsProfile(
  token: string,
  http: HttpFetch = fetch,
): Promise<Profile & { id: string }> {
  return profile(
    await fetchJson(
      `${THREADS_GRAPH}/me?fields=id,username,name,threads_profile_picture_url`,
      { headers: bearerHeaders(token) },
      "Failed to fetch Threads profile",
      http,
    ),
    true,
  ) as Profile & { id: string };
}

function base64UrlDecodeStrict(value: string): Buffer {
  if (!/^[A-Za-z0-9_-]*={0,2}$/.test(value)) bad("Invalid Threads signed request");
  const bytes = Buffer.from(value, "base64url");
  if (bytes.toString("base64url") !== value.replace(/=+$/, "")) {
    bad("Invalid Threads signed request");
  }
  return bytes;
}

export function verifyThreadsSignedRequest(signed: string, appSecret: string): string {
  const index = signed.indexOf(".");
  if (index < 1 || index === signed.length - 1) bad("Invalid Threads signed request");
  const payload = signed.slice(index + 1);
  const signature = base64UrlDecodeStrict(signed.slice(0, index));
  const expected = createHmac("sha256", appSecret).update(payload).digest();
  if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) {
    throw new ChannelProviderError(401, "unauthorized", "Unauthorized");
  }
  let data: Record<string, unknown>;
  try {
    data = object(
      parseSerdeValueJson(
        new TextDecoder("utf-8", { fatal: true }).decode(base64UrlDecodeStrict(payload)),
      ),
    );
  } catch {
    bad("Invalid Threads signed request");
  }
  if (typeof data!.algorithm !== "string") bad("Missing Threads signature algorithm");
  if ((data!.algorithm as string).toUpperCase() !== "HMAC-SHA256") {
    bad("Unsupported Threads signature algorithm");
  }
  const user = data!.user_id;
  const id =
    typeof user === "string"
      ? user
      : typeof user === "number" || typeof user === "bigint" || user instanceof SerdeFloat
        ? canonicalJson(user)
        : null;
  if (id === null || !id.trim()) bad("Missing Threads user identifier");
  return id!;
}

// ---------------------------------------------------------------------------
// TikTok
// ---------------------------------------------------------------------------

export function buildTiktokAuthorizeUrl(input: {
  clientKey: string;
  redirectUri: string;
  state: string;
  requestedCapabilities?: string[];
}): string {
  return buildUrl("https://www.tiktok.com/v2/auth/authorize/", [
    ["client_key", input.clientKey],
    ["redirect_uri", input.redirectUri],
    ["scope", tiktokScopesForRequest(input.requestedCapabilities ?? []).join(",")],
    ["response_type", "code"],
    ["state", input.state],
  ]);
}

export async function exchangeTiktokCodeForTokens(
  input: {
    clientKey: string;
    clientSecret: string;
    redirectUri: string;
    code: string;
  },
  http: HttpFetch = fetch,
): Promise<Tokens> {
  return tokens(
    await fetchJson(
      TIKTOK_TOKEN_URL,
      formRequest({
        client_key: input.clientKey,
        client_secret: input.clientSecret,
        code: input.code,
        grant_type: "authorization_code",
        redirect_uri: input.redirectUri,
      }),
      "TikTok OAuth exchange failed",
      http,
    ),
  );
}

export async function refreshTiktokToken(
  input: {
    clientKey: string;
    clientSecret: string;
    refreshToken: string;
  },
  http: HttpFetch = fetch,
): Promise<Tokens> {
  return tokens(
    await fetchJson(
      TIKTOK_TOKEN_URL,
      formRequest({
        client_key: input.clientKey,
        client_secret: input.clientSecret,
        grant_type: "refresh_token",
        refresh_token: input.refreshToken,
      }),
      "TikTok token refresh failed",
      http,
    ),
  );
}

export async function fetchTiktokProfile(token: string, http: HttpFetch = fetch): Promise<Profile> {
  const envelope = object(
    await fetchJson(
      "https://open.tiktokapis.com/v2/user/info/?fields=open_id,union_id,avatar_url,display_name",
      { headers: bearerHeaders(token) },
      "Failed to fetch TikTok profile",
      http,
    ),
  );
  if (envelope.error && typeof envelope.error === "object") {
    const err = envelope.error as Record<string, unknown>;
    const code = typeof err.code === "string" ? err.code : "ok";
    if (code !== "ok") bad(typeof err.message === "string" ? err.message : code);
  }
  const data = envelope.data == null ? {} : object(envelope.data);
  if (data.user == null) bad("TikTok did not return a user profile");
  return profile(data.user);
}

// ---------------------------------------------------------------------------
// Meta (Facebook + Instagram via Meta Login) & Instagram Direct Login
// ---------------------------------------------------------------------------

export function buildMetaAuthorizeUrl(input: {
  appId: string;
  redirectUri: string;
  state: string;
  target?: string;
  requestedCapabilities?: string[];
  fallbackScopes?: string | null;
}): string {
  const requested = input.requestedCapabilities ?? [];
  const target = input.target ?? "facebook";
  return buildUrl("https://www.facebook.com/v23.0/dialog/oauth", [
    ["client_id", input.appId],
    ["redirect_uri", input.redirectUri],
    ["state", input.state],
    ["response_type", "code"],
    [
      "scope",
      !requested.length
        ? input.fallbackScopes ?? metaScopesForRequest(target, []).join(",")
        : metaScopesForRequest(target, requested).join(","),
    ],
  ]);
}

export async function exchangeMetaCodeForTokens(
  input: {
    appId: string;
    appSecret: string;
    redirectUri: string;
    code: string;
  },
  http: HttpFetch = fetch,
): Promise<Tokens> {
  const result = tokens(
    await fetchJson(
      buildUrl(META_TOKEN_URL, [
        ["client_id", input.appId],
        ["client_secret", input.appSecret],
        ["redirect_uri", input.redirectUri],
        ["code", input.code],
      ]),
      {},
      "Meta OAuth exchange failed",
      http,
    ),
  );
  if (result.access_token == null) bad("Meta OAuth exchange did not return an access token");
  return result;
}

export async function exchangeMetaForLongLivedToken(
  input: {
    appId: string;
    appSecret: string;
    accessToken: string;
  },
  http: HttpFetch = fetch,
): Promise<Tokens> {
  const result = tokens(
    await fetchJson(
      buildUrl(META_TOKEN_URL, [
        ["grant_type", "fb_exchange_token"],
        ["client_id", input.appId],
        ["client_secret", input.appSecret],
        ["fb_exchange_token", input.accessToken],
      ]),
      {},
      "Meta long-lived token exchange failed",
      http,
    ),
  );
  if (result.access_token == null) bad("Meta long-lived token exchange did not return an access token");
  return result;
}

export async function fetchMetaPermissions(
  input: {
    accessToken: string;
    appId?: string | null;
    appSecret?: string | null;
  },
  http: HttpFetch = fetch,
): Promise<string[]> {
  if (input.appId && input.appSecret) {
    let response: Record<string, unknown> | null = null;
    try {
      response = object(
        await fetchJson(
          buildUrl(`${META_GRAPH}/debug_token`, [
            ["input_token", input.accessToken],
            ["access_token", `${input.appId}|${input.appSecret}`],
          ]),
          {},
          "Failed to inspect Meta access token",
          http,
        ),
      );
    } catch {}
    if (response) {
      if (response.data == null) bad("Meta token inspection returned no data");
      const data = object(response.data);
      if (data.is_valid === false) throw new ChannelProviderError(401, "unauthorized", "Unauthorized");
      const scopes = data.scopes ?? [];
      if (!Array.isArray(scopes) || scopes.some((v) => typeof v !== "string")) {
        throw new ChannelProviderError(500, "internal_error", "Failed to decode provider response");
      }
      const result = [...(scopes as string[])];
      const granular = data.granular_scopes ?? [];
      if (!Array.isArray(granular)) {
        throw new ChannelProviderError(500, "internal_error", "Failed to decode provider response");
      }
      for (const raw of granular) {
        const scope = object(raw).scope;
        if (scope != null && typeof scope !== "string") {
          throw new ChannelProviderError(500, "internal_error", "Failed to decode provider response");
        }
        if (typeof scope === "string" && !result.includes(scope)) result.push(scope);
      }
      return result;
    }
  }

  const response = object(
    await fetchJson(
      `${META_GRAPH}/me/permissions`,
      { headers: bearerHeaders(input.accessToken) },
      "Failed to inspect Meta permissions",
      http,
    ),
  );
  const data = response.data ?? [];
  if (!Array.isArray(data)) {
    throw new ChannelProviderError(500, "internal_error", "Failed to decode provider response");
  }
  return data
    .map((v) => object(v))
    .filter((v) => v.status === "granted" && typeof v.permission === "string")
    .map((v) => v.permission as string);
}

function metaPage(value: unknown): MetaPageAccount {
  const p = object(value);
  if (typeof p.id !== "string") {
    throw new ChannelProviderError(500, "internal_error", "Failed to decode provider response");
  }
  optionalStrings(p, ["name", "username", "access_token"]);
  if (p.tasks != null && (!Array.isArray(p.tasks) || p.tasks.some((v) => typeof v !== "string"))) {
    throw new ChannelProviderError(500, "internal_error", "Failed to decode provider response");
  }
  if (p.connected_instagram_account != null) profile(p.connected_instagram_account, true);
  if (p.instagram_business_account != null) profile(p.instagram_business_account, true);
  return p as unknown as MetaPageAccount;
}

export async function fetchMetaPages(
  token: string,
  http: HttpFetch = fetch,
): Promise<MetaPageAccount[]> {
  const pages = new Map<string, MetaPageAccount>();
  const cursors = new Set<string>();
  let after: string | null = null;
  for (let batch = 0; batch < 100; batch++) {
    const response = object(
      await fetchJson(
        buildUrl(`${META_GRAPH}/me/accounts`, [
          [
            "fields",
            "id,name,username,access_token,tasks,picture{url},connected_instagram_account{id,username,name,profile_picture_url},instagram_business_account{id,username,name,profile_picture_url}",
          ],
          ["limit", "100"],
          ...(after === null ? [] : [["after", after] as [string, string]]),
        ]),
        { headers: bearerHeaders(token) },
        "Failed to load connected Meta Pages",
        http,
      ),
    );
    const data = response.data ?? [];
    if (!Array.isArray(data)) {
      throw new ChannelProviderError(500, "internal_error", "Failed to decode provider response");
    }
    for (const value of data) {
      const page = metaPage(value);
      if (!pages.has(page.id)) pages.set(page.id, page);
    }
    if (response.paging == null) return [...pages.values()];
    const paging = object(response.paging);
    if (paging.next == null) return [...pages.values()];
    const nextCursor = paging.cursors == null ? null : object(paging.cursors).after;
    if (
      typeof paging.next !== "string" ||
      !paging.next.trim() ||
      typeof nextCursor !== "string" ||
      !nextCursor.trim() ||
      cursors.has(nextCursor)
    ) {
      throw new ChannelProviderError(502, "bad_gateway", "Invalid Meta Page pagination");
    }
    cursors.add(nextCursor);
    after = nextCursor;
  }
  throw new ChannelProviderError(502, "bad_gateway", "Meta Page pagination limit exceeded");
}

export async function fetchPageInstagramAccount(
  token: string,
  pageId: string,
  http: HttpFetch = fetch,
): Promise<Profile | null> {
  const response = metaPage(
    await fetchJson(
      buildUrl(`${META_GRAPH}/${pageId}`, [
        [
          "fields",
          "connected_instagram_account{id,username,name,profile_picture_url},instagram_business_account{id,username,name,profile_picture_url}",
        ],
      ]),
      { headers: bearerHeaders(token) },
      "Failed to load connected Instagram account",
      http,
    ),
  );
  return response.connected_instagram_account ?? response.instagram_business_account ?? null;
}

export function buildInstagramAuthorizeUrl(input: {
  appId: string;
  redirectUri: string;
  state: string;
  requestedCapabilities?: string[];
  fallbackScopes?: string | null;
}): string {
  const requested = input.requestedCapabilities ?? [];
  return buildUrl("https://www.instagram.com/oauth/authorize", [
    ["force_reauth", "true"],
    ["client_id", input.appId],
    ["redirect_uri", input.redirectUri],
    ["response_type", "code"],
    [
      "scope",
      !requested.length
        ? input.fallbackScopes ?? instagramScopesForRequest([]).join(",")
        : instagramScopesForRequest(requested).join(","),
    ],
    ["state", input.state],
  ]);
}

export async function exchangeInstagramCodeForToken(
  input: {
    appId: string;
    appSecret: string;
    redirectUri: string;
    code: string;
  },
  http: HttpFetch = fetch,
): Promise<Tokens> {
  const result = tokens(
    await fetchJson(
      "https://api.instagram.com/oauth/access_token",
      formRequest({
        client_id: input.appId,
        client_secret: input.appSecret,
        grant_type: "authorization_code",
        redirect_uri: input.redirectUri,
        code: input.code,
      }),
      "Instagram OAuth exchange failed",
      http,
    ),
  );
  if (result.access_token == null) bad("Instagram OAuth exchange did not return an access token");
  return result;
}

export async function exchangeInstagramForLongLivedToken(
  input: {
    appSecret: string;
    accessToken: string;
  },
  http: HttpFetch = fetch,
): Promise<Tokens> {
  const result = tokens(
    await fetchJson(
      buildUrl("https://graph.instagram.com/access_token", [
        ["grant_type", "ig_exchange_token"],
        ["client_secret", input.appSecret],
        ["access_token", input.accessToken],
      ]),
      {},
      "Instagram long-lived token exchange failed",
      http,
    ),
  );
  if (result.access_token == null) {
    bad("Instagram long-lived token exchange did not return an access token");
  }
  return result;
}

export async function fetchInstagramProfile(
  token: string,
  http: HttpFetch = fetch,
): Promise<Profile> {
  const result = profile(
    await fetchJson(
      buildUrl(`${INSTAGRAM_GRAPH}/me`, [
        [
          "fields",
          "id,user_id,username,name,profile_picture_url,followers_count,follows_count,media_count,account_type",
        ],
      ]),
      { headers: bearerHeaders(token) },
      "Failed to load the Instagram professional account",
      http,
    ),
  );
  if (valueAsIdentifier(result.user_id) === null && result.id == null) {
    bad("Instagram account lookup did not return an account identifier");
  }
  return result;
}

export async function subscribeInstagramWebhooks(
  token: string,
  accountId: string,
  http: HttpFetch = fetch,
): Promise<void> {
  await fetchJson(
    `${INSTAGRAM_GRAPH}/${accountId}/subscribed_apps`,
    {
      ...formRequest({ subscribed_fields: INSTAGRAM_FIELDS }),
      headers: bearerHeaders(token),
    },
    "Failed to subscribe the Instagram account to webhooks",
    http,
  );
}

export async function subscribeMetaPageWebhooks(
  token: string,
  pageId: string,
  http: HttpFetch = fetch,
): Promise<void> {
  await fetchJson(
    `${META_GRAPH}/${pageId}/subscribed_apps`,
    { ...formRequest({ subscribed_fields: PAGE_FIELDS }), headers: bearerHeaders(token) },
    "Failed to subscribe the Meta Page to messaging webhooks",
    http,
  );
}

export async function subscribeMetaAppWebhooks(
  input: {
    appId: string;
    appSecret: string;
    callbackUrl: string;
    verifyToken: string;
    instagram: boolean;
  },
  http: HttpFetch = fetch,
): Promise<void> {
  await fetchJson(
    `${META_GRAPH}/${input.appId}/subscriptions`,
    formRequest({
      object: input.instagram ? "instagram" : "page",
      callback_url: input.callbackUrl,
      verify_token: input.verifyToken,
      fields: input.instagram ? INSTAGRAM_FIELDS : PAGE_FIELDS,
      include_values: "true",
      access_token: `${input.appId}|${input.appSecret}`,
    }),
    input.instagram
      ? "Failed to configure Instagram messaging webhooks for the Meta app"
      : "Failed to configure Page messaging webhooks for the Meta app",
    http,
  );
}
