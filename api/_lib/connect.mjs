// Neon over HTTPS in production; a normal Postgres connection for local development.
export async function connect(url) {
  if (new URL(url).hostname.endsWith(".neon.tech")) {
    const { neon } = await import("@neondatabase/serverless");
    const sql = neon(url);
    return { query: (text, params = []) => sql.query(text, params), end: async () => {} };
  }
  const local = "pg"; // a variable keeps the dev-only driver out of the production bundle
  const { default: pg } = await import(/* @vite-ignore */ local);
  const pool = new pg.Pool({ connectionString: url });
  return { query: async (text, params = []) => (await pool.query(text, params)).rows, end: () => pool.end() };
}
