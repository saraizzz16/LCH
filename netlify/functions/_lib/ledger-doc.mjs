import {
  AlignmentType,
  BorderStyle,
  Document,
  HeightRule,
  PageBreak,
  PageOrientation,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType
} from "docx";

const border = {
  style: BorderStyle.SINGLE,
  size: 4,
  color: "000000"
};

const borders = {
  top: border,
  bottom: border,
  left: border,
  right: border,
  insideHorizontal: border,
  insideVertical: border
};

const widths = [2122, 2334, 1170, 1537, 1392, 1955, 1720, 1479];
const dataRowsPerPage = 20;

function cell(text, options = {}) {
  return new TableCell({
    width: { size: options.width || 1200, type: WidthType.DXA },
    columnSpan: options.columnSpan,
    rowSpan: options.rowSpan,
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 70, bottom: 70, left: 80, right: 80 },
    children: [
      new Paragraph({
        alignment: options.align || AlignmentType.CENTER,
        spacing: { before: 0, after: 0, line: 240 },
        children: [
          new TextRun({
            text: String(text ?? ""),
            bold: Boolean(options.bold),
            size: options.size || 18,
            font: "SimSun"
          })
        ]
      })
    ]
  });
}

function headerRows() {
  return [
    new TableRow({
      tableHeader: true,
      height: { value: 360, rule: HeightRule.ATLEAST },
      children: [
        cell("日期", { width: widths[0], rowSpan: 2, bold: true }),
        cell("流向", {
          width: widths[1] + widths[2] + widths[3],
          columnSpan: 3,
          bold: true
        }),
        cell("库存量", { width: widths[4], rowSpan: 2, bold: true }),
        cell("课题组/部门", { width: widths[5], rowSpan: 2, bold: true }),
        cell("领用人", { width: widths[6], rowSpan: 2, bold: true }),
        cell("备注", { width: widths[7], rowSpan: 2, bold: true })
      ]
    }),
    new TableRow({
      tableHeader: true,
      height: { value: 360, rule: HeightRule.ATLEAST },
      children: [
        cell("购买/入库", { width: widths[1], bold: true }),
        cell("领用量", { width: widths[2], bold: true }),
        cell("销毁量", { width: widths[3], bold: true })
      ]
    })
  ];
}

function dateText(record) {
  return String(record.createdAt || "").slice(0, 10);
}

function makeDataRows(records) {
  let balance = 0;
  return records.map((record) => {
    const quantity = Number(record.quantity) || 0;
    balance += record.flowType === "入库" ? quantity : -quantity;
    const remarkParts = [
      record.remark,
      record.batchNo ? `批号：${record.batchNo}` : "",
      record.reviewer ? `复核：${record.reviewer}` : ""
    ].filter(Boolean);

    return {
      date: dateText(record),
      inbound: record.flowType === "入库" ? `${quantity} ${record.unit}` : "",
      outbound: record.flowType === "出库" ? `${quantity} ${record.unit}` : "",
      destroyed: record.flowType === "销毁" ? `${quantity} ${record.unit}` : "",
      balance: `${Number(balance.toFixed(3))} ${record.unit}`,
      department: record.flowType === "出库" ? record.counterparty : "",
      handler: record.handler,
      remark: remarkParts.join("；")
    };
  });
}

function dataRow(row) {
  return new TableRow({
    height: { value: 500, rule: HeightRule.ATLEAST },
    children: [
      cell(row.date, { width: widths[0] }),
      cell(row.inbound, { width: widths[1] }),
      cell(row.outbound, { width: widths[2] }),
      cell(row.destroyed, { width: widths[3] }),
      cell(row.balance, { width: widths[4] }),
      cell(row.department, { width: widths[5] }),
      cell(row.handler, { width: widths[6] }),
      cell(row.remark, { width: widths[7], align: AlignmentType.LEFT, size: 16 })
    ]
  });
}

function blankRow() {
  return dataRow({
    date: "",
    inbound: "",
    outbound: "",
    destroyed: "",
    balance: "",
    department: "",
    handler: "",
    remark: ""
  });
}

function groupRecords(records) {
  const groups = new Map();
  [...records]
    .sort((a, b) => String(a.createdAtIso).localeCompare(String(b.createdAtIso)))
    .forEach((record) => {
      const key = `${record.chemicalName}|${record.casNo}|${record.unit}`;
      if (!groups.has(key)) {
        groups.set(key, {
          chemicalName: record.chemicalName,
          casNo: record.casNo,
          unit: record.unit,
          records: []
        });
      }
      groups.get(key).records.push(record);
    });
  return Array.from(groups.values());
}

function pageContent(group, rows, ledgerNumber, continued) {
  const tableRows = [...headerRows(), ...rows.map(dataRow)];
  while (tableRows.length < dataRowsPerPage + 2) tableRows.push(blankRow());

  return [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 100 },
      children: [
        new TextRun({
          text: `危险化学品出入库台账${continued ? "（续）" : ""}`,
          bold: true,
          size: 28,
          font: "SimSun"
        }),
        new TextRun({
          text: `          编号：${ledgerNumber}`,
          bold: true,
          size: 15,
          font: "SimSun"
        })
      ]
    }),
    new Paragraph({
      spacing: { after: 100 },
      children: [
        new TextRun({
          text: `品名：${group.chemicalName}    CAS号：${group.casNo || "未填"}    单位：${group.unit}`,
          bold: true,
          size: 18,
          font: "SimSun"
        })
      ]
    }),
    new Table({
      width: { size: widths.reduce((sum, value) => sum + value, 0), type: WidthType.DXA },
      columnWidths: widths,
      borders,
      rows: tableRows
    })
  ];
}

export async function createLedgerBuffer(records) {
  const groups = groupRecords(records);
  const year = new Date().getFullYear();
  const children = [];

  groups.forEach((group, groupIndex) => {
    const rows = makeDataRows(group.records);
    const chunks = [];
    for (let index = 0; index < rows.length; index += dataRowsPerPage) {
      chunks.push(rows.slice(index, index + dataRowsPerPage));
    }
    if (!chunks.length) chunks.push([]);

    chunks.forEach((chunk, pageIndex) => {
      if (children.length) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
      }
      children.push(...pageContent(
        group,
        chunk,
        `${year}-${String(groupIndex + 1).padStart(2, "0")}`,
        pageIndex > 0
      ));
    });
  });

  const document = new Document({
    sections: [{
      properties: {
        page: {
          size: {
            orientation: PageOrientation.LANDSCAPE,
            width: 16838,
            height: 11906
          },
          margin: {
            top: 900,
            right: 900,
            bottom: 900,
            left: 900
          }
        }
      },
      children
    }]
  });

  return Packer.toBuffer(document);
}
