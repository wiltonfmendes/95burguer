import { formatarMoeda, resolverLinkImagem } from "./legacy-utils.js";
export const money = (c) => formatarMoeda(c / 100);
export function productPrice(p) {
  if (p.regularPrice === undefined) return `<b>${money(p.price)}</b>`;
  return `<span class="sale-price"><span>De <del>${money(p.regularPrice)}</del></span> <b>por ${money(p.price)}</b></span>`;
}
export const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export const thumbnail = (url) =>
  url?.startsWith("/media/foto-") ? url + "?mini=1" : url;
export const picture = (p, small = false) =>
  esc(
    resolverLinkImagem(small ? thumbnail(p.image) : p.image) ||
      (p.id === "8jkakoXsibFaUZ4Tezfh"
        ? "/media/x-bacon.webp"
        : "/media/product-placeholder.svg"),
  );
export const $ = (id) => document.getElementById(id);
export const icon = (name) =>
  `<svg class="icon" aria-hidden="true"><use href="/media/icons.svg#${name}"></use></svg>`;
export function icons() {
  document
    .querySelectorAll("[data-icon]")
    .forEach((node) => (node.outerHTML = icon(node.dataset.icon)));
}

// Mobile browsers can resize only the visual viewport when the keyboard opens.
// Keep the open sheet within that area while preserving native pinch-to-zoom.
export function fitMobileDialog(dialog) {
  const viewport = window.visualViewport;
  if (!viewport) return;
  function fit() {
    if (!dialog.open || viewport.scale !== 1) {
      dialog.style.removeProperty("--usable-height");
      dialog.style.removeProperty("--keyboard-inset");
      return;
    }
    const bottom = Math.max(
      0,
      document.documentElement.clientHeight -
        viewport.height -
        viewport.offsetTop,
    );
    dialog.style.setProperty(
      "--usable-height",
      Math.floor(viewport.height) + "px",
    );
    dialog.style.setProperty("--keyboard-inset", Math.round(bottom) + "px");
  }
  new MutationObserver(fit).observe(dialog, {
    attributes: true,
    attributeFilter: ["open"],
  });
  viewport.addEventListener("resize", fit);
  viewport.addEventListener("scroll", fit);
}
export const methods = {
  dinheiro: "Dinheiro",
  pix: "Pix na entrega",
  credito: "Cartão de crédito",
  debito: "Cartão de débito",
};
export const stages = {
  aguardando_pagamento: "Aguardando pagamento",
  pagamento_falhou: "Pagamento não concluído",
  recebido: "Recebido",
  preparando: "Em preparo",
  saiu: "Saiu para entrega",
  entregue: "Entregue",
  cancelado: "Cancelado",
};
export async function api(path, method = "GET", body) {
  let res;
  try {
    res = await fetch("/api" + path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw Error("Sem conexão. Confira a internet e tente de novo.");
  }
  const data = await res
    .json()
    .catch(() => ({ error: "O servidor está indisponível. Tente de novo." }));
  if (!res.ok) throw Object.assign(Error(data.error), { status: res.status });
  return data;
}
let toastTimer;
export function toast(msg) {
  const el = $("toast");
  (document.querySelector("dialog[open]") || document.body).append(el);
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3600);
}
export function stored(key, otherwise) {
  try {
    return JSON.parse(localStorage.getItem("95." + key)) ?? otherwise;
  } catch {
    return otherwise;
  }
}
export function save(key, val) {
  localStorage.setItem("95." + key, JSON.stringify(val));
}
export function setupTheme() {
  const toggle = $("switchTheme");
  const apply = (dark) => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    toggle.textContent = dark ? "Usar tema claro" : "Usar tema escuro";
    document.querySelector('meta[name="theme-color"]').content = dark
      ? "#0c0c0d"
      : "#fffcf7";
  };
  apply(stored("theme", "dark") !== "light");
  toggle.onclick = () => {
    apply(document.documentElement.dataset.theme !== "dark");
    try {
      save("theme", document.documentElement.dataset.theme);
    } catch {}
  };
}
export function setFavicon(path) {
  const link = document.querySelector('link[rel="icon"]');
  const href = path ? path + "?mini=1" : "/media/favicon.svg";
  if (link.getAttribute("href") !== href) link.href = href;
}
export const code = (id) => "#" + String(id).padStart(4, "0");
export const date = (value) =>
  new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
export function imageFallback() {
  document.addEventListener(
    "error",
    (event) => {
      const img = event.target;
      if (
        img instanceof HTMLImageElement &&
        img.hasAttribute("data-store-logo")
      )
        img.hidden = true;
      if (
        img instanceof HTMLImageElement &&
        img.hasAttribute("data-fallback")
      ) {
        img.removeAttribute("data-fallback");
        img.src = "/media/product-placeholder.svg";
      }
    },
    true,
  );
}
