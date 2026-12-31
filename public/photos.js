import { esc, icon } from "./shared.js";
import { resolverLinkImagem } from "./legacy-utils.js";

const camera =
  '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 6h4l2-3h6l2 3h4a1 1 0 0 1 1 1v13H2V7z"/><circle cx="12" cy="13" r="4"/></svg>';
const album =
  '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="m3 17 5-5 4 4 4-6 5 6"/><circle cx="8" cy="8" r="1"/></svg>';

export function photoField(name, value = "") {
  const logo = name === "logo";
  const favicon = name === "favicon";
  const banner = name === "bannerImage";
  const caption = favicon
    ? "Ícone da aba"
    : banner
      ? "Foto do banner"
      : logo
        ? "Logotipo da loja"
        : "Foto do produto";
  return `<section class="photo-picker" data-photo="${name}" aria-label="${caption}">
  <div class="photo-intro">
    <div class="photo-box">${logo ? "<b>95</b>" : camera}<img hidden alt="Prévia"></div>
    <div><strong>${caption}</strong>
    <p data-help></p></div>
  </div>
  ${favicon ? '<div class="tab-sample"><img width="18" height="18" alt=""><span></span><span aria-hidden="true">×</span></div>' : ""}
  <div class="photo-actions">
    <button type="button" class="secondary" data-pick="camera">${camera}Tirar foto</button>
    <button type="button" class="secondary" data-pick="album">${album}Galeria</button>
  </div>
  <input hidden type="file" data-camera accept="image/*" capture="environment" aria-label="Câmera">
  <input hidden type="file" data-album accept="image/*" aria-label="Selecionar imagem">
  <div class="crop-panel" hidden>
    <p>Arraste a foto para ajustar a posição.</p>
    <canvas width="900" height="900" tabindex="0" aria-label="Prévia da foto. Use as setas para mover."></canvas>
    <label>Zoom <input type="range" min="0" max="100" value="0" aria-label="Zoom da foto"></label>
    <div class="crop-options"><button type="button" data-fit>Mostrar inteira</button><button type="button" data-fill>Preencher</button></div>
    <button type="button" data-done class="primary full">${icon("check")} Usar foto</button>
    <button type="button" data-cancel>Cancelar ajuste</button>
  </div>
  <div class="photo-links"><button type="button" data-adjust hidden>Ajustar</button>
    <button type="button" data-remove hidden>${favicon ? "Voltar ao ícone original" : banner ? "Usar foto original" : "Remover"}</button>
    <button type="button" data-reset hidden>Desfazer</button>
  </div>
  ${
    favicon
      ? `<input type="hidden" name="favicon" value="${esc(value)}">`
      : `<details><summary>Usar um link de imagem</summary>
    <label>Endereço da imagem<input type="text" inputmode="url" name="${name}" maxlength="1000" placeholder="https://…" value="${esc(value)}"></label>
  </details>`
  }
  <p class="error" role="alert" hidden></p></section>`;
}

// The selected file stays on the device until the form is saved.
export function setupPhoto(root, productId = null, quick = false, onChange) {
  const box = root.matches(".photo-picker")
    ? root
    : root.querySelector(".photo-picker");
  const form = box.closest("form");
  const find = (s) => box.querySelector(s);
  const field = find("input[name]");
  const favicon = field.name === "favicon";
  const banner = field.name === "bannerImage";
  const logo = productId === null && !banner;
  const original = field.value;
  const img = find("img"),
    help = find("[data-help]"),
    error = find(".error");
  const crop = find(".crop-panel"),
    canvas = find("canvas"),
    zoom = find("[type=range]");
  const size = favicon ? 180 : banner ? 1200 : logo ? 512 : 900;
  canvas.width = size;
  canvas.height = banner ? 800 : size;
  const ctx = canvas.getContext("2d");
  const submit = form.querySelector("button:not([type=button])");
  let selected,
    draft,
    drag,
    loading = false;
  function message(text = "") {
    error.textContent = text;
    error.hidden = !text;
  }
  function refresh() {
    box.toggleAttribute("data-busy", loading || !crop.hidden);
    submit.disabled = !!form.querySelector(".photo-picker[data-busy]");
    submit.hidden = quick && !crop.hidden;
    find(".photo-actions").hidden = !crop.hidden;
    find(".photo-links").hidden = !crop.hidden;
    if (!favicon) find("details").hidden = !crop.hidden;
    find(".photo-intro").hidden = !crop.hidden;
    const src = selected?.src || resolverLinkImagem(field.value);
    img.hidden = true;
    img.onload = () => {
      img.hidden = false;
    };
    img.onerror = () => {
      img.hidden = true;
      help.textContent = "A imagem não abriu. Escolha outra foto.";
    };
    if (src && /^(https:\/\/|\/media\/|data:image\/)/i.test(src)) img.src = src;
    else if (favicon) img.src = "/media/favicon.svg";
    else if (banner) img.src = "/media/chapa-540.webp";
    else if (productId === "8jkakoXsibFaUZ4Tezfh" && !src)
      img.src = "/media/x-bacon.webp";
    else img.removeAttribute("src");
    help.textContent = loading
      ? "Preparando a foto…"
      : selected
        ? banner
          ? "Confira a prévia e toque em Publicar banner."
          : quick
            ? "Confira e toque em Salvar foto."
            : "Para publicar, toque em Salvar no fim da página."
        : src
          ? "Para trocar, escolha uma nova imagem."
          : banner
            ? "Use uma foto horizontal, com o lanche à direita."
            : logo
              ? "Aparece no topo da loja."
              : "Use a câmera ou escolha uma foto do celular.";
    if (favicon) {
      const sample = find(".tab-sample");
      sample.hidden = !crop.hidden;
      sample.querySelector("img").src = img.src;
      const updateName = () => {
        sample.querySelector("span").textContent =
          (form.elements.name.value.trim() || "Sua loja") + " · Delivery";
      };
      form.elements.name.oninput = updateName;
      updateName();
      if (!loading)
        help.textContent = selected
          ? "Confira a prévia e toque em Salvar configurações."
          : "Aparece ao lado do nome do site no navegador. Use uma imagem simples e quadrada.";
    }
    find("[data-remove]").hidden = !src;
    find("[data-reset]").hidden = !selected && field.value === original;
    find("[data-adjust]").hidden = !selected;
    onChange?.(selected?.src || field.value.trim());
  }
  function discard() {
    selected = null;
    field.value = original;
    message();
    refresh();
  }
  find("[data-reset]").onclick = discard;
  find("[data-remove]").onclick = () => {
    selected = null;
    field.value = "";
    message();
    refresh();
  };
  field.oninput = () => {
    selected = null;
    message();
    refresh();
  };
  function draw() {
    const { image } = draft;
    const min = Math.min(size / image.width, canvas.height / image.height);
    const max = Math.max(size / image.width, canvas.height / image.height) * 3;
    const factor = min * Math.pow(max / min, Number(zoom.value) / 100);
    const w = image.width * factor,
      h = image.height * factor;
    const limit = (pos, length, edge) =>
      Math.sign(pos) * Math.min(Math.abs(pos), Math.abs(edge - length) / 2);
    draft.x = limit(draft.x, w, size);
    draft.y = limit(draft.y, h, canvas.height);
    draft.zoom = zoom.value;
    ctx.clearRect(0, 0, size, size);
    if (!logo) {
      ctx.fillStyle = banner ? "#171210" : "#fff";
      ctx.fillRect(0, 0, size, size);
    }
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      image,
      (size - w) / 2 + draft.x,
      (canvas.height - h) / 2 + draft.y,
      w,
      h,
    );
  }
  function frame(whole) {
    draft.x = draft.y = 0;
    const { width, height } = draft.image;
    const ratio =
      Math.max(size / width, canvas.height / height) /
      Math.min(size / width, canvas.height / height);
    zoom.value = whole
      ? 0
      : Math.ceil((100 * Math.log(ratio)) / Math.log(3 * ratio));
    draw();
  }
  function openCrop(photo) {
    draft = { ...photo };
    crop.hidden = false;
    if (!favicon) find("details").open = false;
    if (photo.zoom !== undefined) {
      zoom.value = photo.zoom;
      draw();
    } else frame(logo);
    refresh();
    crop.scrollIntoView({ block: "nearest" });
  }
  async function loadFile(input) {
    const file = input.files[0];
    input.value = "";
    if (!file || loading) return;
    message();
    if (file.size > 25 * 1024 * 1024 || /svg/i.test(file.type))
      return message("Escolha uma foto de até 25 MB em JPG, PNG ou WebP.");
    loading = true;
    const url = URL.createObjectURL(file);
    try {
      refresh();
      const image = new Image();
      image.src = url;
      await image.decode();
      if (
        !image.width ||
        !image.height ||
        image.width * image.height > 65000000
      )
        throw Error();
      if (box.isConnected) openCrop({ image });
    } catch {
      message(
        "Não consegui abrir a foto. Tente uma captura de tela ou uma imagem JPG, PNG ou WebP.",
      );
    } finally {
      URL.revokeObjectURL(url);
      loading = false;
      refresh();
    }
  }
  for (const btn of box.querySelectorAll("[data-pick]")) {
    const input = find("[data-" + btn.dataset.pick + "]");
    btn.onclick = () => {
      if (!loading) input.click();
    };
    input.onchange = () => loadFile(input);
  }
  zoom.oninput = draw;
  find("[data-fit]").onclick = () => frame(true);
  find("[data-fill]").onclick = () => frame(false);
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary) return;
    canvas.setPointerCapture(e.pointerId);
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      dx: draft.x,
      dy: draft.y,
    };
  };
  canvas.onlostpointercapture = () => {
    drag = null;
  };
  canvas.onpointermove = (e) => {
    if (!draft || drag?.id !== e.pointerId) return;
    const scale = size / canvas.clientWidth;
    draft.x = drag.dx + (e.clientX - drag.x) * scale;
    draft.y = drag.dy + (e.clientY - drag.y) * scale;
    draw();
  };
  canvas.onkeydown = (e) => {
    const move = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[e.key];
    if (!move) return;
    e.preventDefault();
    draft.x += move[0] * 15;
    draft.y += move[1] * 15;
    draw();
  };
  function closeCrop() {
    draft = null;
    drag = null;
    crop.hidden = true;
    message();
    refresh();
  }
  function usePhoto() {
    let src = canvas.toDataURL(favicon ? "image/png" : "image/webp", 0.9);
    if (src.startsWith("data:image/png") && !logo)
      src = canvas.toDataURL("image/jpeg", 0.9);
    if (src.length > 1500000) src = canvas.toDataURL("image/jpeg", 0.76);
    selected = { ...draft, src };
    field.value = "";
    closeCrop();
    box.scrollIntoView({ block: "nearest" });
  }
  find("[data-done]").onclick = usePhoto;
  find("[data-adjust]").onclick = () => openCrop(selected);
  find("[data-cancel]").onclick = closeCrop;
  refresh();
  return () => {
    if (loading) throw Error("Aguarde a foto terminar de carregar.");
    if (draft) throw Error("Toque em Usar foto ou cancele o ajuste.");
    if (selected && favicon) return selected.src;
    if (selected)
      return {
        productId,
        src: selected.src,
        ...(banner ? { target: "banner" } : {}),
      };
    if (field.value && !/^(https:\/\/|\/media\/)/i.test(field.value.trim()))
      throw Error(
        "Confira o endereço da imagem ou escolha uma foto da galeria.",
      );
  };
}
