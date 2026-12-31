import { $, esc, icon, toast } from "./shared.js";
import { defaultBanner, renderBanner, visibleBanner } from "./banner.js";
import { photoField, setupPhoto } from "./photos.js";

const models = [
  defaultBanner,
  {
    label: "Promoção",
    title: "Oferta",
    highlight: "do dia",
    action: "offers",
    button: "Ver promoções",
  },
  {
    label: "Lançamento",
    title: "Novidade",
    highlight: "na chapa",
    action: "menu",
    button: "Ver cardápio",
  },
  {
    label: "Aviso",
    title: "Atenção!",
    highlight: "",
    action: "none",
    button: "",
  },
];

export function bannerEditor(
  menu,
  persist,
  problem,
  initial = menu().banner || defaultBanner,
) {
  const products = menu().products.filter((p) => p.available);
  const input = (name, label, max, attrs = "") =>
    `<label>${label}<input name="${name}" maxlength="${max}" value="${esc(initial[name])}" ${attrs}></label>`;
  $("content").innerHTML = `<form id="bannerForm">
    <aside class="banner-review">
      <div class="banner-caption"><strong>Prévia no celular</strong><small id="bannerStatus">No site agora</small></div>
      <section id="previewHero" class="hero" inert></section>
      <p class="quiet">O texto fica à esquerda. Deixe o lanche à direita da foto.</p>
    </aside>
    <div class="banner-fields">
      <section class="k-section">
        <h2>Banner da página inicial</h2>
        <p class="quiet">Escolha um modelo ou escreva seu próprio texto.</p>
        <div class="banner-models">${models.map((m, i) => `<button type="button" data-model="${i}">${m.label}</button>`).join("")}</div>
        ${input("label", "Chamada curta", 24, 'placeholder="Ex. Promoção"')}
        ${input("title", "Título", 40, 'required placeholder="Ex. Combo da casa"')}
        ${input("highlight", "Destaque em laranja", 32, 'placeholder="Ex. por R$ 29,90"')}
        <label>Mensagem opcional<textarea name="message" rows="2" maxlength="120" placeholder="Ex. Válido hoje, das 18h às 22h.">${esc(initial.message)}</textarea></label>
      </section>
      <section class="k-section banner-photo">${photoField("bannerImage", initial.image)}</section>
      <section class="k-section">
        <h3>Botão do banner</h3>
        <label>Ao tocar, o cliente vai para
          <select name="action">
            <option value="menu">Cardápio completo</option>
            <option value="offers">Promoções</option>
            <option value="product">Um produto</option>
            <option value="none">Não mostrar botão</option>
          </select>
        </label>
        <label id="bannerProduct">Qual produto?
          <select name="productId"><option value="">Escolha um produto disponível</option>${products.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select>
        </label>
        ${input("button", "Texto do botão", 28)}
        <p class="quiet" id="bannerHint"></p>
      </section>
      <button class="reset-banner" type="button">${icon("refresh-cw")} Restaurar banner original</button>
    </div>
    <div class="banner-publish">
      <p class="error" id="bannerError" role="alert" hidden></p>
      <div><button type="button" class="secondary" id="showPreview">Ver prévia</button><button type="submit" class="primary">Publicar banner</button></div>
    </div>
  </form>`;
  const form = $("bannerForm"),
    fields = form.elements,
    submit = form.querySelector("[type=submit]");
  const top = form.querySelector(".banner-review");
  const read = () => ({
    label: fields.label.value.trim(),
    title: fields.title.value.trim(),
    highlight: fields.highlight.value.trim(),
    message: fields.message.value.trim(),
    action: fields.action.value,
    button: fields.button.value.trim(),
    productId: fields.action.value === "product" ? fields.productId.value : "",
    image: fields.bannerImage.value.trim(),
  });
  const scroll = () => top.scrollIntoView({ block: "start" });
  $("showPreview").onclick = scroll;
  const updateButtons = () => {
    const action = fields.action.value;
    const product = action === "product";
    $("bannerProduct").hidden = !product;
    fields.productId.required = product;
    fields.button.closest("label").hidden = action === "none";
    fields.button.placeholder =
      { menu: "Ver cardápio", product: "Ver produto", offers: "Ver promoções" }[
        action
      ] || "";
    $("bannerHint").textContent =
      action === "offers"
        ? "Cadastre os preços em promoção no Cardápio. Se não houver ofertas, o botão abrirá o cardápio completo."
        : product
          ? "Se pausar ou excluir o produto, o botão abrirá o cardápio completo."
          : "";
  };
  fields.action.value = initial.action;
  fields.productId.value = products.some((p) => p.id === initial.productId)
    ? initial.productId
    : "";
  let source = initial.image;
  let started = false;
  function preview() {
    const b = read();
    renderBanner(
      $("previewHero"),
      visibleBanner(menu(), {
        ...b,
        title: b.title || "Seu título",
        image: source,
      }),
      true,
    );
    for (const btn of form.querySelectorAll("[data-model]"))
      btn.setAttribute(
        "aria-pressed",
        String(models[btn.dataset.model].label === b.label),
      );
    if (started || initial !== (menu().banner || defaultBanner))
      $("bannerStatus").textContent = "Ainda não publicado";
  }
  updateButtons();
  const photo = setupPhoto(form, null, false, (value) => {
    source = value;
    preview();
  });
  started = true;
  form.addEventListener("input", (e) => {
    if (!e.target.closest(".photo-picker") && e.target !== fields.action)
      preview();
  });
  fields.action.onchange = () => {
    fields.button.value = "";
    updateButtons();
    preview();
  };
  for (const btn of form.querySelectorAll("[data-model]")) {
    btn.onclick = () => {
      const model = models[btn.dataset.model];
      const untouched = models.some(
        (m) =>
          fields.title.value === m.title &&
          fields.highlight.value === m.highlight,
      );
      if (untouched || !fields.title.value.trim()) {
        fields.title.value = model.title;
        fields.highlight.value = model.highlight;
      }
      fields.label.value = model.label;
      fields.action.value = model.action;
      fields.button.value = model.button;
      updateButtons();
      preview();
    };
  }
  form.querySelector(".reset-banner").onclick = () => {
    if (
      !confirm(
        "Voltar à foto e ao texto originais? Só muda no site quando você publicar.",
      )
    )
      return;
    bannerEditor(menu, persist, problem, { ...defaultBanner });
    $("bannerForm").scrollIntoView({ block: "start" });
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (submit.disabled) return;
    const error = $("bannerError");
    error.hidden = true;
    const b = read();
    if (!b.title) {
      fields.title.focus();
      return;
    }
    form.inert = true;
    submit.disabled = true;
    submit.textContent = "Publicando…";
    try {
      await persist({ ...menu(), banner: b }, photo());
      if (form.isConnected) {
        bannerEditor(menu, persist, problem);
        $("bannerForm").scrollIntoView({ block: "start" });
      }
      toast("Banner publicado na página inicial.");
    } catch (err) {
      if (err.status === 401 || !form.isConnected) problem(err);
      else {
        error.textContent = err.message;
        error.hidden = false;
      }
    } finally {
      form.inert = false;
      submit.disabled = false;
      submit.textContent = "Publicar banner";
    }
  };
}
