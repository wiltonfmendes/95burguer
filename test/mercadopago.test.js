import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHmac } from "node:crypto";
import { connect } from "../server/database.js";
import { makeApp } from "../server/app.js";

test("Mercado Pago · Checkout Pro e fila da cozinha", async (t) => {
  const db = await connect({ production: false });
  const password = randomUUID(),
    accessToken = randomUUID(),
    webhookSecret = randomUUID();
  let response = {},
    override = {},
    http = 200;
  const requests = [];
  const mercadoPago = {
    accessToken,
    webhookSecret,
    async request(url, options) {
      requests.push({ url, ...options });
      if (options.body) {
        const body = JSON.parse(options.body);
        const id =
          "ORDTST" +
          randomUUID().replaceAll("-", "").toUpperCase().slice(0, 26);
        response = {
          id,
          user_id: "12345",
          type: "online",
          currency: "BRL",
          external_reference: body.external_reference,
          total_amount: "51.80",
          total_paid_amount: "0.00",
          status: "created",
          status_detail: "created",
          checkout_url:
            "https://www.mercadopago.com.br/checkout/v1/redirect?order_id=" +
            id,
        };
      }
      return Response.json({ ...response, ...override }, { status: http });
    },
  };
  const app = makeApp(db, { password, mercadoPago });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  t.after(async () => {
    await new Promise((done) => server.close(done));
    await db.close();
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  let cookie = "";
  async function call(path, body, headers = {}) {
    const r = await fetch(origin + "/api" + path, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", cookie, ...headers },
      body: body && JSON.stringify(body),
    });
    if (r.headers.has("set-cookie"))
      cookie = r.headers.get("set-cookie").split(";")[0];
    const text = await r.text();
    assert(!text.includes(accessToken));
    return {
      status: r.status,
      data: r.headers.get("content-type").includes("application/json")
        ? JSON.parse(text)
        : text,
    };
  }
  const { data: menu } = await call("/menu");
  assert.equal(menu.paymentProvider, "mercadopago");
  assert.equal(menu.onlineMode, "test");
  const order = {
    key: randomUUID(),
    method: "online",
    provider: "mercadopago",
    onlineMode: "test",
    email: "cliente@example.com",
    version: menu.version,
    customer: {
      name: "Teste Cliente",
      phone: "11999990000",
      zone: menu.zones[0].name,
      number: "1",
      street: "Rua Um",
      note: "",
      complement: "",
    },
    lines: [{ id: menu.products[0].id, qty: 2, extras: ["Ovo"], note: "" }],
    expectedTotal: 5180,
  };
  await call("/admin/login", { password });
  const queue = async () => (await call("/admin/orders")).data;
  for (const invalid of [
    { email: undefined },
    { email: "invalid" },
    { onlineMode: "live" },
    { provider: "stone" },
    { expectedTotal: 1 },
  ])
    assert((await call("/orders", { ...order, ...invalid })).status >= 400);
  assert.equal(requests.length, 0);
  const [a, b] = await Promise.all([
    call("/orders", order),
    call("/orders", order),
  ]);
  assert.equal(a.status, 201);
  assert.deepEqual(a, b);
  assert.equal(a.data.state, "aguardando_pagamento");
  assert.equal(
    (await call("/admin/orders/" + a.data.id + "/comanda.pdf")).status,
    404,
  );
  assert.equal(a.data.payment.url, response.checkout_url);
  assert.equal(requests.length, 1);
  const post = requests[0],
    body = JSON.parse(post.body);
  assert.equal(post.url, "https://api.mercadopago.com/v1/orders");
  assert.equal(post.headers.Authorization, "Bearer " + accessToken);
  assert.equal(post.headers["X-Idempotency-Key"], order.key);
  assert.equal(body.total_amount, "51.80");
  assert.equal(body.items[0].unit_price, "51.80");
  assert.equal(body.payer.email, order.email);
  assert.equal(body.config.payment_method.max_installments, 1);
  assert.deepEqual(body.config.payment_method.not_allowed_types, ["ticket"]);
  for (const m of ["credit_card", "debit_card", "bank_transfer"])
    assert(!body.config.payment_method.not_allowed_types.includes(m));
  const redirect = "/pagamento/retorno/" + a.data.token;
  assert.equal(
    body.config.online.success_url,
    "https://95burguer.com" + redirect,
  );
  const back = await fetch(origin + redirect + "?status=approved", {
    redirect: "manual",
  });
  assert.equal(back.headers.get("location"), "/#pedido=" + a.data.token);
  assert.deepEqual(await queue(), []);
  const path = "/orders/" + a.data.token;
  const due = () =>
    db.query(
      "UPDATE delivery95.orders SET mp_next_check=now() WHERE state='aguardando_pagamento'",
    );
  assert.equal(
    (await call(path + "?status=approved")).data.payment.paid,
    false,
  );
  assert.equal(requests.at(-1).url, post.url + "/" + response.id);
  http = 503;
  await due();
  assert.equal((await call(path)).data.payment.paid, false);
  http = 200;
  function paid(method) {
    Object.assign(response, {
      status: "processed",
      status_detail: "accredited",
      total_paid_amount: "51.80",
      transactions: {
        payments: [{ status: "processed", payment_method: method }],
      },
    });
  }
  paid({ type: "bank_transfer", id: "pix" });
  for (const invalid of [
    { currency: "USD" },
    { total_paid_amount: "51.79" },
    { total_amount: "51.81" },
    { status_detail: "partially_refunded" },
    { id: "ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9" },
    { user_id: "999" },
    { external_reference: randomUUID() },
  ]) {
    override = invalid;
    await due();
    assert.equal((await call(path)).data.payment.paid, false);
  }
  override = {};
  const url = "/mercadopago/webhook?type=order&data.id=" + response.id;
  const ts = String(Date.now()),
    requestId = randomUUID();
  const signature = createHmac("sha256", webhookSecret)
    .update(
      "id:" +
        response.id.toLowerCase() +
        ";request-id:" +
        requestId +
        ";ts:" +
        ts +
        ";",
    )
    .digest("hex");
  const headers = {
    "x-signature": "ts=" + ts + ",v1=" + signature,
    "x-request-id": requestId,
  };
  assert.equal((await call(url, { status: "approved" })).status, 401);
  assert.deepEqual(await queue(), []);
  override = { status: "processing" };
  assert.equal((await call(url, { status: "approved" }, headers)).status, 200);
  assert.deepEqual(await queue(), []);
  override = {};
  await Promise.all([call(url, {}, headers), call(url, {}, headers)]);
  const pix = await queue();
  assert.equal(pix.length, 1);
  assert.equal(pix[0].mp_method, "Pix");
  assert.equal((await call(path)).data.payment.url, null);
  assert.equal((await call("/orders", order)).data.state, "recebido");
  for (const [type, label] of [
    ["credit_card", "Crédito"],
    ["debit_card", "Débito"],
  ]) {
    const { data: receipt } = await call("/orders", {
      ...order,
      key: randomUUID(),
    });
    paid({ type });
    await app.locals.payments.reconcile();
    assert.equal(
      (await call("/orders/" + receipt.token)).data.payment.paid,
      true,
    );
    assert.equal((await queue())[0].mp_method, label);
  }
  for (const status of ["expired", "failed", "canceled"]) {
    const { data: receipt } = await call("/orders", {
      ...order,
      key: randomUUID(),
    });
    override = { status };
    await app.locals.payments.reconcile();
    override = {};
    const result = (await call("/orders/" + receipt.token)).data;
    assert.equal(result.state, "pagamento_falhou");
    assert.equal(result.payment.url, null);
  }
  assert.equal((await queue()).length, 3);
  http = 400;
  const warn = t.mock.method(console, "warn", () => {});
  override = {
    errors: [
      {
        code: "invalid_email_for_sandbox",
        message: "payer.email " + order.email + " " + accessToken,
      },
    ],
  };
  const error = await call("/orders", { ...order, key: randomUUID() });
  assert.equal(error.status, 422);
  assert.match(error.data.error, /@testuser\.com/);
  const log = JSON.stringify(warn.mock.calls[0].arguments);
  assert.match(log, /HTTP 400 invalid_email_for_sandbox/);
  assert(!log.includes(order.email));
  assert(!log.includes(accessToken));
  warn.mock.restore();
  http = 200;
  for (const invalid of [
    { checkout_url: "https://mercadopago.com.br.example.org/" },
    { id: "ORD01JQ4S4KY8HWQ6NA5PXB65B3D3" },
  ]) {
    override = invalid;
    assert.equal(
      (await call("/orders", { ...order, key: randomUUID() })).status,
      422,
    );
  }
  assert.equal((await queue()).length, 3);
  const pixOrder = {
    ...order,
    key: randomUUID(),
    onlineMethod: "pix",
    email: undefined,
  };
  const pixCode = "000201-test-br.gov.bcb.pix-" + randomUUID();
  const method = { id: "pix", type: "bank_transfer", qr_code: pixCode };
  override = {
    status: "action_required",
    status_detail: "waiting_transfer",
    transactions: { payments: [{ amount: "51.80", payment_method: method }] },
  };
  const direct = await call("/orders", pixOrder);
  assert.equal(direct.status, 201);
  assert.equal(direct.data.payment.pixCode, pixCode);
  assert.equal(direct.data.payment.url, null);
  assert.equal(direct.data.state, "aguardando_pagamento");
  const pixBody = JSON.parse(requests.at(-1).body);
  assert.equal(pixBody.payer.first_name, "APRO");
  assert.equal(pixBody.processing_mode, "automatic");
  assert.equal(pixBody.transactions.payments[0].expiration_time, "PT30M");
  assert.equal(pixBody.transactions.payments[0].amount, "51.80");
  assert.deepEqual(pixBody.transactions.payments[0].payment_method, {
    id: "pix",
    type: "bank_transfer",
  });
  const pixPath = "/orders/" + direct.data.token;
  const qr = () => fetch(origin + "/api" + pixPath + "/pix.png");
  const image = await qr();
  assert.equal(image.headers.get("content-type"), "image/png");
  assert.equal(image.headers.get("cache-control"), "no-store");
  assert.equal(
    Buffer.from(await image.arrayBuffer())
      .subarray(1, 4)
      .toString(),
    "PNG",
  );
  assert.equal((await call("/orders", pixOrder)).data.token, direct.data.token);
  assert.equal((await queue()).length, 3);
  override = {};
  paid({ type: "credit_card" });
  await due();
  assert.equal((await call(pixPath)).data.payment.paid, false);
  paid(method);
  response.transactions.payments[0].amount = "51.80";
  await due();
  const approved = (await call(pixPath)).data;
  assert.equal(approved.payment.paid, true);
  assert.equal(approved.payment.pixCode, null);
  assert.equal((await qr()).status, 404);
  assert.equal((await queue()).length, 4);
  assert.equal((await queue())[0].mp_method, "Pix");
  override = {
    status: "action_required",
    transactions: { payments: [{ amount: "1.00", payment_method: method }] },
  };
  assert.equal(
    (await call("/orders", { ...pixOrder, key: randomUUID() })).status,
    422,
  );
  assert.equal((await queue()).length, 4);
});
