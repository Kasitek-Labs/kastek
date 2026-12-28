import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import { legacyGrowthRedirects } from './src/lib/redirects.mjs';

const sidebar = [
  {
    label: 'Get started',
    items: [
      { label: 'Overview', link: '/nexus/' },
      { label: 'Quickstart', link: '/nexus/quickstart/' },
    ],
  },
  {
    label: 'Guides',
    items: [
      { label: 'Connect an Agent Server', link: '/nexus/connect-server/' },
      { label: 'Agents and runs', link: '/nexus/agents-and-runs/' },
      { label: 'Approvals and reviews', link: '/nexus/approvals/' },
      { label: 'Tools and connections', link: '/nexus/tools/' },
      { label: 'Usage and entitlements', link: '/nexus/usage/' },
      { label: 'Workspaces and settings', link: '/nexus/workspaces/' },
    ],
  },
  {
    label: 'Reference',
    items: [
      { label: 'Concepts', link: '/nexus/concepts/' },
      { label: 'Troubleshooting', link: '/nexus/troubleshooting/' },
    ],
  },
  {
    label: 'Get started',
    items: [
      { label: 'Overview', link: '/ripple/' },
      { label: 'Quickstart', link: '/ripple/quickstart/' },
      { label: 'Getting started overview', link: '/ripple/getting-started/overview/' },
      { label: 'Accessing your workspace', link: '/ripple/getting-started/accessing-your-workspace/' },
      { label: 'Roles and permissions', link: '/ripple/getting-started/roles-and-permissions/' },
    ],
  },
  {
    label: 'Workspace',
    items: [
      { label: 'Organization and branding', link: '/ripple/workspace/domains-and-branding/' },
      { label: 'Team and invitations', link: '/ripple/workspace/team/' },
      { label: 'Workspace settings', link: '/ripple/workspace/settings/' },
      { label: 'Notifications', link: '/ripple/workspace/notifications/' },
    ],
  },
  {
    label: 'Operations',
    items: [
      { label: 'Overview dashboard', link: '/ripple/operations/dashboard/' },
      { label: 'Contacts', link: '/ripple/operations/contacts/' },
      { label: 'Inbox and conversations', link: '/ripple/operations/conversations/' },
      { label: 'Calls', link: '/ripple/operations/calls/' },
      { label: 'Bookings', link: '/ripple/operations/bookings/' },
      { label: 'Social connections', link: '/ripple/operations/social-connections/' },
      { label: 'Posts, media and templates', link: '/ripple/operations/content-reuse/' },
      { label: 'Campaigns', link: '/ripple/operations/campaigns/' },
      { label: 'Content analytics', link: '/ripple/operations/analytics/' },
      { label: 'Audio input', link: '/ripple/operations/audio-input/' },
    ],
  },
  {
    label: 'API',
    items: [
      { label: 'Public API v1', link: '/ripple/api/public-v1/' },
      { label: 'Agent connection guide', link: '/ripple/api/agent-connection-guide/' },
      { label: 'Agent specification', link: '/ripple/api/agent-spec/' },
      { label: 'Agent composition', link: '/ripple/api/agent-composition/' },
      { label: 'Agent REST', link: '/ripple/api/agent-rest/' },
      { label: 'MCP integration', link: '/ripple/api/mcp-integration/' },
    ],
  },
  {
    label: 'Reference',
    items: [
      { label: 'Implemented features', link: '/ripple/reference/implemented-features/' },
      { label: 'URL structure', link: '/ripple/reference/url-structure/' },
      { label: 'Troubleshooting', link: '/ripple/troubleshooting/' },
    ],
  },
  {
    label: 'Get started',
    items: [
      { label: 'Overview', link: '/vessel/' },
      { label: 'Quickstart', link: '/vessel/quickstart/' },
    ],
  },
  {
    label: 'Agency staff guides',
    items: [
      { label: 'Business setup and branding', link: '/vessel/business-setup/' },
      { label: 'Clients and invitations', link: '/vessel/clients-and-invitations/' },
      { label: 'Roles and access', link: '/vessel/roles-and-access/' },
      { label: 'Settings and email sending', link: '/vessel/settings-and-email/' },
    ],
  },
  {
    label: 'Client audience',
    items: [
      { label: 'Client experience', link: '/vessel/client-experience/' },
      { label: 'Client help', link: '/vessel/client-help/' },
    ],
  },
  {
    label: 'Reference',
    items: [
      { label: 'Troubleshooting', link: '/vessel/troubleshooting/' },
      { label: 'URL structure', link: '/vessel/url-structure/' },
    ],
  },
  {
    label: 'Get started',
    items: [
      { label: 'Overview', link: '/spectra/' },
      { label: 'Quickstart', link: '/spectra/quickstart/' },
    ],
  },
  {
    label: 'Guides',
    items: [
      { label: 'Agent profiles', link: '/spectra/agent-profiles/' },
      { label: 'Regression plans', link: '/spectra/regression-plans/' },
      { label: 'Suites and cases', link: '/spectra/suites/' },
      { label: 'Library', link: '/spectra/library/' },
      { label: 'Runs and baselines', link: '/spectra/runs-and-baselines/' },
      { label: 'Regressions, triage and captures', link: '/spectra/regressions-and-captures/' },
      { label: 'Connections', link: '/spectra/connections/' },
    ],
  },
  {
    label: 'Reference',
    items: [
      { label: 'Troubleshooting', link: '/spectra/troubleshooting/' },
    ],
  },
  {
    label: 'Platform',
    items: [
      { label: 'Overview', link: '/platform/' },
      { label: 'Accounts and sign-in', link: '/platform/accounts/' },
      { label: 'Workspaces and access', link: '/platform/workspaces/' },
      { label: 'Credentials and API keys', link: '/platform/credentials/' },
      { label: 'Billing and plans', link: '/platform/billing/' },
      { label: 'Product telemetry & privacy', link: '/platform/telemetry/' },
      { label: 'Support', link: '/platform/support/' },
    ],
  },
];

export default defineConfig({
  site: 'https://docs.kasitek.co.za',
  redirects: legacyGrowthRedirects,
  integrations: [
    starlight({
      title: 'KasiTek Labs',
      description: 'Product and platform documentation for KasiTek Labs.',
      favicon: '/favicon.svg',
      customCss: ['./src/styles/custom.css'],
      components: {
        Header: './src/components/Header.astro',
        SiteTitle: './src/components/SiteTitle.astro',
        Footer: './src/components/Footer.astro',
      },
      routeMiddleware: './src/route-data.ts',
      sidebar,
      credits: false,
      expressiveCode: {
        themes: ['github-light', 'github-dark'],
      },
      head: [
        { tag: 'meta', attrs: { name: 'theme-color', content: '#182b25' } },
      ],
    }),
  ],
});
