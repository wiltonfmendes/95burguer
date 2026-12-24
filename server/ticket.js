import { ticketLines } from "../public/ticket.js";

const mm = 72 / 25.4;
const bold = new Set(["shop", "number", "name", "item", "note", "alert"]);
const centered = new Set(["shop", "number", "center", "alert"]);
const sizes = { shop: 12, number: 16, item: 12, center: 9, note: 11 };

// Standard PDF fonts use WinAnsi. Keep Brazilian accents and replace unsupported glyphs.
function printable(text) {
  return text
    .normalize("NFC")
    .replace(/[–—]/gu, "-")
    .replace(/[“”]/gu, '"')
    .replace(/[‘’]/gu, "'")
    .replace(/[^\x20-\x7e\xa0-\xff]/gu, "?");
}

export async function ticketPdf(order, shop, width) {
  const { default: PDFDocument } = await import("pdfkit");
  const paper = width * mm;
  const area = (width === 58 ? 48 : 72) * mm;
  const left = (paper - area) / 2;
  const padding = 4 * mm;
  const doc = new PDFDocument({ autoFirstPage: false, margin: 0 });
  const buffers = [];
  const done = new Promise((resolve, reject) => {
    doc.on("data", (data) => buffers.push(data));
    doc.on("end", () => resolve(Buffer.concat(buffers)));
    doc.on("error", reject);
  });
  // Measure before drawing so the roll ends just after the last line.
  let page = [],
    height = padding * 2;
  function flush() {
    doc.addPage({ size: [paper, height], margin: 0 });
    let y = padding;
    for (const row of page) {
      if (row.kind === "rule") {
        doc
          .moveTo(left, y + 4)
          .lineTo(left + area, y + 4)
          .lineWidth(0.7)
          .stroke();
      } else {
        doc
          .font(row.font)
          .fontSize(row.size)
          .text(row.text, left, y + 1, row.options);
      }
      y += row.height;
    }
    height = padding * 2;
    page = [];
  }
  for (const { kind, text } of ticketLines(order, shop)) {
    const row = {
      kind,
      text: printable(text),
      font: bold.has(kind) ? "Helvetica-Bold" : "Helvetica",
      size: sizes[kind] || 10,
      options: {
        width: area,
        lineGap: 1,
        align: centered.has(kind) ? "center" : "left",
      },
    };
    row.height =
      kind === "rule"
        ? 9
        : Math.ceil(
            doc
              .font(row.font)
              .fontSize(row.size)
              .heightOfString(row.text, row.options),
          ) + 3;
    // PDF readers traditionally limit a page to 14,400 points.
    if (height + row.height > 14000) flush();
    page.push(row);
    height += row.height;
  }
  flush();
  doc.end();
  return done;
}
