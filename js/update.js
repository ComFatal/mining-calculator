// Update check: compares this copy's version with the latest GitHub release.
// One public, unauthenticated request, cached for a few hours.
(function (MSC) {
  "use strict";

  const VERSION = "1.0.0";
  const REPO = "ComFatal/mining-calculator";
  const KEY = "msc.update.v1";
  const TTL_MS = 6 * 3600 * 1000;

  /** Compare "v1.2.3" style versions. Returns -1, 0 or 1. */
  function compareVersions(a, b) {
    const parts = (v) => String(v || "").replace(/^v/i, "").split(/[.\-+]/).map((x) => parseInt(x, 10) || 0);
    const pa = parts(a), pb = parts(b);
    for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d > 0 ? 1 : -1;
    }
    return 0;
  }

  async function latestRelease(force) {
    let cache = null;
    try { cache = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* ignore */ }
    if (!force && cache && Date.now() - cache.at < TTL_MS) return cache.release;
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    const j = await res.json();
    const release = { tag: j.tag_name, name: j.name || j.tag_name, url: j.html_url };
    try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), release })); } catch (e) { /* ignore */ }
    return release;
  }

  /** Resolves to { current, latest, url, newer } or null when the check fails (offline, rate-limited). */
  async function check(force) {
    try {
      const r = await latestRelease(force);
      if (!r || !r.tag) return null;
      return { current: VERSION, latest: r.tag, url: r.url, newer: compareVersions(r.tag, VERSION) > 0 };
    } catch (e) {
      return null;
    }
  }

  MSC.update = { VERSION, REPO, compareVersions, check };
})((window.MSC = window.MSC || {}));
