export const DOCS_ORIGIN = 'https://docs.kasitek.co.za';

/**
 * Stable help topic keys mapped to public documentation paths.
 * Product index paths are used as the fallback for unknown topics.
 */
export const HELP_MAP = {
  nexus: {
    base: '/nexus/',
    topics: {
      overview: '/nexus/',
      quickstart: '/nexus/quickstart/',
      'connect-server': '/nexus/connect-server/',
      'connection-health': '/nexus/connect-server/',
      'agents-and-runs': '/nexus/agents-and-runs/',
      'failed-run': '/nexus/agents-and-runs/',
      approvals: '/nexus/approvals/',
      usage: '/nexus/usage/',
      workspaces: '/nexus/workspaces/',
      concepts: '/nexus/concepts/',
      troubleshooting: '/nexus/troubleshooting/',
    },
  },
  ripple: {
    base: '/ripple/',
    topics: {
      overview: '/ripple/',
      quickstart: '/ripple/quickstart/',
      'getting-started': '/ripple/getting-started/overview/',
      'access-workspace': '/ripple/getting-started/accessing-your-workspace/',
      roles: '/ripple/getting-started/roles-and-permissions/',
      organization: '/ripple/workspace/domains-and-branding/',
      'workspace-settings': '/ripple/workspace/settings/',
      team: '/ripple/workspace/team/',
      notifications: '/ripple/workspace/notifications/',
      dashboard: '/ripple/operations/dashboard/',
      contacts: '/ripple/operations/contacts/',
      inbox: '/ripple/operations/conversations/',
      conversations: '/ripple/operations/conversations/',
      calls: '/ripple/operations/calls/',
      bookings: '/ripple/operations/bookings/',
      connections: '/ripple/operations/social-connections/',
      'channel-reconnect': '/ripple/operations/social-connections/',
      'channel-access': '/ripple/operations/social-connections/',
      posts: '/ripple/operations/content-reuse/',
      publishing: '/ripple/operations/content-reuse/',
      'publish-error': '/ripple/operations/content-reuse/',
      'retry-post': '/ripple/operations/content-reuse/',
      campaigns: '/ripple/operations/campaigns/',
      analytics: '/ripple/operations/analytics/',
      'audio-input': '/ripple/operations/audio-input/',
      'public-api': '/ripple/api/public-v1/',
      'agent-connection': '/ripple/api/agent-connection-guide/',
      'agent-rest': '/ripple/api/agent-rest/',
      mcp: '/ripple/api/mcp-integration/',
      troubleshooting: '/ripple/troubleshooting/',
    },
  },
  vessel: {
    base: '/vessel/',
    topics: {
      overview: '/vessel/',
      quickstart: '/vessel/quickstart/',
      'business-setup': '/vessel/business-setup/',
      branding: '/vessel/business-setup/',
      clients: '/vessel/clients-and-invitations/',
      'clients-and-invitations': '/vessel/clients-and-invitations/',
      invitations: '/vessel/clients-and-invitations/',
      'roles-and-access': '/vessel/roles-and-access/',
      'settings-and-email': '/vessel/settings-and-email/',
      domains: '/vessel/business-setup/',
      email: '/vessel/settings-and-email/',
      'client-experience': '/vessel/client-experience/',
      'client-help': '/vessel/client-help/',
      troubleshooting: '/vessel/troubleshooting/',
      'url-structure': '/vessel/url-structure/',
    },
  },
  spectra: {
    base: '/spectra/',
    topics: {
      overview: '/spectra/',
      quickstart: '/spectra/quickstart/',
      profiles: '/spectra/agent-profiles/',
      'agent-profiles': '/spectra/agent-profiles/',
      plans: '/spectra/regression-plans/',
      'regression-plans': '/spectra/regression-plans/',
      suites: '/spectra/suites/',
      library: '/spectra/library/',
      runs: '/spectra/runs-and-baselines/',
      baselines: '/spectra/runs-and-baselines/',
      regressions: '/spectra/regressions-and-captures/',
      triage: '/spectra/regressions-and-captures/',
      captures: '/spectra/regressions-and-captures/',
      evidence: '/spectra/regressions-and-captures/',
      connections: '/spectra/connections/',
      troubleshooting: '/spectra/troubleshooting/',
    },
  },
  platform: {
    base: '/platform/',
    topics: {
      overview: '/platform/',
      accounts: '/platform/accounts/',
      workspaces: '/platform/workspaces/',
      credentials: '/platform/credentials/',
      billing: '/platform/billing/',
      telemetry: '/platform/telemetry/',
      support: '/platform/support/',
    },
  },
};

/** Resolve a product help topic to a public docs path, falling back to the product index. */
export function helpTopicPath(product, topic) {
  const productEntry = HELP_MAP[product];
  if (!productEntry) return '/';
  if (typeof topic === 'string' && Object.prototype.hasOwnProperty.call(productEntry.topics, topic)) {
    return productEntry.topics[topic];
  }
  return productEntry.base;
}

/** Resolve a product help topic to an absolute public docs URL. */
export function docsHelpUrl(product, topic) {
  return `${DOCS_ORIGIN}${helpTopicPath(product, topic)}`;
}

/**
 * Vessel client help may use an agency-configured support destination before the public client guide.
 * Only explicit https/http URLs and email addresses are accepted.
 */
export function vesselClientHelpDestination(context, topic = 'client-help') {
  const widgetConfig = context?.branding?.widgetConfig;
  if (widgetConfig && typeof widgetConfig === 'object') {
    const supportUrl = typeof widgetConfig.supportUrl === 'string' ? widgetConfig.supportUrl.trim() : '';
    if (/^https?:\/\//i.test(supportUrl)) return supportUrl;
    const supportEmail = typeof widgetConfig.supportEmail === 'string' ? widgetConfig.supportEmail.trim() : '';
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail)) return `mailto:${supportEmail}`;
  }
  return docsHelpUrl('vessel', topic);
}
