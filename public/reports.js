import { $, api, esc, money, icon } from "./shared.js";
import { shiftDate, addDays } from "./period.js";

const short = (d) => d.slice(5).split("-").reverse().join("/");
export function periodPicker(stats, onChange) {
  const today = shiftDate();
  const box = $("periodPicker");
  box.innerHTML = `<div class="period-line"><select id="period" aria-label="Período">
 ${stats ? "" : '<option value="all">Todas as noites</option>'}
 <option value="today">Esta noite</option>
 <option value="yesterday">Noite anterior</option>
 ${stats ? '<option value="7">Últimas 7 noites</option><option value="30">Últimas 30 noites</option>' : ""}
 <option value="date">Escolher uma noite</option>
 ${stats ? '<option value="range">Intervalo de datas</option>' : ""}
 </select><button type="button" class="iconbtn" id="reloadOrders" aria-label="Atualizar ${stats ? "resumo" : "pedidos"}">${icon("refresh-cw")}</button></div>
 <div class="period-dates" hidden>
 <label>Noite de<input type="date" id="fromDate" value="${today}" required></label>
 <label>Até<input type="date" id="toDate" value="${today}" required></label>
 </div><p class="quiet" id="periodNote"></p>`;
  const period = $("period"),
    start = $("fromDate"),
    end = $("toDate");
  function query() {
    const day = shiftDate(),
      v = period.value;
    let from = day,
      to = day;
    if (v === "yesterday") from = to = addDays(day, -1);
    if (v === "7" || v === "30") from = addDays(day, 1 - Number(v));
    if (v === "range" || v === "date") {
      from = start.value;
      to = v === "date" ? from : end.value;
    }
    if (
      !from ||
      !to ||
      from > to ||
      from < "2000-01-01" ||
      to > "2100-12-31" ||
      to > addDays(from, 91)
    ) {
      $("periodNote").textContent =
        "Selecione um período válido de até 92 noites.";
      return null;
    }
    $("periodNote").textContent =
      v === "all"
        ? "Inclui todas as datas. Cada turno termina às 6h."
        : short(from) +
          " às 6h até " +
          short(addDays(to, 1)) +
          " às 6h · Brasília";
    return v === "all" ? "" : new URLSearchParams({ from, to }).toString();
  }
  period.onchange = () => {
    box.querySelector(".period-dates").hidden = !["date", "range"].includes(
      period.value,
    );
    end.parentElement.hidden = period.value !== "range";
    onChange();
  };
  start.onchange = end.onchange = () => onChange();
  $("reloadOrders").onclick = () => onChange();
  return query;
}
const metric = (label, value, note = "") =>
  `<div class="metric"><span>${label}</span><strong>${value}</strong>${note ? `<small>${note}</small>` : ""}</div>`;
const line = (name, value) =>
  `<div class="report-line"><span>${name}</span><b>${value}</b></div>`;
const bar = (name, value, n, max) =>
  `<div class="report-bar">${line(name, value)}<progress aria-label="${esc(name)}" max="${max || 1}" value="${n}"></progress></div>`;
function download(s) {
  const reais = (value) => (value / 100).toFixed(2).replace(".", ",");
  const rows = [
    [
      "Noite",
      "Pedidos pagos",
      "Entregues",
      "Em andamento",
      "Cancelados",
      "Produtos e adicionais (R$)",
      "Entrega (R$)",
      "Vendas brutas (R$)",
      "Ticket médio (R$)",
    ],
    ...s.days
      .slice()
      .reverse()
      .map((d) => [
        d.day,
        d.count,
        d.delivered,
        d.count - d.delivered,
        d.cancelled,
        reais(d.subtotal),
        reais(d.fees),
        reais(d.total),
        d.count ? reais(Math.round(d.total / d.count)) : "",
      ]),
  ];
  const link = document.createElement("a");
  link.download = "95-burguer-" + s.from + "-" + s.to + ".csv";
  link.href = URL.createObjectURL(
    new Blob(["\ufeff", rows.map((r) => r.join(";")).join("\r\n")], {
      type: "text/csv;charset=utf-8",
    }),
  );
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
function render(s) {
  const v = s.visits;
  const rate = v.total
    ? new Intl.NumberFormat("pt-BR", {
        style: "percent",
        maximumFractionDigits: 1,
      }).format(v.converted / v.total)
    : "—";
  const max = Math.max(...s.days.map((d) => d.total));
  return `<section class="metrics">
 ${metric("Vendas brutas", money(s.total), "Inclui entrega")}
 ${metric("Pedidos pagos", s.count, s.units + " itens vendidos")}
 ${metric("Ticket médio", s.count ? money(Math.round(s.total / s.count)) : "—", "Por pedido pago")}
 </section>
 <p class="quiet">Só pagamentos reais confirmados, pela data do pedido. Cancelamentos e testes ficam fora das vendas. Valores antes de taxas e custos.</p>
 <div class="report-grid">
 <section class="k-section"><h3>Financeiro</h3>
 ${line("Produtos e adicionais", money(s.subtotal))}
 ${line("Taxas de entrega", money(s.fees))}
 ${line("Total bruto", money(s.total))}
 <h4>Por pagamento</h4>
 ${s.methods.map((m) => bar(esc(m.name) + " · " + m.count, money(m.total), m.total, s.total)).join("") || '<p class="quiet">Nenhum pagamento confirmado.</p>'}</section>
 <section class="k-section"><h3>Pedidos</h3>
 ${line("Em andamento", s.active)}${line("Entregues", s.delivered)}
 ${line("Cancelados", s.cancelled)}${line("Valor dos cancelados", money(s.cancelledValue))}
 ${line("Tentativas sem pagamento", s.unpaid)}
 <p class="quiet">Tentativas incluem pagamentos pendentes, recusados ou expirados. Confira estornos no provedor.</p></section>
 <section class="k-section"><h3>Visitas ao cardápio</h3>
 ${line("Visitas registradas", v.total)}${line("Com compra", v.converted)}
 ${line("Sem compra após 30 min", v.abandoned)}${line("Ainda em aberto", v.total - v.converted - v.abandoned)}
 ${line("Conversão", rate)}
 <p class="quiet">Uma visita por aba até 30 minutos sem atividade. Contagem aproximada, sem identificar visitantes. Pagamentos atrasados podem atualizar os totais. Dados disponíveis a partir da ativação, por até 90 dias.</p></section>
 <section class="k-section"><h3>Mais vendidos</h3>
 ${s.products.map((p) => bar(p.qty + " × " + esc(p.name), money(p.total), p.qty, s.products[0].qty)).join("") || '<p class="quiet">Sem itens vendidos neste período.</p>'}</section>
 </div>
 <button type="button" class="secondary export-sales" id="downloadSales">Baixar resumo por noite (.csv)</button>
 ${
   s.days.length > 1
     ? `<section class="k-section"><h3>Vendas por noite</h3>
 <div class="nightly">${s.days.map((d) => bar(short(d.day) + " · " + d.count + (d.count === 1 ? " pedido" : " pedidos"), money(d.total), d.total, max)).join("")}</div></section>`
     : ""
 }`;
}
export function dashboard(problem) {
  $("content").innerHTML =
    '<div class="report-heading"><h2>Resumo da loja</h2><div id="periodPicker"></div></div><div id="overview" aria-live="polite"></div>';
  const root = $("overview");
  let generation = 0;
  async function reload() {
    const id = ++generation;
    const query = read();
    if (query === null) {
      root.replaceChildren();
      return;
    }
    root.innerHTML = '<p class="quiet">Calculando…</p>';
    try {
      const result = await api("/admin/stats?" + query);
      if (root.isConnected && id === generation) {
        root.innerHTML = render(result);
        $("downloadSales").onclick = () => download(result);
      }
    } catch (e) {
      if (!root.isConnected || id !== generation) return;
      if (e.status === 401) problem(e);
      else root.innerHTML = '<p class="error">' + esc(e.message) + "</p>";
    }
  }
  const read = periodPicker(true, reload);
  reload();
}
