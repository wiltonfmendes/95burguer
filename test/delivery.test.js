import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { connect } from "../server/database.js";
import { makeApp } from "../server/app.js";
import {
  catalogSchema,
  priceOrder,
  validateAdminPassword,
} from "../server/rules.js";
import { initialMenu } from "../server/menu.js";
import { ticketLines } from "../public/ticket.js";

test("senha configurada no painel aceita até 8 caracteres sem truncar", () => {
  for (const password of ["A2b!5z", "A2b!5z9?", "A2b!5z9🍔"])
    assert.doesNotThrow(() => validateAdminPassword(password));
  for (const password of [undefined, "", "   ", "A2b!5z9?x", "A2b!\n"])
    assert.throws(() => validateAdminPassword(password), /ADMIN_PASSWORD/);
});

test("comanda destaca adicionais, observações e alertas sem dados de contato", () => {
  const order = {
    id: 19,
    token: randomUUID(),
    state: "recebido",
    created_at: "2026-12-01T01:20:00Z",
    mp_method: "Pix",
    details: {
      method: "online",
      onlineMode: "live",
      subtotal: 4800,
      fee: 500,
      total: 5300,
      customer: {
        name: "João",
        phone: "11999999999",
        street: "Rua Teste",
        note: "Interfone",
      },
      lines: [
        {
          qty: 2,
          name: "X-salada",
          extras: [{ name: "Ovo" }],
          note: "Sem cebola",
        },
        { qty: 1, name: "Suco", extras: [], note: "Sem gelo" },
      ],
    },
  };
  const lines = () =>
    ticketLines(order, "95 Burguer")
      .map((row) => row.text)
      .join("\n");
  const ticket = lines();
  assert.match(ticket, /Pedido #0019/);
  assert.match(
    ticket,
    /2 x X-salada\n\+ Ovo\nOBS: Sem cebola\n\n1 x Suco\nOBS: Sem gelo/,
  );
  assert.match(ticket, /TOTAL R\$ 53,00/);
  assert.match(ticket, /PAGO ONLINE · Pix\nNÃO COBRAR/);
  assert.doesNotMatch(ticket, /11999999999|Rua Teste/);
  assert(!ticket.includes(order.token));
  order.state = "cancelado";
  assert.match(lines(), /CANCELADO - NÃO PREPARAR/);
  assert.doesNotMatch(lines(), /PAGO ONLINE/);
});

test("promoção mantém preço normal e cobra o preço da oferta com adicionais", () => {
  const menu = initialMenu(true);
  const product = menu.products[0];
  product.regularPrice = product.price;
  product.price = 1590;
  const input = {
    customer: { zone: menu.zones[0].name },
    method: "online",
    onlineMode: "test",
    lines: [{ id: product.id, qty: 2, extras: ["Ovo"], note: "" }],
    expectedTotal: 4180,
  };
  const catalog = catalogSchema.parse(menu);
  assert.equal(catalog.products[0].regularPrice, 2090);
  const order = priceOrder(catalog, input, "test");
  assert.equal(order.lines[0].unit, 1840);
  assert.equal(order.total, 4180);
  for (const invalid of [1590, 1500, -1]) {
    product.regularPrice = invalid;
    assert.equal(catalogSchema.safeParse(menu).success, false);
  }
  delete product.regularPrice;
  product.price = 2090;
  assert.throws(() => priceOrder(menu, input, "test"), { status: 409 });
  assert.throws(() => priceOrder(menu, input), /indisponíveis/);
  assert.equal(order.total, 4180);
});

test("sem provedor ativo, a loja aberta não registra novos pedidos", async (t) => {
  const db = await connect({ production: false });
  const server = makeApp(db, { password: randomUUID() }).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  t.after(async () => {
    await new Promise((done) => server.close(done));
    await db.close();
  });
  const base = "http://127.0.0.1:" + server.address().port + "/api";
  const menu = await fetch(base + "/menu").then((r) => r.json());
  assert(menu.open);
  assert.equal(menu.onlineMode, null);
  const res = await fetch(base + "/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      key: randomUUID(),
      version: menu.version,
      method: "online",
      onlineMode: "test",
      provider: "mercadopago",
      onlineMethod: "pix",
      customer: {
        name: "Teste",
        phone: "11999990000",
        street: "Rua Um",
        number: "1",
        zone: menu.zones[0].name,
        complement: "",
        note: "",
      },
      lines: [{ id: menu.products[0].id, qty: 1, extras: [], note: "" }],
      expectedTotal: menu.products[0].price + menu.zones[0].fee,
    }),
  });
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /indisponíveis/);
  assert.equal(
    (await db.query("SELECT id FROM delivery95.orders")).rows.length,
    0,
  );
});

test("pedido, repetição do envio, operação da cozinha e persistência", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "delivery95-"));
  let db = await connect({ directory, production: false });
  const password = "A2b!5z9?";
  await db.query(
    `UPDATE delivery95.catalog SET data=data || '{"methods":["dinheiro","pix","credito","debito"]}'::jsonb`,
  );
  const stone = {
    secret: "sk_test_local",
    request: async (_url, options) =>
      Response.json({
        type: "order",
        id: "pl_delivery",
        status: "active",
        url: "https://payment-link.pagar.me/pl_delivery",
        max_paid_sessions: 1,
        total_paid_sessions: options.method === "GET" ? 1 : 0,
        cart_settings: { total_cost: 5180 },
      }),
  };
  const server = makeApp(db, { password, stone }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.close();
    await rm(directory, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + server.address().port + "/api";
  let cookie = "";
  async function call(path, method = "GET", body, auth = false) {
    const r = await fetch(base + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        cookie: auth ? cookie : "",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return {
      status: r.status,
      data: await r.json(),
      cookie: r.headers.get("set-cookie")?.split(";")[0],
    };
  }
  const { data: m } = await call("/menu");
  const p = m.products[0],
    zone = m.zones[0];
  const order = {
    key: randomUUID(),
    version: m.version,
    method: "online",
    onlineMode: "test",
    provider: "stone",
    customer: {
      name: "Teste automatizado",
      phone: "11999990000",
      street: "Rua de teste",
      number: "1",
      zone: zone.name,
      complement: "",
      note: "",
    },
    lines: [{ id: p.id, qty: 2, extras: ["Ovo"], note: "Sem cebola" }],
    expectedTotal: 5180,
  };
  assert.equal(m.onlineMode, "test");
  assert(!("methods" in m));
  for (const method of ["dinheiro", "pix", "credito", "debito", undefined]) {
    const denied = await call("/orders", "POST", { ...order, method });
    assert.equal(denied.status, 409);
    assert.match(denied.data.error, /apenas pagamentos online/);
  }
  assert.equal(
    (await db.query("SELECT * FROM delivery95.orders")).rows.length,
    0,
  );
  assert.equal(
    (
      await call("/orders", "POST", {
        ...order,
        method: "online",
        onlineMode: "live",
      })
    ).status,
    409,
  );
  assert.equal((await call("/admin/orders")).status, 401);
  assert.equal(
    (await call("/orders", "POST", { ...order, expectedTotal: 1 })).status,
    409,
  );
  assert.equal(
    (
      await call("/orders", "POST", {
        ...order,
        customer: { ...order.customer, zone: "Outro bairro" },
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await call("/orders", "POST", {
        ...order,
        lines: [{ ...order.lines[0], extras: ["ausente"] }],
      })
    ).status,
    409,
  );
  const [a, b] = await Promise.all([
    call("/orders", "POST", order),
    call("/orders", "POST", order),
  ]);
  assert.equal(a.status, 201);
  assert.equal(a.data.token, b.data.token);
  assert.equal(a.data.state, "aguardando_pagamento");
  assert.equal(
    (await call("/orders", "POST", { ...order, method: "pix" })).status,
    409,
  );
  const receipt = (await call("/orders/" + a.data.token)).data;
  assert.equal(receipt.state, "recebido");
  assert.equal(receipt.payment.paid, true);
  assert.equal(receipt.total, 5180);
  assert.ok(!("customer" in receipt));
  assert.ok(!("details" in receipt));
  const auth = await call("/admin/login", "POST", { password });
  cookie = auth.cookie;
  assert.equal(auth.status, 200);
  const queue = async () =>
    (await call("/admin/orders", "GET", null, true)).data;
  const rows = await queue();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].details.customer.name, order.customer.name);
  assert.equal(rows[0].token, receipt.token);
  const path = "/admin/orders/" + receipt.id + "/comanda.pdf";
  assert.equal((await call(path)).status, 401);
  assert.equal((await call(path + "?width=57", "GET", null, true)).status, 400);
  assert.equal(
    (await call("/admin/orders/2147483647/comanda.pdf", "GET", null, true))
      .status,
    404,
  );
  for (const width of [58, 80]) {
    const r = await fetch(base + path + "?width=" + width, {
      headers: { cookie },
    });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type"), /application\/pdf/);
    assert.match(r.headers.get("cache-control"), /no-store/);
    const pdf = Buffer.from(await r.arrayBuffer()).toString("latin1");
    assert.ok(pdf.startsWith("%PDF-"));
    const dimensions = pdf.match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);
    assert.ok(Math.abs((Number(dimensions[1]) * 25.4) / 72 - width) < 0.01);
    assert.ok(Number(dimensions[2]) > 100);
  }
  assert.equal((await queue())[0].state, "recebido");
  const update = (from, to) =>
    call("/admin/orders/" + receipt.id, "PATCH", { from, to }, true);
  assert.equal((await update("recebido", "entregue")).status, 400);
  for (const [from, to] of [
    ["recebido", "preparando"],
    ["preparando", "saiu"],
    ["saiu", "entregue"],
  ]) {
    assert.equal((await update(from, to)).status, 200);
    assert.equal((await update(from, to)).status, 409);
  }
  assert.equal((await queue()).length, 0);
  assert.equal(
    (await call("/admin/orders?history=1", "GET", null, true)).data.length,
    1,
  );
  const { data: catalog } = await call("/admin/menu", "GET", null, true);
  assert(!("methods" in catalog.data));
  catalog.data.methods = ["dinheiro"];
  catalog.data.open = false;
  const saved = await call("/admin/menu", "PUT", catalog, true);
  assert.equal(saved.status, 200);
  assert(!("methods" in saved.data.data));
  assert.equal((await call("/admin/menu", "PUT", catalog, true)).status, 409);
  assert.equal(
    (
      await call("/orders", "POST", {
        ...order,
        key: randomUUID(),
        version: m.version + 1,
      })
    ).status,
    409,
  );
  assert.equal(
    (await call("/orders", "POST", order)).data.token,
    receipt.token,
  );
  await call("/admin/logout", "POST", {}, true);
  assert.equal((await call("/admin/orders", "GET", null, true)).status, 401);
  await db.close();
  db = await connect({ directory, production: false });
  const persisted = await db.query(
    "SELECT state FROM delivery95.orders WHERE token=$1",
    [receipt.token],
  );
  assert.equal(persisted.rows[0].state, "entregue");
});
