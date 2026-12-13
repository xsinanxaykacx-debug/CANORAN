import ExcelJS from "exceljs";

const file = "exports/CANLIORANARSIVI_STREAM_2026-12-13T01-57-23-922Z.xlsx";
const wb = new ExcelJS.stream.xlsx.WorkbookReader(file, {
  worksheets: "emit",
  sharedStrings: "cache",
  styles: "cache"
});

let checked = false;

for await (const ws of wb) {
  if (ws.name !== "Yatay Arşiv") continue;

  console.log("\n=== YATAY ARŞİV: İLK 4 SATIR ===");

  let firstDataFound = false;

  for await (const row of ws) {
    const values = [];

    row.eachCell({ includeEmpty: false }, (cell) => {
      if (cell.value !== null && cell.value !== undefined && cell.value !== "") {
        values.push(`${cell.address} = ${String(cell.value).slice(0, 100)}`);
      }
    });

    if (row.number <= 4) {
      console.log(`\n--- SATIR ${row.number} ---`);
      console.log(values.slice(0, 45).join("\n"));
    }

    const a = row.getCell(1).value;
    if (!firstDataFound && row.number > 1 && a !== null && a !== undefined && String(a) !== "Maç ID") {
      firstDataFound = true;

      console.log("\n=== İLK MAÇ: METADATA VE SKOR ===");
      for (let col = 1; col <= 9; col++) {
        const c = row.getCell(col);
        console.log(`${c.address} = ${c.value ?? "(boş)"}`);
      }

      console.log("\n=== İLK MAÇ: İLK DOLU ZAMAN GRUPLARI ===");
      console.log(values.slice(0, 100).join("\n"));
    }

    if (row.number >= 4 && firstDataFound) break;
  }

  checked = true;
}

if (!checked) console.log("Yatay Arşiv sayfası bulunamadı.");
