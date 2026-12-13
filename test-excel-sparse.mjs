import ExcelJS from "exceljs";
import fs from "node:fs";

const file = "./exports/stream-sparse-test.xlsx";

const wb = new ExcelJS.stream.xlsx.WorkbookWriter({
  filename: file,
  useStyles: false,
  useSharedStrings: false
});

const ws = wb.addWorksheet("Sparse");

const row = new Array(10000);
row[0] = "Maç ID";
row[8] = "MS Skor";
row[9999] = 2.45;

ws.addRow(row).commit();
ws.commit();

await wb.commit();

const check = new ExcelJS.Workbook();
await check.xlsx.readFile(file);

const result = check.getWorksheet("Sparse");
console.log("SÜTUN SAYISI:", result.columnCount);
console.log("DOLU HÜCRE:", result.actualColumnCount);
console.log("A1:", result.getCell("A1").value);
console.log("I1:", result.getCell("I1").value);
console.log("NTP1:", result.getCell("NTP1").value);
console.log("SPARSE TEST OK");
