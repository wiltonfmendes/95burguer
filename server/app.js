import express from "express";
import compression from "compression";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import {
  randomUUID,
  randomBytes,
  createHash,
  timingSafeEqual,
} from "node:crypto";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import QRCode from "qrcode";
import { ticketPdf } from "./ticket.js";
import {
  photoSchema,
  processPhoto,
  processFavicon,
  savePhotos,
  servePhoto,
} from "./photos.js";
import { stonePayments } from "./stone.js";
import { mercadoPagoPayments } from "./mercadopago.js";
import { report, range, within, visitRecorder, linkVisit } from "./reports.js";
import {
  catalogSchema,
  orderSchema,
  priceOrder,
  fail,
  nextStates,
} from "./rules.js";
const hash = (s) => createHash("sha256").update(s).digest("hex");
const first = async (db, sql, params = []) =>
  (await db.query(sql, params)).rows[0];
const receipt = (r, payments) => {
  const provider = r.details.provider ?? "stone";
  const mp = provider === "mercadopago";
  const expires = mp ? r.mp_expires : r.stone_expires;
  const payable =
    payments.provider === provider &&
    payments.mode === r.details.onlineMode &&
    r.state === "aguardando_pagamento" &&
    new Date(expires).getTime() > Date.now();
  return {
    id: r.id,
    token: r.token,
    state: r.state,
    ...(r.details.method === "online" && {
      payment: {
        mode: r.details.onlineMode,
        provider,
        paid: Boolean(mp ? r.mp_paid_at : r.stone_paid_at),
        expires,
        url: payable ? (mp ? r.mp_url : r.stone_url) : null,
        ...(mp &&
          r.details.onlineMethod === "pix" && {
            method: "pix",
            pixCode: payable ? r.mp_pix_code : null,
          }),
      },
    }),
    total: r.details.total,
    created: r.created_at,
    estimate: r.details.estimate,
    lines: r.details.lines.map(({ name, qty }) => ({ name, qty })),
  };
};
const limiter = (minutes, limit) =>
  rateLimit({
    windowMs: minutes * 60000,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Muitas tentativas. Aguarde alguns minutos." },
  });
export function makeApp(
  db,
  { password, production = false, stone, mercadoPago, provider },
) {
  const app = express();
  const mp = mercadoPagoPayments(db, mercadoPago);
  const legacy = stonePayments(db, stone);
  const selected =
    provider ?? (mercadoPago?.accessToken ? "mercadopago" : "stone");
  const active =
    selected === "mercadopago" ? mp : selected === "stone" ? legacy : null;
  const payments = {
    mode: active?.mode ?? null,
    provider: active?.mode ? selected : null,
    enabled: Boolean(mp.mode || legacy.mode),
    reconcile: (token) =>
      Promise.all([mp.reconcile(token), legacy.reconcile(token)]),
  };
  app.locals.payments = payments;
  app.disable("x-powered-by");
  if (production) app.set("trust proxy", 1);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          "img-src": ["'self'", "https:", "data:", "blob:"],
          "script-src": ["'self'"],
          "style-src": ["'self'"],
          "upgrade-insecure-requests": production ? [] : null,
        },
      },
    }),
  );
  app.get(/^\/media\/foto-[a-f0-9-]{36}\.webp$/, servePhoto(db));
  app.get(/^\/media\/icone-[a-f0-9-]{36}\.png$/, servePhoto(db));
  app.get("/favicon.ico", async (req, res) => {
    const { favicon } = await first(
      db,
      "SELECT data->>'favicon' AS favicon FROM delivery95.catalog WHERE id=1",
    );
    res
      .set("Cache-Control", "no-store")
      .redirect(302, favicon ? favicon + "?mini=1" : "/media/favicon.svg");
  });
  const parseJson = express.json({ limit: "512kb" });
  app.use(
    "/api",
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      if (
        !["GET", "HEAD"].includes(req.method) &&
        req.headers.origin &&
        new URL(req.headers.origin).host !== req.get("host")
      )
        return res.status(403).json({ error: "Origem inválida." });
      next();
    },
    (req, res, next) =>
      req.method === "PUT" && req.path === "/admin/menu"
        ? next()
        : parseJson(req, res, next),
  );
  app.post("/api/mercadopago/webhook", limiter(1, 180), mp.webhook);
  app.get("/pagamento/retorno/:token", (req, res) => {
    const token = z.uuid().parse(req.params.token);
    res.set("Cache-Control", "no-store").redirect(303, "/#pedido=" + token);
  });
  // Older catalogs still contain a list of payment methods for delivery.
  const catalogSql =
    "SELECT version,data - 'methods' AS data FROM delivery95.catalog WHERE id=1";
  app.get("/health", async (req, res) => {
    await db.query("SELECT 1");
    res.json({ ok: true });
  });
  app.get("/api/menu", async (req, res) => {
    const { version, data } = await first(db, catalogSql);
    res.json({
      version,
      ...data,
      onlineMode: payments.mode,
      paymentProvider: payments.provider,
      products: data.products.filter((p) => p.available),
    });
  });
  app.post("/api/visits", limiter(1, 60), visitRecorder(db));
  app.post("/api/orders", limiter(10, 50), async (req, res) => {
    if (req.body?.method !== "online")
      throw fail(
        "Aceitamos apenas pagamentos online. Confira sua sacola e escolha como pagar.",
        409,
      );
    const input = orderSchema.parse(req.body);
    const fingerprint = hash(JSON.stringify(input));
    let inserted = false;
    const row = await db.transaction(async (tx) => {
      const find = () =>
        first(tx, "SELECT * FROM delivery95.orders WHERE request_id=$1", [
          input.key,
        ]);
      let order = await find();
      if (!order) {
        const { version, data } = await first(tx, catalogSql + " FOR SHARE");
        if (version !== input.version)
          throw fail(
            "O cardápio mudou. Confira sua sacola e confirme novamente.",
            409,
          );
        const details = priceOrder(
          data,
          input,
          payments.mode,
          payments.provider,
        );
        order = await first(
          tx,
          `INSERT INTO delivery95.orders(request_id,fingerprint,token,details,state)
          VALUES($1,$2,$3,$4,'aguardando_pagamento') ON CONFLICT(request_id) DO NOTHING RETURNING *`,
          [input.key, fingerprint, randomUUID(), JSON.stringify(details)],
        );
        inserted = !!order;
        order ??= await find();
      }
      if (order.fingerprint !== fingerprint)
        throw fail("Essa tentativa já corresponde a outro pedido.", 409);
      return order;
    });
    if (
      row.state === "aguardando_pagamento" &&
      (row.details.provider ?? "stone") !== payments.provider
    )
      throw fail(
        "O pagamento online mudou. Confira as opções disponíveis.",
        409,
      );
    // Optional analytics must never interfere with checkout or its idempotency key.
    if (inserted && req.body.visitId)
      void linkVisit(db, req.body.visitId, row.id).catch(() => {});
    const prepared =
      row.state === "aguardando_pagamento"
        ? await active.prepare(row, input.email)
        : row;
    res.status(201).json(receipt(prepared, payments));
  });
  app.get("/api/orders/:token", async (req, res) => {
    const token = z.uuid().parse(req.params.token);
    let row = await first(
      db,
      "SELECT * FROM delivery95.orders WHERE token=$1",
      [token],
    );
    if (!row) throw fail("Pedido não encontrado.", 404);
    if (row.state === "aguardando_pagamento" && payments.enabled) {
      await payments.reconcile(token);
      row = await first(db, "SELECT * FROM delivery95.orders WHERE token=$1", [
        token,
      ]);
    }
    res.json(receipt(row, payments));
  });
  app.get("/api/orders/:token/pix.png", limiter(1, 60), async (req, res) => {
    const token = z.uuid().parse(req.params.token);
    const row = await first(
      db,
      "SELECT * FROM delivery95.orders WHERE token=$1 AND mp_pix_code IS NOT NULL",
      [token],
    );
    const code = row && receipt(row, payments).payment?.pixCode;
    if (!code) throw fail("Pix indisponível.", 404);
    // Encode the provider's exact Copia e Cola payload locally, without external services.
    res.type("png").send(
      await QRCode.toBuffer(code, {
        width: 480,
        margin: 4,
        errorCorrectionLevel: "M",
      }),
    );
  });
  const cookie = "cozinha95";
  const cookieOptions = {
    httpOnly: true,
    secure: production,
    sameSite: "strict",
    path: "/api/admin",
  };
  const session = (req) =>
    hash(
      (req.headers.cookie || "")
        .split(";")
        .map((c) => c.trim())
        .find((c) => c.startsWith(cookie + "="))
        ?.slice(cookie.length + 1) || "",
    );
  app.post("/api/admin/login", limiter(15, 12), async (req, res) => {
    const input = z.object({ password: z.string().max(512) }).parse(req.body);
    if (
      !timingSafeEqual(
        Buffer.from(hash(input.password)),
        Buffer.from(hash(password)),
      )
    )
      throw fail("Senha incorreta.", 401);
    const key = randomBytes(32).toString("hex");
    await db.query("DELETE FROM delivery95.sessions WHERE expires<=now()");
    await db.query(
      "INSERT INTO delivery95.sessions VALUES ($1,now()+interval '12 hours')",
      [hash(key)],
    );
    res
      .cookie(cookie, key, { ...cookieOptions, maxAge: 12 * 3600000 })
      .json({ ok: true });
  });
  app.use("/api/admin", async (req, res, next) => {
    if (
      !(await first(
        db,
        "SELECT 1 FROM delivery95.sessions WHERE token=$1 AND expires>now()",
        [session(req)],
      ))
    )
      throw fail("Entre para acessar a cozinha.", 401);
    next();
  });
  app.post("/api/admin/logout", async (req, res) => {
    await db.query("DELETE FROM delivery95.sessions WHERE token=$1", [
      session(req),
    ]);
    res.clearCookie(cookie, cookieOptions).json({ ok: true });
  });
  app.get("/api/admin/menu", async (req, res) =>
    res.json(await first(db, catalogSql)),
  );
  app.put(
    "/api/admin/menu",
    express.json({ limit: "2mb" }),
    async (req, res) => {
      const { version, data, photo, iconSrc } = z
        .object({
          version: z.number().int().positive(),
          data: catalogSchema,
          photo: photoSchema.optional(),
          iconSrc: z.string().min(1).max(300000).optional(),
        })
        .parse(req.body);
      const image = await processPhoto(data, photo);
      const favicon = iconSrc ? await processFavicon(data, iconSrc) : null;
      const row = await db.transaction(async (tx) => {
        const saved = await first(
          tx,
          "UPDATE delivery95.catalog SET data=$1,version=version+1 WHERE id=1 AND version=$2 RETURNING version,data",
          [JSON.stringify(data), version],
        );
        if (!saved)
          throw fail(
            "Outra pessoa alterou o cardápio. Atualize o painel antes de salvar.",
            409,
          );
        await savePhotos(tx, data, image, favicon);
        return saved;
      });
      res.json(row);
    },
  );
  const kitchenOrders = `SELECT id,token,state,created_at,updated_at,details,
      COALESCE(mp_paid_at,stone_paid_at) AS paid_at,mp_method,mp_order_id
      FROM delivery95.orders
      WHERE state NOT IN ('aguardando_pagamento','pagamento_falhou')
        AND (details->>'method' <> 'online' OR COALESCE(mp_paid_at,stone_paid_at) IS NOT NULL)`;
  app.get("/api/admin/stats", async (req, res) =>
    res.json(await report(db, req.query)),
  );
  app.get("/api/admin/orders", async (req, res) => {
    const closed = req.query.history === "1";
    const all = req.query.history === "all";
    const period =
      req.query.from !== undefined || req.query.to !== undefined
        ? range(req.query)
        : null;
    const before = z.coerce
      .number()
      .int()
      .min(1)
      .max(2147483647)
      .parse(req.query.before || 2147483647);
    const orders = await db.query(
      `${kitchenOrders}
        AND ($1::boolean IS NULL OR (state IN ('entregue','cancelado'))=$1) AND id<$2
        ${period ? "AND " + within("created_at", 3) : ""} ORDER BY id DESC LIMIT 50`,
      [
        all ? null : closed,
        before,
        ...(period ? [period.from, period.to] : []),
      ],
    );
    res.json(orders.rows);
  });
  app.get("/api/admin/orders/:id/comanda.pdf", async (req, res) => {
    const id = z.coerce
      .number()
      .int()
      .positive()
      .max(2147483647)
      .parse(req.params.id);
    const width = z.enum(["58", "80"]).default("80").parse(req.query.width);
    const order = await first(db, kitchenOrders + " AND id=$1", [id]);
    if (!order) throw fail("Pedido indisponível para impressão.", 404);
    const shop = await first(
      db,
      "SELECT data->>'name' AS name FROM delivery95.catalog WHERE id=1",
    );
    const pdf = await ticketPdf(order, shop.name, Number(width));
    res
      .attachment(`comanda-${String(id).padStart(4, "0")}-${width}mm.pdf`)
      .send(pdf);
  });
  app.patch("/api/admin/orders/:id", async (req, res) => {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const { from, to } = z
      .object({
        from: z.enum(Object.keys(nextStates)),
        to: z.enum(Object.keys(nextStates)),
      })
      .parse(req.body);
    if (!nextStates[from].includes(to)) throw fail("Etapa inválida.");
    const row = await first(
      db,
      "UPDATE delivery95.orders SET state=$1,updated_at=now() WHERE id=$2 AND state=$3 RETURNING id,state",
      [to, id, from],
    );
    if (!row) throw fail("O pedido já foi atualizado. Recarregue a fila.", 409);
    res.json(row);
  });
  app.use("/api", (req, res) =>
    res.status(404).json({ error: "Recurso não encontrado." }),
  );
  app.get("/admin", (req, res) => res.redirect("/admin.html"));
  app.use(
    compression(),
    express.static(fileURLToPath(new URL("../public", import.meta.url)), {
      index: "index.html",
      setHeaders(res, path) {
        if (/\.(woff2|webp|svg)$/.test(path))
          res.set("Cache-Control", "public, max-age=86400");
      },
    }),
  );
  app.use((err, req, res, next) => {
    if (err.status === 413)
      return res
        .status(413)
        .json({ error: "Arquivo muito grande. Escolha uma foto menor." });
    if (err instanceof z.ZodError)
      return res.status(400).json({
        error: "Confira os campos informados.",
        fields: err.issues.map((i) => i.path.join(".")),
      });
    const status = err.status || 500;
    if (status >= 500) console.error("Falha interna", err.name, err.code || "");
    res.status(status).json({
      error:
        status >= 500
          ? "Não conseguimos concluir agora. Tente novamente."
          : err.message,
    });
  });
  return app;
}
