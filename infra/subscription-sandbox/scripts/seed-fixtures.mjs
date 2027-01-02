#!/usr/bin/env node
/**
 * Seed synthetic subscription sandbox fixtures. The primary acceptance customer
 * is still created through normal signup; these fixtures cover the repeatable
 * organization roles, the independent organization B and Vessel partner/client.
 */
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const require = createRequire(resolve(root, "services/billing/package.json"));
const pg = require("pg");

const growthUrl = process.env.GROWTH_SANDBOX_DATABASE_URL;
const agencyUrl = process.env.AGENCY_SANDBOX_DATABASE_URL;
if (!growthUrl || !agencyUrl) {
  console.error("GROWTH_SANDBOX_DATABASE_URL and AGENCY_SANDBOX_DATABASE_URL are required");
  process.exit(2);
}
const kratosAdminUrl = (
  process.env.KRATOS_ADMIN_URL ?? "http://127.0.0.1:4434"
).replace(/\/+$/, "");
const issuer = process.env.SANDBOX_OIDC_ISSUER ?? "http://localhost:4444";
const fixturePassword =
  process.env.SANDBOX_FIXTURE_PASSWORD ?? "Sandbox-fixture-password-12345";

const users = {
  ownerA: { id: "usr_sbx_owner_a", email: "owner-a@kasitek.test", name: "Sandbox Owner A" },
  billingAdminA: {
    id: "usr_sbx_billing_admin_a",
    email: "billing-admin-a@kasitek.test",
    name: "Sandbox Billing Admin A",
  },
  memberA: { id: "usr_sbx_member_a", email: "member-a@kasitek.test", name: "Sandbox Member A" },
  ownerB: { id: "usr_sbx_owner_b", email: "owner-b@kasitek.test", name: "Sandbox Owner B" },
  memberB: { id: "usr_sbx_member_b", email: "member-b@kasitek.test", name: "Sandbox Member B" },
  partner: { id: "usr_sbx_partner", email: "partner@kasitek.test", name: "Sandbox Vessel Partner" },
  client: { id: "usr_sbx_client", email: "client@kasitek.test", name: "Sandbox Vessel Client" },
};

async function ensureKratosIdentity(user) {
  const lookup = await fetch(
    `${kratosAdminUrl}/admin/identities?credentials_identifier=${encodeURIComponent(user.email)}`,
    { headers: { accept: "application/json" } },
  );
  if (lookup.ok) {
    const found = await lookup.json();
    if (Array.isArray(found) && found[0]?.id) return found[0].id;
  }
  const created = await fetch(`${kratosAdminUrl}/admin/identities`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      schema_id: "default",
      traits: { email: user.email, name: user.name },
      state: "active",
      credentials: { password: { config: { password: fixturePassword } } },
    }),
  });
  if (!created.ok) {
    throw new Error(`Could not create fixture identity for ${user.email}: HTTP ${created.status}`);
  }
  const identity = await created.json();
  return identity.id;
}

for (const user of Object.values(users)) user.subject = await ensureKratosIdentity(user);

const growth = new pg.Pool({ connectionString: growthUrl });
const agency = new pg.Pool({ connectionString: agencyUrl });

try {
  const growthClient = await growth.connect();
  try {
    await growthClient.query("BEGIN");
    for (const user of Object.values(users)) {
      await growthClient.query(
        `INSERT INTO "User"(id,name,email,"emailVerified","createdAt","updatedAt")
         VALUES($1,$2,$3,NOW(),NOW(),NOW())
         ON CONFLICT (id) DO UPDATE SET
           name=EXCLUDED.name,
           email=EXCLUDED.email,
           "emailVerified"=COALESCE("User"."emailVerified", NOW()),
           "updatedAt"=NOW()`,
        [user.id, user.name, user.email],
      );
      await growthClient.query(
        `DELETE FROM "ExternalIdentity"
          WHERE "userId"=$1 AND NOT (issuer=$2 AND subject=$3)`,
        [user.id, issuer, user.subject],
      );
      await growthClient.query(
        `INSERT INTO "ExternalIdentity"(issuer,subject,"userId")
         VALUES($1,$2,$3)
         ON CONFLICT (issuer,subject) DO UPDATE SET "userId"=EXCLUDED."userId"`,
        [issuer, user.subject, user.id],
      );
    }
    for (const org of [
      { id: "org_sbx_a", slug: "sandbox-org-a", name: "Sandbox Organization A", owner: users.ownerA },
      { id: "org_sbx_b", slug: "sandbox-org-b", name: "Sandbox Organization B", owner: users.ownerB },
    ]) {
      await growthClient.query(
        `INSERT INTO "Organization"(id,name,slug,logo,"ownerId","reportingTimezone","createdAt","updatedAt")
         VALUES($1,$2,$3,NULL,$4,'UTC',NOW(),NOW())
         ON CONFLICT (id) DO UPDATE SET
           name=EXCLUDED.name, slug=EXCLUDED.slug, "ownerId"=EXCLUDED."ownerId",
           "reportingTimezone"='UTC', "updatedAt"=NOW()`,
        [org.id, org.name, org.slug, org.owner.id],
      );
    }
    const memberships = [
      ["org_sbx_a", users.ownerA, "OWNER"],
      ["org_sbx_a", users.billingAdminA, "ADMIN"],
      ["org_sbx_a", users.memberA, "MEMBER"],
      ["org_sbx_b", users.ownerB, "OWNER"],
      ["org_sbx_b", users.memberB, "MEMBER"],
    ];
    for (const [orgId, user, role] of memberships) {
      await growthClient.query(
        `INSERT INTO "OrganizationMember"(id,"orgId","userId",role,"joinedAt","createdAt","updatedAt")
         VALUES($1,$2,$3,$4::"OrgRole",NOW(),NOW(),NOW())
         ON CONFLICT ("orgId","userId") DO UPDATE SET
           role=EXCLUDED.role, "updatedAt"=NOW()`,
        [`om_sbx_${orgId}_${user.id}`, orgId, user.id, role],
      );
    }
    await growthClient.query("COMMIT");
  } catch (error) {
    await growthClient.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    growthClient.release();
  }

  const agencyClient = await agency.connect();
  try {
    await agencyClient.query("BEGIN");
    for (const workspace of [
      { id: "ws_sbx_partner", slug: "sandbox-partner", name: "Sandbox Vessel Partner" },
      { id: "ws_sbx_client", slug: "sandbox-client", name: "Sandbox Vessel Client" },
    ]) {
      await agencyClient.query(
        `INSERT INTO workspaces(id,slug,display_name,status,reporting_timezone,created_at,updated_at)
         VALUES($1,$2,$3,'active','UTC',NOW(),NOW())
         ON CONFLICT (id) DO UPDATE SET
           slug=EXCLUDED.slug, display_name=EXCLUDED.display_name,
           status='active', reporting_timezone='UTC', updated_at=NOW()`,
        [workspace.id, workspace.slug, workspace.name],
      );
      await agencyClient.query(
        `INSERT INTO workspace_branding(workspace_id,display_name,primary_color,secondary_color,created_at,updated_at)
         VALUES($1,$2,'#0f766e','#e0f2f1',NOW(),NOW())
         ON CONFLICT (workspace_id) DO UPDATE SET display_name=EXCLUDED.display_name, updated_at=NOW()`,
        [workspace.id, workspace.name],
      );
      await agencyClient.query(
        `INSERT INTO workspace_usage_limits(workspace_id,requests_per_month,tokens_per_month,conversations_per_month,created_at,updated_at)
         VALUES($1,0,0,0,NOW(),NOW())
         ON CONFLICT (workspace_id) DO NOTHING`,
        [workspace.id],
      );
    }
    await agencyClient.query(
      `INSERT INTO agency_partners(id,issuer,subject,email,email_verified,display_name,status,created_at,updated_at)
       VALUES('prt_sbx_partner',$1,$2,$3,TRUE,$4,'active',NOW(),NOW())
       ON CONFLICT (id) DO UPDATE SET
         issuer=EXCLUDED.issuer, subject=EXCLUDED.subject, email=EXCLUDED.email,
         email_verified=TRUE, display_name=EXCLUDED.display_name, status='active', updated_at=NOW()`,
      [issuer, users.partner.subject, users.partner.email, users.partner.name],
    );
    const partnerMemberships = [
      ["tu_sbx_partner_ws", "ws_sbx_partner"],
      ["tu_sbx_partner_client_ws", "ws_sbx_client"],
    ];
    for (const [tenantUserId, workspaceId] of partnerMemberships) {
      await agencyClient.query(
        `INSERT INTO tenant_users(id,workspace_id,email,password_hash,name,status,created_at,updated_at)
         VALUES($1,$2,$3,NULL,$4,'active',NOW(),NOW())
         ON CONFLICT (id) DO UPDATE SET
           workspace_id=EXCLUDED.workspace_id, email=EXCLUDED.email,
           name=EXCLUDED.name, status='active', updated_at=NOW()`,
        [tenantUserId, workspaceId, users.partner.email, users.partner.name],
      );
      await agencyClient.query(
        `INSERT INTO tenant_user_roles(tenant_user_id,role,created_at)
         VALUES($1,'owner',NOW()) ON CONFLICT (tenant_user_id,role) DO NOTHING`,
        [tenantUserId],
      );
      await agencyClient.query(
        `INSERT INTO agency_partner_memberships(partner_id,workspace_id,tenant_user_id,role,created_at)
         VALUES('prt_sbx_partner',$1,$2,'owner',NOW())
         ON CONFLICT (partner_id,workspace_id) DO UPDATE SET tenant_user_id=EXCLUDED.tenant_user_id`,
        [workspaceId, tenantUserId],
      );
    }
    await agencyClient.query(
      `INSERT INTO tenant_clients(id,workspace_id,name,slug,status,metadata,reporting_timezone,created_at,updated_at)
       VALUES('cli_sbx_client','ws_sbx_client','Sandbox Client','sandbox-client','active','{}'::jsonb,'UTC',NOW(),NOW())
       ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, slug=EXCLUDED.slug, status='active', updated_at=NOW()`,
    );
    await agencyClient.query(
      `INSERT INTO tenant_client_users(id,workspace_id,tenant_client_id,email,password_hash,name,status,created_at,updated_at)
       VALUES('tcu_sbx_client','ws_sbx_client','cli_sbx_client',$1,NULL,$2,'active',NOW(),NOW())
       ON CONFLICT (tenant_client_id,email) DO UPDATE SET name=EXCLUDED.name, status='active', updated_at=NOW()`,
      [users.client.email, users.client.name],
    );
    await agencyClient.query(
      `INSERT INTO tenant_client_user_roles(tenant_client_user_id,role,created_at)
       VALUES('tcu_sbx_client','client',NOW()) ON CONFLICT (tenant_client_user_id,role) DO NOTHING`,
    );
    await agencyClient.query("COMMIT");
  } catch (error) {
    await agencyClient.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    agencyClient.release();
  }
} finally {
  await growth.end();
  await agency.end();
}

console.log(JSON.stringify({
  growth: {
    organizations: ["org_sbx_a", "org_sbx_b"],
    roles: {
      "org_sbx_a": {
        owner: users.ownerA.email,
        billingAdmin: users.billingAdminA.email,
        member: users.memberA.email,
      },
      "org_sbx_b": { owner: users.ownerB.email, member: users.memberB.email },
    },
  },
  agency: {
    partner: { id: "prt_sbx_partner", email: users.partner.email },
    workspaces: ["ws_sbx_partner", "ws_sbx_client"],
    client: { id: "cli_sbx_client", portalUser: users.client.email },
  },
}));
