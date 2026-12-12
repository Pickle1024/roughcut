// Direct database access for the browser suites. They run in the Playwright
// container, which reaches Postgres over the compose network (no psql, no
// docker CLI needed).
import pg from "pg";

const pool = new pg.Pool({
  host: process.env.PGHOST ?? "db",
  port: Number(process.env.PGPORT ?? 5432),
  user: process.env.PGUSER ?? "roughcut_test",
  password: process.env.PGPASSWORD ?? "test-password",
  database: process.env.PGDATABASE ?? "roughcut_test",
});

export async function queryOne(sql) {
  const res = await pool.query(sql);
  return res.rows[0];
}

export async function setApprovedFlag(versionId, on) {
  await pool.query(
    on
      ? `UPDATE "Version" SET "approvedAt" = now() WHERE id = $1`
      : `UPDATE "Version" SET "approvedAt" = NULL WHERE id = $1`,
    [versionId],
  );
}

export async function approvedVersionCount() {
  const res = await queryOne(`SELECT count(*)::int AS n FROM "Version" WHERE "approvedAt" IS NOT NULL`);
  return res.n;
}

export async function corruptCommentRange(commentId) {
  await pool.query(
    `UPDATE "Comment" SET "anchorRange" = jsonb_set("anchorRange", '{endOffset}', '999999') WHERE id = $1`,
    [commentId],
  );
}

export async function close() {
  await pool.end();
}
