// Reprocessing yield + output computation.
// Yield = base × (1+0.03·Reprocessing) × (1+0.02·Reprocessing Efficiency)
//              × (1+0.02·ore-specific skill) × (1+implant)
// Structure base = (50 + rig) × (1 + security modifier) × (1 + structure bonus)
(function (MSC) {
  "use strict";

  const FACILITIES = {
    npc: { label: "NPC station", structure: false, bonus: 0 },
    athanor: { label: "Athanor", structure: true, bonus: 0.02 },
    tatara: { label: "Tatara", structure: true, bonus: 0.055 },
    manual: { label: "Manual yield %", structure: false, bonus: 0 },
  };
  const RIGS = { none: { label: "No rig", value: 0 }, t1: { label: "T1 rig", value: 1 }, t2: { label: "T2 rig", value: 3 } };
  const SECURITY = { high: { label: "High-sec", value: 0 }, low: { label: "Low-sec", value: 0.06 }, null: { label: "Null / WH", value: 0.12 } };
  const IMPLANTS = [
    { label: "No implant", value: 0 },
    { label: "RX-801 (+1%)", value: 0.01 },
    { label: "RX-802 (+2%)", value: 0.02 },
    { label: "RX-804 (+4%)", value: 0.04 },
  ];

  const DEFAULT_SETTINGS = {
    facility: "tatara",
    rig: "t2",
    security: "null",
    manualYield: 0.85,
    reprocessing: 5,
    efficiency: 5,
    implant: 0,
    oreSkillDefault: 4,
    oreSkills: {}, // skillTypeID -> level, overrides oreSkillDefault
    tax: 0.0,
    priceSide: "sell", // Jita "sell" (lowest sell order) or "buy" (highest buy order)
  };

  function baseYield(s) {
    const f = FACILITIES[s.facility] || FACILITIES.npc;
    if (!f.structure) return 0.5;
    const rig = (RIGS[s.rig] || RIGS.none).value;
    const sec = (SECURITY[s.security] || SECURITY.high).value;
    return ((50 + rig) / 100) * (1 + sec) * (1 + f.bonus);
  }

  function skillLevel(s, skillId) {
    const v = s.oreSkills && s.oreSkills[skillId];
    return v == null ? s.oreSkillDefault || 0 : v;
  }

  function yieldFor(type, s) {
    if (s.facility === "manual") return Math.max(0, Math.min(1, s.manualYield || 0));
    return (
      baseYield(s) *
      (1 + 0.03 * (s.reprocessing || 0)) *
      (1 + 0.02 * (s.efficiency || 0)) *
      (1 + 0.02 * skillLevel(s, type.skill)) *
      (1 + (s.implant || 0))
    );
  }

  /**
   * Reprocess one scanned row.
   * @returns {{yield, portions, leftover, outputs: {id, qty, perM3}[]}}
   * perM3 = output units per m3 mined (unfloored, used for ranking).
   */
  function reprocessRow(row, s) {
    const t = row.type;
    if (!t) return { yield: 0, portions: 0, leftover: row.units, outputs: [] };
    const y = yieldFor(t, s);
    const portions = Math.floor(row.units / t.portion);
    const leftover = row.units - portions * t.portion;
    const outputs = t.mats.map(([id, qty]) => ({
      id,
      qty: Math.floor(portions * qty * y),
      perM3: (qty * y) / (t.portion * t.vol),
    }));
    return { yield: y, portions, leftover, outputs };
  }

  MSC.reprocess = { FACILITIES, RIGS, SECURITY, IMPLANTS, DEFAULT_SETTINGS, baseYield, yieldFor, reprocessRow };
})((window.MSC = window.MSC || {}));
