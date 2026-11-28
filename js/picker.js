// Mineral priority picker: pick 1–3 output materials, rank what to mine.
//
// For each ore type on grid we take "units of mineral per m3 mined" (mining is
// limited by m3/s, so this is the right efficiency measure). Each selected
// mineral is normalised by the best ore on grid for that mineral (0..1), and
// the score is the average across selected minerals. An ore that is good for
// all picks scores highest; an ore that only gives one of three tops at 0.33.
(function (MSC) {
  "use strict";
  const MAX = 3;

  function toggle(selected, id, max = MAX) {
    if (selected.includes(id)) return selected.filter((x) => x !== id);
    if (selected.length >= max) return selected.slice();
    return [...selected, id];
  }

  /**
   * @returns {{
   *   ranking: {name, score, tier, density: Object<id, perM3>}[],
   *   byName: Map<string, {score, tier, density}>,
   *   best: Object<id, perM3>
   * }}
   */
  function score(rows, selected, settings) {
    const byName = new Map();
    const best = {};
    if (!selected.length) return { ranking: [], byName, best, absent: [] };

    for (const r of rows) {
      if (!r.type || byName.has(r.name)) continue;
      const rep = MSC.reprocess.reprocessRow({ units: r.type.portion, type: r.type }, settings);
      const density = {};
      for (const id of selected) {
        const o = rep.outputs.find((x) => x.id === id);
        density[id] = o ? o.perM3 : 0;
        best[id] = Math.max(best[id] || 0, density[id]);
      }
      byName.set(r.name, { name: r.name, density, score: 0, tier: "none" });
    }

    // Minerals nobody on grid yields are ignored so they don't drag scores down.
    const present = selected.filter((id) => best[id] > 0);
    const absent = selected.filter((id) => !(best[id] > 0));
    for (const e of byName.values()) {
      let sum = 0;
      for (const id of present) sum += e.density[id] / best[id];
      e.score = present.length ? sum / present.length : 0;
    }
    const ranking = [...byName.values()].sort((a, b) => b.score - a.score);
    const top = ranking.length ? ranking[0].score : 0;
    for (const e of ranking) {
      if (e.score <= 0) e.tier = "none";
      else if (e.score >= top * 0.999) e.tier = "best";
      else if (e.score >= top * 0.6) e.tier = "good";
      else e.tier = "low";
    }
    return { ranking, byName, best, absent };
  }

  MSC.picker = { MAX, toggle, score };
})((window.MSC = window.MSC || {}));
