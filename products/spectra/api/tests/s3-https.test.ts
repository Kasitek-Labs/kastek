import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { createServer as createHttpsServer, request as httpsRequest } from "node:https";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSpectraApp } from "../src/app.js";
import { decodeSecretKey, loadSpectraConfig } from "../src/config.js";
import { createEvidenceStore, S3EvidenceStore } from "../src/evidence.js";
import { MemorySpectraStore } from "../src/store/memory.js";
import { runWorkerOnce } from "../src/worker.js";
import { as, session, TEST_SECRET_KEY } from "./helpers.js";

const policy = { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 1000 };

function makeCaFetch(ca: string): typeof fetch {
  return ((input: any, init: any = {}) =>
    new Promise<Response>((resolve, reject) => {
      const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : String(input.url);
      const url = new URL(rawUrl);
      const headers: Record<string, string> = {};
      for (const [key, value] of Object.entries(init.headers ?? {})) headers[key] = String(value);
      const request = httpsRequest(
        url,
        {
          method: init.method ?? "GET",
          headers,
          ca,
          rejectUnauthorized: true,
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
          response.on("end", () => {
            const status = response.statusCode ?? 500;
            resolve(
              new Response(status === 204 || status === 304 ? null : Buffer.concat(chunks), {
                status,
                headers: response.headers as Record<string, string>,
              }),
            );
          });
        },
      );
      request.on("error", reject);
      if (init.body !== undefined) {
        const body = typeof init.body === "string" ? Buffer.from(init.body) : Buffer.isBuffer(init.body) ? init.body : Buffer.from(init.body as Uint8Array);
        request.write(body);
      }
      request.end();
    })) as typeof fetch;
}

test("private S3 evidence storage works over local HTTPS with certificate trust, encryption and deletion", async (t) => {
  const work = await mkdtemp(join(tmpdir(), "spectra-s3-https-test-"));
  const generate = spawnSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      join(work, "key.pem"),
      "-out",
      join(work, "cert.pem"),
      "-days",
      "2",
      "-subj",
      "/CN=127.0.0.1",
      "-addext",
      "subjectAltName=IP:127.0.0.1,DNS:localhost",
    ],
    { encoding: "utf8" },
  );
  if (generate.status !== 0) {
    t.skip("openssl is unavailable for the local HTTPS S3 rehearsal");
    return;
  }
  const cert = await readFile(join(work, "cert.pem"), "utf8");
  const key = await readFile(join(work, "key.pem"), "utf8");
  const objects = new Map<string, Buffer>();
  const requests: Array<{ method: string; path: string; authorization: string }> = [];
  const accessKeyId = "AKIASECURETEST";
  const secretAccessKey = "spectra-https-s3-secret";
  const region = "us-east-1";
  const bucket = "spectra-https-evidence";

  const readBody = (req: IncomingMessage) =>
    new Promise<Buffer>((resolve) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      req.on("end", () => resolve(Buffer.concat(chunks)));
    });

  const fakeS3 = createHttpsServer({ cert, key }, (req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      try {
        const body = await readBody(req);
        const path = String(req.url ?? "/");
        const method = String(req.method ?? "GET");
        const authorization = String(req.headers.authorization ?? "");
        requests.push({ method, path, authorization });
        const match = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/([^,]+), SignedHeaders=([^,]+), Signature=([0-9a-f]{64})$/.exec(authorization);
        if (!match || match[1] !== accessKeyId) {
          res.writeHead(403);
          res.end("bad signature");
          return;
        }
        const amzDate = String(req.headers["x-amz-date"] ?? "");
        const payloadHash = createHash("sha256").update(body).digest("hex");
        if (req.headers["x-amz-content-sha256"] !== payloadHash) {
          res.writeHead(403);
          res.end("bad payload hash");
          return;
        }
        const day = amzDate.slice(0, 8);
        const headers = String(match[3]).split(";");
        const canonicalHeaders = headers.map((name) => `${name}:${String(req.headers[name] ?? "")}\n`).join("");
        const canonicalRequest = [method, path, "", canonicalHeaders, match[3], payloadHash].join("\n");
        const scope = `${day}/${region}/s3/aws4_request`;
        const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${createHash("sha256").update(canonicalRequest).digest("hex")}`;
        const hmac = (secret: string | Buffer, value: string) => createHmac("sha256", secret).update(value).digest();
        const signingKey = hmac(hmac(hmac(hmac(`AWS4${secretAccessKey}`, day), region), "s3"), "aws4_request");
        const expected = createHmac("sha256", signingKey).update(stringToSign).digest("hex");
        if (expected !== match[4]) {
          res.writeHead(403);
          res.end("signature mismatch");
          return;
        }
        const decoded = decodeURIComponent(path);
        if (!decoded.startsWith(`/${bucket}/`)) {
          res.writeHead(404);
          res.end();
          return;
        }
        if (method === "PUT") {
          objects.set(decoded, body);
          res.writeHead(200);
          res.end();
        } else if (method === "GET") {
          const stored = objects.get(decoded);
          if (!stored) {
            res.writeHead(404);
            res.end();
            return;
          }
          res.writeHead(200, { "content-type": "application/octet-stream" });
          res.end(stored);
        } else if (method === "DELETE") {
          if (!objects.delete(decoded)) {
            res.writeHead(404);
            res.end();
            return;
          }
          res.writeHead(204);
          res.end();
        } else {
          res.writeHead(405);
          res.end();
        }
      } catch (error) {
        res.writeHead(403);
        res.end(error instanceof Error ? error.message : "error");
      }
    })();
  });
  await new Promise<void>((resolve) => fakeS3.listen(0, "127.0.0.1", resolve));
  const address = fakeS3.address() as { port: number };
  const endpoint = `https://127.0.0.1:${address.port}`;
  try {
    const config = loadSpectraConfig({
      NODE_ENV: "test",
      SPECTRA_STORE: "memory",
      SPECTRA_AUTH_MODE: "development",
      SPECTRA_ARTIFACT_DIR: join(work, "artifacts"),
      SPECTRA_SECRET_KEY: TEST_SECRET_KEY,
      SPECTRA_S3_ENDPOINT: endpoint,
      SPECTRA_S3_REGION: region,
      SPECTRA_S3_BUCKET: bucket,
      SPECTRA_S3_ACCESS_KEY_ID: accessKeyId,
      SPECTRA_S3_SECRET_ACCESS_KEY: secretAccessKey,
    });
    const httpsFetch = makeCaFetch(cert);
    const secretKey = decodeSecretKey(config.secretKey!);
    const evidenceStore = createEvidenceStore(config, secretKey, httpsFetch);
    assert.ok(evidenceStore instanceof S3EvidenceStore);
    const store = new MemorySpectraStore();
    const app = await buildSpectraApp({ config, store, evidenceStore, fetchImpl: httpsFetch });
    await app.ready();
    const headers = as("https-s3@example.com");
    const { workspaceId } = await session(app, "https-s3@example.com");
    const base = `/api/workspaces/${workspaceId}`;
    const suites = (await app.inject({ method: "GET", url: `${base}/suites`, headers })).json().suites;
    const targets = (await app.inject({ method: "GET", url: `${base}/targets`, headers })).json().targets;
    const goodId = targets.find((target: any) => target.config.variant === "good").id;
    const run = (await app.inject({ method: "POST", url: `${base}/runs`, headers, payload: { suiteId: suites[0].id, targetId: goodId } })).json().run;
    while (await runWorkerOnce({ store, policy, evidenceStore })) {
      // drain
    }
    const artifacts = (await app.inject({ method: "GET", url: `${base}/runs/${run.id}/artifacts`, headers })).json().artifacts;
    assert.equal(artifacts.length, 1);
    assert.ok(requests.some((entry) => entry.method === "PUT" && entry.path.startsWith(`/${bucket}/${workspaceId}/`)));
    const stored = [...objects.values()][0]!;
    assert.equal(stored.toString("utf8").includes("spectra.evidence"), false);
    assert.equal(stored.toString("utf8").includes("Refunds are available within 30 days."), false);
    const download = await app.inject({ method: "GET", url: `${base}/artifacts/${artifacts[0].id}/download`, headers });
    assert.equal(download.statusCode, 200, download.body);
    assert.equal(download.json().schemaVersion, "spectra.evidence.v1");
    assert.equal(createHash("sha256").update(download.body).digest("hex"), artifacts[0].sha256);
    const deleted = await app.inject({ method: "DELETE", url: `${base}/runs/${run.id}`, headers });
    assert.equal(deleted.json().artifactsDeleted, 1);
    assert.equal(objects.size, 0);
    assert.ok(requests.some((entry) => entry.method === "DELETE"));
    await app.close();
  } finally {
    fakeS3.closeAllConnections();
    await new Promise<void>((resolve) => fakeS3.close(() => resolve()));
  }
});
