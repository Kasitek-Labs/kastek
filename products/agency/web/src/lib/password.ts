export type PasswordStrength = {
  score: 0 | 1 | 2 | 3 | 4;
  label: "Too short" | "Weak" | "Fair" | "Good" | "Strong";
};

export function passwordStrength(value: string): PasswordStrength {
  if (value.length < 12) return { score: 0, label: "Too short" };
  let score = 1;
  if (value.length >= 16) score += 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1;
  if (/\d/.test(value)) score += 1;
  if (/[^A-Za-z0-9]/.test(value)) score += 1;
  const capped = Math.min(4, score) as PasswordStrength["score"];
  const labels: PasswordStrength["label"][] = [
    "Too short",
    "Weak",
    "Fair",
    "Good",
    "Strong",
  ];
  return { score: capped, label: labels[capped]! };
}

export function passwordProblem(value: string): string | null {
  if (value.length < 12) return "Use at least 12 characters.";
  if (/^(.)\1+$/.test(value)) return "Use more than one repeated character.";
  return null;
}
