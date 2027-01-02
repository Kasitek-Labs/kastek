import { decodeSecretKey, loadSpectraConfig } from "../config.js";
import { buildSpectraApp } from "../app.js";
import { createSpectraStore } from "../store/index.js";
import { createEvidenceStore } from "../evidence.js";
import { resolveAgentConnectionCredential, startWorkerLoop, type WorkerLoop } from "../worker.js";
import { spectraBillingClient, spectraMarkupBps } from "../billing.js";
import { decryptSecret } from "../crypto.js";
import { createSpectraOtlpIngestor, issueSpectraOtlpToken } from "../otlp.js";
import { ProductTelemetryClient, detectTelemetryDeployment } from "@kasitek-labs/server-support/product-telemetry";

async function main(): Promise<void> {
  const config = loadSpectraConfig();
  const productTelemetry = new ProductTelemetryClient({
    product: "spectra-api",
    version: "0.1.0",
    deployment: detectTelemetryDeployment(process.env, "self-hosted"),
    env: process.env,
  });
  const store = await createSpectraStore(config);
  const secretKey = config.secretKey ? decodeSecretKey(config.secretKey) : null;
  const evidenceStore = createEvidenceStore(config, secretKey);
  const app = await buildSpectraApp({ config, store, evidenceStore, productTelemetry });

  let worker: WorkerLoop | null = null;
  if (process.env.SPECTRA_EMBED_WORKER !== "false") {
    const otlpIngestor = createSpectraOtlpIngestor(config, secretKey);
    worker = startWorkerLoop({
      store,
      evidenceStore,
      productTelemetry,
      capacity: config.workerCapacity,
      billing: spectraBillingClient(),
      markupBps: spectraMarkupBps(),
      managedGrader: config.managedGrader,
      isClaimingEnabled: () => config.maintenanceMode === "off",
      policy: {
        allowHttpTargets: config.allowHttpTargets,
        allowPrivateTargets: config.allowPrivateTargets,
        timeoutMs: 20_000,
      },
      resolveSecret: async (workspaceId, name) => {
        const ciphertext = await store.getSecretCiphertext(workspaceId, name);
        if (!ciphertext || !secretKey) return null;
        return decryptSecret(ciphertext, secretKey);
      },
      resolveConnection: (workspaceId, connectionId) =>
        resolveAgentConnectionCredential(store, secretKey, workspaceId, connectionId),
      resolveOtlpToken: (input) =>
        issueSpectraOtlpToken(otlpIngestor, config, {
          workspaceId: input.workspaceId,
          runId: input.runId,
          trialKey: input.trialId,
          taskId: input.caseId,
          trial: 1,
          suiteId: input.suiteId,
          ...(input.profileId ? { profileId: input.profileId } : {}),
        }),
    });
  }

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      void (async () => {
        if (worker) await worker.stop();
        await app.close();
        await store.close();
      })().finally(() => process.exit(0));
    });
  }
  try {
    await app.listen({ host: config.host, port: config.port });
    void productTelemetry.maybePrintNotice();
    void productTelemetry.emit("server.started", {
      db: config.store === "postgres" ? "postgres" : "memory",
      authMode: "ory",
      usesAtifV2: true,
      success: true,
    });
  } catch {
    if (worker) await worker.stop();
    await app.close();
    await store.close();
    throw new Error("Spectra API could not start");
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : "Spectra API failed to start"}\n`);
  process.exitCode = 1;
});
