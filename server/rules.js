import { z } from "zod";
export function validateAdminPassword(password) {
  if (!password?.trim() || /[\r\n]/.test(password))
    throw Error("Defina ADMIN_PASSWORD com uma senha não vazia em uma linha.");
  if (Array.from(password).length > 8)
    throw Error("Defina ADMIN_PASSWORD com no máximo 8 caracteres.");
}

export const fail = (message, status = 400) =>
  Object.assign(new Error(message), { status });
const label = z.string().trim().min(1).max(90);
const cents = z.number().int().min(0).max(999999);
const uniqueBy = (items, key) =>
  new Set(items.map((x) => x[key].trim().toLowerCase())).size === items.length;
const asset = z
  .string()
  .max(1000)
  .refine(
    (s) => !s || /^https:\/\//i.test(s) || /^\/media\/[\w.-]+$/.test(s),
    "Endereço de imagem inválido.",
  );
export const catalogSchema = z
  .object({
    name: label,
    open: z.boolean(),
    hours: z.string().trim().max(120),
    whatsapp: z.string().regex(/^(?:\d{10,15})?$/),
    logo: asset,
    favicon: z
      .string()
      .regex(/^(?:\/media\/icone-[a-f0-9-]{36}\.png)?$/)
      .optional(),
    banner: z
      .object({
        image: asset,
        label: z.string().trim().max(24),
        title: z.string().trim().min(1).max(40),
        highlight: z.string().trim().max(32),
        message: z.string().trim().max(120),
        action: z.enum(["menu", "offers", "product", "none"]),
        productId: z.string().trim().max(90),
        button: z.string().trim().max(28),
      })
      .optional(),
    estimate: z.string().trim().max(50),
    minimum: cents,
    zones: z
      .array(z.object({ name: label, fee: cents }))
      .max(200)
      .refine((a) => uniqueBy(a, "name")),
    categories: z
      .array(z.object({ id: label, name: label }))
      .max(100)
      .refine((a) => uniqueBy(a, "id") && uniqueBy(a, "name")),
    products: z
      .array(
        z
          .object({
            id: label,
            category: label,
            name: label,
            description: z.string().trim().max(500),
            available: z.boolean(),
            image: asset,
            price: cents,
            regularPrice: cents.optional(),
            extras: z
              .array(z.object({ name: label, price: cents }))
              .max(30)
              .refine((a) => uniqueBy(a, "name")),
          })
          .refine(
            (p) => p.regularPrice === undefined || p.regularPrice > p.price,
            {
              message: "O preço promocional deve ser menor que o preço normal.",
              path: ["price"],
            },
          ),
      )
      .max(500)
      .refine((a) => uniqueBy(a, "id")),
  })
  .refine(
    (c) =>
      c.products.every((p) =>
        c.categories.some((cat) => cat.id === p.category),
      ),
    "Categoria em uso.",
  )
  .refine(
    (c) => !c.open || c.zones.length > 0,
    "Cadastre um bairro de entrega para abrir a loja.",
  );
export const orderSchema = z.object({
  key: z.uuid(),
  expectedTotal: z.number().int().nonnegative(),
  version: z.number().int().positive(),
  customer: z.object({
    name: z.string().trim().min(2).max(90),
    phone: z.string().regex(/^\d{10,11}$/),
    street: z.string().trim().min(2).max(130),
    number: z.string().trim().min(1).max(15),
    zone: label,
    complement: z.string().trim().max(160),
    note: z.string().trim().max(250),
  }),
  method: z.literal("online"),
  onlineMode: z.enum(["live", "test"]).optional(),
  provider: z.enum(["stone", "mercadopago"]).optional(),
  onlineMethod: z.enum(["pix", "checkout"]).optional(),
  email: z.email().max(128).optional(),
  lines: z
    .array(
      z.object({
        id: label,
        qty: z.number().int().min(1).max(30),
        extras: z
          .array(label)
          .max(30)
          .refine((a) => new Set(a).size === a.length),
        note: z.string().trim().max(200),
      }),
    )
    .min(1)
    .max(50),
});
export function priceOrder(menu, input, onlineMode = null, provider = "stone") {
  if (!menu.open) throw fail("A loja fechou. Sua sacola está salva.", 409);
  const zone = menu.zones.find((z) => z.name === input.customer.zone);
  if (!onlineMode || !provider)
    throw fail(
      "Pagamentos online indisponíveis no momento. Sua sacola está salva.",
      409,
    );
  if (
    input.method !== "online" ||
    (input.onlineMethod && provider !== "mercadopago") ||
    input.onlineMode !== onlineMode ||
    (input.provider ?? "stone") !== provider
  )
    throw fail("O pagamento online mudou. Confira as opções disponíveis.", 409);
  if (
    provider === "mercadopago" &&
    !input.email &&
    !(input.onlineMethod === "pix" && onlineMode === "test")
  )
    throw fail("Informe o e-mail para o pagamento no Mercado Pago.");
  if (!zone) throw fail("Revise o bairro de entrega.", 409);
  const lines = input.lines.map((line) => {
    const product = menu.products.find((p) => p.id === line.id && p.available);
    if (!product)
      throw fail("Um item saiu do cardápio. Revise sua sacola.", 409);
    const extras = line.extras.map((name) => {
      const extra = product.extras.find((e) => e.name === name);
      if (!extra) throw fail("Um adicional mudou. Revise sua sacola.", 409);
      return extra;
    });
    const unit = product.price + extras.reduce((sum, e) => sum + e.price, 0);
    return { ...line, name: product.name, extras, unit };
  });
  const subtotal = lines.reduce((sum, l) => sum + l.qty * l.unit, 0);
  if (subtotal < menu.minimum)
    throw fail("O subtotal está abaixo do pedido mínimo.", 409);
  const total = subtotal + zone.fee;
  if (total < 1 || total > 2147483647)
    throw fail("Esse valor não permite pagamento online.");
  if (total !== input.expectedTotal)
    throw fail("O valor mudou. Confira o novo total antes de confirmar.", 409);
  return {
    customer: input.customer,
    method: input.method,
    onlineMode,
    provider,
    ...(provider === "mercadopago" && {
      onlineMethod: input.onlineMethod ?? "checkout",
    }),
    lines,
    subtotal,
    fee: zone.fee,
    total,
    estimate: menu.estimate,
  };
}
export const nextStates = {
  recebido: ["preparando", "cancelado"],
  preparando: ["saiu", "cancelado"],
  saiu: ["entregue", "cancelado"],
  entregue: [],
  cancelado: [],
};
