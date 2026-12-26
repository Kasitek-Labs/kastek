/**
 * Build-time design pilot flag parser.
 *
 * Flags default on. During the transition an explicit `0`, `false` or `off`
 * opts a product out; values are trimmed and compared case-insensitively.
 */
const disabledValues = new Set(["0", "false", "off"]);

export function parseDesignPilotFlag(value: string | undefined): boolean {
  if (value === undefined) return true;
  return !disabledValues.has(value.trim().toLowerCase());
}
