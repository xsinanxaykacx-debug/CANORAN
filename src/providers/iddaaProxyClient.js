const DEFAULT_PROXY_URL = "http://127.0.0.1:8000";
const ALLOWED_PREFIXES = ["/sportsbook/", "/statistics/", "/live-results"];

export async function fetchIddaaJson(path, options = {}) {
  if (typeof path !== "string" || !ALLOWED_PREFIXES.some(prefix => path.startsWith(prefix))) {
    throw new TypeError("İzin verilmeyen İddaa API yolu.");
  }
  const proxyBase = (process.env.IDDAA_PROXY_URL || DEFAULT_PROXY_URL).replace(/\/+$/, "");
  const url = new URL("/iddaa-api", proxyBase);
  url.searchParams.set("path", path);
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 20000;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal;
  const response = await fetch(url, { method: "GET", headers: { Accept: "application/json" }, signal });
  const body = await response.text();
  let data;
  try { data = JSON.parse(body); }
  catch { throw new Error(`İddaa proxy JSON döndürmedi (HTTP ${response.status}).`); }
  if (!response.ok) throw new Error(data?.error || `İddaa proxy HTTP ${response.status}`);
  return data;
}

export async function fetchIddaaPayload(options = {}) {
  const response = await fetchIddaaJson("/sportsbook/events?st=1&type=1&version=0", options);
  if (response?.isSuccess !== true || !Array.isArray(response?.data?.events)) {
    throw new Error("İddaa events yanıtı beklenen data.events yapısında değil.");
  }
  return response.data;
}

export async function fetchIddaaEvents(options = {}) {
  const data = await fetchIddaaPayload(options);
  return data.events;
}
