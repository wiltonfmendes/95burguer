// Shared by the browser preview, printout and downloadable thermal PDF.
export function ticketLines(order, shop) {
  const d = order.details;
  const rows = [];
  const add = (kind, text = "") =>
    rows.push({ kind, text: text.replace(/\s+/g, " ").trim() });
  const amount = (cents) => "R$ " + (cents / 100).toFixed(2).replace(".", ",");
  const stamp = new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(order.created_at));
  add("shop", shop);
  add("number", "Pedido #" + String(order.id).padStart(4, "0"));
  add("center", "COZINHA · " + stamp);
  if (order.state === "cancelado") add("alert", "CANCELADO - NÃO PREPARAR");
  if (order.state === "entregue") add("alert", "JÁ ENTREGUE");
  if (d.onlineMode === "test") add("alert", "TESTE - NÃO PREPARAR");
  if (
    order.state === "recebido" &&
    Date.parse(order.paid_at) - Date.parse(order.created_at) > 1800000
  )
    add("alert", "Confirmação atrasada. Fale com o cliente antes de preparar.");
  add("name", "Cliente: " + d.customer.name);
  add("rule");
  for (const line of d.lines) {
    add("item", line.qty + " x " + line.name);
    for (const extra of line.extras) add("extra", "+ " + extra.name);
    if (line.note) add("note", "OBS: " + line.note);
    add("rule");
  }
  if (d.customer.note) {
    add("note", "Entrega: " + d.customer.note);
    add("rule");
  }
  add("detail", "Produtos  " + amount(d.subtotal));
  add("detail", "Entrega  " + amount(d.fee));
  add("item", "TOTAL  " + amount(d.total));
  if (
    d.method === "online" &&
    order.state !== "cancelado" &&
    d.onlineMode !== "test"
  ) {
    add(
      "alert",
      "PAGO ONLINE" + (order.mp_method ? " · " + order.mp_method : ""),
    );
    add("alert", "NÃO COBRAR");
  }
  add("center", "Sem valor fiscal");
  return rows;
}
