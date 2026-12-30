import { jsPDF } from "jspdf";
import { formatCents } from "../../lib/money.ts";
import {
  demoMark,
  discountRows,
  formatDate,
  gstRow,
  invoiceTitle,
  paymentNote,
  refundRows,
  type Amount,
  type Invoice,
} from "./invoice-text.ts";
import { drawText, wrapText, type TextStyle } from "./pdf-text.ts";

const page = { width: 595, height: 842, left: 56, right: 539, top: 56, bottom: 780 };
const demoBannerSpace = 36;
const column = { name: 300, qty: 430 };
const color = { text: "#111111", muted: "#5c5c5c", line: "#d6d6d6" };

const body: TextStyle = { size: 11 };
const muted: TextStyle = { size: 10, color: color.muted };
const heading: TextStyle = { size: 13, bold: true };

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

  function paragraph(text: string, style: TextStyle) {
    const lineHeight = style.size * 1.35;
    for (const part of text.split(/\r?\n/)) {
      for (const line of wrapText(doc, part, page.right - page.left, style)) {
        makeRoom(lineHeight);
        y += lineHeight;
        drawText(doc, line, page.left, y, style);
      }
    }
  }

  function rule(lineColor: string) {
    doc.setDrawColor(lineColor).setLineWidth(0.75).line(page.left, y, page.right, y);
  }

  function row(label: string, value: string, style: TextStyle = body, valueStyle = style) {
    const height = valueStyle.size * 1.6;
    makeRoom(height);
    y += height;
    drawText(doc, label, page.left, y, style);
    drawText(doc, value, page.right, y, { ...valueStyle, align: "right" });
  }

  const amount = ({ label, cents }: Amount, style?: TextStyle) =>
    row(label, formatCents(cents), style);

  function tableHead() {
    const style = { ...muted, bold: true };
    y += 16;
    drawText(doc, "Item", page.left, y, style);
    drawText(doc, "Qty", column.qty, y, { ...style, align: "right" });
    drawText(doc, "Amount", page.right, y, { ...style, align: "right" });
    y += 8;
    rule(color.muted);
  }

  paragraph(invoice.shop_name, { size: 22, bold: true });
  y += 4;
  if (invoice.shop_address) paragraph(invoice.shop_address, muted);
  if (invoice.gst_registered) paragraph(`GST reg. no. ${invoice.gst_reg_no}`, muted);

  y += 14;
  rule(color.text);
  y += 6;
  paragraph(invoiceTitle(invoice), heading);
  row("Invoice", invoice.invoice_no);
  row("Date", formatDate(invoice.issued_at));
  y += 12;
  rule(color.text);

  y += 8;
  tableHead();
  invoice.lines.forEach((line, index) => {
    const name = wrapText(doc, line.name, column.name, { ...body, bold: true });
    const height = name.length * 15 + (line.qty > 1 ? 14 : 0) + 10;
    if (makeRoom(height)) tableHead();
    else if (index > 0) rule(color.line);

    const lineTop = y;
    y += 17;
    drawText(doc, String(line.qty), column.qty, y, { ...body, align: "right" });
    drawText(doc, formatCents(line.amount_cents), page.right, y, { ...body, align: "right" });
    name.forEach((text, i) => drawText(doc, text, page.left, y + i * 15, { ...body, bold: true }));
    if (line.qty > 1) {
      const each = `${formatCents(line.unit_price_cents)} each`;
      drawText(doc, each, page.left, y + name.length * 15 - 1, muted);
    }
    y = lineTop + height;
  });

  const gst = gstRow(invoice);
  const discounts = discountRows(invoice);
  makeRoom(discounts.length * 18 + 100);
  rule(color.text);
  y += 6;
  discounts.forEach((discount) => amount(discount));
  row("Total", formatCents(invoice.totals.total_cents), heading, { size: 24, bold: true });
  if (gst) amount(gst, muted);
  paragraph(paymentNote(invoice), muted);

  const refunds = refundRows(invoice);
  if (refunds.length > 0) {
    y += 14;
    makeRoom(70);
    rule(color.text);
    y += 6;
    paragraph("Refunds", heading);
    for (const { refund, gst: refundGst } of refunds) {
      makeRoom(36);
      amount(refund);
      if (refundGst) amount(refundGst, muted);
    }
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
