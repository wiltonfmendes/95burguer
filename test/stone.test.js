import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { connect } from "../server/database.js";
import { makeApp } from "../server/app.js";
import { stonePayments } from "../server/stone.js";

test("checkout por pedido, confirmação autenticada, atraso e idempotência", async (t) => {
  const db = await connect({ production: false });
  const password = randomUUID();
  const secret = "sk_test_" + randomUUID();
  const requests = [];
  let link = {
    id: "pl_ABC123",
    type: "order",
    status: "active",
    url: "https://payment-link.pagar.me/pl_ABC123",
    max_paid_sessions: 1,
    total_paid_sessions: 0,
    cart_settings: { total_cost: 5180 },
  };
  let http = 200;
  const stone = {
    secret,
    publicUrl: "https://example.com",
    async request(url, options) {
      requests.push({ url, ...options });
      return Response.json(link, { status: http });
    },
  };
  const app = makeApp(db, { password, stone });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.close();
  });
  let cookie = "";
  async function call(path, body, method = body ? "POST" : "GET") {
    const r = await fetch(
      "http://127.0.0.1:" + server.address().port + "/api" + path,
      {
        method,
        headers: { "Content-Type": "application/json", cookie },
        body: body && JSON.stringify(body),
      },
    );
    if (r.headers.has("set-cookie"))
      cookie = r.headers.get("set-cookie").split(";")[0];
    const data = await r.json();
    assert(!JSON.stringify(data).includes(secret));
    return { status: r.status, data };
  }
  const { data: menu } = await call("/menu");
  assert.equal(menu.onlineMode, "test");
  const order = {
    key: randomUUID(),
    version: menu.version,
    method: "online",
    onlineMode: "test",
    expectedTotal: 5180,
    lines: [{ id: menu.products[0].id, qty: 2, extras: ["Ovo"], note: "" }],
    customer: {
      name: "Cliente teste",
      phone: "11999990000",
      street: "Rua Um",
      number: "15",
      zone: menu.zones[0].name,
      complement: "",
      note: "",
    },
  };
  assert.equal(
    (await call("/orders", { ...order, expectedTotal: 1 })).status,
    409,
  );
  assert.equal(
    (await call("/orders", { ...order, onlineMode: "live" })).status,
    409,
  );
  assert.equal(requests.length, 0);
  const results = await Promise.all([
    call("/orders", order),
    call("/orders", order),
  ]);
  assert.deepEqual(results[0], results[1]);
  const { data: pending } = results[0];
  assert.equal(pending.state, "aguardando_pagamento");
  assert.equal(pending.payment.url, link.url);
  assert.equal(requests.length, 1);
  const checkout = requests[0];
  assert.equal(checkout.url, "https://sdx-api.pagar.me/core/v5/paymentlinks");
  assert.equal(
    checkout.headers.Authorization,
    "Basic " + Buffer.from(secret + ":").toString("base64"),
  );
  assert.equal(checkout.headers["Idempotency-Key"], "95-" + order.key);
  const body = JSON.parse(checkout.body);
  assert.equal(body.cart_settings.items[0].amount, 5180);
  assert.equal(body.max_paid_sessions, 1);
  assert.equal(
    body.payment_settings.credit_card_settings.installments[0].total,
    5180,
  );
  assert.equal(body.payment_settings.pix_settings.expires_in, 600);
  assert.equal(
    body.flow_settings.success_url,
    "https://example.com/#pedido=" + pending.token,
  );
  assert(!checkout.body.includes(order.customer.phone));
  await call("/admin/login", { password });
  const queue = async () => (await call("/admin/orders")).data;
  const path = "/orders/" + pending.token;
  assert.deepEqual(await queue(), []);
  assert.equal(
    (
      await call(
        "/admin/orders/" + pending.id,
        { from: "recebido", to: "preparando" },
        "PATCH",
      )
    ).status,
    409,
  );
  assert.equal((await call(path + "?paid=true")).data.payment.paid, false);
  assert.equal(requests.at(-1).url, checkout.url + "/" + link.id);
  assert.equal(requests.at(-1).method, "GET");
  const due = () =>
    db.query("UPDATE delivery95.orders SET stone_next_check=now()");
  link.total_paid_sessions = 1;
  const valid = link;
  for (const invalid of [
    { id: "pl_other" },
    { cart_settings: { total_cost: 1 } },
    { total_paid_sessions: 0 },
    { max_paid_sessions: 0 },
  ]) {
    link = { ...valid, ...invalid };
    await due();
    assert.equal((await call(path)).data.payment.paid, false);
    assert.deepEqual(await queue(), []);
  }
  link = valid;
  http = 503;
  await db.query(
    "UPDATE delivery95.orders SET stone_expires=now()-interval '1 minute', stone_next_check=now()",
  );
  const expired = (await call(path)).data;
  assert.equal(expired.payment.url, null);
  assert.equal(expired.payment.paid, false);
  assert.deepEqual(await queue(), []);
  http = 200;
  await due();
  const restarted = stonePayments(db, stone);
  await Promise.all([restarted.reconcile(), app.locals.payments.reconcile()]);
  assert.equal((await queue()).length, 1);
  const paid = (await call(path)).data;
  assert.equal(paid.state, "recebido");
  assert.equal(paid.payment.paid, true);
  assert.equal(paid.payment.url, null);
  assert.equal(
    (
      await call(
        "/admin/orders/" + pending.id,
        { from: "recebido", to: "preparando" },
        "PATCH",
      )
    ).status,
    200,
  );
  assert.equal((await call("/orders", order)).data.state, "preparando");
  assert.equal(requests.filter((r) => r.method === "POST").length, 1);
  link = { ...valid, url: "https://pagar.me.example.com/checkout" };
  assert.equal(
    (await call("/orders", { ...order, key: randomUUID() })).status,
    422,
  );
  http = 401;
  assert.equal(
    (await call("/orders", { ...order, key: randomUUID() })).status,
    422,
  );
  assert.equal((await queue()).length, 1);
});
