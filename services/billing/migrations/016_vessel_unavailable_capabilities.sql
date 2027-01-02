-- Owner decision (2026-01-01): Vessel bulk client templates and agent commands
-- are unavailable for this rollout. Mark the capability catalog rows pending
-- and hidden from customer offers, and roll current active plan versions onto
-- new immutable versions without those entitlements. Historical plan versions,
-- subscriptions pinned to them, and invoice snapshots stay untouched.

UPDATE billing.capabilities
   SET implementation_status='product_pending',
       visible_to_customer=false,
       updated_at=now()
 WHERE key IN (
   'agency.feature.bulk_templates',
   'limit.agency_agent_commands',
   'agency_agent_commands'
 );

UPDATE billing.capabilities
   SET description='View read-only agent listings for Agency client workspaces.',
       updated_at=now()
 WHERE key='agency.feature.agents';

DO $$
DECLARE
  current_version record;
  next_version integer;
  new_version_id text;
BEGIN
  FOR current_version IN
    SELECT v.*
      FROM billing.plan_versions v
      JOIN billing.plans p ON p.id=v.plan_id
     WHERE p.status='active'
       AND v.status='active'
       AND v.active=true
       AND EXISTS (
         SELECT 1
           FROM billing.plan_entitlements pe
          WHERE pe.plan_version_id=v.id
            AND pe.key IN (
              'agency.feature.bulk_templates',
              'limit.agency_agent_commands',
              'agency_agent_commands'
            )
       )
     ORDER BY p.key, v.currency
  LOOP
    SELECT COALESCE(MAX(version), 0) + 1
      INTO next_version
      FROM billing.plan_versions
     WHERE plan_id=current_version.plan_id;

    new_version_id := 'plv_' || replace(gen_random_uuid()::text, '-', '');

    UPDATE billing.plan_versions
       SET status='retired', active=false, updated_at=now()
     WHERE id=current_version.id;

    INSERT INTO billing.plan_versions(
      id, plan_id, version, status, interval, credit_grant_interval, currency,
      amount_minor, tax_inclusive, tax_rate_bps, credits_per_period,
      paystack_plan_code, active, effective_from, published_at, published_by,
      notes
    ) VALUES (
      new_version_id, current_version.plan_id, next_version, 'active',
      current_version.interval, current_version.credit_grant_interval,
      current_version.currency, current_version.amount_minor,
      current_version.tax_inclusive, current_version.tax_rate_bps,
      current_version.credits_per_period, current_version.paystack_plan_code,
      true, now(), now(), 'migration_016',
      'Removed unavailable Vessel bulk templates and agent commands from current offer'
    );

    INSERT INTO billing.plan_entitlements(
      id, plan_version_id, key, value, metadata
    )
    SELECT 'ple_' || replace(gen_random_uuid()::text, '-', ''),
           new_version_id, pe.key, pe.value, pe.metadata
      FROM billing.plan_entitlements pe
     WHERE pe.plan_version_id=current_version.id
       AND pe.key NOT IN (
         'agency.feature.bulk_templates',
         'limit.agency_agent_commands',
         'agency_agent_commands'
       );

    INSERT INTO billing.plan_provider_prices(
      id, plan_version_id, provider, currency, external_price_id, active
    )
    SELECT 'ppp_' || replace(gen_random_uuid()::text, '-', ''),
           new_version_id, pp.provider, pp.currency, pp.external_price_id,
           pp.active
      FROM billing.plan_provider_prices pp
     WHERE pp.plan_version_id=current_version.id;
  END LOOP;
END $$;
