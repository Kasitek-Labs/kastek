-- Additive migration: per-account and per-format targets on SocialPostVariant.
-- Compatibility notes:
-- - Existing rows retain NULL for "channelConnectionId" and "format".
-- - Legacy platform-only uniqueness ("postId", "platform", '', '') is preserved by
--   the coalesced functional unique index "SocialPostVariant_post_target_key".
-- - Multiple variants per platform are permitted when "channelConnectionId" or
--   "format" differs.
-- - Prisma cannot express functional COALESCE unique indexes directly, so
--   schema.prisma replaces @@unique([postId, platform]) with @@index([postId, platform]).

ALTER TABLE "SocialPostVariant"
  ADD COLUMN "channelConnectionId" TEXT,
  ADD COLUMN "format" TEXT;

ALTER TABLE "SocialPostVariant"
  ADD CONSTRAINT "SocialPostVariant_channelConnectionId_fkey"
  FOREIGN KEY ("channelConnectionId") REFERENCES "SocialChannelConnection"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

DROP INDEX IF EXISTS "SocialPostVariant_postId_platform_key";

CREATE UNIQUE INDEX "SocialPostVariant_post_target_key"
  ON "SocialPostVariant" ("postId", "platform", COALESCE("channelConnectionId", ''), COALESCE("format", ''));

CREATE INDEX "SocialPostVariant_postId_platform_idx"
  ON "SocialPostVariant" ("postId", "platform");

CREATE INDEX "SocialPostVariant_channelConnectionId_idx"
  ON "SocialPostVariant" ("channelConnectionId");

-- Rollback SQL (ONLY safe if no duplicate ("postId", "platform") rows exist):
-- DROP INDEX IF EXISTS "SocialPostVariant_channelConnectionId_idx";
-- DROP INDEX IF EXISTS "SocialPostVariant_postId_platform_idx";
-- DROP INDEX IF EXISTS "SocialPostVariant_post_target_key";
-- CREATE UNIQUE INDEX "SocialPostVariant_postId_platform_key" ON "SocialPostVariant" ("postId", "platform");
-- ALTER TABLE "SocialPostVariant" DROP CONSTRAINT IF EXISTS "SocialPostVariant_channelConnectionId_fkey";
-- ALTER TABLE "SocialPostVariant" DROP COLUMN IF EXISTS "format", DROP COLUMN IF EXISTS "channelConnectionId";
