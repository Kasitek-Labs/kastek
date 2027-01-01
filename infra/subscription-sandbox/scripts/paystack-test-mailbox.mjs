#!/usr/bin/env node
/**
 * Record the owner-controlled test mailbox used for Paystack test-mode receipts
 * and add its exact address to the local sandbox mail bridge allowlist so Ory
 * and application mail for that address is captured in Mailpit.
 *
 * Paystack receives the real address and sends receipts directly to it; Mailpit
 * cannot capture Paystack-originated mail. No provider call is made here.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const runtimeDir = resolve(root, ".runtime/subscription-sandbox");
const envFile = resolve(runtimeDir, "env");
const stateFile = resolve(runtimeDir, "controlled-mailbox.json");

function fail(message) {
  console.error(message);
  process.exit(2);
}

const args = process.argv.slice(2);
const emailArg =
  args.find((item) => item.startsWith("--email="))?.slice("--email=".length) ??
  (args[0] === "--email" ? args[1] : args[0]);
if (!emailArg) fail("Usage: paystack-test-mailbox.mjs --email <owner-controlled-address>");
const email = emailArg.trim().toLowerCase();
if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email))
  fail("A valid email address is required");
const reserved = [".test", ".example", ".invalid", ".localhost"];
if (reserved.some((suffix) => email.endsWith(suffix)))
  fail("Paystack test API rejects reserved .test/.example/.invalid/.localhost domains");
if (!existsSync(envFile)) fail(`Missing ${envFile}; run sandbox.sh init first`);

const lines = readFileSync(envFile, "utf8").split(/\r?\n/);
let updated = false;
let existing = "";
const nextLines = lines.map((line) => {
  const match = /^MAIL_ALLOWED_RECIPIENTS=(.*)$/.exec(line);
  if (!match) return line;
  updated = true;
  let value = match[1].trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  )
    value = value.slice(1, -1);
  const recipients = value
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  existing = recipients.join(",");
  if (!recipients.includes(email)) recipients.push(email);
  return `MAIL_ALLOWED_RECIPIENTS=${recipients.join(",")}`;
});
if (!updated) nextLines.push(`MAIL_ALLOWED_RECIPIENTS=${email}`);
writeFileSync(envFile, nextLines.join("\n"), { mode: 0o600 });
chmodSync(envFile, 0o600);
mkdirSync(runtimeDir, { recursive: true });
writeFileSync(
  stateFile,
  `${JSON.stringify(
    {
      address: email,
      addedToMailAllowlist: true,
      previousAllowlistEntries: existing ? existing.split(",").length : 0,
      updatedAt: new Date().toISOString(),
      note: "Paystack receipts go directly to this mailbox; Ory/app mail for this address is captured in local Mailpit.",
    },
    null,
    2,
  )}\n`,
  { mode: 0o600 },
);
chmodSync(stateFile, 0o600);
const masked = `${email.slice(0, 2)}***@${email.slice(email.indexOf("@") + 1)}`;
console.log(
  JSON.stringify(
    {
      recorded: true,
      mailbox: masked,
      stateFile,
      next: "Restart only the local mail bridge (sandbox.sh restart-mail-bridge) so the new allowlist entry is active.",
    },
    null,
    2,
  ),
);
