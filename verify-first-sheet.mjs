import ExcelJS from "exceljs";

const file = "exports/CANLIORANARSIVI_STREAM_2026-12-13T01-57-23-922Z.xlsx";
const reader = new ExcelJS.stream.xlsx.WorkbookReader(file, {
  worksheets: "emit",
  sharedStrings: "cache",
  styles: "cache"
});

let firstSheet = true;

reader.on("worksheet", (ws) => {
  if (!firstSheet) return;
  firstSheet = false;

  console.log("İLK SAYFA:", ws.name);

  ws.on("row", (row) => {
    if (row.number > 4) return;

    console.log(`\n--- SATIR ${row.number} ---`);

    row.eachCell({ includeEmpty: false }, (cell) => {
      console.log(`${cell.address} = ${String(cell.value).slice(0, 160)}`);
    });
  });
});

reader.on("error", (err) => console.error("HATA:", err.message));
reader.on("end", () => console.log("\nOKUMA TAMAMLANDI"));

reader.read();
