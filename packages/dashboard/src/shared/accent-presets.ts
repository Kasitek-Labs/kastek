export type LabAccentId =
  | "blue"
  | "violet"
  | "teal"
  | "emerald"
  | "lime"
  | "amber"
  | "rose"
  | "plum";

export type LabAccentTokens = {
  base: string;
  strong: string;
  soft: string;
};

export type LabAccentPreset = {
  id: LabAccentId;
  name: string;
  swatch: string;
  light: LabAccentTokens;
  dark: LabAccentTokens;
};

/**
 * Lab-only palette. The shared product accent contract still exposes
 * its own six colors; these can be promoted later if the expanded
 * set is approved.
 */
export const LAB_ACCENTS: readonly LabAccentPreset[] = [
  {
    id: "blue",
    name: "Blue",
    swatch: "#2569D2",
    light: {
      base: "#2569D2",
      strong: "#1C56B3",
      soft: "rgba(37, 105, 210, 0.10)",
    },
    dark: {
      base: "#5099F8",
      strong: "#1E60C8",
      soft: "rgba(80, 153, 248, 0.12)",
    },
  },
  {
    id: "violet",
    name: "Violet",
    swatch: "#8B5CF6",
    light: {
      base: "#8B5CF6",
      strong: "#7C3AED",
      soft: "rgba(139, 92, 246, 0.10)",
    },
    dark: {
      base: "#A78BFA",
      strong: "#8B5CF6",
      soft: "rgba(167, 139, 250, 0.12)",
    },
  },
  {
    id: "teal",
    name: "Teal",
    swatch: "#0F766E",
    light: {
      base: "#0F766E",
      strong: "#0B5C55",
      soft: "rgba(15, 118, 110, 0.10)",
    },
    dark: {
      base: "#2DD4BF",
      strong: "#14B8A6",
      soft: "rgba(45, 212, 191, 0.12)",
    },
  },
  {
    id: "emerald",
    name: "Emerald",
    swatch: "#10B981",
    light: {
      base: "#10B981",
      strong: "#059669",
      soft: "rgba(16, 185, 129, 0.10)",
    },
    dark: {
      base: "#34D399",
      strong: "#10B981",
      soft: "rgba(52, 211, 153, 0.12)",
    },
  },
  {
    id: "lime",
    name: "Lime",
    swatch: "#65A30D",
    light: {
      base: "#65A30D",
      strong: "#4D7C0F",
      soft: "rgba(101, 163, 13, 0.10)",
    },
    dark: {
      base: "#A3E635",
      strong: "#84CC16",
      soft: "rgba(163, 230, 53, 0.12)",
    },
  },
  {
    id: "amber",
    name: "Amber",
    swatch: "#D97706",
    light: {
      base: "#D97706",
      strong: "#B45309",
      soft: "rgba(217, 119, 6, 0.10)",
    },
    dark: {
      base: "#FBBF24",
      strong: "#F59E0B",
      soft: "rgba(251, 191, 36, 0.12)",
    },
  },
  {
    id: "rose",
    name: "Rose",
    swatch: "#F43F5E",
    light: {
      base: "#F43F5E",
      strong: "#E11D48",
      soft: "rgba(244, 63, 94, 0.10)",
    },
    dark: {
      base: "#FB7185",
      strong: "#F43F5E",
      soft: "rgba(251, 113, 133, 0.12)",
    },
  },
  {
    id: "plum",
    name: "Plum",
    swatch: "#8A4B6B",
    light: {
      base: "#8A4B6B",
      strong: "#6E3752",
      soft: "rgba(138, 75, 107, 0.10)",
    },
    dark: {
      base: "#E3A3C4",
      strong: "#C37FA2",
      soft: "rgba(227, 163, 196, 0.12)",
    },
  },
] as const;
