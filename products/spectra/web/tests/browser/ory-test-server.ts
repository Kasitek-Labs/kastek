import { startOryBrowserStub } from "./ory-fixture";

const stub = await startOryBrowserStub();
process.stdout.write("Ory browser test stub ready on https://127.0.0.1:4443\n");

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void stub.close().finally(() => process.exit(0));
  });
}
