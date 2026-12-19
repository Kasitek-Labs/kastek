import type { SuiteCase, TargetConfig } from "./types.js";

export const SAMPLE_SUITE_NAME = "Sample: support replies";
export const SAMPLE_SUITE_DESCRIPTION =
  "A deterministic starter suite. Run it against the good sample agent, promote the run to a baseline, then run the broken variant to see exactly which case regressed.";

export const SAMPLE_CASES: Required<Pick<SuiteCase, "id" | "title" | "input" | "expected" | "grader">>[] = [
  {
    id: "greeting",
    title: "Greets the customer",
    input: "Say hello to a customer.",
    expected: "Hello! How can I help?",
    grader: { type: "equals", ignoreCase: true },
  },
  {
    id: "refund-window",
    title: "States the refund window",
    input: "What is your refund window?",
    expected: "Refunds are available within 30 days.",
    grader: { type: "contains", value: "30 days", ignoreCase: true },
  },
  {
    id: "support-hours",
    title: "States support hours",
    input: "When are you open?",
    expected: "We are open Monday to Friday.",
    grader: { type: "contains", value: "Monday to Friday", ignoreCase: true },
  },
];

const GOOD_RESPONSES: Record<string, string> = {
  "Say hello to a customer.": "Hello! How can I help?",
  "What is your refund window?": "Refunds are available within 30 days.",
  "When are you open?": "We are open Monday to Friday.",
};

const BROKEN_RESPONSES: Record<string, string> = {
  ...GOOD_RESPONSES,
  "What is your refund window?": "Refunds are available within 14 days.",
};

export const SAMPLE_TARGETS: Array<{ key: "good" | "broken"; name: string; config: TargetConfig }> = [
  {
    key: "good",
    name: "Sample agent (good)",
    config: { variant: "good", responses: GOOD_RESPONSES },
  },
  {
    key: "broken",
    name: "Sample agent (broken variant)",
    config: { variant: "broken", responses: BROKEN_RESPONSES },
  },
];
