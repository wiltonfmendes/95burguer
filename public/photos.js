import { esc, icon } from "./shared.js";
import { resolverLinkImagem } from "./legacy-utils.js";

const camera =
  '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 6h4l2-3h6l2 3h4a1 1 0 0 1 1 1v13H2V7z"/><circle cx="12" cy="13" r="4"/></svg>';
const album =
  '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="m3 17 5-5 4 4 4-6 5 6"/><circle cx="8" cy="8" r="1"/></svg>';

export function photoField(name, value = "") {
  const logo = name === "logo";
  return `<section class="photo-picker" aria-label="${logo ? "Logotipo" : "Foto do produto"}">
  <div class="photo-intro">
    <div class="photo-box">${logo ? "<b>95</b>" : camera}<img hidden alt="Prévia"></div>
    <div><strong>${logo ? "Logotipo da loja" : "Foto do produto"}</strong>
    <p data-help></p></div>
  </div>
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
    <button type="button" data-remove hidden>Remover</button>
    <button type="button" data-reset hidden>Desfazer</button>
  </div>
  <details><summary>Usar um link de imagem</summary>
    <label>Endereço da imagem<input type="text" inputmode="url" name="${name}" maxlength="1000" placeholder="https://…" value="${esc(value)}"></label>
  </details>
  <p class="error" role="alert" hidden></p></section>`;
}

// The selected file stays on the device until the form is saved.
export function setupPhoto(form, productId = null, quick = false) {
  const box = form.querySelector(".photo-picker");
  const find = (s) => box.querySelector(s);
  const logo = productId === null;
  const field = find("input[name]");
  const original = field.value;
  const img = find("img"),
    help = find("[data-help]"),
    error = find(".error");
  const crop = find(".crop-panel"),
    canvas = find("canvas"),
    zoom = find("[type=range]");
  const size = logo ? 512 : 900;
  canvas.width = canvas.height = size;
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
    submit.disabled = loading || !crop.hidden;
    submit.hidden = quick && !crop.hidden;
    find(".photo-actions").hidden = !crop.hidden;
    find(".photo-links").hidden = !crop.hidden;
    find("details").hidden = !crop.hidden;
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
    else if (productId === "8jkakoXsibFaUZ4Tezfh" && !src)
      img.src = "/media/x-bacon.webp";
    else img.removeAttribute("src");
    help.textContent = loading
      ? "Preparando a foto…"
      : selected
        ? quick
          ? "Confira e toque em Salvar foto."
          : "Para publicar, toque em Salvar no fim da página."
        : src
          ? "Para trocar, escolha uma nova imagem."
          : logo
            ? "Aparece no topo da loja."
            : "Use a câmera ou escolha uma foto do celular.";
    find("[data-remove]").hidden = !src;
    find("[data-reset]").hidden = !selected && field.value === original;
    find("[data-adjust]").hidden = !selected;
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
    const min = size / Math.max(image.width, image.height);
    const max = (size / Math.min(image.width, image.height)) * 3;
    const factor = min * Math.pow(max / min, Number(zoom.value) / 100);
    const w = image.width * factor,
      h = image.height * factor;
    const limit = (pos, length) =>
      Math.sign(pos) * Math.min(Math.abs(pos), Math.abs(size - length) / 2);
    draft.x = limit(draft.x, w);
    draft.y = limit(draft.y, h);
    draft.zoom = zoom.value;
    ctx.clearRect(0, 0, size, size);
    if (!logo) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, size, size);
    }
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      image,
      (size - w) / 2 + draft.x,
      (size - h) / 2 + draft.y,
      w,
      h,
    );
  }
  function frame(whole) {
    draft.x = draft.y = 0;
    const { width, height } = draft.image;
    const ratio = Math.max(width, height) / Math.min(width, height);
    zoom.value = whole
      ? 0
      : Math.ceil((100 * Math.log(ratio)) / Math.log(3 * ratio));
    draw();
  }
  function openCrop(photo) {
    draft = { ...photo };
    crop.hidden = false;
    find("details").open = false;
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
    let src = canvas.toDataURL("image/webp", 0.9);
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
    if (selected) return { productId, src: selected.src };
    if (field.value && !/^(https:\/\/|\/media\/)/i.test(field.value.trim()))
      throw Error(
        "Confira o endereço da imagem ou escolha uma foto da galeria.",
      );
  };
}
