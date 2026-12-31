import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { connect } from "../server/database.js";
import { makeApp } from "../server/app.js";
import { linkVisit } from "../server/reports.js";
import { shiftDate } from "../public/period.js";

test("turnos de Brasília, vendas reais e visitas agregadas", async (t) => {
  const db = await connect({ production: false }),
    password = "test123!";
  const server = makeApp(db, { password }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  t.after(async () => {
    await new Promise((done) => server.close(done));
    await db.close();
  });
  let cookie = "";
  const call = async (path, data) =>
    fetch("http://127.0.0.1:" + server.address().port + "/api" + path, {
      method: data ? "POST" : "GET",
      headers: { cookie, "content-type": "application/json" },
      body: data ? JSON.stringify(data) : undefined,
    });
  const get = async (path) => {
    const r = await call(path);
    assert.equal(r.status, 200);
    return r.json();
  };
  assert.equal((await call("/admin/stats")).status, 401);
  const visit = randomUUID();
  for (const id of [visit, visit, randomUUID(), randomUUID()])
    assert.equal((await call("/visits", { id })).status, 200);
  assert.equal((await call("/visits", { id: "abc" })).status, 400);
  const login = await call("/admin/login", { password });
  cookie = login.headers.get("set-cookie").split(";")[0];
  const create = async (
    time,
    state = "entregue",
    mode = "live",
    method = "Pix",
  ) => {
    const details = {
      method: "online",
      onlineMode: mode,
      lines: [{ name: "Clássico", qty: 2, unit: 1500 }],
      customer: { name: "Nome privado" },
      subtotal: 3000,
      fee: 500,
      total: 3500,
    };
    const paid = !["aguardando_pagamento", "pagamento_falhou"].includes(state);
    return (
      await db.query(
        `INSERT INTO delivery95.orders(request_id,fingerprint,token,state,created_at,mp_paid_at,mp_method,details)
    VALUES($1,'test',$2,$3,$4,$5,$6,$7) RETURNING id`,
        [
          randomUUID(),
          randomUUID(),
          state,
          time,
          paid ? time : null,
          method,
          JSON.stringify(details),
        ],
      )
    ).rows[0].id;
  };
  assert.equal(shiftDate(Date.parse("2026-01-01T08:59:59Z")), "2025-12-31");
  assert.equal(shiftDate(Date.parse("2026-01-01T09:00:00Z")), "2026-01-01");
  const when = "2026-01-01T05:00:00Z";
  await create("2025-12-31T08:59:59Z");
  const first = await create("2025-12-31T09:00:00Z");
  const second = await create(
    "2026-01-01T08:59:59Z",
    "preparando",
    "live",
    "Crédito",
  );
  await create("2026-01-01T09:00:00Z");
  await create(when, "recebido", "test");
  await create(when, "cancelado");
  await create(when, "aguardando_pagamento");
  await create(when, "pagamento_falhou");
  await linkVisit(db, visit, first);
  await linkVisit(db, visit, second);
  await db.query("UPDATE delivery95.visits SET started_at=$1", [when]);
  await db.query(
    "UPDATE delivery95.visits SET last_seen=now()-interval '31 minutes' WHERE id=(SELECT id FROM delivery95.visits WHERE id<>$1 LIMIT 1)",
    [visit],
  );
  const period = "from=2025-12-31&to=2025-12-31";
  const stats = await get("/admin/stats?" + period);
  assert.equal(stats.total, 7000);
  assert.equal(stats.count, 2);
  assert.equal(stats.subtotal, 6000);
  assert.equal(stats.fees, 1000);
  assert.equal(stats.cancelled, 1);
  assert.equal(stats.unpaid, 2);
  assert.equal(stats.delivered, 1);
  assert.equal(stats.active, 1);
  assert.equal(stats.methods.length, 2);
  assert.equal(stats.products[0].qty, 4);
  assert.deepEqual(stats.visits, { total: 3, converted: 1, abandoned: 1 });
  assert(!JSON.stringify(stats).includes("Nome privado"));
  assert.equal((await get("/admin/orders?history=all&" + period)).length, 4);
  assert.equal((await get("/admin/orders?history=1&" + period)).length, 2);
  assert.equal((await get("/admin/orders?history=0&" + period)).length, 2);
  assert.equal((await call("/admin/stats?from=2026-02-31")).status, 400);
  assert.equal(
    (await call("/admin/orders?from=2026-02-28&to=2026-02-27")).status,
    400,
  );
  assert.equal(
    (await call("/admin/stats?from=2026-01-01&to=2026-05-01")).status,
    400,
  );
});
