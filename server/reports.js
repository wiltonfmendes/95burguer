import { z } from "zod";
import { fail } from "./rules.js";
import { shiftDate, addDays } from "../public/period.js";

export function range(query) {
  const from = z.iso.date().parse(query.from ?? shiftDate());
  const to = z.iso.date().parse(query.to ?? from);
  if (
    from < "2000-01-01" ||
    to > "2100-12-31" ||
    from > to ||
    to > addDays(from, 91)
  )
    throw fail(
      "Escolha um intervalo de até 92 dias, com a data inicial antes da final.",
    );
  return { from, to };
}
// Compare indexed timestamps to local shift boundaries, regardless of the DB timezone.
export function within(column, first = 1) {
  return `${column} >= ($${first}::date + time '06:00') AT TIME ZONE 'America/Sao_Paulo'
 AND ${column} < (($${first + 1}::date + 1) + time '06:00') AT TIME ZONE 'America/Sao_Paulo'`;
}

const confirmed = `o.details->>'onlineMode'='live' AND o.details->>'method'='online'
 AND COALESCE(o.mp_paid_at,o.stone_paid_at) IS NOT NULL
 AND o.state IN ('recebido','preparando','saiu','entregue')`;

export async function report(db, query) {
  const { from, to } = range(query);
  const rows = await db.query(
    `SELECT o.state, o.created_at, o.mp_method,
  o.details->'lines' AS items, o.details->>'subtotal' AS subtotal, o.details->>'fee' AS fee,
  o.details->>'total' AS total, (${confirmed}) AS sold
  FROM delivery95.orders o WHERE ${within("o.created_at")}
  AND o.details->>'onlineMode'='live' AND o.details->>'method'='online'`,
    [from, to],
  );
  const {
    rows: [visits],
  } = await db.query(
    `SELECT count(*)::int AS total,
   count(*) FILTER (WHERE bought)::int AS converted,
   count(*) FILTER (WHERE NOT bought AND last_seen<=now()-interval '30 minutes')::int AS abandoned
   FROM (SELECT v.last_seen, EXISTS(
      SELECT 1 FROM delivery95.visit_orders vo JOIN delivery95.orders o ON o.id=vo.order_id
      WHERE vo.visit_id=v.id AND ${confirmed}
   ) AS bought FROM delivery95.visits v WHERE ${within("v.started_at")}) sessions`,
    [from, to],
  );
  const result = {
    from,
    to,
    visits,
    count: 0,
    subtotal: 0,
    fees: 0,
    total: 0,
    cancelled: 0,
    cancelledValue: 0,
    delivered: 0,
    active: 0,
    unpaid: 0,
    units: 0,
  };
  const products = new Map(),
    methods = new Map(),
    days = new Map();
  for (let day = from; day <= to; day = addDays(day, 1))
    days.set(day, {
      day,
      count: 0,
      total: 0,
      subtotal: 0,
      fees: 0,
      cancelled: 0,
      delivered: 0,
    });
  for (const o of rows.rows) {
    const total = Number(o.total);
    const day = days.get(shiftDate(+new Date(o.created_at)));
    if (o.state === "cancelado") {
      day.cancelled++;
      result.cancelled++;
      result.cancelledValue += total;
      continue;
    }
    if (!o.sold) {
      result.unpaid++;
      continue;
    }
    result.count++;
    result.total += total;
    result.subtotal += Number(o.subtotal);
    result.fees += Number(o.fee);
    if (o.state === "entregue") {
      result.delivered++;
      day.delivered++;
    } else result.active++;
    day.subtotal += Number(o.subtotal);
    day.fees += Number(o.fee);
    day.total += total;
    day.count++;
    const name = o.mp_method || "Outros online";
    const method = methods.get(name) || { name, count: 0, total: 0 };
    method.count++;
    method.total += total;
    methods.set(name, method);
    for (const item of o.items) {
      const product = products.get(item.name) || {
        name: item.name,
        qty: 0,
        total: 0,
      };
      product.qty += item.qty;
      product.total += item.unit * item.qty;
      result.units += item.qty;
      products.set(item.name, product);
    }
  }
  return {
    ...result,
    methods: [...methods.values()].sort((a, b) => b.total - a.total),
    products: [...products.values()].sort((a, b) => b.qty - a.qty).slice(0, 10),
    days: [...days.values()].reverse(),
  };
}

export function visitRecorder(db) {
  let cleanup = 0;
  return async (req, res) => {
    const id = z.uuid().parse(req.body?.id);
    if (Date.now() > cleanup) {
      cleanup = Date.now() + 86400000;
      await db.query(
        "DELETE FROM delivery95.visits WHERE started_at < now()-interval '90 days'",
      );
    }
    await db.query(
      `INSERT INTO delivery95.visits(id) VALUES ($1)
    ON CONFLICT(id) DO UPDATE SET last_seen=now()
    WHERE delivery95.visits.last_seen>now()-interval '30 minutes'`,
      [id],
    );
    res.json({ ok: true });
  };
}
export async function linkVisit(db, id, order) {
  if (!z.uuid().safeParse(id).success) return;
  await db.query(
    `INSERT INTO delivery95.visit_orders(visit_id,order_id)
 SELECT id,$2 FROM delivery95.visits WHERE id=$1 AND last_seen>now()-interval '30 minutes'
 ON CONFLICT(order_id) DO NOTHING`,
    [id, order],
  );
}
