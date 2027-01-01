import type { BillingInvoiceSummary } from "@kasitek-labs/contracts";
import { formatMoney } from "./money.js";

type PdfTextOp = {
  type: "text";
  x: number;
  y: number;
  text: string;
  size: number;
  font?: "F1" | "F2";
  color?: string;
};

type PdfLineOp = {
  type: "line";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke?: string;
  lineWidth?: number;
};

type PdfOp = PdfTextOp | PdfLineOp;

function escapePdfText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function hexToRgb(hex = "#111827"): string {
  const value = hex.replace("#", "");
  const normalized =
    value.length === 3
      ? value
          .split("")
          .map((char) => char + char)
          .join("")
      : value;
  const red = parseInt(normalized.slice(0, 2), 16) / 255;
  const green = parseInt(normalized.slice(2, 4), 16) / 255;
  const blue = parseInt(normalized.slice(4, 6), 16) / 255;
  return `${red.toFixed(3)} ${green.toFixed(3)} ${blue.toFixed(3)}`;
}

function buildOp(op: PdfOp): string {
  if (op.type === "text") {
    return [
      "BT",
      `${hexToRgb(op.color)} rg`,
      `/${op.font ?? "F1"} ${op.size} Tf`,
      `1 0 0 1 ${op.x} ${op.y} Tm`,
      `(${escapePdfText(op.text)}) Tj`,
      "ET",
    ].join("\n");
  }
  return [
    `${op.lineWidth ?? 1} w`,
    `${hexToRgb(op.stroke)} RG`,
    `${op.x1} ${op.y1} m`,
    `${op.x2} ${op.y2} l`,
    "S",
  ].join("\n");
}

export function wrapText(
  text: string,
  maxWidth: number,
  fontSize: number,
): string[] {
  const estimatedChars = Math.max(10, Math.floor(maxWidth / (fontSize * 0.52)));
  if (text.length <= estimatedChars) return [text];
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= estimatedChars) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    current = word;
  }
  if (current) lines.push(current);
  return lines;
}

export function buildPdfFromOps(pages: PdfOp[][]): Buffer {
  const objects: string[] = [];
  const pageObjectNumbers = pages.map((_, index) => 3 + index * 2);
  const fontRegular = 3 + pages.length * 2;
  const fontBold = fontRegular + 1;
  objects[0] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[1] = `<< /Type /Pages /Kids [${pageObjectNumbers.map((n) => `${n} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  pages.forEach((ops, index) => {
    const pageObject = 3 + index * 2;
    const contentObject = pageObject + 1;
    const streamBody = ops.map(buildOp).join("\n");
    objects[pageObject - 1] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ` +
      `/Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >> >> ` +
      `/Contents ${contentObject} 0 R >>`;
    objects[contentObject - 1] =
      `<< /Length ${Buffer.byteLength(streamBody, "utf8")} >>\nstream\n${streamBody}\nendstream`;
  });
  objects[fontRegular - 1] =
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  objects[fontBold - 1] =
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>";
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let index = 1; index < offsets.length; index++) {
    pdf += `${offsets[index]!.toString().padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, "utf8");
}

function dateOnly(value: string | null): string {
  if (!value) return "";
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime())
    ? parsed.toISOString().slice(0, 10)
    : "";
}

function money(amount: string, currency: string): string {
  try {
    return formatMoney(BigInt(amount), currency);
  } catch {
    return `${currency} ${amount}`;
  }
}

export function renderInvoicePdf(invoice: BillingInvoiceSummary): Buffer {
  const pages: PdfOp[][] = [];
  let ops: PdfOp[] = [];
  let y = 794;
  const margin = 48;
  const width = 595 - margin * 2;
  const pushPage = () => {
    pages.push(ops);
    ops = [];
    y = 794;
  };
  const ensure = (needed: number) => {
    if (y - needed < 54) pushPage();
  };
  const text = (
    value: string,
    options: { size?: number; bold?: boolean; color?: string; indent?: number } = {},
  ) => {
    const size = options.size ?? 10;
    const lines = wrapText(value, width - (options.indent ?? 0), size);
    for (const line of lines) {
      ensure(size + 6);
      ops.push({
        type: "text",
        x: margin + (options.indent ?? 0),
        y,
        text: line,
        size,
        font: options.bold ? "F2" : "F1",
        color: options.color ?? "#111111",
      });
      y -= size + 5;
    }
  };
  const rule = () => {
    ensure(14);
    ops.push({
      type: "line",
      x1: margin,
      y1: y + 4,
      x2: 595 - margin,
      y2: y + 4,
      stroke: "#d9d9d9",
    });
    y -= 12;
  };

  const issuer = invoice.issuer;
  const payer = invoice.payer;
  text("KasiTek", { size: 12, bold: true, color: "#5f5f5f" });
  text("TAX INVOICE", { size: 22, bold: true });
  y -= 4;
  text(`Invoice ${invoice.invoiceNumber}`, { size: 12, bold: true });
  text(`Status: ${invoice.status.replaceAll("_", " ")}`);
  text(`Issued: ${dateOnly(invoice.issuedAt)}`);
  if (invoice.paidAt) text(`Paid: ${dateOnly(invoice.paidAt)}`);
  if (invoice.periodStart || invoice.periodEnd) {
    text(
      `Service period: ${dateOnly(invoice.periodStart) || "n/a"} to ${dateOnly(invoice.periodEnd) || "n/a"}`,
    );
  }
  y -= 4;
  rule();
  text("Issuer", { size: 11, bold: true });
  text(issuer?.name || "KasiTek");
  for (const line of issuer?.addressLines ?? []) text(line, { indent: 0 });
  if (issuer?.email) text(issuer.email);
  if (issuer?.website) text(issuer.website);
  if (issuer?.taxId) text(`Tax ID: ${issuer.taxId}`);
  y -= 4;
  rule();
  text("Bill to", { size: 11, bold: true });
  text(payer?.name || "Billing contact");
  if (payer?.email) text(payer.email);
  if (payer?.address) text(payer.address);
  const addressEntries = Object.entries(invoice.billingAddress ?? {}).filter(
    ([, value]) =>
      typeof value === "string" || typeof value === "number",
  );
  for (const [key, value] of addressEntries) {
    text(`${key}: ${String(value)}`);
  }
  if (invoice.taxIdentifiers?.customer)
    text(`Customer tax ID: ${invoice.taxIdentifiers.customer}`);
  y -= 4;
  rule();
  text("Items", { size: 11, bold: true });
  for (const line of invoice.lines) {
    text(line.description, { bold: true });
    text(
      `Qty ${line.quantity} x ${money(line.unitAmountMinor, invoice.currency)} = ${money(line.amountMinor, invoice.currency)}`,
      { indent: 12, color: "#3a3a36" },
    );
  }
  y -= 4;
  rule();
  const summaryRow = (label: string, value: string, bold = false) => {
    ensure(16);
    ops.push({
      type: "text",
      x: 360,
      y,
      text: label,
      size: 10,
      font: bold ? "F2" : "F1",
    });
    ops.push({
      type: "text",
      x: 470,
      y,
      text: value,
      size: 10,
      font: bold ? "F2" : "F1",
    });
    y -= 15;
  };
  summaryRow("Subtotal", money(invoice.subtotalMinor, invoice.currency));
  summaryRow(
    `Tax (${(invoice.taxRateBps / 100).toFixed(2)}%)`,
    money(invoice.taxMinor, invoice.currency),
  );
  summaryRow("Total", money(invoice.totalMinor, invoice.currency), true);
  y -= 4;
  rule();
  if (invoice.paymentReference) {
    text(`Payment reference: ${invoice.paymentReference}`);
  }
  if (invoice.provider) text(`Payment provider: ${invoice.provider}`);
  text(
    invoice.taxInclusive
      ? "Tax amounts are included in the item price where applicable."
      : "Tax amounts are added to the item subtotal where applicable.",
    { color: "#5f5f5f", size: 9 },
  );
  text("This document is an immutable snapshot of the invoice at issuance.", {
    color: "#5f5f5f",
    size: 9,
  });
  pushPage();
  return buildPdfFromOps(pages);
}
