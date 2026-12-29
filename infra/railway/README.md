# Railway watch paths

`watch-paths.json` records the production repository-root watch patterns for all 14 Git-backed
Railway services, including the three Spectra services (`spectra-api`, `spectra-worker` and
`spectra-web`). Nine database services deploy pinned images and have no Git source.

Watch each service's runtime source, schema/migrations, package/build configuration and actual
shared packages. API/worker pairs share one product artifact and intentionally share watch paths.
Root workspace manifests and the lockfile affect all Node backends. Shared contracts and server
support also affect all consuming Node backends. Backend Dockerfile changes affect the services
using that image; Identity and the Collector use their own build inputs.

`VERSION`, product documentation, tests, frontend source and this inventory do not trigger backend
deployments. Release metadata changes alone do not change an application image. A release that
needs an otherwise unchanged service rebuilt must explicitly deploy that service. Watch paths do
not replace migrations, dependency review or runtime verification.

These patterns are configured in each existing production Railway service's build settings. They are
not a Railway config file and do not apply automatically on push. The Spectra services have repo
config-as-code (`railway.api.json`, `railway.worker.json`, `railway.json`) and watch-path inventory
ready for creation, but have not been deployed to production. When changing this inventory or
creating a service, update the matching service's `watchPatterns` through Railway settings/API and
read the value back. Keep other service settings unchanged. Railway config-as-code can override
dashboard settings, so any future linked configuration must preserve the corresponding patterns.

Run `node scripts/check-railway-watch-paths.mjs` under Node 24 to check representative runtime,
shared, schema and excluded changes. The check verifies this inventory; production readback verifies
the deployed configuration. Before changing live settings, retain the previous patterns for rollback.
The 2026-11-02 rollout narrowed the then 12 live Git-backed services and verified six image-only
sources. It retained the old account's service-scoped approach, translated to the current monorepo
paths. The three Spectra entries were added afterwards for issue #119 and await service creation.
The retired standalone Agents API, Agents worker and Restate entries were removed from the
inventory; the retained legacy `agents-db` remains an image-only database service. Agent Server
deployments are owned by the independent `Kasitek-Labs/agents` repository.

References: [Railway build configuration](https://docs.railway.com/builds/build-configuration),
[config-as-code precedence](https://docs.railway.com/config-as-code/reference).
