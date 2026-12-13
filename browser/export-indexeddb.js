// Chrome DevTools Console'da çalıştır. Yalnızca readonly işlem yapar.
(async () => {
  const DB_NAME = "LIVE_FOOTBALL_ARCHIVE_V2";
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("IndexedDB başka bir işlem tarafından kilitli."));
  });
  try {
    const names = ["matches","oddsSnapshots","events","eventVersions","polls"];
    const output = { database: DB_NAME, exportedAt: new Date().toISOString(), stores: {} };
    for (const name of names) {
      if (!db.objectStoreNames.contains(name)) {
        output.stores[name] = [];
        continue;
      }
      output.stores[name] = await new Promise((resolve, reject) => {
        const tx = db.transaction(name, "readonly");
        const request = tx.objectStore(name).getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error);
        tx.onerror = () => reject(tx.error);
      });
    }
    const blob = new Blob([JSON.stringify(output)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "CANLIORANARSIVI_INDEXEDDB_" + new Date().toISOString().replace(/[:.]/g,"-") + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    console.table(Object.entries(output.stores).map(([store,rows])=>({store,count:rows.length})));
    console.log("Dışa aktarma tamamlandı. Kaynak IndexedDB değiştirilmedi.");
  } finally {
    db.close();
  }
})().catch(error => console.error("[EXPORT]", error));
