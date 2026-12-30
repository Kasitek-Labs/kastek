import test from "node:test";
import assert from "node:assert/strict";
import { as, createTestApp, session } from "./helpers.js";

async function workspaceBase(app: any, email: string) {
  const { workspaceId } = await session(app, email);
  return { workspaceId, headers: as(email), base: `/api/workspaces/${workspaceId}` };
}

test("profile documents upload to private storage and persist as draft document references", async () => {
  const { app, evidenceStore } = await createTestApp();
  try {
    const { base, headers, workspaceId } = await workspaceBase(app, "profile-documents@example.com");
    const bytes = Buffer.from("# Refund policy\n\nRefunds are available for 30 days.\n", "utf8");
    const uploaded = await app.inject({
      method: "POST",
      url: `${base}/profile-documents?filename=${encodeURIComponent("refund-policy.md")}&mimeType=${encodeURIComponent("text/markdown")}`,
      headers: { ...headers, "content-type": "application/octet-stream" },
      payload: bytes,
    });
    assert.equal(uploaded.statusCode, 201, uploaded.body);
    const document = uploaded.json().document;
    assert.equal(document.name, "refund-policy.md");
    assert.equal(document.mimeType, "text/markdown");
    assert.equal(document.sizeBytes, bytes.byteLength);
    assert.match(document.sha256, /^[a-f0-9]{64}$/);
    assert.equal(document.artifactKey, `${workspaceId}/${document.artifactKey.split("/")[1]}`);
    assert.deepEqual(await evidenceStore.read(document.artifactKey), bytes);

    const draft = {
      name: "Policy assistant",
      instructions: "Answer using the attached policy.",
      model: { provider: "openai", model: "gpt-4.1-mini" },
      knowledgeBases: [
        {
          name: "Policies",
          description: "Customer policies",
          documents: [document],
        },
      ],
    };
    const created = await app.inject({
      method: "POST",
      url: `${base}/profiles`,
      headers,
      payload: { id: "policy-assistant", draft },
    });
    assert.equal(created.statusCode, 201, created.body);
    assert.deepEqual(created.json().profile.draft.knowledgeBases, draft.knowledgeBases);

    const published = await app.inject({
      method: "POST",
      url: `${base}/profiles/policy-assistant/publish`,
      headers,
      payload: {},
    });
    assert.equal(published.statusCode, 201, published.body);
    assert.deepEqual(published.json().revision.draft.knowledgeBases, draft.knowledgeBases);

    const exported = await app.inject({
      method: "GET",
      url: `${base}/profiles/policy-assistant/export`,
      headers,
    });
    assert.equal(exported.statusCode, 200, exported.body);
    assert.deepEqual(exported.json().profile.draft.knowledgeBases, draft.knowledgeBases);
  } finally {
    await app.close();
  }
});

test("profile document uploads reject missing metadata and invalid bodies", async () => {
  const { app } = await createTestApp();
  try {
    const { base, headers } = await workspaceBase(app, "profile-documents-invalid@example.com");
    const missingName = await app.inject({
      method: "POST",
      url: `${base}/profile-documents?mimeType=text%2Fmarkdown`,
      headers: { ...headers, "content-type": "application/octet-stream" },
      payload: Buffer.from("hello"),
    });
    assert.equal(missingName.statusCode, 400);

    const empty = await app.inject({
      method: "POST",
      url: `${base}/profile-documents?filename=empty.txt&mimeType=text%2Fplain`,
      headers: { ...headers, "content-type": "application/octet-stream" },
      payload: Buffer.alloc(0),
    });
    assert.equal(empty.statusCode, 400);

    const badMime = await app.inject({
      method: "POST",
      url: `${base}/profile-documents?filename=policy.txt&mimeType=not-a-mime-type`,
      headers: { ...headers, "content-type": "application/octet-stream" },
      payload: Buffer.from("hello"),
    });
    assert.equal(badMime.statusCode, 400);
  } finally {
    await app.close();
  }
});
