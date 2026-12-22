import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { connect } from "../server/database.js";
import { makeApp } from "../server/app.js";
import { catalogSchema, priceOrder } from "../server/rules.js";
import { initialMenu } from "../server/menu.js";

test("promoção mantém preço normal e cobra o preço da oferta com adicionais", () => {
  const menu = initialMenu(true);
  const product = menu.products[0];
  product.regularPrice = product.price;
  product.price = 1590;
  const input = {
    customer: { zone: menu.zones[0].name },
    method: "dinheiro",
    lines: [{ id: product.id, qty: 2, extras: ["Ovo"], note: "" }],
    expectedTotal: 4180,
  };
  const catalog = catalogSchema.parse(menu);
  assert.equal(catalog.products[0].regularPrice, 2090);
  const order = priceOrder(catalog, input);
  assert.equal(order.lines[0].unit, 1840);
  assert.equal(order.total, 4180);
  for (const invalid of [1590, 1500, -1]) {
    product.regularPrice = invalid;
    assert.equal(catalogSchema.safeParse(menu).success, false);
  }
  delete product.regularPrice;
  product.price = 2090;
  assert.throws(() => priceOrder(menu, input), { status: 409 });
  assert.equal(order.total, 4180);
});

test("pedido, repetição do envio, operação da cozinha e persistência", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "delivery95-"));
  let db = await connect({ directory, production: false });
  const password = "senha-exclusiva-de-teste";
  const server = makeApp(db, { password }).listen(0, "127.0.0.1");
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
    method: "dinheiro",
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
  assert.equal(m.onlineMode, null);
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
  assert.equal(
    (await call("/orders", "POST", { ...order, method: "pix" })).status,
    409,
  );
  const receipt = (await call("/orders/" + a.data.token)).data;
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
  catalog.data.open = false;
  assert.equal((await call("/admin/menu", "PUT", catalog, true)).status, 200);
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
