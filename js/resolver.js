// Runtime fallback for ore names not in data/eve-data.js (e.g. CCP added a
// new ore and the build script hasn't been re-run yet).
//   name -> type ID      : ESI POST /universe/ids/
//   type, group, mats    : EVE Ref reference data (public, CORS-enabled)
// Resolved types are cached in localStorage and merged into EVE_DATA.
(function (MSC) {
  "use strict";
  const D = window.EVE_DATA;
  const ESI = "https://esi.evetech.net/latest";
  const REF = "https://ref-data.everef.net";
  const KEY = "msc.extraTypes.v1";
  const attempted = new Set();

  function en(n) {
    return n && typeof n === "object" ? n.en || "" : String(n || "");
  }

  function classify(groupName) {
    const g = groupName.toLowerCase();
    for (const r of D.kindRules.rules) if (g.includes(r.match.toLowerCase())) return r.kind;
    return D.kindRules.default;
  }

  function loadCache() {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || { types: {}, materials: {}, skills: {} };
    } catch {
      return { types: {}, materials: {}, skills: {} };
    }
  }
  function merge(c) {
    for (const [k, v] of Object.entries(c.types)) if (!D.types[k]) D.types[k] = v;
    for (const [k, v] of Object.entries(c.materials)) if (!D.materials[k]) D.materials[k] = v;
    for (const [k, v] of Object.entries(c.skills)) if (!D.skills[k]) D.skills[k] = v;
  }
  const cache = loadCache();
  merge(cache);

  async function json(url, init) {
    const r = await fetch(url, init);
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return r.json();
  }

  async function refType(id) {
    return json(`${REF}/types/${id}`);
  }

  async function resolveOne(id, name) {
    const t = await refType(id);
    const mats = Object.values(t.type_materials || {}).map((m) => [m.material_type_id, m.quantity]);
    if (!mats.length) throw new Error(`${name}: no reprocessing materials`);
    const group = await json(`${REF}/groups/${t.group_id}`);
    const groupName = en(group.name);
    const skillAttr = t.dogma_attributes && t.dogma_attributes[String(D.attrReprocessingSkill)];
    const skill = skillAttr ? Math.round(skillAttr.value) : null;

    for (const [mid] of mats) {
      if (D.materials[mid]) continue;
      const mt = await refType(mid);
      const mg = await json(`${REF}/groups/${mt.group_id}`);
      cache.materials[mid] = { name: en(mt.name), group: en(mg.name), vol: mt.volume || 0 };
    }
    if (skill && !D.skills[skill]) cache.skills[skill] = en((await refType(skill)).name);

    cache.types[name] = {
      id,
      group: groupName,
      kind: classify(groupName),
      vol: t.volume || 0,
      portion: t.portion_size || 1,
      skill,
      compressed: null,
      mats,
      runtime: true, // fetched at runtime, not from the SDE build
    };
  }

  /**
   * Try to resolve unknown names. Each name is attempted once per page load.
   * @returns {Promise<{resolved: string[], failed: string[]}>}
   */
  async function resolve(names) {
    const todo = names.filter((n) => !attempted.has(n) && !D.types[n]);
    todo.forEach((n) => attempted.add(n));
    const resolved = [], failed = [];
    if (!todo.length) return { resolved, failed };

    let ids = [];
    try {
      // language=en: otherwise ESI matches names in the browser's
      // Accept-Language (a French browser would never match English names).
      const r = await json(`${ESI}/universe/ids/?datasource=tranquility&language=en`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(todo),
      });
      ids = r.inventory_types || [];
    } catch (e) {
      console.warn("Name lookup failed", e);
      return { resolved, failed: todo };
    }
    const byName = new Map(ids.map((x) => [x.name.toLowerCase(), x.id]));
    for (const name of todo) {
      const id = byName.get(name.toLowerCase());
      if (!id) {
        failed.push(name);
        continue;
      }
      try {
        await resolveOne(id, name);
        resolved.push(name);
      } catch (e) {
        console.warn(e);
        failed.push(name);
      }
    }
    merge(cache);
    try {
      localStorage.setItem(KEY, JSON.stringify(cache));
    } catch {
      /* ignore */
    }
    return { resolved, failed };
  }

  function isPending(name) {
    return attempted.has(name) && !D.types[name];
  }

  MSC.resolver = { resolve, isPending };
})((window.MSC = window.MSC || {}));
