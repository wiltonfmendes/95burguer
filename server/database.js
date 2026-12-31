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
    await tx.query(`CREATE TABLE IF NOT EXISTS delivery95.photos (
      path text PRIMARY KEY, original bytea NOT NULL, thumbnail bytea NOT NULL)`);
    await tx.query(`CREATE TABLE IF NOT EXISTS delivery95.orders (
      id serial PRIMARY KEY, request_id uuid UNIQUE NOT NULL, fingerprint text NOT NULL,
      token uuid UNIQUE NOT NULL, state text NOT NULL DEFAULT 'recebido',
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      details jsonb NOT NULL)`);
    await tx.query(`ALTER TABLE delivery95.orders
      ADD COLUMN IF NOT EXISTS stone_link_id text,
      ADD COLUMN IF NOT EXISTS stone_url text,
      ADD COLUMN IF NOT EXISTS stone_expires timestamptz,
      ADD COLUMN IF NOT EXISTS stone_next_check timestamptz,
      ADD COLUMN IF NOT EXISTS stone_paid_at timestamptz`);
    await tx.query(`CREATE UNIQUE INDEX IF NOT EXISTS stone_link
      ON delivery95.orders(stone_link_id) WHERE stone_link_id IS NOT NULL`);
    await tx.query(`CREATE INDEX IF NOT EXISTS stone_due
      ON delivery95.orders(stone_next_check) WHERE state='aguardando_pagamento'`);
    await tx.query(`ALTER TABLE delivery95.orders
      ADD COLUMN IF NOT EXISTS mp_order_id text,
      ADD COLUMN IF NOT EXISTS mp_merchant_id text,
      ADD COLUMN IF NOT EXISTS mp_url text,
      ADD COLUMN IF NOT EXISTS mp_pix_code text,
      ADD COLUMN IF NOT EXISTS mp_expires timestamptz,
      ADD COLUMN IF NOT EXISTS mp_next_check timestamptz,
      ADD COLUMN IF NOT EXISTS mp_paid_at timestamptz,
      ADD COLUMN IF NOT EXISTS mp_method text`);
    await tx.query(`CREATE UNIQUE INDEX IF NOT EXISTS mp_order
      ON delivery95.orders(mp_order_id) WHERE mp_order_id IS NOT NULL`);
    await tx.query(`CREATE INDEX IF NOT EXISTS mp_due
      ON delivery95.orders(mp_next_check) WHERE mp_next_check IS NOT NULL`);
    await tx.query(
      "CREATE INDEX IF NOT EXISTS orders_queue ON delivery95.orders ((state IN ('entregue','cancelado')),id DESC)",
    );
    await tx.query("CREATE INDEX IF NOT EXISTS orders_created ON delivery95.orders(created_at)");
    await tx.query(`CREATE TABLE IF NOT EXISTS delivery95.visits (
      id uuid PRIMARY KEY, started_at timestamptz NOT NULL DEFAULT now(),
      last_seen timestamptz NOT NULL DEFAULT now())`);
    await tx.query("CREATE INDEX IF NOT EXISTS visits_started ON delivery95.visits(started_at)");
    await tx.query(`CREATE TABLE IF NOT EXISTS delivery95.visit_orders (
      order_id integer PRIMARY KEY REFERENCES delivery95.orders(id) ON DELETE CASCADE,
      visit_id uuid NOT NULL REFERENCES delivery95.visits(id) ON DELETE CASCADE)`);
    await tx.query("CREATE INDEX IF NOT EXISTS visits_by_order ON delivery95.visit_orders(visit_id)");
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
