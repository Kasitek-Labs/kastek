export const products = [
  {
    slug: "ripple",
    name: "Ripple",
    image: "/labs-v2/ripple.svg",
    tint: "#e2ebe5",
    title: "Turn conversations into customers.",
    description:
      "Plan and publish content, connect social and messaging channels, run campaigns and handle customer conversations from one workspace.",
    url: "https://app.kasitek.co.za",
    caption: "Design previews with sample data",
    summary:
      "Create and scale business growth strategies through intelligent marketing and customer engagement tools.",
    steps: [
      {
        label: "Campaigns",
        heading: "Plan the next campaign",
        copy: "Review ongoing and scheduled campaigns alongside their channels, budgets and performance. See which campaigns need attention before launching another.",
        image: "/products/campaigns.webp",
      },
      {
        label: "Inbox",
        heading: "Respond across channels",
        copy: "Find customer messages from WhatsApp, Instagram and email in one inbox. Filter by channel when you need to catch up on a specific conversation.",
        image: "/products/inbox.webp",
      },
      {
        label: "Analytics",
        heading: "See what brings people back",
        copy: "Compare campaign results over time and review which channels contributed to conversions before deciding where to spend next.",
        image: "/products/analytics.webp",
      },
    ],
    faq: [
      [
        "Who is Ripple for?",
        "Teams that publish content, run marketing campaigns and handle customer enquiries, from a local shop announcing a new collection to a service business following up with leads.",
      ],
      [
        "Which channels can I connect?",
        "Ripple connects social and messaging accounts such as Facebook, Instagram, LinkedIn, WhatsApp and email where your deployment supports them. You’ll need access to the accounts you want to connect.",
      ],
    ],
  },
  {
    slug: "nexus",
    name: "Nexus",
    image: "/labs-v2/nexus.svg",
    tint: "#e5e5ea",
    title: "Connect and operate your Agent Servers.",
    description:
      "Connect Agent Servers to a Nexus workspace, manage agents, knowledge, tools and channels, review run activity and approve guarded actions.",
    url: "https://nexus.kasitek.co.za",
    caption: "Product illustration · sample workspace",
    summary:
      "Deploy and orchestrate intelligent agents that connect to your tools, execute tasks and automate workflows.",
    steps: [
      {
        label: "Agents",
        heading: "Connect Agent Servers",
        copy: "Add an Agent Server to a workspace and open its agents. Nexus checks server health and agent versions while agent configuration stays on the server.",
        image: "/products/nexus-agents.svg",
      },
      {
        label: "Knowledge and tools",
        heading: "Configure knowledge and tools",
        copy: "Work with agent knowledge, built-in tools, MCP connections, HTTP actions and credentials. Nexus checks each change against the server’s capabilities and permissions.",
        image: "/products/nexus-tools.svg",
      },
      {
        label: "Channels and runs",
        heading: "Manage channels and inspect runs",
        copy: "Set up website and messaging channels, follow run activity and review pending approvals. Failed runs show the recorded step without rewriting server history.",
        image: "/products/nexus-runs.svg",
      },
    ],
    faq: [
      [
        "Who is Nexus for?",
        "Teams running one or more Agent Servers that need a shared workspace for agents, knowledge, tools, channels, approvals, usage and run activity.",
      ],
      [
        "What does Nexus store?",
        "Nexus keeps workspace records, server connections and encrypted credentials. Agents, knowledge, conversations, runs and tools stay on each Agent Server.",
      ],
    ],
  },
  {
    slug: "vessel",
    name: "Vessel",
    image: "/labs-v2/vessel.svg",
    tint: "#eee5d9",
    title: "Give every client a workspace of their own.",
    description:
      "Create branded businesses, manage client accounts, invite client users and deliver services under your own brand.",
    url: "https://vessel.kasitek.co.za",
    caption: "Business setup preview · demo account",
    summary:
      "Run your agency through branded client workspaces for services, collaboration and client relationships.",
    steps: [
      {
        label: "Business setup",
        heading: "Set up your business",
        copy: "Start with your business name and branding. The setup checklist keeps team invitations and client onboarding in view.",
        image: "/products/agency.png",
      },
      {
        label: "Branding",
        heading: "Make the portal yours",
        copy: "Choose colours and a business name for the client portal. Preview the result before sharing it with a client.",
        image: "/products/identity.webp",
      },
      {
        label: "Team",
        heading: "Bring in your team",
        copy: "Invite teammates to the business and manage client access from the business workspace.",
        image: "/products/team.webp",
      },
    ],
    faq: [
      [
        "Can I manage several businesses?",
        "Yes. Switch between businesses from the business list and open the workspace you want to manage.",
      ],
      [
        "Does changing my theme affect clients?",
        "Your personal appearance preferences are separate from the branding clients see in their portal.",
      ],
    ],
  },
  {
    slug: "spectra",
    name: "Spectra",
    image: "/labs-v2/spectra.svg",
    tint: "#f1f3df",
    title: "Build more reliable agents.",
    description:
      "Run suites against agent targets, compare every job with a saved baseline and inspect task-level evidence when something regresses.",
    url: "https://spectra.kasitek.co.za",
    caption: "Product illustration · sample workflow",
    summary:
      "Evaluate AI systems, catch regressions, benchmark performance and monitor reliability.",
    steps: [
      {
        label: "Agent profiles",
        heading: "Pin the agent under test",
        copy: "Create versioned agent profiles, validate a draft and publish an immutable revision. Regression plans reference the exact revision they evaluate.",
        image: "/products/spectra-profiles.svg",
      },
      {
        label: "Suites",
        heading: "Define tasks and graders",
        copy: "Author versioned suites with prompts, assertions and grader bindings. Hosted workspaces support deterministic text graders; self-hosted servers support the full task schema.",
        image: "/products/spectra-suites.svg",
      },
      {
        label: "Jobs and baselines",
        heading: "Compare runs and triage regressions",
        copy: "Inspect trials, trajectories and grader reasons, promote completed jobs to scoped baselines and review per-task deltas before shipping a change.",
        image: "/products/spectra-runs.svg",
      },
    ],
    faq: [
      [
        "What can Spectra evaluate?",
        "Agent Server targets, HTTP JSON endpoints and CLI runtimes such as Codex or OpenCode, using suites, regression plans and saved baselines.",
      ],
      [
        "Can I keep evaluation data on my own infrastructure?",
        "Yes. Use a managed hosted workspace or connect a self-hosted Spectra server. Hosted Spectra reaches your server only from your browser.",
      ],
    ],
  },
];
