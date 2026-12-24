import { fail } from "./rules.js";

const linkMinutes = 15;
const unavailable = () =>
  fail(
    "Não foi possível abrir o pagamento online. Sua sacola está salva. Tente de novo ou escolha pagar na entrega.",
    422,
  );

function checkoutBody(order, publicUrl) {
  const { total } = order.details;
  const name = "95 Burguer • Pedido #" + order.id;
  return {
    type: "order",
    name,
    max_paid_sessions: 1,
    expires_in: linkMinutes,
    payment_settings: {
      accepted_payment_methods: ["credit_card", "pix"],
      credit_card_settings: {
        operation_type: "auth_and_capture",
        installments: [{ number: 1, total }],
      },
      pix_settings: { expires_in: 600 },
    },
    // One fixed item includes delivery, extras and promotions, all in cents.
    cart_settings: { items: [{ name, amount: total, default_quantity: 1 }] },
    ...(publicUrl && {
      flow_settings: {
        success_url: new URL("/#pedido=" + order.token, publicUrl).href,
      },
    }),
  };
}

function validCheckout(url) {
  if (!URL.canParse(url)) return false;
  const u = new URL(url);
  return (
    u.protocol === "https:" &&
    !u.username &&
    !u.password &&
    !u.port &&
    /(^|\.)(pagar\.me|stone\.com\.br)$/.test(u.hostname)
  );
}

export function stonePayments(
  db,
  { secret = "", publicUrl, request = fetch } = {},
) {
  const key = secret.trim();
  const mode = !/^sk_[a-zA-Z0-9_-]+$/.test(key)
    ? null
    : key.startsWith("sk_test_")
      ? "test"
      : "live";
  const base =
    mode === "test"
      ? "https://sdx-api.pagar.me/core/v5/paymentlinks"
      : "https://api.pagar.me/core/v5/paymentlinks";
  const creating = new Map();

  async function call(order, create) {
    const response = await request(
      create ? base : base + "/" + order.stone_link_id,
      {
        method: create ? "POST" : "GET",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
        headers: {
          Authorization: "Basic " + Buffer.from(key + ":").toString("base64"),
          "User-Agent": "pagarme-skill-generated/1.0",
          Accept: "application/json",
          ...(create && {
            "Content-Type": "application/json",
            "Idempotency-Key": "95-" + order.request_id,
          }),
        },
        ...(create && { body: JSON.stringify(checkoutBody(order, publicUrl)) }),
      },
    );
    if (!response.ok) throw new Error("HTTP " + response.status);
    return response.json();
  }

  async function create(order) {
    let link;
    try {
      link = await call(order, true);
      if (
        !/^pl_[A-Za-z0-9_-]+$/.test(link.id) ||
        !validCheckout(link.url) ||
        link.status !== "active" ||
        (link.cart_settings?.total_cost != null &&
          link.cart_settings.total_cost !== order.details.total)
      )
        throw new Error("checkout inválido");
    } catch (err) {
      // Never print provider payloads, authorization or customer links.
      console.warn(
        "Stone: falha ao criar checkout",
        order.id,
        err.name,
        /^HTTP \d{3}$/.test(err.message) ? err.message : "",
      );
      throw unavailable();
    }
    // A concurrent instance can only return the first URL persisted for this order.
    const result = await db.query(
      `UPDATE delivery95.orders
      SET stone_link_id=$2, stone_url=$3, stone_expires=now()+interval '1 minute' * $4::int,
          stone_next_check=now()
      WHERE id=$1 AND stone_link_id IS NULL AND state='aguardando_pagamento' RETURNING *`,
      [order.id, link.id, link.url, linkMinutes],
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

  async function prepare(order) {
    if (order.details.provider === "mercadopago") throw unavailable();
    if (order.state !== "aguardando_pagamento" || order.stone_link_id)
      return order;
    if (
      !mode ||
      order.details.onlineMode !== mode ||
      Date.now() - new Date(order.created_at).getTime() > linkMinutes * 60000
    )
      throw unavailable();
    if (!creating.has(order.id))
      creating.set(
        order.id,
        create(order).finally(() => creating.delete(order.id)),
      );
    return creating.get(order.id);
  }

  async function check(order) {
    try {
      const link = await call(order, false);
      // Expiration, redirect and an opened checkout are never proof of payment.
      if (
        link.id !== order.stone_link_id ||
        link.type !== "order" ||
        link.max_paid_sessions !== 1 ||
        link.total_paid_sessions !== 1 ||
        link.cart_settings?.total_cost !== order.details.total
      )
        return;
      await db.query(
        `UPDATE delivery95.orders SET state='recebido', stone_paid_at=now(),
        updated_at=now(), stone_next_check=NULL, stone_url=NULL
        WHERE id=$1 AND stone_link_id=$2 AND state='aguardando_pagamento'`,
        [order.id, link.id],
      );
    } catch (err) {
      console.warn("Stone: verificação adiada", order.id, err.name);
    }
  }

  async function reconcile(token = null) {
    if (!mode) return;
    // Lease a small batch without keeping a DB transaction open during HTTP.
    // A Pix issued just before expiration can settle after the link closes.
    const due = await db.query(
      `UPDATE delivery95.orders SET stone_next_check=now()+
      CASE WHEN stone_expires < now()-interval '15 minutes' THEN interval '15 minutes'
           ELSE interval '6 seconds' END
      WHERE id IN (SELECT id FROM delivery95.orders
        WHERE state='aguardando_pagamento' AND stone_next_check<=now() AND stone_link_id IS NOT NULL
          AND stone_expires>now()-interval '24 hours'
          AND details->>'onlineMode'=$1 AND ($2::uuid IS NULL OR token=$2)
        ORDER BY stone_next_check LIMIT 8 FOR UPDATE SKIP LOCKED)
      RETURNING id, stone_link_id, details`,
      [mode, token],
    );
    await Promise.all(due.rows.map(check));
  }

  return { mode, prepare, reconcile };
}
