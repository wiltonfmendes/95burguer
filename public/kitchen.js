import {
  $,
  api,
  code,
  date,
  esc,
  icon,
  fitMobileDialog,
  icons,
  methods,
  picture,
  imageFallback,
  money,
  productPrice,
  setFavicon,
  setupTheme,
  stages,
  toast,
} from "./shared.js";
import { bindOrderTools, closeTicket } from "./kitchen-tools.js";
import { photoField, setupPhoto } from "./photos.js";
import { bannerEditor } from "./banner-editor.js";
import { dashboard, periodPicker } from "./reports.js";
setupTheme();
imageFallback();
icons();
fitMobileDialog($("editor"));
let catalog,
  tab = "orders",
  orderView = "0",
  readPeriod,
  cursors = [null],
  generation = 0,
  poll;
const menu = () => catalog.data;
function login(msg = "") {
  clearTimeout(poll);
  closeTicket();
  $("content").replaceChildren();
  generation++;
  $("panel").hidden = true;
  $("logout").hidden = true;
  $("login").hidden = false;
  $("bootMessage").hidden = true;
  $("loginError").textContent = msg;
}
async function boot() {
  try {
    catalog = await api("/admin/menu");
    setFavicon(menu().favicon);
    $("bootMessage").hidden = true;
    $("login").hidden = true;
    $("logout").hidden = false;
    $("panel").hidden = false;
    selectTab(tab);
  } catch (e) {
    login(e.status === 401 ? "" : e.message);
  }
}
$("loginForm").onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api("/admin/login", "POST", {
      password: e.target.elements.password.value,
    });
    e.target.reset();
    await boot();
  } catch (err) {
    login(err.message);
  }
};
$("logout").onclick = async () => {
  try {
    await api("/admin/logout", "POST", {});
    login();
  } catch (e) {
    toast(e.message);
  }
};
function problem(err) {
  if (err.status === 401) {
    if ($("editor").open) $("editor").close();
    login("Sua sessão expirou. Entre novamente.");
  } else toast(err.message);
}
function status() {
  const s = $("shopStatus");
  s.textContent = menu().open ? "Loja aberta" : "Loja fechada";
  s.setAttribute("aria-checked", String(menu().open));
}
async function quickChange(index) {
  const change = structuredClone(menu());
  const shop = index === undefined;
  if (shop && !change.open && !change.zones.length)
    return toast("Salve ao menos um bairro em Loja e entrega antes de abrir.");
  let message;
  if (shop) {
    change.open = !change.open;
    message = change.open
      ? "Loja aberta para pedidos."
      : "Loja fechada para novos pedidos.";
  } else {
    const p = change.products[index];
    p.available = !p.available;
    message = p.available
      ? "Produto visível no cardápio."
      : "Produto ocultado do cardápio.";
  }
  const panel = $("panel");
  panel.inert = true;
  try {
    await persist(change);
    if (tab === "menu") showMenu();
    toast(message);
  } catch (e) {
    problem(e);
  } finally {
    panel.inert = false;
  }
}
$("shopStatus").onclick = () => quickChange();
function selectTab(value) {
  tab = value;
  generation++;
  clearTimeout(poll);
  status();
  document
    .querySelectorAll("[data-tab]")
    .forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  if (tab === "orders") {
    orderFilters();
  } else if (tab === "stats") dashboard(problem);
  else if (tab === "menu") showMenu();
  else if (tab === "banner") bannerEditor(menu, persist, problem);
  else settings();
}
document
  .querySelectorAll("[data-tab]")
  .forEach((b) => (b.onclick = () => selectTab(b.dataset.tab)));
const next = {
  recebido: ["preparando", "Começar preparo"],
  preparando: ["saiu", "Enviar para entrega"],
  saiu: ["entregue", "Marcar entregue"],
};
function orderCard(o) {
  const d = o.details,
    c = d.customer;
  const online = d.method === "online";
  const test = online && d.onlineMode === "test";
  const late =
    online && Date.parse(o.paid_at) - Date.parse(o.created_at) > 30 * 60000;
  return `<article class="order"><div class="order-head"><h3>Pedido ${code(o.id)}</h3><span class="stamp">${stages[o.state]}</span></div><small>${date(o.created_at)}</small>
 <p><strong>${esc(c.name)}</strong> · <a class="phone-link" href="tel:${esc(c.phone)}">${esc(c.phone)}</a></p><address>${esc(c.street)}, ${esc(c.number)} · ${esc(c.zone)}${c.complement ? " · " + esc(c.complement) : ""}</address>${c.note ? `<p><b>Entrega</b> · ${esc(c.note)}</p>` : ""}
 <div class="lines">${d.lines.map((l) => `<div><b>${l.qty} × ${esc(l.name)}</b>${l.extras.length ? `<small>+ ${esc(l.extras.map((e) => e.name).join(", "))}</small>` : ""}${l.note ? `<small>Obs. ${esc(l.note)}</small>` : ""}</div>`).join("")}</div>
 <div class="sum">${test ? '<strong class="error">TESTE · Não entregar</strong>' : online ? '<span class="paid-online">Pago online · Não cobrar</span>' : `<span>${methods[d.method]}</span>`}<b>${money(d.total)}</b></div><small>Subtotal ${money(d.subtotal)} · Entrega ${money(d.fee)}</small>
 ${online && o.paid_at ? `<small>${d.provider === "mercadopago" ? "Mercado Pago · " + esc(o.mp_method) : "Stone / Pagar.me"} · ${date(o.paid_at)}</small>` : ""}
 ${o.mp_order_id ? `<small>Referência MP · ${esc(o.mp_order_id)}</small>` : ""}
 ${late && o.state === "recebido" ? '<p class="error">Confirmação atrasada. Fale com o cliente antes de preparar.</p>' : ""}
 ${online && !test && o.state === "cancelado" ? '<p class="error">Confira o estorno no painel do provedor de pagamento.</p>' : ""}
 <div class="order-tools" data-tools="${o.id}">
   <button data-copy title="Copiar link de acompanhamento"><svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><rect x="8" y="8" width="13" height="13" rx="3"/><path d="M5 16a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2"/></svg>Copiar link</button>
   <button data-whatsapp title="Abrir o WhatsApp com o link do pedido">${icon("message-circle")}WhatsApp</button>
   <button data-ticket title="Imprimir comanda da cozinha">${icon("receipt-text")}Comanda</button>
 </div>
 ${next[o.state] ? `<div class="order-actions"><button class="secondary" data-id="${o.id}" data-from="${o.state}" data-to="cancelado" data-paid="${online && !test}">Cancelar</button><button class="primary" data-id="${o.id}" data-from="${o.state}" data-to="${next[o.state][0]}">${next[o.state][1]}</button></div>` : ""}</article>`;
}
function orderFilters() {
  $("content").innerHTML = `<div class="order-filters">
 <div class="order-nav"><button id="activeOrders" data-view="0">Em andamento</button><button id="closedOrders" data-view="1">Histórico</button><button data-view="all">Todos</button></div>
 <div id="periodPicker"></div></div><div id="orderList"></div>`;
  const reload = () => {
    cursors = [null];
    for (const b of document.querySelectorAll("[data-view]")) {
      b.className = b.dataset.view === orderView ? "primary" : "secondary";
      b.setAttribute("aria-pressed", String(b.dataset.view === orderView));
    }
    showOrders();
  };
  for (const b of document.querySelectorAll("[data-view]"))
    b.onclick = () => {
      orderView = b.dataset.view;
      reload();
    };
  readPeriod = periodPicker(false, reload);
  reload();
}
async function showOrders() {
  if (tab !== "orders" || !$("orderList")) return;
  const id = ++generation;
  clearTimeout(poll);
  const query = readPeriod();
  if (query === null) {
    $("orderList").replaceChildren();
    return;
  }
  const before = cursors.at(-1);
  try {
    const rows = await api(
      "/admin/orders?history=" +
        orderView +
        "&" +
        query +
        (before ? "&before=" + before : ""),
    );
    if (id !== generation) return;
    $("orderList").innerHTML =
      (rows.length
        ? `<div class="kitchen-grid">${rows.map(orderCard).join("")}</div>`
        : `<div class="empty-note">${orderView === "0" && !query ? "Nenhum pedido em andamento." : "Nenhum pedido com esses filtros."}</div>`) +
      `<div class="order-nav">${before ? '<button class="secondary" id="previous">Voltar</button>' : ""}${rows.length === 50 ? '<button class="secondary" id="older">Mais antigos</button>' : ""}</div>`;
    bindOrderTools(rows, menu().name);
    if ($("previous"))
      $("previous").onclick = () => {
        cursors.pop();
        showOrders();
      };
    if ($("older"))
      $("older").onclick = () => {
        cursors.push(rows.at(-1).id);
        showOrders();
      };
  } catch (e) {
    if (id !== generation) return;
    if (e.status === 401) return problem(e);
    closeTicket();
    $("orderList").innerHTML = '<p class="error">' + esc(e.message) + "</p>";
  }
  if (id === generation) poll = setTimeout(showOrders, 8000);
}
$("content").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-to]");
  if (!b) return;
  if (
    b.dataset.to === "cancelado" &&
    !confirm(
      b.dataset.paid === "true"
        ? "Este pedido já foi pago. O cancelamento aqui não devolve o dinheiro. Faça o estorno no painel do provedor de pagamento. Confirmar cancelamento?"
        : "Cancelar este pedido? O cliente verá o cancelamento.",
    )
  )
    return;
  b.disabled = true;
  try {
    await api("/admin/orders/" + b.dataset.id, "PATCH", {
      from: b.dataset.from,
      to: b.dataset.to,
    });
    await showOrders();
  } catch (err) {
    problem(err);
    b.disabled = false;
  }
});
async function persist(data, photo, iconSrc) {
  $("shopStatus").disabled = true;
  try {
    catalog = await api("/admin/menu", "PUT", {
      version: catalog.version,
      data,
      photo,
      iconSrc,
    });
  } finally {
    $("shopStatus").disabled = false;
  }
  setFavicon(menu().favicon);
  status();
}
function action(label, symbol, attr) {
  return `<button class="iconbtn" ${attr} title="${esc(label)}" aria-label="${esc(label)}">${icon(symbol)}</button>`;
}
function showMenu() {
  const m = menu();
  $("content").innerHTML =
    `<section class="k-section"><div class="section-head"><h2>Categorias</h2><button class="secondary" id="newCategory">+ Categoria</button></div>${m.categories.map((c, i) => `<div class="admin-row"><strong>${esc(c.name)}</strong><div class="row-actions">${action("Editar categoria", "pencil", 'data-cat="' + i + '"')}${action("Excluir categoria", "trash-2", 'data-delcat="' + i + '"')}</div></div>`).join("")}</section>
 <section class="k-section"><div class="section-head"><h2>Produtos</h2><button class="primary" id="newProduct">+ Produto</button></div><p class="quiet">Toque na foto para trocá-la. Use o botão para mostrar ou ocultar o produto na hora.</p>${m.products.map((p, i) => `<div class="admin-row product-row"><div class="product-summary"><button class="product-thumb" data-prod="${i}" aria-label="Trocar foto de ${esc(p.name)}"><img src="${picture(p, true)}" alt="" loading="lazy" data-fallback>${icon("pencil")}</button><div><strong>${esc(p.name)}</strong><small>${productPrice(p)}</small></div></div><div class="row-actions">${action("Editar produto", "pencil", 'data-prod="' + i + '"')}${action("Excluir produto", "trash-2", 'data-delprod="' + i + '"')}</div><button type="button" class="toggle product-toggle" data-toggle="${i}" role="switch" aria-checked="${p.available}" aria-label="Mostrar ${esc(p.name)} no cardápio">${p.available ? "Visível" : "Oculto"}</button></div>`).join("")}</section>`;
  for (const b of document.querySelectorAll("[data-toggle]"))
    b.onclick = () => quickChange(+b.dataset.toggle);
  $("newCategory").onclick = () => editCategory();
  $("newProduct").onclick = () =>
    m.categories.length ? editProduct() : toast("Crie uma categoria primeiro.");
  document
    .querySelectorAll("[data-cat]")
    .forEach((b) => (b.onclick = () => editCategory(+b.dataset.cat)));
  document
    .querySelectorAll("[data-prod]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          b.classList.contains("product-thumb")
            ? editPicture(+b.dataset.prod)
            : editProduct(+b.dataset.prod)),
    );
  for (const [attr, list] of [
    ["delcat", "categories"],
    ["delprod", "products"],
  ])
    document.querySelectorAll("[data-" + attr + "]").forEach(
      (b) =>
        (b.onclick = async () => {
          const i = +b.dataset[attr];
          const item = m[list][i];
          if (
            list === "categories" &&
            m.products.some((p) => p.category === item.id)
          )
            return toast(
              "Mova os produtos desta categoria antes de excluí-la.",
            );
          if (!confirm("Excluir " + item.name + "?")) return;
          try {
            const changed = structuredClone(m);
            changed[list].splice(i, 1);
            await persist(changed);
            showMenu();
          } catch (e) {
            problem(e);
          }
        }),
    );
}
const field = (name, label, val = "", attrs = "") =>
  `<label>${label}<input name="${name}" value="${esc(val)}" ${attrs}></label>`;
const textarea = (name, label, val, attrs = "") =>
  `<label>${label}<textarea name="${name}" rows="3" ${attrs}>${esc(val)}</textarea></label>`;
const reais = (c) => (c / 100).toFixed(2).replace(".", ",");
function amount(value) {
  if (!/^\d{1,4}(?:[.,]\d{1,2})?$/.test(value.trim()))
    throw Error("Use um valor entre 0 e 9999,99 com até duas casas decimais.");
  return Math.round(Number(value.replace(",", ".")) * 100);
}
function pairs(raw, extra = false) {
  return raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const parts = l.split("|").map((x) => x.trim());
      if (!parts[0] || parts.length > 2 || (!extra && !parts[1]))
        throw Error("Use uma linha por opção no formato Nome | Valor.");
      return {
        name: parts[0],
        [extra ? "price" : "fee"]: amount(parts[1] || "0"),
      };
    });
}
function editor(title, body, onSave, saveText = "Salvar") {
  $("editorBody").innerHTML =
    `<h2>${esc(title)}</h2><form id="editForm">${body}<p class="error" id="editError" role="alert"></p><button class="primary full">${saveText}</button></form>`;
  $("editor").showModal();
  $("editorBody").scrollTop = 0;
  $("editForm").onsubmit = async (e) => {
    e.preventDefault();
    const b = e.target.querySelector("button:not([type=button])");
    if (b.disabled) return;
    b.disabled = true;
    $("closeEditor").disabled = true;
    $("editor").oncancel = (event) => event.preventDefault();
    e.target.querySelector(".photo-picker")?.setAttribute("inert", "");
    b.textContent = "Salvando…";
    try {
      await onSave(Object.fromEntries(new FormData(e.target)));
      $("editor").close();
      showMenu();
      toast("Alterações salvas.");
    } catch (err) {
      $("editError").textContent = err.message;
      if (err.status === 401) problem(err);
    } finally {
      b.disabled = false;
      b.textContent = saveText;
      $("closeEditor").disabled = false;
      $("editor").oncancel = null;
      e.target.querySelector(".photo-picker")?.removeAttribute("inert");
    }
  };
}
$("closeEditor").onclick = () => $("editor").close();
$("editor").onclose = () => {
  if (!$("editor").open) $("editorBody").replaceChildren();
};
function editCategory(i) {
  const cat = menu().categories[i] || { id: crypto.randomUUID(), name: "" };
  editor(
    i === undefined ? "Nova categoria" : "Editar categoria",
    field("name", "Nome", cat.name, 'required maxlength="90"') +
      field(
        "position",
        "Posição no cardápio",
        (i ?? menu().categories.length) + 1,
        'type="number" required min="1"',
      ),
    async (f) => {
      const m = structuredClone(menu());
      if (i !== undefined) m.categories.splice(i, 1);
      m.categories.splice(
        Math.min(Number(f.position) - 1, m.categories.length),
        0,
        { ...cat, name: f.name.trim() },
      );
      await persist(m);
    },
  );
}
function editPicture(i) {
  const product = menu().products[i];
  let photo;
  editor(
    product.name,
    photoField("image", product.image),
    async (f) => {
      const m = structuredClone(menu());
      m.products[i].image = f.image.trim();
      await persist(m, photo());
    },
    "Salvar foto",
  );
  photo = setupPhoto($("editForm"), product.id, true);
}
function editProduct(i) {
  const p = menu().products[i] || {
    id: crypto.randomUUID(),
    price: 0,
    available: true,
    extras: [],
    category: menu().categories[0].id,
  };
  let photo;
  editor(
    i === undefined ? "Novo produto" : "Editar produto",
    photoField("image", p.image) +
      field("name", "Nome", p.name, 'required maxlength="90"') +
      textarea("description", "Descrição", p.description, 'maxlength="500"') +
      field(
        "price",
        "Preço em reais (valor normal)",
        reais(p.regularPrice ?? p.price),
        'required inputmode="decimal"',
      ) +
      `<label class="choice"><input type="checkbox" name="onSale" ${p.regularPrice !== undefined ? "checked" : ""}> Em promoção</label>
       <div id="saleField">${field("salePrice", "Preço promocional em reais", p.regularPrice !== undefined ? reais(p.price) : "", 'inputmode="decimal"')}</div>` +
      `<label>Categoria<select name="category">${menu()
        .categories.map(
          (c) =>
            `<option value="${esc(c.id)}" ${c.id === p.category ? "selected" : ""}>${esc(c.name)}</option>`,
        )
        .join("")}</select></label>` +
      textarea(
        "extras",
        "Adicionais · nome | preço",
        p.extras.map((e) => e.name + " | " + reais(e.price)).join("\n"),
      ) +
      `<label class="choice"><input name="available" type="checkbox" ${p.available ? "checked" : ""}> Disponível para pedidos</label>`,
    async (f) => {
      const m = structuredClone(menu());
      const regularPrice = amount(f.price);
      const price = f.onSale ? amount(f.salePrice) : regularPrice;
      if (f.onSale && price >= regularPrice)
        throw Error("O preço promocional deve ser menor que o preço normal.");
      m.products[i ?? m.products.length] = {
        id: p.id,
        name: f.name,
        description: f.description,
        price,
        ...(f.onSale ? { regularPrice } : {}),
        image: f.image.trim(),
        category: f.category,
        extras: pairs(f.extras, true),
        available: !!f.available,
      };
      await persist(m, photo());
    },
  );
  photo = setupPhoto($("editForm"), p.id);
  const { onSale, salePrice } = $("editForm").elements;
  function toggleSaleField() {
    $("saleField").hidden = !onSale.checked;
    salePrice.disabled = !onSale.checked;
    salePrice.required = onSale.checked;
  }
  onSale.onchange = toggleSaleField;
  toggleSaleField();
}
function settings() {
  const m = menu();
  $("content").innerHTML =
    `<form class="settings-form k-section" id="settingsForm"><h2>Loja e entrega</h2>${field("name", "Nome da loja", m.name, 'required maxlength="90"')}${photoField("logo", m.logo)}${photoField("favicon", m.favicon)}${field("whatsapp", "WhatsApp da loja com código do país", m.whatsapp, 'inputmode="tel"')}${field("hours", "Horário de atendimento", m.hours, 'placeholder="Ex. terça a domingo, 18h às 23h"')}${field("estimate", "Previsão de entrega", m.estimate, 'placeholder="Ex. 35–50 min"')}${field("minimum", "Pedido mínimo em reais", reais(m.minimum), 'required inputmode="decimal"')}
 ${textarea("zones", "Bairros atendidos · bairro | taxa em reais", m.zones.map((z) => z.name + " | " + reais(z.fee)).join("\n"), 'placeholder="Centro | 5,00"')}
 <h3>Pagamento online</h3><p class="quiet">Novos pedidos entram na cozinha somente após a confirmação do pagamento.</p>
 <p class="quiet">Para abrir ou fechar a loja, use o botão no topo do painel.</p><p class="error" id="settingsError" role="alert"></p><button class="primary">Salvar configurações</button></form>`;
  const photo = setupPhoto(
    $("settingsForm").querySelector('[data-photo="logo"]'),
  );
  const favicon = setupPhoto(
    $("settingsForm").querySelector('[data-photo="favicon"]'),
  );
  $("settingsForm").onsubmit = async (e) => {
    e.preventDefault();
    const form = e.target;
    const f = Object.fromEntries(new FormData(form));
    const button = form.querySelector("button:not([type=button])");
    if (button.disabled) return;
    button.disabled = true;
    form.inert = true;
    button.textContent = "Salvando…";
    try {
      const zones = pairs(f.zones);
      if (menu().open && !zones.length)
        throw Error("Cadastre um bairro antes de abrir a loja.");
      await persist(
        {
          ...menu(),
          name: f.name,
          logo: f.logo.trim(),
          favicon: f.favicon,
          whatsapp: f.whatsapp.replace(/\D/g, ""),
          hours: f.hours,
          estimate: f.estimate,
          minimum: amount(f.minimum),
          zones,
        },
        photo(),
        favicon(),
      );
      if (form.isConnected) settings();
      toast("Configurações salvas.");
    } catch (err) {
      if (form.isConnected) $("settingsError").textContent = err.message;
      else toast(err.message);
      if (err.status === 401) problem(err);
    } finally {
      button.disabled = false;
      form.inert = false;
      button.textContent = "Salvar configurações";
    }
  };
}
boot();
