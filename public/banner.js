import { esc, icon, thumbnail } from "./shared.js";
import { normalizarTexto, resolverLinkImagem } from "./legacy-utils.js";

export const defaultBanner = {
  label: "Hamburgueria",
  title: "Da chapa",
  highlight: "pra sua casa.",
  message: "",
  image: "",
  button: "Escolher meu lanche",
  action: "menu",
  productId: "",
};
const buttons = {
  menu: "Ver cardápio",
  offers: "Ver promoções",
  product: "Ver produto",
};

export function visibleBanner(menu, banner = menu.banner || defaultBanner) {
  if (banner.action !== "offers" && banner.action !== "product") return banner;
  const offers = menu.categories
    .filter((c) => normalizarTexto(c.name.trim()) === "promocoes")
    .map((c) => c.id);
  const available = menu.products.some(
    (p) =>
      p.available &&
      (banner.action === "product"
        ? p.id === banner.productId
        : p.regularPrice !== undefined || offers.includes(p.category)),
  );
  return available
    ? banner
    : { ...banner, action: "menu", button: "Ver cardápio" };
}

// Use the same banner in the storefront and in the live phone preview.
export function renderBanner(root, banner = defaultBanner, preview = false) {
  const { label, title, highlight, message, image, button, action } = banner;
  const custom = message || title.length > 12 || highlight.length > 15;
  root.classList.toggle("compact-title", Boolean(custom));
  root.classList.toggle("long-title", title.length + highlight.length > 42);
  root.classList.toggle("has-message", Boolean(message));
  const img = root.querySelector("img") || document.createElement("img");
  if (!img.parentNode) {
    img.className = "hero-image";
    img.alt = "";
    img.fetchPriority = "high";
    img.sizes = "(max-width: 860px) 68vw, (max-width: 1240px) 63vw, 730px";
    root.append(img);
  }
  const resolved = resolverLinkImagem(image);
  const src = /^(https:\/\/|\/media\/|data:image\/)/i.test(resolved)
    ? resolved
    : "/media/chapa.webp";
  if (img.getAttribute("src") !== src) {
    img.onerror = () => {
      img.onerror = null;
      img.removeAttribute("srcset");
      img.src = "/media/chapa.webp";
    };
    if (src.startsWith("/media/foto-"))
      img.srcset = thumbnail(src) + " 720w, " + src + " 1200w";
    else if (src === "/media/chapa.webp")
      img.srcset = "/media/chapa-540.webp 540w, /media/chapa.webp 1050w";
    else img.removeAttribute("srcset");
    img.src = src;
  }
  let copy = root.querySelector(".hero-copy");
  if (!copy) {
    copy = document.createElement("div");
    copy.className = "hero-copy";
    root.append(copy);
    const stripe = document.createElement("span");
    stripe.className = "checker";
    stripe.setAttribute("aria-hidden", "true");
    root.append(stripe);
  }
  copy.innerHTML = `${label ? `<span class="hero-kicker">${icon("flame")}${esc(label)}</span>` : ""}
    <h1>${esc(title)}${highlight ? `<br><em>${esc(highlight)}</em>` : ""}</h1>
    ${message ? `<p class="hero-message">${esc(message)}</p>` : ""}
    ${action === "none" ? "" : `<a class="hero-link" ${preview ? 'aria-hidden="true"' : 'href="#cardapio"'}>${esc(button || buttons[action])}${icon("arrow-right")}</a>`}`;
}
