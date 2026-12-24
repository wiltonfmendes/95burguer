import { createHmac, timingSafeEqual } from "node:crypto";
import { fail } from "./rules.js";

const api = "https://api.mercadopago.com/v1/orders";
const lifetime = 15 * 60000;
const orderId = /^ORD[A-Z0-9]{15,60}$/;
const unavailable = () =>
  fail(
    "Não foi possível abrir o Mercado Pago. Sua sacola está salva. Tente novamente ou escolha pagar na entrega.",
    422,
  );

// Provider errors may echo the buyer's email, token or a return URL.
// Only record machine codes and known schema terms, never the raw message.
const schemaTerms = new Set([
  "payer",
  "email",
  "expiration_time",
  "total_amount",
  "external_reference",
  "transactions",
  "processing_mode",
  "manual",
  "checkout_pro",
  "order",
  "type",
  "items",
  "title",
  "quantity",
  "unit_price",
  "config",
  "online",
  "auto_return",
  "success_url",
  "pending_url",
  "failure_url",
  "payment_method",
  "payment_methods",
  "bank_transfer",
  "pix",
  "first_name",
  "max_installments",
  "not_allowed_types",
  "ticket",
  "account_money",
  "wallet",
  "prepaid_card",
  "token",
  "access_token",
  "credential",
  "credentials",
  "sandbox",
  "test",
  "production",
  "application",
  "seller",
  "collector",
  "invalid",
  "unsupported",
  "minimum",
  "maximum",
  "required",
  "not_allowed",
  "enabled",
  "disabled",
]);
async function providerError(response) {
  const payload = await response.json().catch(() => null);
  const errors = Array.isArray(payload?.errors) ? payload.errors : [payload];
  const codes = errors
    .slice(0, 4)
    .map((e) => e?.code ?? e?.error)
    .filter((code) => typeof code === "string" && /^[a-z_]{2,75}$/i.test(code));
  const terms =
    JSON.stringify(payload ?? {})
      .toLowerCase()
      .match(/[a-z_]+/g) ?? [];
  const fields = [...new Set(terms.filter((s) => schemaTerms.has(s)))];
  const error = new Error("HTTP " + response.status);
  error.diagnostic = [error.message, ...codes, ...fields].join(" ");
  error.sandboxEmail = codes.includes("invalid_email_for_sandbox");
  return error;
}

function checkout(order, email, publicUrl) {
  const amount = (order.details.total / 100).toFixed(2);
  if (order.details.onlineMethod === "pix") {
    return {
      type: "online",
      processing_mode: "automatic",
      total_amount: amount,
      external_reference: order.request_id,
      // APRO is the official sandbox scenario. Production uses the buyer's email.
      payer:
        order.details.onlineMode === "test"
          ? { email: "test_payer@example.com", first_name: "APRO" }
          : { email },
      transactions: {
        payments: [
          {
            amount,
            expiration_time: "PT30M",
            payment_method: { id: "pix", type: "bank_transfer" },
          },
        ],
      },
    };
  }
  const title = "95 Burguer · Pedido #" + order.id;
  const back = new URL("/pagamento/retorno/" + order.token, publicUrl).href;
  return {
    type: "online",
    processing_mode: "manual",
    external_reference: order.request_id,
    total_amount: amount,
    expiration_time: "PT15M",
    payer: { email },
    items: [{ title, unit_price: amount, quantity: 1 }],
    config: {
      online: {
        success_url: back,
        pending_url: back,
        failure_url: back,
        auto_return: "all",
      },
      payment_method: {
        max_installments: 1,
        // Keep Pix (bank_transfer) and cards. Orders rejects some wallet exclusions.
        not_allowed_types: ["ticket"],
      },
    },
  };
}

function cents(amount) {
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(String(amount))) return null;
  const [whole, fraction = ""] = String(amount).split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

function matches(data, order, mode, creatingPix = false) {
  return (
    typeof data.id === "string" &&
    orderId.test(data.id) &&
    data.id.startsWith("ORDTST") === (mode === "test") &&
    data.type === "online" &&
    (data.currency === "BRL" ||
      (creatingPix && data.currency == null && data.country_code === "BRA")) &&
    data.external_reference === order.request_id &&
    cents(data.total_amount) === order.details.total &&
    /^\d+$/.test(String(data.user_id))
  );
}

function readPixCode(data, order) {
  const payment = data.transactions?.payments?.[0];
  const method = payment?.payment_method;
  if (
    method?.id !== "pix" ||
    method.type !== "bank_transfer" ||
    cents(payment.amount) !== order.details.total
  )
    throw new Error("payment");
  const code = method.qr_code;
  if (
    typeof code !== "string" ||
    !code.startsWith("000201") ||
    code.length > 2048 ||
    !code.toLowerCase().includes("br.gov.bcb.pix")
  )
    throw new Error("pix_code");
  return code;
}
function redirectUrl(data) {
  const url = new URL(data.checkout_url);
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    !/(^|\.)mercadopago\.com\.br$/.test(url.hostname) ||
    url.searchParams.get("order_id") !== data.id
  )
    throw new Error("checkout");
  return url.href;
}

function methodLabel(data) {
  const method = data.transactions?.payments?.find(
    (p) => p.status === "processed",
  )?.payment_method;
  if (method?.id === "pix") return "Pix";
  if (method?.type === "credit_card") return "Crédito";
  if (method?.type === "debit_card") return "Débito";
  return "Online";
}

export function mercadoPagoPayments(
  db,
  {
    accessToken = "",
    environment = "test",
    publicUrl = "https://95burguer.com",
    webhookSecret,
    request = fetch,
  } = {},
) {
  const key = accessToken.trim();
  const mode =
    key && ["test", "live"].includes(environment) ? environment : null;
  const creating = new Map();

  async function call(path, options = {}) {
    const response = await request(api + path, {
      method: options.body ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: "Bearer " + key,
        Accept: "application/json",
        ...(options.body && {
          "Content-Type": "application/json",
          "X-Idempotency-Key": options.idempotency,
        }),
      },
      ...(options.body && { body: JSON.stringify(options.body) }),
    });
    if (!response.ok) throw await providerError(response);
    return response.json();
  }

  async function create(order, email) {
    const pix = order.details.onlineMethod === "pix";
    let data,
      url = null,
      pixCode = null;
    try {
      data = await call("", {
        body: checkout(order, email, publicUrl),
        idempotency: order.request_id,
      });
      if (
        !matches(data, order, mode, pix) ||
        !(pix
          ? ["action_required", "processed", "processing"].includes(data.status)
          : data.status === "created")
      ) {
        const invalid = new Error("order");
        invalid.diagnostic =
          typeof data?.id === "string" &&
          data.id.startsWith("ORDTST") !== (mode === "test")
            ? "ambiente incompatível"
            : "resposta de criação inválida";
        throw invalid;
      }
      if (pix) {
        if (data.status === "action_required")
          pixCode = readPixCode(data, order);
      } else url = redirectUrl(data);
    } catch (err) {
      console.warn(
        pix
          ? "Mercado Pago: falha ao gerar Pix"
          : "Mercado Pago: falha ao abrir checkout",
        order.id,
        err.diagnostic ??
          (["checkout", "payment", "pix_code"].includes(err.message)
            ? err.message
            : err.name),
      );
      if (mode === "test" && err.sandboxEmail)
        throw fail(
          "O Mercado Pago pediu um e-mail de teste terminado em @testuser.com. Sua sacola está salva.",
          422,
        );
      if (pix)
        throw fail(
          "Não foi possível gerar o Pix. Sua sacola está salva. Tente novamente ou escolha outra forma de pagamento.",
          422,
        );
      throw unavailable();
    }
    const result = await db.query(
      `UPDATE delivery95.orders
      SET mp_order_id=$2, mp_merchant_id=$3, mp_url=$4, mp_next_check=now(),
        mp_pix_code=$5, mp_expires=created_at+interval '1 minute' * $6::int
      WHERE id=$1 AND state='aguardando_pagamento' AND mp_order_id IS NULL RETURNING *`,
      [order.id, data.id, String(data.user_id), url, pixCode, pix ? 30 : 15],
    );
    return (
      result.rows[0] ??
      (
        await db.query("SELECT * FROM delivery95.orders WHERE id=$1", [
          order.id,
        ])
      ).rows[0]
    );
  }

  async function prepare(order, email) {
    if (order.state !== "aguardando_pagamento" || order.mp_order_id)
      return order;
    if (
      !mode ||
      order.details.provider !== "mercadopago" ||
      (!email && !(mode === "test" && order.details.onlineMethod === "pix")) ||
      order.details.onlineMode !== mode ||
      Date.now() - Date.parse(order.created_at) > lifetime
    )
      throw unavailable();
    if (!creating.has(order.id))
      creating.set(
        order.id,
        create(order, email).finally(() => creating.delete(order.id)),
      );
    return creating.get(order.id);
  }

  async function check(order) {
    try {
      const data = await call("/" + order.mp_order_id);
      if (
        !matches(data, order, mode) ||
        data.id !== order.mp_order_id ||
        String(data.user_id) !== order.mp_merchant_id
      )
        return;
      if (
        order.details.onlineMethod === "pix" &&
        data.status === "action_required" &&
        !order.mp_pix_code
      ) {
        await db.query(
          `UPDATE delivery95.orders SET mp_pix_code=$2
          WHERE id=$1 AND mp_pix_code IS NULL AND state='aguardando_pagamento' AND mp_expires>now()`,
          [order.id, readPixCode(data, order)],
        );
        return;
      }
      const paid =
        data.status === "processed" &&
        data.status_detail === "accredited" &&
        (order.details.onlineMethod !== "pix" ||
          data.transactions?.payments?.some(
            (p) =>
              p.status === "processed" &&
              p.payment_method?.id === "pix" &&
              cents(p.amount) === order.details.total,
          )) &&
        cents(data.total_paid_amount) === order.details.total;
      const failed =
        ["failed", "expired", "canceled"].includes(data.status) &&
        cents(data.total_paid_amount ?? "0") === 0;
      if (!paid && !failed) return;
      await db.query(
        `UPDATE delivery95.orders SET
        state=$3, mp_paid_at=CASE WHEN $4 THEN now() ELSE NULL END, mp_method=$5,
        mp_url=NULL, mp_pix_code=NULL, mp_next_check=NULL, updated_at=now()
        WHERE id=$1 AND mp_order_id=$2 AND state='aguardando_pagamento'`,
        [
          order.id,
          data.id,
          paid ? "recebido" : "pagamento_falhou",
          paid,
          paid ? methodLabel(data) : null,
        ],
      );
    } catch (err) {
      console.warn("Mercado Pago: verificação adiada", order.id, err.name);
    }
  }

  async function reconcile(token = null, mpId = null) {
    if (!mode) return;
    const due = await db.query(
      `UPDATE delivery95.orders SET mp_next_check=now()+
      CASE WHEN mp_expires < now()-interval '30 minutes' THEN interval '15 minutes'
           ELSE interval '7 seconds' END
      WHERE id IN (SELECT id FROM delivery95.orders
        WHERE state='aguardando_pagamento' AND mp_order_id IS NOT NULL
          AND ((mp_next_check<=now() AND mp_expires>now()-interval '24 hours') OR mp_order_id=$3)
          AND details->>'onlineMode'=$1 AND ($2::uuid IS NULL OR token=$2)
          AND ($3::text IS NULL OR mp_order_id=$3)
        ORDER BY mp_next_check LIMIT 8 FOR UPDATE SKIP LOCKED)
      RETURNING id,request_id,mp_order_id,mp_merchant_id,mp_pix_code,details`,
      [mode, token, mpId],
    );
    await Promise.all(due.rows.map(check));
  }

  async function webhook(req, res) {
    if (!mode || !webhookSecret) return res.sendStatus(404);
    const id = req.query["data.id"];
    const requestId = req.get("x-request-id");
    const fields = Object.fromEntries(
      (req.get("x-signature") || "").split(",").map((s) => s.trim().split("=")),
    );
    if (
      typeof id !== "string" ||
      !orderId.test(id.toUpperCase()) ||
      !requestId ||
      !/^\d{10}(\d{3})?$/.test(fields.ts) ||
      !/^[a-f0-9]{64}$/i.test(fields.v1)
    )
      return res.sendStatus(401);
    const manifest =
      "id:" +
      id.toLowerCase() +
      ";request-id:" +
      requestId +
      ";ts:" +
      fields.ts +
      ";";
    const expected = createHmac("sha256", webhookSecret)
      .update(manifest)
      .digest();
    if (!timingSafeEqual(expected, Buffer.from(fields.v1, "hex")))
      return res.sendStatus(401);
    // A signed event only triggers a lookup. Never promote an order from its payload.
    await reconcile(null, id.toUpperCase());
    res.sendStatus(200);
  }
  return { mode, prepare, reconcile, webhook };
}
