#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const databaseUrl = process.env.GROWTH_SANDBOX_DATABASE_URL;
if (!databaseUrl) {
  console.error("GROWTH_SANDBOX_DATABASE_URL is required");
  process.exit(2);
}
const migrationsDir = resolve(root, "products/growth/database/prisma/migrations");

function psql(args, input) {
  const result = spawnSync("psql", [databaseUrl, "-v", "ON_ERROR_STOP=1", ...args], {
    encoding: "utf8",
    input,
  });
  if (result.status !== 0) {
    throw new Error(result.stderr.trim() || `psql failed with status ${result.status}`);
  }
  return result.stdout;
}

psql([
  "-c",
  `CREATE TABLE IF NOT EXISTS public._sandbox_growth_migrations(
     name text PRIMARY KEY,
     applied_at timestamptz NOT NULL DEFAULT now()
   )`,
]);

const applied = new Set(
  psql(["-Atc", "SELECT name FROM public._sandbox_growth_migrations"])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean),
);

const directories = readdirSync(migrationsDir)
  .filter((name) => statSync(resolve(migrationsDir, name)).isDirectory())
  .sort();
let count = 0;
for (const name of directories) {
  if (applied.has(name)) continue;
  const file = resolve(migrationsDir, name, "migration.sql");
  psql(["-f", file]);
  psql(["-c", `INSERT INTO public._sandbox_growth_migrations(name) VALUES('${name.replaceAll("'", "''")}')`]);
  count++;
}
console.log(JSON.stringify({ applied: count, total: directories.length }));
