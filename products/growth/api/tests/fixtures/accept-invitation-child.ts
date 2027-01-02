import pg from "pg";
import { acceptInvitation } from "../../src/services/orgs.js";

const pool = new pg.Pool({
  connectionString: process.env.CHILD_DATABASE_URL!,
  options: `-c search_path=${process.env.CHILD_SCHEMA!} -c timezone=UTC`,
});
try {
  await acceptInvitation(
    pool,
    process.env.CHILD_INVITE_TOKEN!,
    process.env.CHILD_USER_ID!,
  );
  process.stdout.write("accepted\n");
} finally {
  await pool.end();
}
