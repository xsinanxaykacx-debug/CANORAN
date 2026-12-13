import ExcelJS from "exceljs";

const file = "exports/CANLIORANARSIVI_STREAM_2026-12-13T01-57-23-922Z.xlsx";

console.log("ExcelJS sürümü:", ExcelJS.version ?? "bilinmiyor");

const reader = new ExcelJS.stream.xlsx.WorkbookReader(file, {
  worksheets: "emit",
  sharedStrings: "cache",
  styles: "cache"
});

reader.on("worksheet", (ws) => {
  console.log("SAYFA:", ws.name);
  ws.on("row", (row) => {
    if (row.number <= 3) {
      console.log("SATIR:", row.number);
      row.eachCell({ includeEmpty: false }, (cell) => {
        console.log(cell.address, "=", cell.value);
      });
    }
  });
});

reader.on("error", (err) => console.error("OKUMA HATASI:", err));
reader.on("end", () => console.log("OKUMA TAMAMLANDI"));

reader.read();
