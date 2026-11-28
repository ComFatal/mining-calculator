// Shared helpers: locale-agnostic number parsing and formatting.
(function (MSC) {
  "use strict";

  /**
   * Parse a number written in any client locale:
   *   "325.660" (EU thousands) -> 325660, "4.850.000,00" -> 4850000,
   *   "1,234.5" -> 1234.5, "12 345" / "12 345" -> 12345, "1,5" -> 1.5
   */
  function parseNumber(input) {
    if (input == null) return NaN;
    let s = String(input).replace(/[^\d.,\-]/g, "");
    if (!s) return NaN;
    const lastDot = s.lastIndexOf(".");
    const lastComma = s.lastIndexOf(",");
    let decimalSep = null;
    if (lastDot >= 0 && lastComma >= 0) {
      decimalSep = lastDot > lastComma ? "." : ",";
    } else if (lastDot >= 0 || lastComma >= 0) {
      const sep = lastDot >= 0 ? "." : ",";
      const count = s.split(sep).length - 1;
      const after = s.length - s.lastIndexOf(sep) - 1;
      // A single separator followed by exactly 3 digits is a thousands separator.
      decimalSep = count === 1 && after !== 3 ? sep : null;
    }
    if (decimalSep) {
      const thousands = decimalSep === "." ? "," : ".";
      s = s.split(thousands).join("").replace(decimalSep, ".");
    } else {
      s = s.replace(/[.,]/g, "");
    }
    return parseFloat(s);
  }

  /**
   * Integer-only fields (units, m3): take the leading number (so the "3" of
   * "m3" is ignored) and treat every separator inside it as thousands.
   */
  function parseInteger(input) {
    const m = String(input ?? "").match(/\d[\d.,\s  ']*/);
    if (!m) return NaN;
    return parseInt(m[0].replace(/\D/g, ""), 10);
  }

  /** Distance to km. Accepts "17 km", "850 m", "1,2 AU". */
  function parseDistanceKm(input) {
    if (!input) return null;
    const n = parseNumber(input);
    if (isNaN(n)) return null;
    const unit = String(input).toLowerCase();
    if (/\bau\b/.test(unit)) return n * 149597870.7;
    if (/km/.test(unit)) return n;
    if (/\bm\b/.test(unit)) return n / 1000;
    return n;
  }

  const fmtInt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

  function formatInt(n) {
    return n == null || isNaN(n) ? "–" : fmtInt.format(n);
  }

  /** Compact ISK: 1.23b, 45.6m, 789k. */
  function formatIsk(n) {
    if (n == null || isNaN(n)) return "–";
    const a = Math.abs(n);
    if (a >= 1e9) return (n / 1e9).toFixed(2) + "b";
    if (a >= 1e6) return (n / 1e6).toFixed(2) + "m";
    if (a >= 1e3) return (n / 1e3).toFixed(1) + "k";
    return n.toFixed(2);
  }

  function formatPct(n, digits = 1) {
    return n == null || isNaN(n) ? "–" : (n * 100).toFixed(digits) + "%";
  }

  MSC.util = { parseNumber, parseInteger, parseDistanceKm, formatInt, formatIsk, formatPct };
})((window.MSC = window.MSC || {}));
