import { randomUUID } from "node:crypto";
import {
  decodeSecretKey,
  decryptSecret,
  createEvidenceStore,
  createSpectraTelemetry,
  loadSpectraConfig,
  resolveAgentConnectionCredential,
  spectraBillingClient,
  spectraMarkupBps,
  startWorkerLoop,
  createSpectraStore,
} from "@kasitek/spectra-api";
import type { WorkerLoop } from "@kasitek/spectra-api";

async function main(): Promise<void> {
  const config = loadSpectraConfig(process.env, { requireOry: false });
  const store = await createSpectraStore(config);
  const secretKey = config.secretKey ? decodeSecretKey(config.secretKey) : null;
  const evidenceStore = createEvidenceStore(config, secretKey);
  const productTelemetry = createSpectraTelemetry(process.env);
  const workerId = process.env.SPECTRA_WORKER_ID ?? `spectra-worker-${process.pid}-${randomUUID().slice(0, 6)}`;
  const worker: WorkerLoop = startWorkerLoop({
    store,
    workerId,
    evidenceStore,
    productTelemetry,
    capacity: config.workerCapacity,
    billing: spectraBillingClient(process.env),
    markupBps: spectraMarkupBps(process.env),
    managedGrader: config.managedGrader,
    isClaimingEnabled: () => config.maintenanceMode === "off",
    pollIntervalMs: Number(process.env.SPECTRA_WORKER_POLL_MS ?? 250),
    maxAttempts: Number(process.env.SPECTRA_WORKER_MAX_ATTEMPTS ?? 3),
    policy: {
      allowHttpTargets: config.allowHttpTargets,
      allowPrivateTargets: config.allowPrivateTargets,
      timeoutMs: Number(process.env.SPECTRA_TARGET_TIMEOUT_MS ?? 20_000),
    },
    resolveSecret: async (workspaceId, name) => {
      const ciphertext = await store.getSecretCiphertext(workspaceId, name);
      if (!ciphertext || !secretKey) return null;
      return decryptSecret(ciphertext, secretKey);
    },
    resolveConnection: (workspaceId, connectionId) =>
      resolveAgentConnectionCredential(store, secretKey, workspaceId, connectionId),
  });
  process.stdout.write(`spectra worker ready: ${workerId}\n`);

  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    process.stdout.write(`spectra worker stopping on ${signal}\n`);
    await worker.stop();
    await store.close();
    process.exit(0);
  };
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      void stop(signal);
    });
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : "Spectra worker failed to start"}\n`);
  process.exitCode = 1;
});
