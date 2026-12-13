import { fetchIddaaJson } from "./iddaaProxyClient.js";

const COMPETITIONS_PATH = "/sportsbook/competitions?st=1&type=1&version=0";
const CACHE_TTL = 60 * 60 * 1000;

let cache = new Map();
let cacheTime = 0;
let refreshPromise = null;

export async function getCompetitionMap() {
  if (cache.size > 0 && Date.now() - cacheTime < CACHE_TTL) {
    return cache;
  }

  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    try {
      const json = await fetchIddaaJson(COMPETITIONS_PATH, { timeoutMs: 20000 });
      if (json?.isSuccess !== true || !Array.isArray(json?.data)) {
        throw new Error("Beklenmeyen competitions yanıtı.");
      }

      const next = new Map();
      for (const item of json.data) {
        const id = Number(item?.i);
        const name = typeof item?.n === "string" ? item.n.trim() : "";
        if (String(item?.si) === "1" && Number.isSafeInteger(id) && id > 0 && name) {
          next.set(id, name);
        }
      }

      if (next.size > 0) {
        cache = next;
        cacheTime = Date.now();
        console.log(`[LIG] ${cache.size} futbol ligi önbelleğe alındı.`);
      } else {
        throw new Error("Yanıtta kullanılabilir futbol ligi bulunamadı.");
      }
    } catch (error) {
      console.error("[LIG] Harita yenilenemedi:", error.message);
    } finally {
      refreshPromise = null;
    }

    return cache;
  })();

  return refreshPromise;
}
