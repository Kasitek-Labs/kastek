-- Spectra is a first-party product with its own billing account, free pilot
-- plan and entitlements. Core reads its signed snapshot when resolving
-- organisation access through the internal identity endpoint.

INSERT INTO billing.catalog_products (key, name, description)
VALUES ('spectra', 'KasiTek Spectra', 'Hosted evaluation workspaces, regression plans, baselines and evidence.')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE billing.account_links
  DROP CONSTRAINT IF EXISTS account_links_product_check;

ALTER TABLE billing.account_links
  ADD CONSTRAINT account_links_product_check
  CHECK (product IN ('growth', 'agents', 'agency', 'spectra'));

ALTER TABLE billing.usage_events
  DROP CONSTRAINT IF EXISTS usage_events_product_check;

ALTER TABLE billing.usage_events
  ADD CONSTRAINT usage_events_product_check
  CHECK (product IN ('growth', 'agents', 'agency', 'spectra'));
