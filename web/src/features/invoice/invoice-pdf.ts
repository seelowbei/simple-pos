import { jsPDF } from "jspdf";
import { formatCents } from "../../lib/money.ts";
import {
  demoMark,
  discountRows,
  formatDate,
  gstNote,
  gstRow,
  invoiceTitle,
  paidBy,
  refundRows,
  type Amount,
  type Invoice,
} from "./invoice-text.ts";
import { drawText, wrapText, type TextStyle } from "./pdf-text.ts";

const page = { width: 595, height: 842, left: 56, right: 539, top: 56, bottom: 780 };
const demoBannerSpace = 36;
const column = { shop: 300, name: 250, qty: 365, price: 450, totals: 310 };
const color = { text: "#111111", muted: "#5c5c5c", line: "#d6d6d6" };

const body: TextStyle = { size: 11 };
const muted: TextStyle = { size: 10, color: color.muted };
const heading: TextStyle = { size: 20, bold: true };

export function buildInvoicePdf(invoice: Invoice): Blob {
  const doc = new jsPDF({ unit: "pt", format: "a4", compress: true });
  const demo = invoice.is_demo_shop ? `${demoMark.label} ${demoMark.text}` : null;
  const top = page.top + (demo ? demoBannerSpace : 0);
  doc.setProperties({
    title: invoice.invoice_no,
    ...(demo && { subject: demo }),
    creator: "Simple POS",
  });
  doc.setLanguage("en-GB");

  let y = top;

  function makeRoom(height: number): boolean {
    if (y + height <= page.bottom) return false;
    doc.addPage();
    y = top;
    return true;
  }

  function paragraph(text: string, style: TextStyle, width = page.right - page.left) {
    const lineHeight = style.size * 1.35;
    for (const part of text.split(/\r?\n/)) {
      for (const line of wrapText(doc, part, width, style)) {
        makeRoom(lineHeight);
        y += lineHeight;
        drawText(doc, line, page.left, y, style);
      }
    }
  }

  function rule(lineColor: string, left = page.left) {
    doc.setDrawColor(lineColor).setLineWidth(0.75).line(left, y, page.right, y);
  }

  function amount({ label, cents }: Amount, labelStyle: TextStyle, valueStyle = labelStyle) {
    makeRoom(18);
    y += 18;
    drawText(doc, label, column.totals, y, labelStyle);
    drawText(doc, formatCents(cents), page.right, y, { ...valueStyle, align: "right" });
  }

  function tableHead() {
    const right: TextStyle = { ...muted, align: "right" };
    y += 16;
    drawText(doc, "Item", page.left, y, muted);
    drawText(doc, "Qty", column.qty, y, right);
    drawText(doc, "Price", column.price, y, right);
    drawText(doc, "Amount", page.right, y, right);
    y += 8;
    rule(color.text);
  }

  drawText(doc, invoiceTitle(invoice), page.right, y + 27, { ...heading, align: "right" });
  drawText(doc, invoice.invoice_no, page.right, y + 43, { ...muted, align: "right" });
  paragraph(invoice.shop_name, heading, column.shop);
  y += 3;
  if (invoice.shop_address) paragraph(invoice.shop_address, muted, column.shop);
  if (invoice.gst_registered) paragraph(`GST reg. no. ${invoice.gst_reg_no}`, muted, column.shop);
  y = Math.max(y, top + 43);

  y += 24;
  makeRoom(60);
  rule(color.line);
  const details = [
    ["Date", formatDate(invoice.issued_at)],
    ["Payment", paidBy[invoice.payment_method]],
  ];
  details.forEach(([label, value], index) => {
    const x = page.left + index * 200;
    drawText(doc, label, x, y + 18, muted);
    drawText(doc, value, x, y + 34, body);
  });
  y += 46;
  rule(color.line);

  y += 14;
  tableHead();
  for (const line of invoice.lines) {
    const name = wrapText(doc, line.name, column.name, body);
    const height = name.length * 15 + 12;
    if (makeRoom(height)) tableHead();

    const right: TextStyle = { ...body, align: "right" };
    name.forEach((text, i) => drawText(doc, text, page.left, y + 17 + i * 15, body));
    drawText(doc, String(line.qty), column.qty, y + 17, right);
    drawText(doc, formatCents(line.unit_price_cents), column.price, y + 17, right);
    drawText(doc, formatCents(line.amount_cents), page.right, y + 17, right);
    y += height;
    rule(color.line);
  }

  const gst = gstRow(invoice);
  const discounts = discountRows(invoice);
  makeRoom(discounts.length * 18 + 70);
  y += 6;
  discounts.forEach((discount) => amount(discount, { ...body, color: color.muted }, body));
  if (discounts.length > 0) {
    y += 10;
    rule(color.text, column.totals);
  }
  y += 8;
  amount({ label: "Total", cents: invoice.totals.total_cents }, { size: 16, bold: true });
  if (gst) amount(gst, muted);

  const refunds = refundRows(invoice);
  if (refunds.length > 0) {
    makeRoom(80);
    y += 16;
    rule(color.text, column.totals);
    y += 20;
    drawText(doc, "Refunds", column.totals, y, { ...body, bold: true });
    for (const { refund, gst: refundGst } of refunds) {
      makeRoom(36);
      amount(refund, body);
      if (refundGst) amount(refundGst, muted);
    }
  }

  if (invoice.gst_registered) {
    makeRoom(50);
    y += 30;
    rule(color.line);
    y += 4;
    paragraph(gstNote, muted);
  }

  const pages = doc.getNumberOfPages();
  for (let number = 1; number <= pages; number++) {
    doc.setPage(number);
    if (demo) {
      doc.setFillColor("#fdeccb").roundedRect(page.left, 40, page.right - page.left, 30, 6, 6, "F");
      drawText(doc, demo, page.left + 12, 59, { size: 11, bold: true, color: "#734500" });
    }
    if (pages > 1) {
      drawText(doc, `${invoice.invoice_no}, page ${number} of ${pages}`, page.right, 812, {
        ...muted,
        align: "right",
      });
    }
  }
  return doc.output("blob");
}
