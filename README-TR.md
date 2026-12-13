# CANLIORANARSIVI

Bağımsız canlı futbol oranları ve maç olayları arşivi. EXOR projesinden ayrıdır.

## Mevcut yerel kurulum
- Node.js 24
- PostgreSQL 17
- Express API
- Proje için ayrı PostgreSQL kümesi: `data/postgresql`
- PostgreSQL portu: `5433` (yalnızca 127.0.0.1)
- API portu: `3000`

Mevcut Windows PostgreSQL17 servisine ve veritabanlarına dokunulmaz. Proje veritabanı kendi klasöründe ayrı çalışır. Bağlantı parolası yerel `.env` dosyasına otomatik üretilmiştir; Git'e eklenmez.

## Başlatma
```powershell
npm install
npm run db:start
npm run db:schema
npm run db:fk
npm run dev
```

Kontrol:
- `http://127.0.0.1:3000/api/health`
- `http://127.0.0.1:3000/api/counts`

Kapatma:
`npm run db:stop`

## JSON export inceleme
En son V2.2 export'u `data/live_archive_export.json` dosyasına kopyalandı.
```powershell
npm run inspect:export
```

Bu işlem JSON'u yalnızca okur. IndexedDB'ye yazmaz.

## IndexedDB arşivini kopyalama
1. İddaa canlı futbol sayfasında DevTools Console'u aç.
2. `browser/export-indexeddb.js` içeriğini Console'a yapıştır.
3. İndirilen JSON dosyasını `data` dizinine koy.
4. Önce kaynak raporunu incele.
5. Migration onayı verildikten sonra:
```powershell
npm run migrate:indexeddb -- "data\live_archive_export.json"
```

Migration mevcut IndexedDB'yi değiştirmez veya silmez. Kaynak JSON kopyası kullanılır. Eşleşmeyen kayıtlar `migration_errors` tablosuna yazılır; BRI/İddaa ID tahmini yapılmaz. Poll kayıtları içerik hash'i ile tekilleştirilir. Rapor `data/migration-report-*.json` olarak kaydedilir.

## API
- `GET /api`
- `GET /api/health`
- `GET /api/counts`
- `GET /api/matches?limit=100`
- `GET /api/matches/:id/events`

## Önemli sınır
Bu paket PostgreSQL kayıt katmanı ve temel API'dir. V2.2'nin tarayıcıda çalışan imzalı Sportradar timeline isteklerini sunucuya taşıyan token edinme/yenileme mekanizması henüz uygulanmamıştır. Bu nedenle canlı kolektör henüz devrede değildir.

V2.2 IndexedDB veritabanına dokunulmaz. İçe aktarma, dışa aktarılmış JSON kopyası üzerinden yapılır.
