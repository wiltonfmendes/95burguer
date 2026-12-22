import { mkdir } from "node:fs/promises";

import pg from "pg";
import { initialMenu } from "./menu.js";

export async function connect({ url, directory, production }) {
  if (production && !url)
    throw Error("Configure DATABASE_URL para usar PostgreSQL em produção.");
  let db;
  if (url) {
    const pool = new pg.Pool({
      connectionString: url,
      max: 5,
      connectionTimeoutMillis: 10000,
    });
    db = {
      query: pool.query.bind(pool),
      close: () => pool.end(),
      async transaction(run) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const result = await run(client);
          await client.query("COMMIT");
          return result;
        } catch (e) {
          await client.query("ROLLBACK");
          throw e;
        } finally {
          client.release();
        }
      },
    };
  } else {
    if (directory) await mkdir(directory, { recursive: true });
    const { PGlite } = await import("@electric-sql/pglite");
    const local = new PGlite(directory);
    db = {
      query: local.query.bind(local),
      transaction: local.transaction.bind(local),
      close: () => local.close(),
    };
  }
  await db.transaction(async (tx) => {
    // Keep internal tables outside Supabase's public Data API schema.
    const schema = await tx.query("SELECT to_regnamespace('delivery95') AS existing");
    if (schema.rows[0].existing === null) {
      await tx.query("CREATE SCHEMA IF NOT EXISTS delivery95");
    }
    await tx.query(
      "CREATE TABLE IF NOT EXISTS delivery95.catalog (id integer PRIMARY KEY, version integer NOT NULL DEFAULT 1, data jsonb NOT NULL)",
    );
    await tx.query(`CREATE TABLE IF NOT EXISTS delivery95.orders (
      id serial PRIMARY KEY, request_id uuid UNIQUE NOT NULL, fingerprint text NOT NULL,
      token uuid UNIQUE NOT NULL, state text NOT NULL DEFAULT 'recebido',
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      details jsonb NOT NULL)`);
    await tx.query(
      "CREATE INDEX IF NOT EXISTS orders_queue ON delivery95.orders ((state IN ('entregue','cancelado')),id DESC)",
    );
    await tx.query(
      "CREATE TABLE IF NOT EXISTS delivery95.sessions (token text PRIMARY KEY, expires timestamptz NOT NULL)",
    );
    await tx.query(
      "INSERT INTO delivery95.catalog(id,data) VALUES(1,$1) ON CONFLICT DO NOTHING",
      [JSON.stringify(initialMenu(!production))],
    );
  });
  return db;
}
