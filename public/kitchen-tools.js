import {
  $,
  code,
  esc,
  fitMobileDialog,
  save,
  stored,
  toast,
} from "./shared.js";
import { ticketLines } from "./ticket.js";

const dialog = $("ticketDialog");
fitMobileDialog(dialog);
let selectedId;
let width = stored("ticketWidth", 80) === 58 ? 58 : 80;

async function copyTracking(url, id) {
  try {
    await navigator.clipboard.writeText(url);
    toast("Link do pedido " + code(id) + " copiado.");
  } catch {
    window.prompt("Copie o link de acompanhamento do pedido " + code(id), url);
  }
}

function setPaper(value) {
  width = value;
  for (const button of dialog.querySelectorAll("[data-width]")) {
    button.setAttribute(
      "aria-pressed",
      String(Number(button.dataset.width) === width),
    );
  }
  $("ticketPreview").firstElementChild.dataset.paper = width;
  // The modal scrolls on screen. Print a normal-flow copy to avoid clipping long orders.
  $("printArea").replaceChildren(
    $("ticketPreview").firstElementChild.cloneNode(true),
  );
  $("downloadTicket").href =
    "/api/admin/orders/" + selectedId + "/comanda.pdf?width=" + width;
}

for (const button of dialog.querySelectorAll("[data-width]")) {
  button.onclick = () => {
    setPaper(Number(button.dataset.width));
    try {
      save("ticketWidth", width);
    } catch {
      /* Storage may be disabled. */
    }
  };
}

function preview(order, shop) {
  selectedId = order.id;
  $("ticketTitle").textContent = "Comanda da cozinha " + code(order.id);
  const html = ticketLines(order, shop)
    .map(
      ({ kind, text }) => '<div class="t-' + kind + '">' + esc(text) + "</div>",
    )
    .join("");
  $("ticketPreview").innerHTML = '<div class="ticket">' + html + "</div>";
  setPaper(width);
  if (!dialog.open) {
    dialog.showModal();
    $("ticketPreview").scrollTop = 0;
  }
}

export function closeTicket() {
  if (dialog.open) dialog.close();
  selectedId = null;
  $("ticketPreview").replaceChildren();
  $("printArea").replaceChildren();
  $("downloadTicket").removeAttribute("href");
}
$("closeTicket").onclick = closeTicket;
dialog.onclose = () => {
  if (!dialog.open) closeTicket();
};

$("printTicket").onclick = () => window.print();

export function bindOrderTools(rows, shop) {
  for (const order of rows) {
    const tools = document.querySelector('[data-tools="' + order.id + '"]');
    const url = location.origin + "/#pedido=" + order.token;
    tools.querySelector("[data-copy]").onclick = () =>
      copyTracking(url, order.id);
    const whatsapp = tools.querySelector("[data-whatsapp]");
    const phone = order.details.customer.phone;
    whatsapp.disabled = !/^\d{10,11}$/.test(phone);
    whatsapp.onclick = () => {
      const message =
        "Olá! Acompanhe seu pedido " +
        code(order.id) +
        " da " +
        shop +
        " por aqui: " +
        url;
      window.open(
        "https://wa.me/55" + phone + "?text=" + encodeURIComponent(message),
        "_blank",
        "noopener,noreferrer",
      );
    };
    tools.querySelector("[data-ticket]").onclick = () => preview(order, shop);
  }
  if (dialog.open) {
    const current = rows.find((order) => order.id === selectedId);
    if (current) {
      const scroll = $("ticketPreview").scrollTop;
      preview(current, shop);
      $("ticketPreview").scrollTop = scroll;
    } else {
      closeTicket();
      toast("Pedido fora desta lista. Confira o histórico antes de imprimir.");
    }
  }
}
