export const products = [
  {
    slug: "growth",
    name: "Growth",
    tint: "#e2ebe5",
    title: "Turn conversations into customers.",
    description:
      "Bring customer messages, campaigns and reporting into one workspace so your team can see what happens after someone responds.",
    url: "https://app.kasitek.co.za",
    caption: "Design previews with sample data",
    signup: "https://app.kasitek.co.za/signup",
    summary:
      "Manage customer conversations and see which campaigns bring in new leads.",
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
        "Who is Growth for?",
        "Teams that handle customer enquiries and run marketing campaigns, from a local shop announcing a new collection to a service business following up with leads.",
      ],
      [
        "Which channels can I connect?",
        "Growth includes connections for WhatsApp, Instagram, Messenger and Gmail. You’ll need access to the accounts you want to connect.",
      ],
    ],
  },
  {
    slug: "agents",
    name: "Agents",
    tint: "#e5e5ea",
    title: "Build agents that work with your tools.",
    description:
      "Give an agent the knowledge and tools it needs, test it in Studio and inspect what happens when it runs.",
    url: "https://agents.kasitek.co.za",
    caption: "Studio setup preview · demo workspace",
    signup: "https://agents.kasitek.co.za/signup?returnTo=%2Fapp%2Fagents",
    summary:
      "Build AI agents that use your tools, share context and work together.",
    steps: [
      {
        label: "Studio",
        heading: "Build in Studio",
        copy: "Choose a model, write instructions and decide which tools the agent can use. Studio puts the conversation beside a map of the system.",
        image: "/products/studio.jpeg",
      },
      {
        label: "Conversation",
        heading: "Test a conversation",
        copy: "Try a request such as booking an appointment. Check how the agent handles missing details before connecting it to customers.",
        image: "/products/conversation.webp",
      },
      {
        label: "System map",
        heading: "Inspect the setup",
        copy: "Use the system map to check which components are ready and which still need configuration.",
        image: "/products/map.webp",
      },
    ],
    faq: [
      [
        "What can I build?",
        "For example, a booking assistant can answer questions using your service information and check available times through a calendar tool you connect.",
      ],
      [
        "What do I need before testing?",
        "Configure a model provider and the credentials your chosen tools require. Studio flags missing setup before a run.",
      ],
    ],
  },
  {
    slug: "agencies",
    name: "Agencies",
    tint: "#eee5d9",
    title: "Give every client a workspace of their own.",
    description:
      "Manage client accounts, invite your team and deliver a branded portal from one agency account.",
    url: "https://portal.kasitek.co.za",
    caption: "Business setup preview · demo account",
    signup: "https://portal.kasitek.co.za/register",
    summary:
      "Give each client a dedicated workspace and deliver services under your own brand.",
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
];
