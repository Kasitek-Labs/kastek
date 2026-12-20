export type ProductKey = 'hub' | 'nexus' | 'ripple' | 'vessel' | 'spectra' | 'platform';

export interface ProductDefinition {
  key: ProductKey;
  name: string;
  shortName: string;
  tagline: string;
  description: string;
  href: string;
  logo: { light: string; dark: string } | null;
  mark: { light: string; dark: string } | null;
  aliases: string[];
}

export const PRODUCTS: Record<ProductKey, ProductDefinition> = {
  hub: {
    key: 'hub',
    name: 'KasiTek Labs',
    shortName: 'Docs',
    tagline: 'Product and platform documentation',
    description: 'Choose a product or search for the task you want to finish.',
    href: '/',
    logo: null,
    mark: null,
    aliases: ['KasiTek', 'documentation'],
  },
  nexus: {
    key: 'nexus',
    name: 'Nexus',
    shortName: 'Nexus',
    tagline: 'AI Agents Platform',
    description: 'Connect Agent Servers, inspect agents and runs, review approvals, and understand usage.',
    href: '/nexus/',
    logo: { light: '/nexus/svg/nexus-horizontal-on-light.svg', dark: '/nexus/svg/nexus-horizontal-on-dark.svg' },
    mark: { light: '/nexus/svg/nexus-mark-on-light.svg', dark: '/nexus/svg/nexus-mark-on-dark.svg' },
    aliases: ['KasiTek Cloud', 'Cloud', 'Agents'],
  },
  ripple: {
    key: 'ripple',
    name: 'Ripple',
    shortName: 'Ripple',
    tagline: 'Business Growth Platform',
    description: 'Plan and publish content, manage channels, track leads, and run customer conversations.',
    href: '/ripple/',
    logo: { light: '/ripple/svg/ripple-horizontal-on-light.svg', dark: '/ripple/svg/ripple-horizontal-on-dark.svg' },
    mark: { light: '/ripple/svg/ripple-mark-on-light.svg', dark: '/ripple/svg/ripple-mark-on-dark.svg' },
    aliases: ['KasiTek Growth', 'Growth'],
  },
  vessel: {
    key: 'vessel',
    name: 'Vessel',
    shortName: 'Vessel',
    tagline: 'White-label Agency Platform',
    description: 'Set up a branded agency workspace, invite clients, and manage access.',
    href: '/vessel/',
    logo: { light: '/vessel/svg/vessel-horizontal-on-light.svg', dark: '/vessel/svg/vessel-horizontal-on-dark.svg' },
    mark: { light: '/vessel/svg/vessel-mark-on-light.svg', dark: '/vessel/svg/vessel-mark-on-dark.svg' },
    aliases: ['KasiTek Agency', 'Agency'],
  },
  spectra: {
    key: 'spectra',
    name: 'Spectra',
    shortName: 'Spectra',
    tagline: 'Agent Evaluation Platform',
    description: 'Evaluate agents with suites, regression plans, baselines, triage and evidence in a managed or self-hosted workspace.',
    href: '/spectra/',
    logo: null,
    mark: { light: '/spectra/spectra-mark.svg', dark: '/spectra/spectra-mark.svg' },
    aliases: ['KasiTek Spectra', 'evaluations', 'evals'],
  },
  platform: {
    key: 'platform',
    name: 'Platform',
    shortName: 'Platform',
    tagline: 'Accounts, access and shared services',
    description: 'Resolve shared account, workspace, credential and billing questions.',
    href: '/platform/',
    logo: null,
    mark: null,
    aliases: ['KasiTek Identity', 'accounts'],
  },
};

export const PRODUCT_LIST: ProductDefinition[] = [
  PRODUCTS.nexus,
  PRODUCTS.ripple,
  PRODUCTS.vessel,
  PRODUCTS.spectra,
  PRODUCTS.platform,
];

export function productForId(id: string): ProductDefinition {
  const first = id.split('/')[0];
  if (first === 'nexus' || first === 'ripple' || first === 'vessel' || first === 'spectra' || first === 'platform') {
    return PRODUCTS[first];
  }
  return PRODUCTS.hub;
}

export function productForPath(pathname: string): ProductDefinition {
  const first = pathname.split('/').filter(Boolean)[0];
  if (first === 'nexus' || first === 'ripple' || first === 'vessel' || first === 'spectra' || first === 'platform') {
    return PRODUCTS[first];
  }
  return PRODUCTS.hub;
}
