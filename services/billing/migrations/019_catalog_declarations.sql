-- Catalog accuracy: platform-wide BYOK/managed-model flags are declarations
-- enforced by product boundaries, and Growth has no deployment caller for the
-- agent_deployments limit/meter. Keep values and offers unchanged; mark the
-- catalog rows display-only and preserve publish validation for cloned plans.

UPDATE billing.capabilities
   SET description='Shared declaration; BYOK is governed at provider-connection boundaries and incurs no wallet markup.',
       implementation_status='display_only',
       updated_at=now()
 WHERE key='platform.feature.byok';

UPDATE billing.capabilities
   SET description='Shared declaration; each product enforces its own managed-model plan and wallet rules.',
       implementation_status='display_only',
       updated_at=now()
 WHERE key='platform.feature.managed_models';

UPDATE billing.capabilities
   SET description='Display-only declaration; no Growth deployment operation consumes this limit.',
       implementation_status='display_only',
       updated_at=now()
 WHERE key='limit.agent_deployments';

UPDATE billing.capabilities
   SET description='Display-only declaration; no Growth deployment operation records this meter.',
       implementation_status='display_only',
       updated_at=now()
 WHERE key='agent_deployments';

UPDATE billing.plan_entitlements
   SET metadata=COALESCE(metadata,'{}'::jsonb) || '{"enforcement":"display_only"}'::jsonb
 WHERE key='limit.agent_deployments';
