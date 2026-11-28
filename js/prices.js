// Jita prices from public ESI (no auth). Cached in localStorage.
//  - per type: Jita 4-4 best sell (min) and best buy (max) from region orders
//  - global:   /markets/prices/ average + adjusted (fallback + reprocess tax base)
(function (MSC) {
  "use strict";

  const ESI = "https://esi.evetech.net/latest";
  const REGION = 10000002; // The Forge
  const STATION = 60003760; // Jita IV - Moon 4 - Caldari Navy Assembly Plant
  const TTL_ORDERS = 20 * 60 * 1000;
  const TTL_GLOBAL = 60 * 60 * 1000;
  const CONCURRENCY = 6;
  const KEY = "msc.prices.v1";

  let cache = load();
  const inflight = new Map();

  function load() {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || { types: {}, global: null };
    } catch {
      return { types: {}, global: null };
    }
  }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(cache));
    } catch {
      /* quota or private mode: ignore, cache stays in memory */
    }
  }

  async function getJson(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`ESI ${res.status} for ${url}`);
    return { body: await res.json(), pages: parseInt(res.headers.get("X-Pages") || "1", 10) };
  }

  async function fetchGlobal() {
    if (cache.global && Date.now() - cache.global.t < TTL_GLOBAL) return cache.global.data;
    const { body } = await getJson(`${ESI}/markets/prices/?datasource=tranquility`);
    const data = {};
    for (const p of body) data[p.type_id] = [p.average_price ?? null, p.adjusted_price ?? null];
    cache.global = { t: Date.now(), data };
    save();
    return data;
  }

  async function fetchJita(typeId) {
    const hit = cache.types[typeId];
    if (hit && Date.now() - hit.t < TTL_ORDERS) return hit;
    if (inflight.has(typeId)) return inflight.get(typeId);
    const p = (async () => {
      let sell = null, buy = null, page = 1, pages = 1;
      do {
        const r = await getJson(`${ESI}/markets/${REGION}/orders/?datasource=tranquility&order_type=all&type_id=${typeId}&page=${page}`);
        pages = r.pages;
        for (const o of r.body) {
          if (o.location_id !== STATION) continue;
          if (o.is_buy_order) buy = buy == null ? o.price : Math.max(buy, o.price);
          else sell = sell == null ? o.price : Math.min(sell, o.price);
        }
        page++;
      } while (page <= pages);
      const entry = { t: Date.now(), sell, buy };
      cache.types[typeId] = entry;
      save();
      return entry;
    })().finally(() => inflight.delete(typeId));
    inflight.set(typeId, p);
    return p;
  }

  /**
   * Load prices for the given type IDs. Resolves when all are done; individual
   * failures are recorded as errors and fall back to the global average.
   * @param {number[]} ids
   * @param {(done:number,total:number)=>void} [onProgress]
   */
  async function load_(ids, onProgress) {
    const unique = [...new Set(ids)];
    const errors = [];
    let done = 0;
    const global = await fetchGlobal().catch((e) => (errors.push(e.message), {}));
    const queue = unique.slice();
    async function worker() {
      while (queue.length) {
        const id = queue.shift();
        try {
          await fetchJita(id);
        } catch (e) {
          errors.push(e.message);
        }
        onProgress && onProgress(++done, unique.length);
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, unique.length) }, worker));
    return { global, errors };
  }

  // A Jita sell order this far above the ESI average is treated as a troll
  // listing on a thin market (common for uncompressed ore) and ignored.
  const OUTLIER_FACTOR = 3;

  /**
   * Price for one unit. side = "sell" | "buy".
   * Returns { value, approx } — approx=true when Jita had no usable order and
   * the global ESI average was used instead.
   */
  function price(typeId, side) {
    const j = cache.types[typeId];
    const g = cache.global && cache.global.data[typeId];
    const avg = g ? g[0] : null;
    let v = j ? j[side] : null;
    if (v != null && side === "sell" && avg && v > avg * OUTLIER_FACTOR) v = null;
    if (v != null) return { value: v, approx: false };
    if (avg != null) return { value: avg, approx: true };
    return { value: null, approx: true };
  }

  /**
   * Raw value of one unit of ore: compressed ore is 1:1 in units and is what
   * actually trades in Jita, so prefer its price when it has real orders.
   */
  function orePrice(type, side) {
    const own = price(type.id, side);
    if (!type.compressed) return own;
    const comp = price(type.compressed, side);
    if (comp.value != null && (!comp.approx || own.value == null)) return { ...comp, compressed: true };
    return own;
  }

  function adjusted(typeId) {
    const g = cache.global && cache.global.data[typeId];
    return g ? g[1] : null;
  }

  function lastUpdate() {
    const ts = Object.values(cache.types).map((x) => x.t);
    return ts.length ? Math.min(...ts) : null;
  }

  function clear() {
    cache = { types: {}, global: null };
    save();
  }

  MSC.prices = { load: load_, price, orePrice, adjusted, lastUpdate, clear };
})((window.MSC = window.MSC || {}));
