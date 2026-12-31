import {
  $,
  api,
  code,
  date,
  esc,
  icon,
  fitMobileDialog,
  icons,
  imageFallback,
  money,
  picture,
  productPrice,
  save,
  stages,
  stored,
  thumbnail,
  toast,
} from "./shared.js";
import { normalizarTexto, resolverLinkImagem } from "./legacy-utils.js";
import { renderBanner, visibleBanner } from "./banner.js";
function theme(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  $("switchTheme").textContent = dark ? "Usar tema claro" : "Usar tema escuro";
  document.querySelector('meta[name="theme-color"]').content = dark
    ? "#0c0c0d"
    : "#fffcf7";
}
theme(stored("theme", "dark") !== "light");
$("switchTheme").onclick = () => {
  theme(document.documentElement.dataset.theme !== "dark");
  try {
    save("theme", document.documentElement.dataset.theme);
  } catch {}
};
const hero = document.querySelector(".hero");
hero.onclick = (e) => {
  if (!e.target.closest(".hero-link") || !menu) return;
  const banner = visibleBanner(menu);
  if (banner?.action === "product" && product(banner.productId)) {
    e.preventDefault();
    itemDialog(product(banner.productId));
    return;
  }
  category = banner?.action === "offers" ? "offers" : "";
  $("search").value = "";
  renderMenu();
};
icons();
fitMobileDialog($("modal"));
imageFallback();
let menu,
  category = "",
  cart = stored("bag", null),
  screen = "",
  timer,
  activeToken,
  checkoutDraft = {};
if (!Array.isArray(cart)) {
  try {
    cart = (JSON.parse(localStorage.getItem("95burger_carrinho")) || []).map(
      (l) => ({
        id: l.produtoId,
        name: l.nome,
        qty: l.quantidade,
        extras: l.extrasEscolhidos.map((e) => e.nome),
        note: l.observacao || "",
      }),
    );
  } catch {
    cart = [];
  }
  save("bag", cart);
}
const product = (id) => menu?.products.find((p) => p.id === id);
function unit(line) {
  const p = product(line.id);
  if (!p || line.extras.some((n) => !p.extras.some((e) => e.name === n)))
    return null;
  return (
    p.price +
    p.extras
      .filter((e) => line.extras.includes(e.name))
      .reduce((sum, e) => sum + e.price, 0)
  );
}
const subtotal = () => cart.reduce((sum, l) => sum + (unit(l) ?? 0) * l.qty, 0);
function dialog(label, html, view) {
  const modal = $("modal");
  clearTimeout(timer);
  screen = view;
  $("dialogLabel").textContent = label;
  $("dialogBody").innerHTML = html;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
  $("dialogBody").scrollTop = 0;
}
function close() {
  $("modal").close();
}
$("close").onclick = close;
$("modal").addEventListener("click", (e) => {
  if (e.target === $("modal")) {
    const r = $("modal").getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      close();
  }
});
$("modal").addEventListener("close", () => {
  clearTimeout(timer);
  screen = "";
});
function renderMenu() {
  const search = normalizarTexto($("search").value.trim());
  const offers = { id: "offers", name: "Promoções", items: [] };
  const groups = new Map(
    menu.categories.map((c) => [
      c.id,
      normalizarTexto(c.name.trim()) === "promocoes"
        ? offers
        : { id: "cat:" + c.id, name: c.name, items: [] },
    ]),
  );
  for (const p of menu.products) {
    const group = groups.get(p.category);
    if (group) group.items.push(p);
    if (p.regularPrice !== undefined && group !== offers) offers.items.push(p);
  }
  const cats = [...new Set([offers, ...groups.values()])].filter(
    (c) => c.items.length,
  );
  if (!cats.some((c) => c.id === category)) category = "";
  $("categories").innerHTML = [{ id: "", name: "Tudo" }, ...cats]
    .map(
      (c) =>
        `<button class="chip ${c.id === category ? "selected" : ""}" data-category="${esc(c.id)}" aria-pressed="${c.id === category}">${icon(c.id === "offers" ? "flame" : c.id ? "utensils" : "layout-grid")}${esc(c.name)}</button>`,
    )
    .join("");
  const sections = cats
    .filter((c) => !category || category === c.id)
    .map((c) => {
      const items = c.items.filter(
        (p) =>
          (category || c === offers || p.regularPrice === undefined) &&
          normalizarTexto(p.name + " " + p.description).includes(search),
      );
      return items.length
        ? `<section class="group"><div class="group-title"><h3>${esc(c.name)}</h3><span>${items.length} ${items.length === 1 ? "opção" : "opções"}</span></div><div class="cards">${items.map((p) => `<button class="food-card" data-product="${esc(p.id)}"><img src="${picture(p, true)}" alt="" data-fallback loading="lazy" width="162" height="134"><span class="food-copy"><strong>${esc(p.name)}</strong><small>${esc(p.description)}</small>${productPrice(p)}</span><span class="plus">${icon("plus")}</span></button>`).join("")}</div></section>`
        : "";
    })
    .join("");
  $("products").innerHTML =
    sections || '<p class="empty-note">Nenhum item encontrado.</p>';
}
function bagHTML() {
  if (!cart.length)
    return `<div class="empty-bag"><div class="bag-art">${icon("shopping-bag")}</div><strong>Sua sacola está vazia</strong><p>Escolha um lanche no cardápio<br>para começar seu pedido.</p></div>`;
  return `<div class="bag-lines">${cart.map((l, i) => `<div class="bag-line"><div><strong>${esc(product(l.id)?.name || l.name)}</strong><small>${esc(l.extras.join(", "))}</small>${l.note ? `<small>${esc(l.note)}</small>` : ""}</div><div class="bag-controls"><div class="quantity-row"><div class="step"><button data-minus="${i}" aria-label="Diminuir quantidade">−</button><b>${l.qty}</b><button data-plus="${i}" aria-label="Aumentar quantidade">+</button></div><button class="remove-item" data-remove="${i}" aria-label="Remover ${esc(l.name)}">${icon("trash-2")}</button></div><b>${unit(l) === null ? "Indisponível" : money(unit(l) * l.qty)}</b></div></div>`).join("")}</div>
    <div class="sum"><span>Subtotal</span><b>${money(subtotal())}</b></div><p class="hint">Entrega calculada pelo bairro.</p>
    <button class="primary full" data-checkout ${!menu?.open || !menu.onlineMode || cart.some((l) => unit(l) === null) || subtotal() < menu.minimum ? "disabled" : ""}>Continuar pedido ${icon("arrow-right")}</button>
    ${!menu?.open ? '<p class="hint">A loja está fechada.</p>' : !menu.onlineMode ? '<p class="error">Pagamentos online indisponíveis no momento. Sua sacola está salva.</p>' : subtotal() < menu.minimum ? `<p class="hint">Pedido mínimo de ${money(menu.minimum)}.</p>` : ""}`;
}
function drawBag() {
  const count = cart.reduce((s, l) => s + l.qty, 0);
  $("count").textContent = count;
  $("sideBag").innerHTML = bagHTML();
  $("mobileBag").hidden = !count;
  $("mobileBag").innerHTML =
    `${icon("shopping-bag")} Ver sacola (${count}) <b>${money(subtotal())}</b>`;
  if (screen === "bag") $("dialogBody").innerHTML = bagHTML();
}
function changed() {
  save("bag", cart);
  drawBag();
}
function showBag() {
  if (menu) dialog("Sua sacola", bagHTML(), "bag");
}
$("mobileBag").onclick = showBag;
$("bagTop").onclick = showBag;
function itemDialog(p) {
  dialog(
    "Personalizar lanche",
    `<img class="product-photo" src="${picture(p)}" alt="" data-fallback>${!p.image && p.id === "8jkakoXsibFaUZ4Tezfh" ? '<small class="photo-credit">Foto ilustrativa</small>' : ""}<h2>${esc(p.name)}</h2><p class="muted">${esc(p.description)}</p>${p.regularPrice !== undefined ? productPrice(p) : ""}
    <form id="customize">${p.extras.length ? `<fieldset><legend>Adicionais</legend>${p.extras.map((e, i) => `<label class="choice"><input type="checkbox" name="extra" value="${i}"><span>${esc(e.name)}</span><b>+ ${money(e.price)}</b></label>`).join("")}</fieldset>` : ""}
    <label>Observação <small>(opcional)</small><textarea name="note" maxlength="200" rows="2" placeholder="Ex. sem cebola"></textarea></label>
    <div class="item-bottom"><div class="step"><button type="button" id="down" aria-label="Diminuir">−</button><b id="qty">1</b><button type="button" id="up" aria-label="Aumentar">+</button></div><button class="primary" id="add">Adicionar</button></div></form>`,
    "product",
  );
  let qty = 1;
  const f = $("customize");
  const extras = () =>
    new FormData(f).getAll("extra").map((i) => p.extras[Number(i)]);
  const refresh = () => {
    $("qty").textContent = qty;
    $("down").disabled = qty === 1;
    $("up").disabled = qty === 30;
    $("add").textContent =
      "Adicionar · " +
      money(qty * (p.price + extras().reduce((s, e) => s + e.price, 0)));
  };
  $("up").onclick = () => {
    qty++;
    refresh();
  };
  $("down").onclick = () => {
    qty--;
    refresh();
  };
  f.onchange = refresh;
  refresh();
  f.onsubmit = (e) => {
    e.preventDefault();
    if (cart.length >= 50)
      return toast("A sacola comporta até 50 itens diferentes.");
    cart.push({
      id: p.id,
      name: p.name,
      qty,
      extras: extras().map((e) => e.name),
      note: f.elements.note.value.trim(),
    });
    changed();
    close();
    toast(p.name + " adicionado à sacola.");
  };
}
function deliveryInfo() {
  if (!menu) return;
  dialog(
    "Entrega",
    `${menu.logo ? `<img class="store-logo" alt="" data-store-logo src="${esc(resolverLinkImagem(menu.logo))}">` : ""}<h2>Entrega da loja</h2><p>${esc(menu.name)} · ${menu.open ? "Aberta agora" : "Fechada agora"}</p>${menu.hours ? `<p>Horário: ${esc(menu.hours)}</p>` : ""}${menu.estimate ? `<p>Previsão: ${esc(menu.estimate)}</p>` : ""}<p>Pedido mínimo de ${money(menu.minimum)}.</p><h3>Bairros atendidos</h3>${menu.zones.map((z) => `<div class="sum"><span>${esc(z.name)}</span><b>${money(z.fee)}</b></div>`).join("") || "<p>Consulte a loja.</p>"}${contact()}`,
    "info",
  );
}
function contact() {
  return menu?.whatsapp
    ? `<a class="secondary full" target="_blank" rel="noopener" href="https://wa.me/${esc(menu.whatsapp)}">${icon("message-circle")} Conversar com a loja</a>`
    : "";
}
$("deliveryInfo").onclick = deliveryInfo;
function checkout() {
  if (!menu?.onlineMode) return showBag();
  const mp = menu.paymentProvider === "mercadopago";
  const input = (name, label, extra = "") =>
    `<label>${label}<input name="${name}" value="${esc(checkoutDraft[name])}" ${extra}></label>`;
  dialog(
    "Finalizar pedido",
    `<h2>Dados da entrega</h2><form id="checkout"><div class="fields">
 ${input("name", "Seu nome", 'required minlength="2" maxlength="90" autocomplete="name"')}${input("phone", "Celular com DDD", 'type="tel" required maxlength="18" autocomplete="tel" placeholder="(00) 99999-9999"')}
 <label>Bairro<select name="zone" required><option value="">Escolha seu bairro</option>${menu.zones.map((z) => `<option value="${esc(z.name)}">${esc(z.name)} · ${money(z.fee)}</option>`).join("")}</select></label>
 <div class="split">${input("street", "Rua ou avenida", 'required minlength="2" maxlength="130" autocomplete="address-line1"')}${input("number", "Número", 'required maxlength="15"')}</div>
 ${input("complement", "Complemento ou referência", 'maxlength="160" autocomplete="address-line2"')}${input("note", "Observação para a entrega", 'maxlength="250" placeholder="Ex. chamar no interfone"')}
 ${
   mp
     ? `<fieldset class="pay-choices"><legend>Como quer pagar?</legend>
 <label><input type="radio" name="payWhen" value="pix" checked><span><b>Pix online${menu.onlineMode === "test" ? " · Teste" : ""}</b><small>Copia e Cola ou QR Code aqui no site</small></span></label>
 <label><input type="radio" name="payWhen" value="online"><span><b>Cartão online${menu.onlineMode === "test" ? " · Teste" : ""}</b><small>Crédito ou débito pelo Mercado Pago</small></span></label></fieldset>
 <label id="emailField" hidden>E-mail para o Mercado Pago<input type="email" name="email" autocomplete="email" maxlength="128" value="${esc(checkoutDraft.email)}" disabled></label>`
     : ""
 }
 </div>
 <div class="payment-info" id="onlineInfo" hidden>${menu.onlineMode === "test" ? "<strong>Ambiente de teste · Sem cobrança real</strong>" : mp ? "<strong>Pagamento seguro · Mercado Pago</strong>" : "<strong>Pagamento seguro · Stone / Pagar.me</strong>"}<br><span id="paymentExplanation"></span></div>
 <div id="totals"></div><p class="error" id="checkoutError" role="alert"></p><button class="primary full"><span id="submitText">Confirmar pedido</span> ${icon("arrow-right")}</button></form>`,
    "checkout",
  );
  const form = $("checkout");
  form.elements.zone.value = checkoutDraft.zone || "";
  if (mp && ["online", "pix"].includes(checkoutDraft.payWhen))
    form.elements.payWhen.value = checkoutDraft.payWhen;
  const update = () => {
    const pix = mp && form.elements.payWhen.value === "pix";
    const simulated = pix && menu.onlineMode === "test";
    if (mp) {
      $("emailField").hidden = simulated;
      form.elements.email.disabled = simulated;
      form.elements.email.required = !simulated;
    }
    checkoutDraft = Object.fromEntries(new FormData(form));
    $("onlineInfo").hidden = false;
    $("paymentExplanation").textContent = simulated
      ? "O Mercado Pago simula a aprovação automaticamente. Não faça uma transferência."
      : pix
        ? "Gere o Pix aqui e pague pelo app do seu banco. O pedido chega à cozinha após a confirmação."
        : mp
          ? "Você vai escolher o cartão no Mercado Pago. O débito depende dos cartões aceitos."
          : "Escolha Pix ou cartão de crédito na próxima tela.";
    $("submitText").textContent = pix
      ? simulated
        ? "Simular Pix"
        : "Gerar Pix"
      : "Ir para pagamento";
    const z = menu.zones.find((z) => z.name === checkoutDraft.zone);
    $("totals").innerHTML =
      `<div class="sum"><span>Subtotal</span><b>${money(subtotal())}</b></div><div class="sum"><span>Entrega</span><b>${z ? money(z.fee) : "Escolha o bairro"}</b></div><div class="sum total"><span>Total</span><b>${z ? money(subtotal() + z.fee) : "—"}</b></div>`;
  };
  form.oninput = update;
  update();
  form.onsubmit = async (e) => {
    e.preventDefault();
    update();
    const { payWhen, email, ...customer } = checkoutDraft;
    customer.phone = customer.phone.replace(/\D/g, "");
    if (!/^\d{10,11}$/.test(customer.phone)) {
      $("checkoutError").textContent = "Informe o celular com DDD.";
      return;
    }
    const z = menu.zones.find((z) => z.name === customer.zone);
    if (!z) return;
    const payload = {
      key: crypto.randomUUID(),
      version: menu.version,
      customer,
      method: "online",
      onlineMode: menu.onlineMode,
      provider: menu.paymentProvider,
      ...(payWhen === "pix" && { onlineMethod: "pix" }),
      email,
      expectedTotal: subtotal() + z.fee,
      lines: cart.map(({ id, qty, extras, note }) => ({
        id,
        qty,
        extras,
        note,
      })),
    };
    form.querySelector("button").disabled = true;
    try {
      save("pending", payload);
      await sendPending(payload);
    } catch (err) {
      if (screen === "checkout") {
        $("checkoutError").textContent = err.message;
        form.querySelector("button").disabled = false;
      } else toast(err.message);
    }
  };
}
// History only needs a link to the receipt. Fetch active payment data on resume.
function historyEntry({ id, token, state, total, created }) {
  return { id, token, state, total, created };
}
async function sendPending(payload) {
  let order;
  try {
    order = await api("/orders", "POST", payload);
  } catch (err) {
    if (err.status && err.status < 500 && err.status !== 429) {
      save("pending", null);
      if (err.status === 409) {
        await loadMenu();
        showBag();
      }
    } else {
      dialog(
        "Confirmar envio",
        '<h2>Confira seu pedido</h2><p>A confirmação ainda não chegou. Consulte a tentativa antes de fazer outro pedido.</p><button class="primary full" id="retryOrder">Verificar pedido</button>',
        "pending",
      );
      $("retryOrder").onclick = () =>
        sendPending(payload).catch((e) => toast(e.message));
    }
    throw err;
  }
  save(
    "history",
    [
      historyEntry(order),
      ...stored("history", []).filter((o) => o.token !== order.token),
    ].slice(0, 30),
  );
  if (order.payment?.url || order.payment?.method === "pix")
    save("retryBag", { token: order.token, items: cart });
  save("pending", null);
  cart = [];
  checkoutDraft = {};
  changed();
  track(order.token, order);
  if (order.payment?.url) location.assign(order.payment.url);
}
function guardCheckout() {
  const pending = stored("pending", null);
  if (pending) sendPending(pending).catch((e) => toast(e.message));
  else checkout();
}
function showPix(o) {
  const test = o.payment.mode === "test";
  const codeText = o.payment.pixCode;
  const expired = Date.parse(o.payment.expires) <= Date.now();
  dialog(
    "Acompanhar pedido",
    `
    <div class="track-head">${icon("clock-3")}<h2>Pix · ${money(o.total)}</h2></div>
    <p>Pedido ${code(o.id)} · Mercado Pago</p>
    <div class="payment-info" role="status">${
      test
        ? "<strong>Simulação · Não transfira dinheiro</strong><br>O Mercado Pago simula a confirmação automaticamente."
        : expired
          ? "Pix expirado. Se já pagou, fale com a loja antes de fazer outro pedido."
          : "<strong>Aguardando pagamento</strong><br>Se já pagou, aguarde a confirmação aqui."
    }</div>
    ${
      codeText
        ? `<div class="pix-box">
      ${!test ? "<p>Copie o código e cole em <b>Pix Copia e Cola</b> no app do seu banco. Confira o valor e o recebedor antes de pagar.</p>" : ""}
      <button type="button" id="copyPix" class="primary full">${test ? "Copiar código de teste" : "Copiar código Pix"}</button>
      <input id="pixCode" aria-label="Pix Copia e Cola" readonly value="${esc(codeText)}">
      <img src="/api/orders/${encodeURIComponent(o.token)}/pix.png" width="208" height="208" alt="QR Code do Pix${test ? " de teste" : ""}">
      <small>${test ? "QR Code de teste · Sem cobrança" : "Válido até " + date(o.payment.expires)}</small>
      </div>`
        : ""
    }
    ${contact()}<p class="hint" id="trackNote" role="status"></p>`,
    "tracking",
  );
  const copy = $("copyPix");
  if (!copy) return;
  const field = $("pixCode");
  field.onclick = () => field.select();
  copy.onclick = async () => {
    if (Date.now() >= Date.parse(o.payment.expires))
      return toast("Este Pix expirou.");
    try {
      await navigator.clipboard.writeText(codeText);
      copy.textContent = "Código copiado";
    } catch {
      field.focus();
      field.select();
      toast("Selecione Copiar para usar o código.");
    }
  };
}
function drawTracking(o) {
  const sequence = ["recebido", "preparando", "saiu", "entregue"];
  const payment = o.payment;
  const test = payment?.mode === "test";
  const retry = stored("retryBag", null);
  if (retry?.token === o.token && payment?.paid) save("retryBag", null);
  if (o.state === "pagamento_falhou") {
    dialog(
      "Acompanhar pedido",
      `<h2>Pagamento não concluído</h2><p>O pagamento do pedido ${code(o.id)} foi recusado, cancelado ou expirou. A cozinha não recebeu o pedido.</p>
      ${retry?.token === o.token && !cart.length ? '<button class="primary full" id="retryPay">Recuperar sacola</button>' : ""}
      ${contact()}`,
      "tracking",
    );
    if ($("retryPay"))
      $("retryPay").onclick = () => {
        cart = retry.items;
        changed();
        save("retryBag", null);
        showBag();
      };
    return;
  }
  if (o.state === "aguardando_pagamento") {
    if (payment.method === "pix") return showPix(o);
    const deadline = date(payment.expires);
    dialog(
      "Acompanhar pedido",
      `<div class="track-head">${icon("clock-3")}<h2>Pedido ${code(o.id)}</h2></div>
      <p>${date(o.created)} · ${money(o.total)}</p>
      <div class="payment-info"><strong>${test ? "Teste · " : ""}Aguardando confirmação</strong><br>O pedido só chega à cozinha após o pagamento. Se já pagou, aguarde a atualização automática.</div>
      ${
        payment.url
          ? `<button class="primary full" id="resumePay">Continuar pagamento · ${money(o.total)}</button><p class="hint">Link disponível até ${deadline}. Você pode voltar por Meus pedidos.</p>`
          : "<p>Link indisponível ou expirado. Se o valor foi debitado, fale com a loja antes de refazer o pedido.</p>"
      }
      <div class="summary-box">${o.lines.map((l) => `<div>${l.qty} × ${esc(l.name)}</div>`).join("")}</div>
      ${contact()}<p class="hint" id="trackNote" role="status"></p>`,
      "tracking",
    );
    if ($("resumePay"))
      $("resumePay").onclick = () => location.assign(payment.url);
    return;
  }
  dialog(
    "Acompanhar pedido",
    `<div class="track-head">${icon(o.state === "cancelado" ? "x" : "receipt-text")}<h2>Pedido ${code(o.id)}</h2></div><p>${date(o.created)} · ${money(o.total)}</p>${o.state === "cancelado" ? '<p class="error">A loja cancelou este pedido.</p>' : `<ol class="timeline">${sequence.map((s, i) => `<li class="${i <= sequence.indexOf(o.state) ? "done" : ""}"><span>${icon(i <= sequence.indexOf(o.state) ? "check" : "clock-3")}</span>${stages[s]}</li>`).join("")}</ol>`}${o.estimate ? `<p>Previsão informada: ${esc(o.estimate)}</p>` : ""}<div class="summary-box">${o.lines.map((l) => `<div>${l.qty} × ${esc(l.name)}</div>`).join("")}</div><button class="secondary full" id="copyLink">Copiar link do pedido</button>${contact()}<p class="hint" id="trackNote" role="status"></p>`,
    "tracking",
  );
  if (payment?.paid) {
    const info = document.createElement("p");
    info.className = "payment-info";
    info.textContent = test
      ? "Teste · Pagamento simulado"
      : o.state === "cancelado"
        ? "Pedido pago online. Consulte a loja sobre o estorno."
        : "Pagamento online confirmado.";
    document.querySelector(".track-head").after(info);
  }
  $("copyLink").onclick = async () => {
    const url = location.origin + "/#pedido=" + o.token;
    try {
      await navigator.clipboard.writeText(url);
      toast("Link copiado.");
    } catch {
      $("trackNote").textContent = url;
    }
  };
}
async function track(token, initial) {
  activeToken = token;
  dialog("Acompanhar pedido", "<p>Buscando pedido…</p>", "tracking");
  let lastState;
  async function refresh(data) {
    try {
      const o = data || (await api("/orders/" + encodeURIComponent(token)));
      if (screen !== "tracking" || activeToken !== token) return;
      const status = o.state + Boolean(o.payment?.url || o.payment?.pixCode);
      if (lastState !== status) {
        drawTracking(o);
        lastState = status;
        const h = stored("history", []);
        if (h.some((x) => x.token === token))
          save(
            "history",
            h.map((x) => (x.token === token ? historyEntry(o) : x)),
          );
      } else if ($("trackNote")) $("trackNote").textContent = "";
      if (
        ["entregue", "cancelado", "pagamento_falhou"].includes(o.state) ||
        (o.state === "aguardando_pagamento" &&
          Date.now() - Date.parse(o.payment.expires) > 15 * 60000)
      )
        return;
    } catch (err) {
      if (screen !== "tracking" || activeToken !== token) return;
      if (!$("trackNote")) $("dialogBody").innerHTML = '<p id="trackNote"></p>';
      $("trackNote").textContent = err.message;
      if (err.status === 404 || err.status === 400) return;
    }
    timer = setTimeout(() => refresh(), 7000);
  }
  await refresh(initial);
}
$("myOrders").onclick = () => {
  const h = stored("history", []);
  dialog(
    "Meus pedidos",
    `<h2>Meus pedidos</h2>${h.length ? h.map((o) => `<button class="history-line" data-track="${esc(o.token)}"><span><strong>Pedido ${code(o.id)}</strong><small>${date(o.created)} · ${stages[o.state]}</small></span><b>${money(o.total)}</b>${icon("chevron-right")}</button>`).join("") : '<p class="empty-note">Os pedidos feitos neste navegador aparecem aqui.</p>'}`,
    "history",
  );
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.hasAttribute("data-category")) {
    category = b.dataset.category;
    renderMenu();
  }
  if (b.dataset.product) itemDialog(product(b.dataset.product));
  if (b.dataset.track) track(b.dataset.track);
  if (b.hasAttribute("data-checkout")) guardCheckout();
  if (b.dataset.remove !== undefined) {
    cart.splice(Number(b.dataset.remove), 1);
    changed();
    return;
  }
  if (b.dataset.minus !== undefined || b.dataset.plus !== undefined) {
    const i = Number(b.dataset.minus ?? b.dataset.plus);
    if (!cart[i]) return;
    cart[i].qty = Math.min(
      30,
      cart[i].qty + (b.dataset.minus !== undefined ? -1 : 1),
    );
    if (cart[i].qty < 1) cart.splice(i, 1);
    changed();
  }
});
$("search").oninput = () => {
  if (menu) renderMenu();
};
async function loadMenu() {
  menu = await api("/menu");
  renderBanner(hero, visibleBanner(menu));
  hero.removeAttribute("aria-busy");
  const brand = document.querySelector(".brand");
  brand.querySelector("img")?.remove();
  if (menu.logo) {
    const logo = new Image();
    logo.alt = "";
    logo.dataset.storeLogo = "";
    logo.hidden = true;
    logo.onload = () => {
      logo.hidden = false;
    };
    logo.src = resolverLinkImagem(thumbnail(menu.logo));
    brand.prepend(logo);
  }
  $("modal").setAttribute("aria-labelledby", "dialogLabel");
  document.querySelector(".brand span").textContent = /^95\s*burgu?er$/i.test(
    menu.name,
  )
    ? "BURGUER"
    : menu.name;
  document
    .querySelector(".brand")
    .setAttribute("aria-label", menu.name + ", início");
  document.title = menu.name + " · Delivery";
  $("openState").textContent = menu.open ? "Aberto agora" : "Fechado agora";
  $("openState").classList.toggle("closed", !menu.open);
  $("deliveryInfo").innerHTML =
    icon("bike") +
    " " +
    (menu.estimate ? esc(menu.estimate) : "Informações de entrega") +
    " " +
    icon("chevron-right");
  renderMenu();
  drawBag();
}
async function start() {
  try {
    await loadMenu();
  } catch (err) {
    $("openState").textContent = "Loja indisponível";
    renderBanner(hero);
    hero.removeAttribute("aria-busy");
    $("products").innerHTML =
      '<p class="error">' +
      esc(err.message) +
      '</p><button class="secondary" id="retryMenu">Recarregar cardápio</button>';
    $("retryMenu").onclick = start;
    return;
  }
  const token = new URLSearchParams(location.hash.slice(1)).get("pedido");
  if (token) track(token);
  else if (stored("pending", null))
    sendPending(stored("pending")).catch((e) => toast(e.message));
}
start();
window.addEventListener("pageshow", (event) => {
  if (event.persisted && screen === "tracking" && activeToken)
    track(activeToken);
});
