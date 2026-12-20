/**
 * Local Phase 5 acceptance database setup.
 *
 * Recreates a disposable local PostgreSQL database, applies every Growth migration,
 * and seeds isolated workspace fixtures for the real browser → API → Postgres
 * acceptance run. It never connects to a remote database when the URL is local.
 */
import pg from "pg";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ADMIN_URL =
  process.env.PHASE5_ADMIN_DATABASE_URL ?? "postgresql://postgres@127.0.0.1:55432/postgres";
const DB_NAME = process.env.PHASE5_DATABASE_NAME ?? "phase5_accept";
const MIGRATIONS_DIR = fileURLToPath(
  new URL("../../database/prisma/migrations/", import.meta.url),
);

function assertLocal(url: string) {
  const parsed = new URL(url);
  const host = parsed.hostname;
  if (!(host === "127.0.0.1" || host === "localhost" || host === "::1")) {
    throw new Error(`Refusing to reset non-local database host: ${host}`);
  }
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function withDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

async function main() {
  assertLocal(ADMIN_URL);
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  try {
    await admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid <> pg_backend_pid()`,
      [DB_NAME],
    );
    await admin.query(`DROP DATABASE IF EXISTS "${DB_NAME}"`);
    await admin.query(`CREATE DATABASE "${DB_NAME}"`);
  } finally {
    await admin.end();
  }

  const dbUrl = withDatabase(ADMIN_URL, DB_NAME);
  const client = new pg.Client({ connectionString: dbUrl });
  await client.connect();
  let migrations = 0;
  try {
    const dirs = (await readdir(MIGRATIONS_DIR, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const dir of dirs) {
      const sql = await readFile(resolve(MIGRATIONS_DIR, dir, "migration.sql"), "utf8");
      await client.query(sql);
      migrations += 1;
    }

    const ownerToken = "owner-session";
    const memberToken = "member-session";
    const foreignToken = "foreign-session";

    await client.query("BEGIN");
    await client.query(
      `INSERT INTO "User"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES
        ('u_owner','Ripple Owner','owner@ripple.test',NOW(),NOW(),NOW()),
        ('u_member','Ripple Member','member@ripple.test',NOW(),NOW(),NOW()),
        ('u_removed','Removed Member','removed@ripple.test',NOW(),NOW(),NOW()),
        ('u_foreign','Foreign Owner','foreign@foreign.test',NOW(),NOW(),NOW())`,
    );
    await client.query(
      `INSERT INTO "Organization"(id,name,slug,"ownerId","reportingTimezone","createdAt","updatedAt") VALUES
        ('org_ripple','Ripple Studio','ripple-studio','u_owner','Africa/Johannesburg',NOW(),NOW()),
        ('org_foreign','Foreign Studio','foreign-studio','u_foreign','UTC',NOW(),NOW())`,
    );
    await client.query(
      `INSERT INTO "OrganizationMember"(id,"orgId","userId",role,"joinedAt","createdAt","updatedAt") VALUES
        ('mem_owner','org_ripple','u_owner','OWNER',NOW(),NOW(),NOW()),
        ('mem_member','org_ripple','u_member','MEMBER',NOW(),NOW(),NOW()),
        ('mem_foreign','org_foreign','u_foreign','OWNER',NOW(),NOW(),NOW())`,
    );
    for (const [id, userId, token] of [
      ["sess_owner", "u_owner", ownerToken],
      ["sess_member", "u_member", memberToken],
      ["sess_removed", "u_removed", "removed-session"],
      ["sess_foreign", "u_foreign", foreignToken],
    ] as const) {
      await client.query(
        `INSERT INTO "Session"(id,"sessionToken","userId",expires,"lastActivityAt","identityCheckedAt","providerRefreshedAt","refreshToken","idToken")
         VALUES($1,$2,$3,NOW()+INTERVAL '1 day',NOW(),NOW(),NOW(),'refresh-token','id-token')`,
        [id, sha256(token), userId],
      );
    }
    await client.query(
      `INSERT INTO "SocialChannelConnection"(id,"userId","orgId",platform,status,"displayName",handle,"externalAccountId",metadata,"createdAt","updatedAt") VALUES
        ('ch_ig_ripple','u_owner','org_ripple','INSTAGRAM','CONNECTED','Studio North','@studio.north','ig_ripple_1','{}'::jsonb,NOW(),NOW()),
        ('ch_fb_expired','u_owner','org_ripple','FACEBOOK','NEEDS_REAUTH','Studio Page','Studio Page','fb_ripple_1','{}'::jsonb,NOW(),NOW()),
        ('ch_ig_foreign','u_foreign','org_foreign','INSTAGRAM','CONNECTED','Foreign Studio','@foreign.studio','ig_foreign_1','{}'::jsonb,NOW(),NOW())`,
    );
    await client.query(
      `INSERT INTO "SocialPost"(id,"userId","orgId","primaryChannelId",title,prompt,content,channels,status,metadata,"createdAt","updatedAt") VALUES
        ('post_seed_1','u_owner','org_ripple','ch_ig_ripple','Seeded launch post',NULL,'Cold brew launch caption',ARRAY['INSTAGRAM']::"SocialPlatform"[],'DRAFT',$1::jsonb,NOW(),NOW()),
        ('post_seed_2','u_owner','org_ripple','ch_ig_ripple','Second seeded draft',NULL,'Second caption for linking',ARRAY['INSTAGRAM']::"SocialPlatform"[],'DRAFT',$2::jsonb,NOW(),NOW()),
        ('post_client_b','u_owner','org_ripple','ch_ig_ripple','Client B draft',NULL,'Client B caption',ARRAY['INSTAGRAM']::"SocialPlatform"[],'DRAFT',$3::jsonb,NOW(),NOW()),
        ('post_foreign_1','u_foreign','org_foreign','ch_ig_foreign','Foreign draft',NULL,'Foreign caption',ARRAY['INSTAGRAM']::"SocialPlatform"[],'DRAFT',$4::jsonb,NOW(),NOW())`,
      [
        JSON.stringify({ version: 1, clientId: null }),
        JSON.stringify({ version: 1, clientId: null }),
        JSON.stringify({ version: 1, clientId: "client-b" }),
        JSON.stringify({ version: 1, clientId: null }),
      ],
    );
    await client.query(
      `INSERT INTO "SocialPostVariant"(id,"postId","channelConnectionId",format,platform,content,status,"aiGenerated",metadata,"createdAt","updatedAt") VALUES
        ('var_post_seed_1','post_seed_1','ch_ig_ripple','Feed','INSTAGRAM','Cold brew launch caption','DRAFT',false,$1::jsonb,NOW(),NOW()),
        ('var_post_seed_2','post_seed_2','ch_ig_ripple','Feed','INSTAGRAM','Second caption for linking','DRAFT',false,$1::jsonb,NOW(),NOW()),
        ('var_post_client_b','post_client_b','ch_ig_ripple','Feed','INSTAGRAM','Client B caption','DRAFT',false,$1::jsonb,NOW(),NOW()),
        ('var_post_foreign_1','post_foreign_1','ch_ig_foreign','Feed','INSTAGRAM','Foreign caption','DRAFT',false,$2::jsonb,NOW(),NOW())`,
      [
        JSON.stringify({ boundHandle: "@studio.north", boundExternalId: "ig_ripple_1" }),
        JSON.stringify({ boundHandle: "@foreign.studio", boundExternalId: "ig_foreign_1" }),
      ],
    );
    await client.query(
      `INSERT INTO "SocialPublishJob"(id,"userId","orgId","postId","variantId","channelConnectionId",platform,status,"deliverySnapshot","createdAt","updatedAt") VALUES
        ('spj_post_seed_1','u_owner','org_ripple','post_seed_1','var_post_seed_1','ch_ig_ripple','INSTAGRAM','PENDING','{}'::jsonb,NOW(),NOW()),
        ('spj_post_seed_2','u_owner','org_ripple','post_seed_2','var_post_seed_2','ch_ig_ripple','INSTAGRAM','PENDING','{}'::jsonb,NOW(),NOW()),
        ('spj_post_client_b','u_owner','org_ripple','post_client_b','var_post_client_b','ch_ig_ripple','INSTAGRAM','PENDING','{}'::jsonb,NOW(),NOW()),
        ('spj_post_foreign_1','u_foreign','org_foreign','post_foreign_1','var_post_foreign_1','ch_ig_foreign','INSTAGRAM','PENDING','{}'::jsonb,NOW(),NOW())`,
    );
    await client.query("COMMIT");
  } finally {
    await client.end();
  }

  console.log(
    JSON.stringify({
      database: DB_NAME,
      databaseUrl: dbUrl,
      migrations,
      sessions: {
        owner: "owner-session",
        member: "member-session",
        removed: "removed-session",
        foreign: "foreign-session",
      },
      orgs: { ripple: "org_ripple", foreign: "org_foreign" },
      posts: ["post_seed_1", "post_seed_2", "post_client_b", "post_foreign_1"],
      channels: { instagram: "ch_ig_ripple", expiredFacebook: "ch_fb_expired" },
    }),
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
