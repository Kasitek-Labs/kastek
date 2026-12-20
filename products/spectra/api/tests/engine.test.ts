import test from "node:test";
import assert from "node:assert/strict";
import {
  TargetExecutionError,
  assertNetworkAllowed,
  executeTarget,
  gradeTrial,
  isPrivateAddress,
  validateSuiteCases,
  validateTargetConfig,
  validateTargetUrl,
} from "../src/engine.js";

const publicLookup = async () => [{ address: "203.0.113.5", family: 4 }];
const policy = { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 1000 };

test("URL validation blocks credentials, insecure schemes, localhost and private IP literals", () => {
  assert.throws(() => validateTargetUrl("http://agent.example.com/x", policy), (error: any) => error.code === "insecure_url");
  assert.throws(() => validateTargetUrl("https://user:pass@agent.example.com/x", policy), (error: any) => error.code === "invalid_url");
  for (const url of [
    "https://localhost/x",
    "https://api.localhost/x",
    "https://service.internal/x",
    "https://printer.local/x",
    "https://127.0.0.1/x",
    "https://10.0.0.8/x",
    "https://172.20.1.1/x",
    "https://192.168.1.4/x",
    "https://169.254.169.254/latest/meta-data",
    "https://[::1]/x",
    "https://[fc00::1]/x",
    "https://[::ffff:127.0.0.1]/x",
  ]) {
    assert.throws(() => validateTargetUrl(url, policy), (error: any) => error.code === "private_destination", url);
  }
  assert.equal(validateTargetUrl("https://agent.example.com/respond", policy).hostname, "agent.example.com");
  // Development opt-in allows loopback HTTP when explicitly configured.
  const devPolicy = { allowHttpTargets: true, allowPrivateTargets: true, timeoutMs: 1000 };
  assert.equal(validateTargetUrl("http://127.0.0.1:8080/respond", devPolicy).hostname, "127.0.0.1");
});

test("DNS resolution blocks hostnames resolving to private or link-local addresses", async () => {
  await assert.rejects(
    assertNetworkAllowed(new URL("https://rebind.example.com/x"), policy, async () => [{ address: "10.1.2.3", family: 4 }]),
    (error: any) => error.code === "private_destination",
  );
  await assert.rejects(
    assertNetworkAllowed(new URL("https://rebind.example.com/x"), policy, async () => [
      { address: "203.0.113.5", family: 4 },
      { address: "127.0.0.1", family: 4 },
    ]),
    (error: any) => error.code === "private_destination",
  );
  await assert.rejects(
    assertNetworkAllowed(new URL("https://missing.example.com/x"), policy, async () => []),
    (error: any) => error.code === "dns_failed",
  );
  await assert.doesNotReject(assertNetworkAllowed(new URL("https://agent.example.com/x"), policy, publicLookup));
  assert.equal(isPrivateAddress("8.8.8.8"), false);
  assert.equal(isPrivateAddress("100.64.0.1"), true);
  assert.equal(isPrivateAddress("not-an-ip"), true);
});

test("HTTP target request/response mapping, redirects, errors and timeouts", async () => {
  const target = {
    id: "t1",
    name: "agent",
    kind: "http-json" as const,
    config: { url: "https://agent.example.com/respond", method: "POST" as const, requestTemplate: '{"message":"{{input}}"}', outputPath: "data.answer", timeoutMs: 800 },
  };
  let captured: any = null;
  const result = await executeTarget(target, 'quote " and \\ backslash', {
    policy,
    lookupImpl: publicLookup,
    fetchImpl: (async (url: any, init: any) => {
      captured = { url: String(url), init };
      return new Response(JSON.stringify({ data: { answer: "Hello! How can I help?" } }), { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(result.actual, "Hello! How can I help?");
  assert.deepEqual(JSON.parse(captured.init.body), { message: 'quote " and \\ backslash' });
  assert.equal(captured.init.redirect, "manual");

  // Redirects are never followed.
  await assert.rejects(
    executeTarget(target, "x", {
      policy,
      lookupImpl: publicLookup,
      fetchImpl: (async () => new Response("", { status: 302, headers: { location: "http://169.254.169.254/" } })) as typeof fetch,
    }),
    (error: any) => error instanceof TargetExecutionError && error.code === "redirect_blocked",
  );
  // Non-2xx responses expose status only.
  await assert.rejects(
    executeTarget(target, "x", {
      policy,
      lookupImpl: publicLookup,
      fetchImpl: (async () => new Response("secret stack trace", { status: 500 })) as typeof fetch,
    }),
    (error: any) => error.code === "target_http_error" && /HTTP target returned 500/.test(error.message) && !error.message.includes("secret"),
  );
  // Missing output path is a safe error.
  await assert.rejects(
    executeTarget(target, "x", {
      policy,
      lookupImpl: publicLookup,
      fetchImpl: (async () => new Response(JSON.stringify({ data: {} }), { status: 200 })) as typeof fetch,
    }),
    (error: any) => error.code === "invalid_response",
  );
  // Network failures are redacted.
  await assert.rejects(
    executeTarget(target, "x", {
      policy,
      lookupImpl: publicLookup,
      fetchImpl: (async () => {
        throw new Error("connect ECONNREFUSED https://user:pass@internal");
      }) as typeof fetch,
    }),
    (error: any) => error.code === "target_unreachable" && !error.message.includes("internal"),
  );
  // Timeout errors map to target_timeout.
  await assert.rejects(
    executeTarget(target, "x", {
      policy,
      lookupImpl: publicLookup,
      fetchImpl: (async () => {
        const error = new Error("timed out");
        error.name = "TimeoutError";
        throw error;
      }) as typeof fetch,
    }),
    (error: any) => error.code === "target_timeout",
  );
  // Private lookup never calls fetch.
  let fetched = false;
  await assert.rejects(
    executeTarget(target, "x", {
      policy,
      lookupImpl: async () => [{ address: "127.0.0.1", family: 4 }],
      fetchImpl: (async () => {
        fetched = true;
        return new Response("{}", { status: 200 });
      }) as typeof fetch,
    }),
    (error: any) => error.code === "private_destination",
  );
  assert.equal(fetched, false);
});

test("secret header injection uses configured header and prefix", async () => {
  let headers: Record<string, string> = {};
  await executeTarget(
    {
      id: "t",
      name: "agent",
      kind: "http-json",
      config: { url: "https://agent.example.com/x", secretRef: "key", authHeader: "x-api-key", authPrefix: "" },
    },
    "ping",
    {
      policy,
      lookupImpl: publicLookup,
      secret: "s3cr3t",
      fetchImpl: (async (_url: any, init: any) => {
        headers = init.headers;
        return new Response(JSON.stringify({ reply: "ok" }), { status: 200 });
      }) as typeof fetch,
    },
  );
  assert.equal(headers["x-api-key"], "s3cr3t");
});

test("graders and suite config validation", () => {
  assert.equal(gradeTrial({ type: "equals", ignoreCase: true }, "hello!", "HELLO!").passed, true);
  assert.equal(gradeTrial({ type: "contains", value: "30 days" }, "Available within 30 DAYS", "x").passed, true);
  assert.equal(gradeTrial({ type: "regex", value: "^\\d+ days$", ignoreCase: false }, "30 days", "x").passed, true);
  assert.equal(gradeTrial({ type: "regex", value: "[" }, "x", "x").passed, false);
  assert.equal(gradeTrial({ type: "equals" }, "a", "b").passed, false);
  assert.throws(() => validateSuiteCases([]), /at least one case/);
  assert.throws(() => validateSuiteCases([{ id: "a", input: "x", expected: "y" }, { id: "a", input: "x", expected: "y" }]), /Duplicate case id/);
  assert.throws(() => validateSuiteCases([{ id: "a", input: 5, expected: "y" }]), /string input/);
  assert.throws(() => validateSuiteCases([{ id: "a", input: "x", expected: "y", grader: { type: "unknown" } }]), /unsupported grader/);
  const cases = validateSuiteCases([{ input: "x", expected: "y", grader: { type: "contains", value: "y" } }]);
  assert.equal(cases[0]!.id, "case-1");
  assert.throws(() => validateTargetConfig("http-json", { url: "" }), /requires a URL/);
  assert.throws(() => validateTargetConfig("http-json", { url: "https://x.test", headers: { Cookie: "a=b" } }), /workspace secret/);
  const fixture = validateTargetConfig("fixture", { variant: "broken", responses: { q: "a" } });
  assert.deepEqual(fixture, { variant: "broken", responses: { q: "a" } });
});
