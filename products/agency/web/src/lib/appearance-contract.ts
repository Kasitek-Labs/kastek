export type ThemeMode = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";
export type Density = "comfortable" | "compact";

export interface InterfacePreferences {
  reduceMotion: boolean;
  liveIndicators: boolean;
  weekStartsMonday: boolean;
}

export interface AppearancePreferences {
  theme: ThemeMode;
  palette: ThemePresetId;
  density: Density;
  interface: InterfacePreferences;
}

type ThemeColours = {
  background: string;
  sidebar: string;
  accent: string;
};

export const THEME_PRESETS = [
  {
    id: "slate",
    name: "Slate",
    light: { background: "#EEF2F6", sidebar: "#DDE5EE", accent: "#4E647E" },
    dark: { background: "#171D25", sidebar: "#212A36", accent: "#ADC6E4" },
  },
  {
    id: "linen",
    name: "Linen",
    light: { background: "#F7F5EF", sidebar: "#ECE7DC", accent: "#5F5142" },
    dark: { background: "#1B1917", sidebar: "#25211D", accent: "#D0BDA8" },
  },
  {
    id: "orchard",
    name: "Orchard",
    light: { background: "#F1F5EB", sidebar: "#E2ECD9", accent: "#37624A" },
    dark: { background: "#141D18", sidebar: "#1D2A21", accent: "#8BCDA7" },
  },
  {
    id: "lagoon",
    name: "Lagoon",
    light: { background: "#EBF7F4", sidebar: "#D9EDE7", accent: "#13665F" },
    dark: { background: "#102020", sidebar: "#173030", accent: "#77D8CB" },
  },
  {
    id: "copper",
    name: "Copper",
    light: { background: "#FFF3E9", sidebar: "#F2E0D2", accent: "#9B4832" },
    dark: { background: "#211813", sidebar: "#30211B", accent: "#F1A183" },
  },
  {
    id: "saffron",
    name: "Saffron",
    light: { background: "#FBF5E4", sidebar: "#F1E8CC", accent: "#785517" },
    dark: { background: "#211D12", sidebar: "#302A1A", accent: "#EBC475" },
  },
  {
    id: "fig",
    name: "Fig",
    light: { background: "#FAEFF4", sidebar: "#F0E0EA", accent: "#893750" },
    dark: { background: "#23161F", sidebar: "#301F2B", accent: "#ECA3BD" },
  },
  {
    id: "heather",
    name: "Heather",
    light: { background: "#F5EFF9", sidebar: "#EDE3F3", accent: "#764694" },
    dark: { background: "#201725", sidebar: "#2B1F32", accent: "#D3AAEB" },
  },
] as const satisfies ReadonlyArray<{ id: string; name: string; light: ThemeColours; dark: ThemeColours }>;

export type ThemePresetId = (typeof THEME_PRESETS)[number]["id"];

export const APPEARANCE_STORAGE_KEYS = {
  theme: "kasitek-agency-theme",
  palette: "kasitek-agency-palette",
  legacyAccent: "kasitek-agency-accent",
  density: "kasitek-agency-density",
  reduceMotion: "kasitek-agency-pref-reduce-motion",
  liveIndicators: "kasitek-agency-pref-live-indicators",
  weekStartsMonday: "kasitek-agency-pref-week-monday",
} as const;
