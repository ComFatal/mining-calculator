// Page wiring: state, rendering, events.
(function (MSC) {
  "use strict";
  const D = window.EVE_DATA;
  const { formatInt, formatIsk, formatPct } = MSC.util;
  const R = MSC.reprocess;
  const STORE = "msc.state.v1";
  const $ = (id) => document.getElementById(id);

  // ---------- state ----------
  const state = loadState();
  let view = null; // last computed view model
  let priceKey = "";
  let priceStatus = { kind: "idle", text: "" };

  function loadState() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(STORE)) || {};
    } catch {
      /* ignore */
    }
    return {
      text: saved.text || "",
      selected: Array.isArray(saved.selected) ? saved.selected.slice(0, MSC.picker.MAX) : [],
      sort: saved.sort || "auto",
      settingsOpen: false,
      settings: Object.assign({}, R.DEFAULT_SETTINGS, saved.settings || {}, {
        oreSkills: Object.assign({}, (saved.settings && saved.settings.oreSkills) || {}),
      }),
    };
  }
  function saveState() {
    try {
      localStorage.setItem(STORE, JSON.stringify({ text: state.text, selected: state.selected, sort: state.sort, settings: state.settings }));
    } catch {
      /* ignore */
    }
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }
  const matName = (id) => (D.materials[id] ? D.materials[id].name : "Type " + id);

  // ---------- compute ----------
  function compute() {
    const s = state.settings;
    const side = s.priceSide;
    const parsed = MSC.parser.parseScan(state.text, D);
    const kind = MSC.parser.detectKind(parsed.rows);
    const unique = MSC.parser.uniqueTypes(parsed.rows);
    const pick = MSC.picker.score(parsed.rows, state.selected, s);

    const gridOut = new Map(); // material id -> qty
    const rows = parsed.rows.map((r) => {
      const rep = R.reprocessRow(r, s);
      let raw = null, rawApprox = false, repVal = null, repApprox = false;
      if (r.type) {
        const p = MSC.prices.orePrice(r.type, side);
        raw = p.value == null ? null : p.value * r.units;
        rawApprox = p.approx;
        r.rawCompressed = !!p.compressed;
        repVal = 0;
        let fee = 0;
        for (const o of rep.outputs) {
          const mp = MSC.prices.price(o.id, side);
          if (mp.value == null) { repVal = null; break; }
          repVal += mp.value * o.qty;
          repApprox = repApprox || mp.approx;
          fee += (MSC.prices.adjusted(o.id) || 0) * o.qty * (s.tax || 0);
          gridOut.set(o.id, (gridOut.get(o.id) || 0) + o.qty);
        }
        if (repVal != null) repVal -= fee;
      }
      const best = Math.max(raw ?? -Infinity, repVal ?? -Infinity);
      const bestVal = isFinite(best) ? best : null;
      const p = pick.byName.get(r.name);
      return {
        ...r,
        rep,
        raw, rawApprox, repVal, repApprox,
        best: bestVal,
        bestIsRaw: raw != null && (repVal == null || raw >= repVal),
        iskM3: bestVal != null && r.volume ? bestVal / r.volume : null,
        score: p ? p.score : null,
        tier: p ? p.tier : null,
      };
    });

    sortRows(rows);
    return { parsed, kind, unique, pick, rows, gridOut };
  }

  function sortRows(rows) {
    const mode = state.sort === "auto" ? (state.selected.length ? "score" : "iskm3") : state.sort;
    const num = (v, d = -Infinity) => (v == null ? d : v);
    const by = {
      score: (a, b) => num(b.score) - num(a.score) || num(b.iskM3) - num(a.iskM3) || num(a.distanceKm, Infinity) - num(b.distanceKm, Infinity),
      iskm3: (a, b) => num(b.iskM3) - num(a.iskM3) || num(b.best) - num(a.best),
      value: (a, b) => num(b.best) - num(a.best),
      distance: (a, b) => num(a.distanceKm, Infinity) - num(b.distanceKm, Infinity),
      size: (a, b) => num(b.volume) - num(a.volume),
    }[mode];
    rows.sort(by);
  }

  // ---------- render ----------
  function render() {
    view = compute();
    renderParseInfo();
    renderUnique();
    renderFilterBar();
    renderPicker();
    renderTable();
    renderGridOutput();
    if (state.settingsOpen) renderSettings();
    ensurePrices();
    resolveUnknown();
  }

  let resolving = 0;
  function resolveUnknown() {
    const names = view.parsed.unknown;
    if (!names.length || resolving) return;
    resolving = names.length;
    MSC.resolver.resolve(names).then(({ resolved }) => {
      resolving = 0;
      if (resolved.length) render();
      else renderParseInfo();
    });
    renderParseInfo();
  }

  function renderParseInfo() {
    const { parsed } = view;
    const bits = [];
    if (parsed.rows.length) bits.push(`${parsed.rows.length} rocks`);
    if (parsed.unknown.length) {
      bits.push(
        resolving
          ? `<span class="warn">looking up ${parsed.unknown.length} unknown type(s)…</span>`
          : `<span class="warn" title="${esc(parsed.unknown.join("\n"))}">${parsed.unknown.length} unknown type(s)</span>`
      );
    }
    const runtime = view.unique.filter((u) => u.type && u.type.runtime).length;
    if (runtime) bits.push(`<span class="warn" title="Fetched live — re-run tools/build_data.py to bake them in">${runtime} type(s) fetched live</span>`);
    if (parsed.skipped.length) bits.push(`<span class="warn" title="${esc(parsed.skipped.join("\n"))}">${parsed.skipped.length} line(s) skipped</span>`);
    $("parseInfo").innerHTML = bits.join(" · ");
  }

  function renderUnique() {
    const { unique, kind, pick } = view;
    const badge = $("kindBadge");
    if (kind.primary) {
      badge.hidden = false;
      badge.className = "kind-badge k-" + kind.primary;
      badge.textContent = kind.primary === "mixed" ? "Mixed: " + Object.keys(kind.kinds).join(" + ") : kind.primary + " mining";
    } else badge.hidden = true;

    if (!unique.length) {
      $("uniqueList").innerHTML = '<p class="empty">Nothing scanned yet.</p>';
      return;
    }
    const rankOf = new Map(pick.ranking.map((e, i) => [e.name, i + 1]));
    const valueOf = new Map();
    for (const r of view.rows) valueOf.set(r.name, (valueOf.get(r.name) || 0) + (r.best || 0));
    const list = unique.slice().sort((a, b) => {
      if (pick.ranking.length) return (rankOf.get(a.name) || 99) - (rankOf.get(b.name) || 99);
      return (valueOf.get(b.name) || 0) - (valueOf.get(a.name) || 0);
    });
    $("uniqueList").innerHTML = list
      .map((u) => {
        const p = pick.byName.get(u.name);
        const cls = !u.type ? "unknown" : p ? "tier-" + p.tier : "";
        const rank = p && p.score > 0 ? `<span class="rank">#${rankOf.get(u.name)}</span>` : "";
        const tag = u.type ? `<span class="kind-tag k-${u.type.kind}">${u.type.kind}</span>` : '<span class="kind-tag k-mixed">unknown</span>';
        return `<div class="u-item ${cls}">
          <div class="u-top"><span class="u-name">${esc(u.name)}</span>${rank}${tag}</div>
          <div class="u-sub"><span>${u.count} rock${u.count > 1 ? "s" : ""} · ${formatInt(u.volume)} m³</span><span>${u.type ? formatIsk(valueOf.get(u.name)) + " ISK" : "not in data"}</span></div>
        </div>`;
      })
      .join("");
  }

  function mainYield() {
    // Yield for the ore type with the most m3 on grid (skills differ per ore family).
    const top = view && view.unique.filter((u) => u.type).sort((a, b) => b.volume - a.volume)[0];
    if (top) return R.yieldFor(top.type, state.settings);
    return R.yieldFor({ skill: null }, state.settings);
  }

  function renderFilterBar() {
    document.querySelectorAll(".seg button").forEach((b) => b.classList.toggle("on", b.dataset.side === state.settings.priceSide));
    $("yieldValue").textContent = formatPct(mainYield());
    $("yieldBtn").setAttribute("aria-expanded", String(state.settingsOpen));
    $("settings").hidden = !state.settingsOpen;
    $("sortSelect").value = state.sort;
    const ps = $("priceStatus");
    ps.className = "price-status " + priceStatus.kind;
    ps.textContent = priceStatus.text;
  }

  function scanMaterials() {
    // Materials that the scanned ores reprocess into, grouped by SDE group, in ID order.
    const ids = new Set(state.selected);
    for (const u of view.unique) if (u.type) for (const [id] of u.type.mats) ids.add(id);
    const groups = new Map();
    for (const id of [...ids].sort((a, b) => a - b)) {
      const g = D.materials[id] ? D.materials[id].group : "Other";
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(id);
    }
    return groups;
  }

  function renderPicker() {
    const groups = scanMaterials();
    $("pickCount").textContent = `${state.selected.length} / ${MSC.picker.MAX}`;
    $("pickClear").hidden = !state.selected.length;
    if (!groups.size) {
      $("pickerList").innerHTML = '<p class="empty">Paste a scan to see what it reprocesses into.</p>';
      return;
    }
    const full = state.selected.length >= MSC.picker.MAX;
    let html = "";
    for (const [g, ids] of groups) {
      html += `<div class="pk-group">${esc(g)}</div>`;
      for (const id of ids) {
        const slot = state.selected.indexOf(id) + 1;
        const absent = view.pick.absent.includes(id);
        const cls = (slot ? "sel-" + slot : full ? "disabled" : "") + (absent ? " absent" : "");
        const pr = MSC.prices.price(id, state.settings.priceSide);
        const title = absent ? "Not on this grid — ignored in the score" : full && !slot ? "Max 3 — unselect one first" : "Prioritise " + matName(id);
        html += `<button type="button" class="pk ${cls}" data-mat="${id}" title="${esc(title)}">
          <span class="slot">${slot || ""}</span><span>${esc(matName(id))}${absent ? '<small class="pk-note">not on grid</small>' : ""}</span><span class="pk-price">${pr.value != null ? formatIsk(pr.value) : ""}</span></button>`;
      }
    }
    $("pickerList").innerHTML = html;
  }

  function iskM3Fmt(v) {
    if (v == null) return "–";
    return v >= 100 ? formatInt(v) : v.toFixed(1);
  }

  function valueCell(v, approx, isBest, cls) {
    if (v == null) return `<td class="num">–</td>`;
    const a = approx ? '<span class="approx" title="No Jita order — using ESI average price">~</span>' : "";
    return `<td class="num ${isBest ? cls : ""}"><span class="${cls === "best-raw" ? "v-raw" : "v-rep"}">${a}${formatIsk(v)}</span></td>`;
  }

  function renderTable() {
    const sel = state.selected;
    const thead = `<tr><th>#</th><th>Ore</th><th>Dist</th><th>Units</th><th>m³</th><th title="Sell the ore as-is (priced as compressed ore when it trades, 1:1 units)">Raw</th><th title="Reprocess, then sell the output (after tax)">Reprocessed</th><th title="Best of raw / reprocessed per m³">ISK/m³</th>${sel
      .map((id, i) => `<th class="p${i + 1}">${esc(matName(id))}</th>`)
      .join("")}${sel.length ? "<th>Score</th>" : ""}</tr>`;
    $("resultTable").tHead.innerHTML = thead;

    if (!view.rows.length) {
      $("resultTable").tBodies[0].innerHTML = `<tr><td colspan="${8 + sel.length + (sel.length ? 1 : 0)}" class="empty">Paste a mining scan on the left.</td></tr>`;
      $("resultTable").tFoot.innerHTML = "";
      return;
    }

    const tot = { units: 0, m3: 0, raw: 0, rep: 0, best: 0, mats: {} };
    const body = view.rows
      .map((r, i) => {
        tot.units += r.units;
        tot.m3 += r.volume || 0;
        tot.raw += r.raw || 0;
        tot.rep += r.repVal || 0;
        tot.best += r.best || 0;
        const cls = [!r.type ? "unknown" : "", r.tier ? "tier-" + r.tier : ""].join(" ");
        const matCells = sel
          .map((id) => {
            const o = r.rep.outputs.find((x) => x.id === id);
            const q = o ? o.qty : 0;
            tot.mats[id] = (tot.mats[id] || 0) + q;
            return `<td class="num">${q ? formatInt(q) : "–"}</td>`;
          })
          .join("");
        const score = sel.length
          ? `<td class="num">${r.score != null ? Math.round(r.score * 100) + "%" : "–"}<span class="scorebar"><i style="width:${Math.round((r.score || 0) * 100)}%"></i></span></td>`
          : "";
        // Kind tag per row only matters when the grid mixes ore/moon/ice.
        const tag = !r.type
          ? ' <span class="kind-tag k-mixed">unknown</span>'
          : view.kind.primary === "mixed"
            ? ` <span class="kind-tag k-${r.type.kind}">${r.type.kind}</span>`
            : "";
        const leftover = r.rep.leftover ? ` title="${formatInt(r.rep.leftover)} units below a full reprocess batch"` : "";
        return `<tr class="${cls}">
          <td class="num">${i + 1}</td>
          <td class="name">${esc(r.name)}${tag}</td>
          <td class="num">${r.distanceKm != null ? formatInt(r.distanceKm) + " km" : "–"}</td>
          <td class="num"${leftover}>${formatInt(r.units)}</td>
          <td class="num">${formatInt(r.volume)}</td>
          ${valueCell(r.raw, r.rawApprox, r.bestIsRaw, "best-raw")}
          ${valueCell(r.repVal, r.repApprox, !r.bestIsRaw, "best-rep")}
          <td class="num">${iskM3Fmt(r.iskM3)}</td>
          ${matCells}${score}
        </tr>`;
      })
      .join("");
    $("resultTable").tBodies[0].innerHTML = body;
    $("resultTable").tFoot.innerHTML = `<tr><td></td><td>Total (${view.rows.length})</td><td></td>
      <td class="num">${formatInt(tot.units)}</td><td class="num">${formatInt(tot.m3)}</td>
      <td class="num">${formatIsk(tot.raw)}</td><td class="num">${formatIsk(tot.rep)}</td>
      <td class="num" title="Best total: ${formatIsk(tot.best)} ISK">${iskM3Fmt(tot.m3 ? tot.best / tot.m3 : null)}</td>
      ${sel.map((id) => `<td class="num">${formatInt(tot.mats[id])}</td>`).join("")}${sel.length ? "<td></td>" : ""}</tr>`;
  }

  function renderGridOutput() {
    const el = $("gridOutput");
    if (!view.gridOut.size) {
      el.innerHTML = "";
      return;
    }
    const side = state.settings.priceSide;
    const items = [...view.gridOut]
      .map(([id, qty]) => ({ id, qty, value: (MSC.prices.price(id, side).value || 0) * qty }))
      .sort((a, b) => b.value - a.value);
    el.innerHTML =
      "<h2>Reprocessed output on grid</h2>" +
      items.map((x) => `<span class="go-item"><b>${esc(matName(x.id))}</b> ${formatInt(x.qty)}<span>${formatIsk(x.value)}</span></span>`).join("");
  }

  function opt(map, current) {
    return Object.entries(map)
      .map(([k, v]) => `<option value="${k}"${k === current ? " selected" : ""}>${esc(v.label)}</option>`)
      .join("");
  }
  function lvl(current) {
    return [0, 1, 2, 3, 4, 5].map((n) => `<option value="${n}"${n === current ? " selected" : ""}>${n}</option>`).join("");
  }

  function renderSettings() {
    const s = state.settings;
    const structure = R.FACILITIES[s.facility] && R.FACILITIES[s.facility].structure;
    const manual = s.facility === "manual";
    const skillsInScan = [...new Set(view.unique.filter((u) => u.type && u.type.skill).map((u) => u.type.skill))];
    const skillRows = skillsInScan
      .map((id) => {
        const cur = s.oreSkills[id] ?? s.oreSkillDefault;
        const y = R.yieldFor({ skill: id }, s);
        return `<label>${esc(D.skills[id] || "Skill " + id)}
          <select data-skill="${id}">${lvl(cur)}</select>
          <span class="skill-yield">yield ${formatPct(y)}</span></label>`;
      })
      .join("");
    $("settings").innerHTML = `
      <label>Facility <select data-set="facility">${opt(R.FACILITIES, s.facility)}</select></label>
      ${manual
        ? `<label>Yield % <input type="number" min="0" max="100" step="0.1" data-set="manualYield" value="${(s.manualYield * 100).toFixed(1)}"></label>`
        : `<label>Rig <select data-set="rig"${structure ? "" : " disabled"}>${opt(R.RIGS, s.rig)}</select></label>
           <label>Security <select data-set="security"${structure ? "" : " disabled"}>${opt(R.SECURITY, s.security)}</select></label>`}
      <label>Reprocessing <select data-set="reprocessing"${manual ? " disabled" : ""}>${lvl(s.reprocessing)}</select></label>
      <label>Reprocessing Efficiency <select data-set="efficiency"${manual ? " disabled" : ""}>${lvl(s.efficiency)}</select></label>
      <label>Implant <select data-set="implant"${manual ? " disabled" : ""}>${R.IMPLANTS.map((i) => `<option value="${i.value}"${i.value === s.implant ? " selected" : ""}>${i.label}</option>`).join("")}</select></label>
      <label>Reprocessing tax % <input type="number" min="0" max="100" step="0.1" data-set="tax" value="${((s.tax || 0) * 100).toFixed(1)}"></label>
      <label>Default ore skill level <select data-set="oreSkillDefault"${manual ? " disabled" : ""}>${lvl(s.oreSkillDefault)}</select></label>
      ${skillRows && !manual ? `<h2 class="group-title">Processing skills for this scan</h2>${skillRows}` : ""}`;
  }

  // ---------- prices ----------
  function neededPriceIds() {
    const ids = new Set();
    for (const u of view.unique) {
      if (!u.type) continue;
      ids.add(u.type.id);
      if (u.type.compressed) ids.add(u.type.compressed);
      for (const [id] of u.type.mats) ids.add(id);
    }
    return [...ids].sort((a, b) => a - b);
  }

  function ensurePrices(force) {
    const ids = neededPriceIds();
    const key = ids.join(",");
    if (!ids.length || (!force && key === priceKey)) return;
    priceKey = key;
    if (force) MSC.prices.clear();
    priceStatus = { kind: "loading", text: "Loading Jita prices…" };
    renderFilterBar();
    MSC.prices
      .load(ids, (done, total) => {
        priceStatus = { kind: "loading", text: `Loading Jita prices ${done}/${total}…` };
        renderFilterBar();
      })
      .then(({ errors }) => {
        priceStatus = errors.length
          ? { kind: "error", text: `Prices: ${errors.length} request(s) failed — some values use averages` }
          : { kind: "", text: "Jita prices " + ageText() };
        if (errors.length) console.warn(errors);
        render();
      });
  }

  function ageText() {
    const t = MSC.prices.lastUpdate();
    if (!t) return "";
    const min = Math.round((Date.now() - t) / 60000);
    return min < 1 ? "just updated" : `${min} min old`;
  }

  // ---------- events ----------
  let debounce = null;
  $("scanInput").value = state.text;
  $("scanInput").addEventListener("input", (e) => {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      state.text = e.target.value;
      saveState();
      render();
    }, 150);
  });
  $("clearBtn").addEventListener("click", () => {
    state.text = "";
    $("scanInput").value = "";
    saveState();
    render();
    $("scanInput").focus();
  });

  document.querySelector(".seg").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-side]");
    if (!b) return;
    state.settings.priceSide = b.dataset.side;
    saveState();
    render();
  });

  $("yieldBtn").addEventListener("click", () => {
    state.settingsOpen = !state.settingsOpen;
    render();
  });

  $("settings").addEventListener("change", (e) => {
    const t = e.target;
    const s = state.settings;
    if (t.dataset.skill) {
      s.oreSkills[t.dataset.skill] = parseInt(t.value, 10);
    } else if (t.dataset.set) {
      const k = t.dataset.set;
      if (k === "manualYield" || k === "tax") s[k] = Math.max(0, Math.min(100, parseFloat(t.value) || 0)) / 100;
      else if (k === "implant") s[k] = parseFloat(t.value);
      else if (["reprocessing", "efficiency", "oreSkillDefault"].includes(k)) s[k] = parseInt(t.value, 10);
      else s[k] = t.value;
    }
    saveState();
    render();
  });

  $("sortSelect").addEventListener("change", (e) => {
    state.sort = e.target.value;
    saveState();
    render();
  });

  $("pickerList").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-mat]");
    if (!b) return;
    state.selected = MSC.picker.toggle(state.selected, parseInt(b.dataset.mat, 10));
    saveState();
    render();
  });
  $("pickClear").addEventListener("click", () => {
    state.selected = [];
    saveState();
    render();
  });

  $("refreshBtn").addEventListener("click", () => ensurePrices(true));

  $("sdeInfo").textContent = `(SDE build ${D.sdeBuild}, generated ${D.generated})`;
  render();

  // Update check: non-blocking, silent on failure.
  $("appVersion").textContent = `v${MSC.update.VERSION}`;
  MSC.update.check().then((u) => {
    if (!u || !u.newer) return;
    const banner = $("updateBanner");
    banner.innerHTML = "";
    const text = document.createElement("span");
    text.textContent = `A new version is available: ${u.latest} (you have v${u.current}).`;
    const link = document.createElement("a");
    link.href = u.url;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = "Download";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "link";
    close.textContent = "Dismiss";
    close.addEventListener("click", () => { banner.hidden = true; });
    banner.append(text, link, close);
    banner.hidden = false;
  });

  MSC.ui = { state, render }; // for debugging in the console
})((window.MSC = window.MSC || {}));
