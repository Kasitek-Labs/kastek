/**
 * Compatibility entry for Agents appearance bootstrap.
 *
 * The legacy inline theme script and unprefixed storage keys were replaced by
 * the shared provider appearance bridge in `@/lib/appearance-contract`.
 */
export {
  bootstrapAgentsAppearance as bootstrapAppearance,
  migrateLegacyAgentsAppearance,
} from "@/lib/appearance-contract";
