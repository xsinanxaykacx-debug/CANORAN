import ExcelJS from "exceljs";

const file = ".\exports\stream-test.xlsx";
const wb = new ExcelJS.stream.xlsx.WorkbookWriter({
  filename: file,
  useStyles: true,
  useSharedStrings: false
});

const ws = wb.addWorksheet("Test");
ws.mergeCells(1, 1, 1, 3);

const r1 = ws.addRow(["Başlık", null, null]);
r1.font = { bold: true };
r1.commit();

ws.addRow(["A", "B", "C"]).commit();
ws.commit();

await wb.commit();
console.log("STREAM EXCEL TEST OK");
