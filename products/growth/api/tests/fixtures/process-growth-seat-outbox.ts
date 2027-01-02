import pg from "pg";
import { processGrowthSeatOutbox } from "../../src/services/seat-admission.js";

const pool = new pg.Pool({
  connectionString: process.env.CHILD_DATABASE_URL!,
  options: `-c search_path=${process.env.CHILD_SCHEMA!} -c timezone=UTC`,
});
try {
  const result = await processGrowthSeatOutbox(pool, {
    membershipRef: process.env.CHILD_MEMBERSHIP_REF!,
  });
  process.stdout.write(JSON.stringify(result));
} finally {
  await pool.end();
}
