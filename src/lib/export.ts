"use client";

import ExcelJS from "exceljs";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { formatDateDDMMYYYY, getISTDateString } from "./date";

export interface ExportColumn {
  header: string;
  key: string;
  width?: number;
  isCurrency?: boolean;
}

export async function exportToExcel(
  filename: string,
  sheetName: string,
  columns: ExportColumn[],
  rows: Record<string, unknown>[]
) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Siddhi Vinayak Creation";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(sheetName.slice(0, 31));
  sheet.columns = columns.map((col) => ({
    header: col.header,
    key: col.key,
    width: col.width ?? 18,
  }));

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF141517" },
  };

  for (const row of rows) {
    const cleanRow: Record<string, unknown> = {};
    for (const col of columns) {
      cleanRow[col.key] = row[col.key] ?? "";
    }
    sheet.addRow(cleanRow);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  triggerDownload(blob, `${filename}-${getISTDateString()}.xlsx`);
}

export function exportToCsv(
  filename: string,
  columns: ExportColumn[],
  rows: Record<string, unknown>[]
) {
  const escape = (v: unknown) => {
    const s = String(v ?? "");
    if (s.includes(",") || s.includes('"') || s.includes("\n")) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const lines = [
    columns.map((c) => escape(c.header)).join(","),
    ...rows.map((r) => columns.map((c) => escape(r[c.key])).join(",")),
  ];

  const blob = new Blob(["\uFEFF" + lines.join("\n")], {
    type: "text/csv;charset=utf-8;",
  });
  triggerDownload(blob, `${filename}-${getISTDateString()}.csv`);
}

export function exportToPdf(
  filename: string,
  title: string,
  subtitle: string,
  columns: ExportColumn[],
  rows: Record<string, unknown>[],
  companyName = "Siddhi Vinayak Creation",
  orientation: "portrait" | "landscape" = "landscape"
) {
  const doc = new jsPDF({ orientation, unit: "mm", format: "a4" });
  doc.setFontSize(14);
  doc.setTextColor(20, 21, 23);
  doc.text(companyName, 14, 14);

  doc.setFontSize(11);
  doc.text(title, 14, 21);

  doc.setFontSize(9);
  doc.setTextColor(100, 105, 110);
  doc.text(`${subtitle} | Generated on ${formatDateDDMMYYYY(new Date())}`, 14, 27);

  autoTable(doc, {
    startY: 32,
    head: [columns.map((c) => c.header)],
    body: rows.map((r) => columns.map((c) => String(r[c.key] ?? ""))),
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: [20, 21, 23], textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: [248, 249, 250] },
  });

  doc.save(`${filename}-${getISTDateString()}.pdf`);
}

export interface ChallanPrintData {
  companyName: string;
  companyAddress: string;
  companyMobile: string;
  companyGstin?: string | null;
  challanNumber: string;
  challanType: string;
  challanDate: string;
  status: string;
  partyName: string;
  partyAddress?: string | null;
  partyMobile?: string | null;
  transportDetails?: string | null;
  vehicleNumber?: string | null;
  totalQuantity: number;
  totalAmount: number;
  remarks?: string | null;
  items: {
    itemDescription: string;
    designNumber?: string | null;
    color?: string | null;
    size?: string | null;
    quantity: number;
    unit: string;
    rate: number;
    amount: number;
  }[];
  paperSize?: "A4" | "A5";
  copyLabel?: "ORIGINAL" | "DUPLICATE";
  footerNote?: string;
}

export function downloadChallanPdf(data: ChallanPrintData) {
  const format = data.paperSize === "A5" ? "a5" : "a4";
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format });
  const pageWidth = doc.internal.pageSize.getWidth();

  const renderCopy = (copyName: string) => {
    doc.setFontSize(14);
    doc.setTextColor(20, 21, 23);
    doc.text(data.companyName, 12, 14);

    doc.setFontSize(8.5);
    doc.setTextColor(80, 85, 90);
    doc.text(data.companyAddress, 12, 19);
    doc.text(
      `Mobile: ${data.companyMobile}${data.companyGstin ? ` | GSTIN: ${data.companyGstin}` : ""}`,
      12,
      24
    );

    doc.setFontSize(10);
    doc.setTextColor(20, 21, 23);
    doc.text(copyName, pageWidth - 12, 14, { align: "right" });
    doc.setFontSize(11);
    doc.text(data.challanType.replace(/_/g, " "), pageWidth - 12, 20, { align: "right" });

    doc.setDrawColor(210, 214, 220);
    doc.line(12, 27, pageWidth - 12, 27);

    doc.setFontSize(9);
    doc.text(`Challan No: ${data.challanNumber}`, 12, 33);
    doc.text(`Date: ${formatDateDDMMYYYY(data.challanDate)}`, pageWidth - 12, 33, { align: "right" });

    doc.text(`Party: ${data.partyName}`, 12, 39);
    if (data.partyMobile) {
      doc.text(`Mobile: ${data.partyMobile}`, pageWidth - 12, 39, { align: "right" });
    }
    if (data.partyAddress) {
      doc.setFontSize(8.5);
      doc.text(`Address: ${data.partyAddress}`, 12, 44);
    }
    if (data.transportDetails || data.vehicleNumber) {
      doc.text(
        `Transport: ${data.transportDetails ?? "-"} | Vehicle: ${data.vehicleNumber ?? "-"}`,
        12,
        49
      );
    }

    autoTable(doc, {
      startY: 54,
      margin: { left: 12, right: 12 },
      head: [["#", "Description", "Design", "Color", "Size", "Qty", "Unit", "Rate", "Amount"]],
      body: data.items.map((item, idx) => [
        String(idx + 1),
        item.itemDescription,
        item.designNumber || "-",
        item.color || "-",
        item.size || "-",
        String(item.quantity),
        item.unit,
        item.rate > 0 ? item.rate.toFixed(2) : "-",
        item.amount > 0 ? item.amount.toFixed(2) : "-",
      ]),
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [20, 21, 23], textColor: [255, 255, 255] },
    });

    const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120;
    doc.setFontSize(9.5);
    doc.text(`Total Quantity: ${data.totalQuantity}`, 12, finalY + 8);
    if (data.totalAmount > 0) {
      doc.text(`Total Amount: INR ${data.totalAmount.toFixed(2)}`, pageWidth - 12, finalY + 8, {
        align: "right",
      });
    }
    if (data.remarks) {
      doc.setFontSize(8.5);
      doc.text(`Remarks: ${data.remarks}`, 12, finalY + 14);
    }

    const sigY = Math.max(finalY + 30, doc.internal.pageSize.getHeight() - 25);
    doc.setFontSize(8.5);
    doc.line(12, sigY, 62, sigY);
    doc.text("Receiver Signature", 12, sigY + 5);

    doc.line(pageWidth - 62, sigY, pageWidth - 12, sigY);
    doc.text("Authorized Signatory", pageWidth - 12, sigY + 5, { align: "right" });

    if (data.footerNote) {
      doc.setFontSize(7.5);
      doc.setTextColor(120, 125, 130);
      doc.text(data.footerNote, 12, sigY + 12);
    }
  };

  renderCopy(data.copyLabel || "ORIGINAL FOR RECIPIENT");
  if (!data.copyLabel) {
    doc.addPage();
    renderCopy("DUPLICATE FOR OFFICE");
  }

  doc.save(`${data.challanNumber}.pdf`);
}

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
