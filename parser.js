/* Restocking List PDF -> rows -> order lines. Shared by the app and the Node test. */
(function (root) {
  // Helvetica/Arial advance widths (1/1000 em), ASCII 32..126
  const HW = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,
    278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,
    944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,
    278,556,500,722,500,500,500,334,260,334,584];
  const textW = (s, size) => { let w = 0; for (const ch of s) { const c = ch.charCodeAt(0); w += (c >= 32 && c <= 126 ? HW[c - 32] : 556); } return w * size / 1000; };

  const VENDOR_X = 231.8;
  const BANDS = [["loc",0,55],["item",55,95],["desc",95,VENDOR_X],["vendor",VENDOR_X,300],["price",300,331],["cost",331,365],
    ["oh",365,402],["ytd",402,422],["last",422,462],["first",462,510],["ly",510,540],["oo",540,565],["margin",565,9999]];
  const band = x => { for (const [n, a, b] of BANDS) if (x >= a && x < b) return n; return null; };

  // split a text piece that runs from the description column into the vendor column
  function splitDescVendor(s, x0, xEnd, size) {
    let best = null;
    for (let k = 1; k < s.length; k++) {
      const v = s.slice(k);
      if (v.startsWith(" ") || s[k - 1] === undefined) continue;
      const start = xEnd - textW(v, size);
      const err = Math.abs(start - 232.2);
      if (!best || err < best.err) best = { k, err };
    }
    return { desc: s.slice(0, best.k).trim(), vendor: s.slice(best.k).trim(), err: best.err };
  }

  async function parseReport(pdfjsLib, data, onProgress) {
    const doc = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
    const rows = []; let vendorNo = null, printed = null, worstSplit = 0;
    const unknownLocs = {}, unreadable = [];      // report lines the app would otherwise drop or misread without saying so
    for (let pn = 1; pn <= doc.numPages; pn++) {
      const page = await doc.getPage(pn);
      const tc = await page.getTextContent({ disableCombineTextItems: true });
      const items = tc.items.filter(i => i.str && i.str.trim()).map(i => ({
        s: i.str, x: i.transform[4], y: i.transform[5], w: i.width, size: Math.hypot(i.transform[2], i.transform[3]) || i.height }));
      const all = items.map(i => i.s).join(" ");
      const mv = all.match(/Restocking List for (\S+)/); if (mv && !vendorNo) vendorNo = mv[1];
      const md = all.match(/Print Date:\s*(\S+)/), mt = all.match(/Print Time:\s*(\S+\s*[ap]m)/);
      if (md && !printed) printed = md[1] + (mt ? " " + mt[1] : "");
      items.sort((a, b) => b.y - a.y || a.x - b.x);
      const lines = [];
      for (const it of items) {
        const L = lines[lines.length - 1];
        if (L && Math.abs(L.y - it.y) <= 2) L.items.push(it); else lines.push({ y: it.y, items: [it] });
      }
      for (const L of lines) {
        const f = {};
        const put = (k, v) => { f[k] = f[k] ? f[k] + " " + v : v; };
        for (const it of L.items.sort((a, b) => a.x - b.x)) {
          const xEnd = it.x + it.w;
          if (it.x < VENDOR_X && xEnd > VENDOR_X + 8 && it.x >= 95) {   // text reaches well into the vendor column: description + vendor in one piece
            const sp = splitDescVendor(it.s.trim(), it.x, xEnd, it.size);
            worstSplit = Math.max(worstSplit, sp.err);
            put("desc", sp.desc); put("vendor", sp.vendor);
          } else if (it.x >= 95 && it.x < 300) {
            put(band(it.x), it.s.trim());
          } else {
            put(band(it.x + it.w / 2), it.s.trim());
          }
        }
        if (!/^\d{6}$/.test(f.item || "")) continue;
        if (!/^(1|3|4|5|6|7|MAIN)$/.test(f.loc || "")) {
          // looks like an inventory line, but for a location code this app doesn't know (a new store, say)
          if (/^[A-Za-z0-9]{1,6}$/.test(f.loc || "") && /^-?[\d,]+(\.\d+)?$/.test(f.price || "")) unknownLocs[f.loc] = (unknownLocs[f.loc] || 0) + 1;
          continue;
        }
        const n = k => (f[k] || "").replace(/,/g, "");          // 1,234 reads as 1234, not 1
        const row = { page: pn, loc: f.loc, item: f.item, desc: (f.desc || "").replace(/\s+/g, " ").trim(), vendor: (f.vendor || "").trim(),
          price: parseFloat(n("price")), cost: parseFloat(n("cost")), oh: parseInt(n("oh"), 10), ytd: parseInt(n("ytd"), 10),
          last: f.last || null, first: f.first || null, ly: parseInt(n("ly"), 10), oo: parseInt(n("oo"), 10), margin: f.margin };
        const clean = ["price", "cost"].every(k => /^-?\d+(\.\d+)?$/.test(n(k))) && ["oh", "ytd", "ly", "oo"].every(k => /^-?\d+$/.test(n(k)));
        if (!clean && !unreadable.includes(row.item)) unreadable.push(row.item);
        rows.push(row);
      }
      if (onProgress) onProgress(pn, doc.numPages);
    }
    return { vendorNo, printed, rows, worstSplit, unknownLocs, unreadable };
  }

  // ---- rows -> order lines (mirrors build_lines.py) ----
  const LIVE = [["1", "C"], ["3", "NH"], ["4", "LH"], ["6", "D"], ["7", "SV"]];
  const DEAD = ["5", "MAIN"];
  const toDate = s => { if (!s) return null; const [m, d, y] = s.split("/").map(Number); return `${y > 50 ? 1900 + y : 2000 + y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`; };

  function buildLines(rows) {
    const items = new Map();
    for (const r of rows) { if (!items.has(r.item)) items.set(r.item, []); items.get(r.item).push(r); }
    const vendorItems = new Map();
    for (const [item, rs] of items) { const v = rs[0].vendor; if (!vendorItems.has(v)) vendorItems.set(v, []); vendorItems.get(v).push([item, rs[0].desc]); }
    const lines = [];
    for (const [item, rs] of items) {
      const byLoc = new Map();
      for (const r of rs) { if (!byLoc.has(r.loc)) byLoc.set(r.loc, []); byLoc.get(r.loc).push(r); }
      const counts = [...byLoc.values()].map(v => v.length);
      const n = Math.max(...counts);
      const liveCounts = Object.fromEntries(LIVE.map(([loc, code]) => [code, (byLoc.get(loc) || []).length]));
      const uneven = new Set(counts).size > 1;
      const deadActivity = DEAD.flatMap(l => byLoc.get(l) || []).some(r => r.oh || r.ytd || r.ly || r.oo);
      for (let j = 0; j < n; j++) {
        const stores = {};
        for (const [loc, code] of LIVE) { const lr = byLoc.get(loc) || []; stores[code] = lr[j] || null; }
        const deadRows = DEAD.map(l => (byLoc.get(l) || [])[j]).filter(Boolean);
        const live = Object.values(stores).filter(Boolean);
        const retail = Math.max(...live.concat(deadRows).map(r => r.price));
        const cost = live.length ? Math.max(...live.map(r => r.cost)) : Math.max(...deadRows.map(r => r.cost));
        const firsts = live.concat(deadRows).map(r => toDate(r.first)).filter(Boolean).sort();
        const lasts = live.map(r => toDate(r.last)).filter(Boolean).sort();
        const active = live.some(r => r.oh !== 0 || r.ytd > 0 || r.ly > 0 || r.oo > 0);
        const notes = [];
        if (n > 1) {
          notes.push(`Line ${j + 1} of ${n}; size/color not on report`);
          const diffs = Object.entries(stores).filter(([, r]) => r && Math.abs(r.price - retail) > 0.005).map(([c, r]) => `${c} $${r.price.toFixed(2)}`);
          if (diffs.length) notes.push("Avg price differs at " + diffs.join(", "));
        }
        if (uneven) {
          const tally = {}; Object.values(liveCounts).forEach(c => tally[c] = (tally[c] || 0) + 1);
          const common = +Object.entries(tally).sort((a, b) => b[1] - a[1])[0][0];
          const odd = Object.entries(liveCounts).filter(([, c]) => c !== common).map(([k, c]) => `${k} has ${c}`).join(", ");
          notes.push(`Store row counts differ (${odd}, others ${common}); matched by order, verify`);
        }
        const neg = Object.entries(stores).filter(([, r]) => r && r.oh < 0).map(([c, r]) => `${c} ${r.oh}`);
        if (neg.length) notes.push("Negative on-hand: " + neg.join(", "));
        const others = vendorItems.get(rs[0].vendor).filter(([i]) => i !== item).map(([i, d]) => `${i} ${d}`);
        if (others.length) notes.push("Same vendor item as SKU " + others.join("; "));
        if (deadActivity && j === 0) notes.push("Catalog/MAIN code shows stock or sales (not shown here)");
        const missing = Object.entries(liveCounts).filter(([, c]) => c <= j).map(([k]) => k);
        if (missing.length && n > 1) notes.push("No report row at " + missing.join(", "));
        lines.push({
          key: `${item}#${j + 1}`, item, vendor: rs[0].vendor, desc: rs[0].desc, line: j + 1, nLines: n,
          retail, cost, onOrder: live.reduce((a, r) => a + r.oo, 0), lastSold: lasts.length ? lasts[lasts.length - 1] : null,
          firstSale: firsts.length ? firsts[0] : null, activity: active ? "Active" : "No activity",
          stores: Object.fromEntries(Object.entries(stores).map(([c, r]) => [c, r ? { oh: r.oh, ytd: r.ytd, ly: r.ly, last: toDate(r.last), oo: r.oo || 0 } : null])),
          notes: notes.join(". "),
        });
      }
    }
    return lines;
  }

  root.SplitParser = { parseReport, buildLines, textW };
  if (typeof module !== "undefined") module.exports = root.SplitParser;
})(typeof window !== "undefined" ? window : globalThis);
