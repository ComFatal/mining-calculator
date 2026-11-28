// Mining scanner paste -> rows. Same format for ore, moon and ice:
//   name <TAB> units <TAB> volume m3 <TAB> ISK estimate <TAB> distance
(function (MSC) {
  "use strict";
  const { parseInteger, parseDistanceKm } = MSC.util;

  function splitColumns(line) {
    if (line.includes("\t")) return line.split("\t").map((c) => c.trim());
    // Fallback when tabs were converted to spaces by some editor.
    return line.split(/\s{2,}/).map((c) => c.trim());
  }

  /**
   * @param {string} text   raw paste
   * @param {object} data   window.EVE_DATA
   * @returns {{rows: object[], unknown: string[], skipped: string[]}}
   */
  function parseScan(text, data) {
    const rows = [];
    const skipped = [];
    const unknown = new Set();
    const lines = String(text || "").split(/\r?\n/);

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      const cols = splitColumns(line);
      const name = cols[0];
      const units = parseInteger(cols[1]);
      if (!name || isNaN(units) || units <= 0) {
        skipped.push(line);
        continue;
      }
      const type = data.types[name] || null;
      if (!type) unknown.add(name);
      let volume = parseInteger(cols[2]);
      if (isNaN(volume) && type) volume = units * type.vol;
      rows.push({
        name,
        units,
        volume: isNaN(volume) ? null : volume,
        distanceKm: parseDistanceKm(cols[4]),
        type,
      });
    }

    // Grouped scanner view adds a summary line per ore with no distance.
    // Drop it when real rocks of the same name (with a distance) exist.
    const named = new Set(rows.filter((r) => r.distanceKm != null).map((r) => r.name));
    const filtered = rows.filter((r) => {
      if (r.distanceKm == null && named.has(r.name)) {
        skipped.push(r.name + " (group summary)");
        return false;
      }
      return true;
    });

    filtered.forEach((r, i) => (r.index = i));
    return { rows: filtered, unknown: [...unknown], skipped };
  }

  /**
   * Detect what kind of mining this scan is, by m3 share per kind.
   * Returns { primary: "ore"|"moon"|"ice"|"mixed"|null, kinds: {kind: m3} }
   */
  function detectKind(rows) {
    const kinds = {};
    for (const r of rows) {
      if (!r.type) continue;
      kinds[r.type.kind] = (kinds[r.type.kind] || 0) + (r.volume || 0);
    }
    const keys = Object.keys(kinds);
    let primary = null;
    if (keys.length === 1) primary = keys[0];
    else if (keys.length > 1) primary = "mixed";
    return { primary, kinds };
  }

  /** Group rows by ore type name for the "unique detected" panel. */
  function uniqueTypes(rows) {
    const map = new Map();
    for (const r of rows) {
      let u = map.get(r.name);
      if (!u) {
        u = { name: r.name, type: r.type, count: 0, units: 0, volume: 0, rows: [] };
        map.set(r.name, u);
      }
      u.count++;
      u.units += r.units;
      u.volume += r.volume || 0;
      u.rows.push(r);
    }
    return [...map.values()];
  }

  MSC.parser = { parseScan, detectKind, uniqueTypes };
})((window.MSC = window.MSC || {}));
