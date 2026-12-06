{
"use strict";
const VERSION = "1.1.0";
const STORES = ["C", "NH", "LH", "D", "SV"];
const NAMES = { C: "Corolla", NH: "Nags Head", LH: "Lighthouse", D: "Duck", SV: "Sanctuary" };
const SHIP_TO = [
  ["M", "Main", "6957 Caratoke Highway, Jarvisburg, NC 27947"],
  ["C", "Corolla", "789 Sunset Blvd, Corolla, NC 27927"],
  ["NH", "Nags Head", "5151 S. Croatan Hwy, Nags Head, NC 27959"],
  ["LH", "Lighthouse", "1101 Corolla Village Dr., Corolla, NC 27927"],
  ["D", "Duck", "1185 Duck Road, Duck, NC 27949"],
  ["SV", "Sanctuary Vineyards", "7005 Caratoke Hwy, Jarvisburg, NC 27947"],
];
const BILL_TO = ["The Cotton Gin", "P O Box 24", "Jarvisburg, NC 27947", "Phone 252-491-2387  ·  Fax 252-491-8668"];
const SPECIAL = "*PLEASE ACKNOWLEDGE RECEIPT OF ORDER    *CALL FOR AUTHORIZATION BEFORE SHIPPING BACKORDERS";
const PAGE = 150;

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = n => "$" + (Math.round((n || 0) * 100) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const pad = n => String(n).padStart(2, "0");
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmtDate = iso => { if (!iso) return ""; const [y, m, d] = iso.split("-"); return `${+m}/${+d}/${y.slice(2)}`; };
const fmtFull = iso => { if (!iso) return ""; const [y, m, d] = iso.split("-"); return `${+m}/${+d}/${y}`; };
const clock = t => new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));

/* ---------- on-device storage (IndexedDB) ---------- */
const store = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    try {
      const r = indexedDB.open("order-split", 1);
      r.onupgradeneeded = () => { r.result.createObjectStore("drafts", { keyPath: "key" }); r.result.createObjectStore("kv"); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    } catch (e) { rej(e); }
  }));
  const run = async (name, mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction(name, mode); const req = fn(t.objectStore(name));
      t.oncomplete = () => res(req ? req.result : undefined); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  };
  return {
    put: d => run("drafts", "readwrite", s => s.put(d)), get: k => run("drafts", "readonly", s => s.get(k)),
    all: () => run("drafts", "readonly", s => s.getAll()), del: k => run("drafts", "readwrite", s => s.delete(k)),
    kvGet: k => run("kv", "readonly", s => s.get(k)), kvSet: (k, v) => run("kv", "readwrite", s => s.put(v, k)),
  };
})();

let S = null;                       // the open split
let settings = { vendorNames: {}, shipTo: "", detailsOpen: true };
const view = { q: "", sort: "report", hideInactive: true, onlyOrdered: false, list: [], shown: 0 };
let order = new Map();              // line key -> report position
const tcache = new WeakMap();
let logoData = null;

const allLines = () => S.lines.concat(S.extra);
const lineQty = key => { const q = S.qty[key]; return q ? STORES.reduce((a, c) => a + (q[c] || 0), 0) : 0; };
const lineCost = l => (S.cost[l.key] ?? l.cost) || 0;
const tot = l => {
  if (tcache.has(l)) return tcache.get(l);
  const t = { oh: 0, ytd: 0, ly: 0 };
  for (const c of STORES) { const s = l.stores && l.stores[c]; if (s) { t.oh += s.oh; t.ytd += s.ytd; t.ly += s.ly; } }
  tcache.set(l, t); return t;
};
const reportYear = () => +((S.printed || "").split(" ")[0].split("/")[2] || new Date().getFullYear());

function toast(msg, ms = 3800) {
  const t = $("toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms);
}
async function saveSettings() { try { await store.kvSet("settings", settings); } catch (e) { /* storage unavailable */ } }

/* ---------- home ---------- */
async function listDrafts() {
  let ds = [];
  try { ds = await store.all(); } catch (e) { $("draftList").innerHTML = `<div class="empty">This browser isn't letting the app save on the device. Use Save draft file to keep your work.</div>`; return; }
  ds.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  if (!ds.length) { $("draftList").innerHTML = `<div class="empty">No saved splits yet.</div>`; return; }
  $("draftList").innerHTML = `<table class="drafts"><thead><tr><th>Vendor</th><th>Report</th><th>PO#</th><th class="n">Units</th><th class="n">Cost</th><th>Saved</th><th></th></tr></thead><tbody>${
    ds.map(d => `<tr><td><strong>${esc(d.vendorName)}</strong> <span style="color:var(--muted)">#${esc(d.vendorNo)}</span></td>
      <td>${esc((d.printed || "").split(" ")[0])}</td><td>${esc(d.header && d.header.po)}</td>
      <td class="n">${d.units || 0}</td><td class="n">${money(d.dollars)}</td><td>${d.savedAt ? esc(clock(d.savedAt)) : ""}</td>
      <td class="n"><button class="btn" data-open="${esc(d.key)}">Open</button> <button class="linkbtn" data-del="${esc(d.key)}">Delete</button></td></tr>`).join("")
  }</tbody></table>`;
}
$("draftList").addEventListener("click", async e => {
  const o = e.target.closest("[data-open]"), d = e.target.closest("[data-del]");
  if (o) { const draft = await store.get(o.dataset.open); if (draft) { S = draft; openSheet(); } }
  if (d) {
    const draft = await store.get(d.dataset.del);
    if (draft && confirm(`Delete the ${draft.vendorName} split (${draft.units || 0} units)? This can't be undone.`)) { await store.del(d.dataset.del); listDrafts(); }
  }
});

function guessName(fileName, vno) {
  const toks = fileName.replace(/\.pdf$/i, "").split(/[-_\s]+/).filter(t => t && t !== vno && !/^[0-9a-f]{6,}$/i.test(t) && !/^\d+$/.test(t));
  const name = toks.join(" ").toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
  return name || `Vendor ${vno}`;
}

function progress(p, n) {
  $("progWrap").hidden = false; $("progBar").style.width = `${Math.round(100 * p / n)}%`;
  $("progText").textContent = n ? `Reading page ${p} of ${n}…` : "Opening…";
}

async function openPdf(file) {
  if (!file) return;
  if (!window.pdfjsLib) { toast("The PDF reader didn't load. Reload the app while online once."); return; }
  progress(0, 0);
  let rep;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    rep = await SplitParser.parseReport(pdfjsLib, data, progress);
  } catch (e) { $("progWrap").hidden = true; toast("Couldn't read that PDF. " + (e && e.message ? e.message : "")); return; }
  $("progWrap").hidden = true;
  if (!rep.rows.length || !rep.vendorNo) { toast("No inventory lines found. Is this a Restocking List report?"); return; }
  const lines = SplitParser.buildLines(rep.rows);
  const key = `${rep.vendorNo}|${rep.printed}`;
  let existing = null; try { existing = await store.get(key); } catch (e) { /* none */ }
  if (existing) {
    S = existing; S.lines = lines; S.fileName = file.name;
    toast(`Picked up your saved split from ${clock(existing.savedAt)}.`);
  } else {
    S = {
      key, vendorNo: rep.vendorNo, printed: rep.printed, fileName: file.name, lines, extra: [], qty: {}, cost: {}, notes: {},
      vendorName: settings.vendorNames[rep.vendorNo] || guessName(file.name, rep.vendorNo),
      header: { po: "", by: "", orderDate: today(), shipDate: "", cancelDate: "", shipTo: settings.shipTo || "", note: "" },
      createdAt: Date.now(), savedAt: null,
    };
  }
  openSheet(); save();
}

$("pdfInput").addEventListener("change", e => { openPdf(e.target.files[0]); e.target.value = ""; });
const drop = $("drop");
document.addEventListener("dragover", e => { if (!$("home").hidden) { e.preventDefault(); drop.classList.add("over"); } });
document.addEventListener("dragleave", e => { if (e.target === document.documentElement || !e.relatedTarget) drop.classList.remove("over"); });
document.addEventListener("drop", e => {
  if ($("home").hidden) return; e.preventDefault(); drop.classList.remove("over");
  const f = [...(e.dataTransfer.files || [])].find(f => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
  if (f) openPdf(f); else toast("Drop a PDF report here.");
});

$("draftInput").addEventListener("change", async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (d.app !== "order-split" || !Array.isArray(d.lines)) throw new Error("not a split file");
    delete d.app; delete d.fileVersion; S = d; openSheet(); save(); toast(`Opened ${d.vendorName} split.`);
  } catch (err) { toast("That file isn't an Order Split draft."); }
});

/* ---------- sheet ---------- */
function openSheet() {
  S.notes = S.notes || {};
  order = new Map(S.lines.map((l, i) => [l.key, i]));
  $("home").hidden = true; $("sheet").hidden = false; $("whoHome").hidden = true; $("whoSheet").hidden = false; $("sheetActs").hidden = false;
  $("vendorName").value = S.vendorName;
  $("reportSub").textContent = `#${S.vendorNo}  ·  Restocking List printed ${S.printed}  ·  ${S.lines.length} lines`;
  for (const k of ["po", "by", "orderDate", "shipDate", "cancelDate", "note", "shipTo"]) $("f_" + k).value = S.header[k] || "";
  $("saved").textContent = S.savedAt ? `Saved on this device · ${clock(S.savedAt)}` : "";
  applyDetails(); applyTextSize(); view.q = ""; $("q").value = "";
  renderHead(); render(); updateTotals();
}
function closeSheet() {
  flushSave(); S = null;
  $("sheet").hidden = true; $("home").hidden = false; $("whoHome").hidden = false; $("whoSheet").hidden = true; $("sheetActs").hidden = true;
  listDrafts();
}

function renderHead() {
  let cols = `<col class="it"><col class="ds"><col class="rt"><col class="ct">`;
  for (let i = 0; i < 18; i++) cols += `<col class="st">`;
  $("cols").innerHTML = cols + `<col class="fs">`;
  let g = `<tr class="g"><th colspan="4" style="text-align:left">Item</th>`;
  for (const c of STORES) g += `<th colspan="3" class="bs">${c}<small>${NAMES[c]}</small></th>`;
  g += `<th colspan="3" class="bs">Total</th><th></th></tr>`;
  let h = `<tr class="c"><th>Item #</th><th style="text-align:left">Description</th><th>Retail</th><th>$Cost</th>`;
  for (let i = 0; i < 6; i++) h += `<th class="bs">OH</th><th>YTD</th><th class="ly">LY</th>`;
  $("thead").innerHTML = g + h + `<th>First sold</th></tr>`;
}

const num = (v, cls) => v === undefined || v === null ? `<td class="num ${cls}"></td>` : `<td class="num ${cls}${v < 0 && cls.includes("oh") ? " neg" : ""}">${v}</td>`;

function itemHTML(l) {
  const k = esc(l.key), yr = reportYear(), x = !!l.extra;
  const cost = S.cost[l.key] ?? l.cost;
  let h = `<tbody class="item${x ? " extra" : ""}" data-key="${k}"><tr class="s">`;
  if (x) h += `<td class="it"><input data-f="item" value="${esc(l.item)}" placeholder="Item #" aria-label="Item number"></td>
    <td class="ds"><input data-f="desc" value="${esc(l.desc)}" placeholder="Description" aria-label="Description"></td>
    <td class="r"><input data-f="retail" inputmode="decimal" value="${l.retail ?? ""}" aria-label="Retail"></td>`;
  else h += `<td class="it">${esc(l.item)}</td><td class="ds${l.nLines > 1 ? " rep" : ""}" title="${esc(l.desc)}">${esc(l.desc)}</td><td class="r">${money(l.retail)}</td>`;
  h += `<td class="cst"><input class="cost" inputmode="decimal" value="${cost === null || cost === undefined ? "" : Number(cost).toFixed(2)}" aria-label="Cost"></td>`;
  for (const c of STORES) { const s = l.stores && l.stores[c]; h += num(s && s.oh, "oh bs") + num(s && s.ytd, "ytd") + num(s && s.ly, "ly"); }
  if (x) h += `<td class="num bs"></td><td class="num"></td><td class="num"></td>`;
  else { const t = tot(l); h += num(t.oh, "oh bs") + num(t.ytd, "ytd") + num(t.ly, "ly"); }
  h += `<td class="r">${fmtDate(l.firstSale)}</td></tr>`;
  // last-sold row: vendor item and report flags sit under the description
  h += `<tr class="d"><td></td>`;
  h += x ? `<td class="nt"><input data-f="vendor" value="${esc(l.vendor)}" placeholder="Vendor item" aria-label="Vendor item"> <button class="linkbtn" data-rm="1" style="font-size:12px;padding:0">Remove</button></td>`
         : `<td class="nt" title="${esc("Vendor item " + l.vendor + (l.notes ? ". " + l.notes : ""))}"><span class="vn">${esc(l.vendor)}</span>${l.notes ? ` · <span class="sys">${esc(l.notes)}</span>` : ""}</td>`;
  h += `<td></td><td class="lab">Last sold</td>`;
  for (const c of STORES) {
    const s = l.stores && l.stores[c]; const d = s && s.last;
    h += `<td colspan="3" class="dt bs${d && +d.slice(0, 4) < yr ? " old" : ""}">${fmtDate(d)}</td>`;
  }
  h += `<td colspan="3" class="bs"></td><td></td></tr>`;
  // order row: the buyer's note fills the space under the item, then one box per store
  const note = (S.notes && S.notes[l.key]) || "";
  h += `<tr class="o"><td colspan="3" class="nb"><input class="note${note ? " has" : ""}" value="${esc(note)}" placeholder="Add a note" autocomplete="off" aria-label="Note, ${esc(l.desc)}"></td><td class="lab">Order</td>`;
  const q = S.qty[l.key] || {};
  for (const c of STORES) {
    const v = q[c] || "";
    h += `<td colspan="3" class="in bs"><input class="q${v ? " has" : ""}" data-s="${c}" inputmode="numeric" pattern="[0-9]*" value="${v}" aria-label="${NAMES[c]} quantity, ${esc(l.desc)}"></td>`;
  }
  const lq = lineQty(l.key);
  return h + `<td colspan="3" class="qt bs">${lq || ""}</td><td></td></tr></tbody>`;
}

function visibleLines() {
  const q = view.q.trim().toLowerCase();
  let ls = S.lines.filter(l => {
    if (view.hideInactive && !q && l.activity === "No activity" && !lineQty(l.key)) return false;
    if (view.onlyOrdered && !lineQty(l.key)) return false;
    if (q && !(l.item.includes(q) || l.vendor.toLowerCase().includes(q) || l.desc.toLowerCase().includes(q) || ((S.notes && S.notes[l.key]) || "").toLowerCase().includes(q))) return false;
    return true;
  });
  const idx = l => order.get(l.key) ?? 1e9;
  const by = {
    report: (a, b) => idx(a) - idx(b),
    desc: (a, b) => a.desc.localeCompare(b.desc) || idx(a) - idx(b),
    ytd: (a, b) => tot(b).ytd - tot(a).ytd || idx(a) - idx(b),
    ly: (a, b) => tot(b).ly - tot(a).ly || idx(a) - idx(b),
    oh: (a, b) => tot(b).oh - tot(a).oh || idx(a) - idx(b),
    recent: (a, b) => (b.lastSold || "").localeCompare(a.lastSold || "") || idx(a) - idx(b),
    newest: (a, b) => (b.firstSale || "").localeCompare(a.firstSale || "") || idx(a) - idx(b),
    oldest: (a, b) => (a.firstSale || "9999").localeCompare(b.firstSale || "9999") || idx(a) - idx(b),
    ordered: (a, b) => lineQty(b.key) - lineQty(a.key) || idx(a) - idx(b),
  }[view.sort];
  return ls.sort(by);
}

function render() {
  const tbl = $("tbl");
  tbl.querySelectorAll("tbody").forEach(t => t.remove());
  view.list = visibleLines(); view.shown = 0;
  showMore();
  const hidden = view.hideInactive && !view.q.trim() ? S.lines.filter(l => l.activity === "No activity" && !lineQty(l.key)).length : 0;
  $("hiddenCount").textContent = hidden ? `${hidden} hidden` : "";
}
function showMore() {
  const next = view.list.slice(view.shown, view.shown + PAGE);
  let html = next.map(itemHTML).join("");
  view.shown += next.length;
  if (view.shown >= view.list.length) html += S.extra.map(itemHTML).join("");
  $("tbl").insertAdjacentHTML("beforeend", html);
  const more = view.shown < view.list.length;
  $("moreBtn").hidden = !more;
  $("moreText").textContent = `Showing ${Math.min(view.shown, view.list.length)} of ${view.list.length} items` + (S.extra.length ? ` + ${S.extra.length} new` : "");
}
$("moreBtn").addEventListener("click", showMore);
if ("IntersectionObserver" in window) {
  const moreObs = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && !$("moreBtn").hidden) showMore(); }, { root: $("grid"), rootMargin: "600px" });
  moreObs.observe($("moreBtn"));
}

function sums() {
  const by = Object.fromEntries(STORES.map(c => [c, 0])); let units = 0, dollars = 0;
  for (const l of allLines()) {
    const q = S.qty[l.key]; if (!q) continue;
    let lq = 0; for (const c of STORES) { by[c] += q[c] || 0; lq += q[c] || 0; }
    units += lq; dollars += lq * lineCost(l);
  }
  return { by, units, dollars };
}
function updateTotals() {
  const { by, units, dollars } = sums();
  $("totals").innerHTML = STORES.map(c => `<span>${c}</span> <b>${by[c]}</b>`).join(" ") +
    ` <span class="big"><b>${units}</b> units</span> <b class="big">${money(dollars)}</b>`;
}

/* grid editing */
const tbl = $("tbl");
tbl.addEventListener("input", e => {
  const inp = e.target, tb = inp.closest("tbody.item"); if (!tb) return;
  const key = tb.dataset.key;
  if (inp.classList.contains("q")) {
    const clean = inp.value.replace(/\D/g, "");
    if (clean !== inp.value) inp.value = clean;
    const n = parseInt(clean, 10) || 0;
    const q = S.qty[key] || (S.qty[key] = {});
    if (n > 0) q[inp.dataset.s] = n; else delete q[inp.dataset.s];
    if (!Object.keys(q).length) delete S.qty[key];
    inp.classList.toggle("has", n > 0);
    tb.querySelector("td.qt").textContent = lineQty(key) || "";
    updateTotals(); dirty();
  } else if (inp.classList.contains("note")) {
    const v = inp.value;
    if (v.trim()) S.notes[key] = v; else delete S.notes[key];
    inp.classList.toggle("has", !!v.trim());
    dirty();
  } else if (inp.classList.contains("cost")) {
    const v = parseFloat(inp.value.replace(/[^0-9.]/g, ""));
    if (isFinite(v)) S.cost[key] = v; else delete S.cost[key];
    updateTotals(); dirty();
  } else if (inp.dataset.f) {
    const l = S.extra.find(x => x.key === key); if (!l) return;
    l[inp.dataset.f] = inp.dataset.f === "retail" ? (parseFloat(inp.value.replace(/[^0-9.]/g, "")) || null) : inp.value;
    dirty();
  }
});
tbl.addEventListener("focusin", e => { if (e.target.classList.contains("q")) setTimeout(() => e.target.select(), 0); });
tbl.addEventListener("keydown", e => {
  if (e.key !== "Enter" || !e.target.classList.contains("q")) return;
  e.preventDefault();
  let nx = e.target.closest("tbody").nextElementSibling;
  while (nx && nx.tagName !== "TBODY") nx = nx.nextElementSibling;
  const i = nx && nx.querySelector(`input.q[data-s="${e.target.dataset.s}"]`);
  if (i) i.focus(); else e.target.blur();
});
tbl.addEventListener("click", e => {
  const nt = e.target.closest("td.nt");
  if (e.target.dataset.rm) {
    const key = e.target.closest("tbody").dataset.key;
    S.extra = S.extra.filter(x => x.key !== key); delete S.qty[key]; delete S.cost[key]; delete S.notes[key];
    render(); updateTotals(); dirty(); return;
  }
  if (nt && !e.target.closest("button")) nt.classList.toggle("open");
});
$("addItem").addEventListener("click", () => {
  const l = { key: "x" + Date.now(), extra: true, item: "", vendor: "", desc: "", retail: null, cost: null, stores: {}, nLines: 1, line: 1, notes: "", activity: "New item", firstSale: null };
  S.extra.push(l); render(); dirty();
  const tb = tbl.querySelector(`tbody[data-key="${l.key}"]`); if (tb) { tb.scrollIntoView({ block: "center" }); tb.querySelector("input").focus(); }
});

/* header fields, toolbar */
for (const k of ["po", "by", "orderDate", "shipDate", "cancelDate", "note", "shipTo"]) {
  $("f_" + k).addEventListener(k === "shipTo" ? "change" : "input", e => {
    S.header[k] = e.target.value; dirty();
    if (k === "shipTo") { settings.shipTo = e.target.value; saveSettings(); }
  });
}
$("f_shipTo").innerHTML = `<option value="">Choose ship-to…</option>` + SHIP_TO.map(([c, n, a]) => `<option value="${c}">${c} · ${n} — ${esc(a)}</option>`).join("");
$("vendorName").addEventListener("input", e => { S.vendorName = e.target.value; settings.vendorNames[S.vendorNo] = e.target.value; dirty(); saveSettings(); });
$("q").addEventListener("input", e => { view.q = e.target.value; clearTimeout(view.t); view.t = setTimeout(render, 180); });
$("sort").addEventListener("change", e => { view.sort = e.target.value; render(); });
$("hideInactive").addEventListener("change", e => { view.hideInactive = e.target.checked; render(); });
$("onlyOrdered").addEventListener("change", e => { view.onlyOrdered = e.target.checked; render(); });
function applyTextSize() {
  const z = settings.textSize || 1;
  document.documentElement.style.setProperty("--z", z);
  document.querySelectorAll("#tsz button").forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.z === z)));
}
$("tsz").addEventListener("click", e => {
  const b = e.target.closest("button[data-z]"); if (!b) return;
  settings.textSize = +b.dataset.z; applyTextSize(); saveSettings();
});
function applyDetails() {
  $("details").hidden = !settings.detailsOpen;
  $("detailsToggle").textContent = settings.detailsOpen ? "Hide order details" : "Show order details";
  $("detailsToggle").setAttribute("aria-expanded", settings.detailsOpen);
}
$("detailsToggle").addEventListener("click", () => { settings.detailsOpen = !settings.detailsOpen; applyDetails(); saveSettings(); });

/* menu */
$("menuBtn").addEventListener("click", e => { e.stopPropagation(); const l = $("menuList"); l.hidden = !l.hidden; $("menuBtn").setAttribute("aria-expanded", !l.hidden); });
document.addEventListener("click", () => { $("menuList").hidden = true; $("menuBtn").setAttribute("aria-expanded", "false"); });
$("closeSheet").addEventListener("click", closeSheet);
document.querySelector(".top img").addEventListener("click", () => { if (S) closeSheet(); });
$("startOver").addEventListener("click", () => {
  if (!confirm("Clear every quantity on this split? Order details stay.")) return;
  S.qty = {}; render(); updateTotals(); dirty();
});

/* saving */
let saveT = null, saving = false, again = false, persisted = false;
function dirty() { clearTimeout(saveT); $("saved").textContent = "Saving…"; saveT = setTimeout(save, 600); }
function flushSave() { if (saveT) { clearTimeout(saveT); saveT = null; save(); } }
async function save() {
  saveT = null; if (!S) return;
  if (saving) { again = true; return; }
  saving = true;
  const snap = S; snap.savedAt = Date.now();
  const { units, dollars } = sums();
  try {
    await store.put(Object.assign({}, snap, { units, dollars }));
    if (S === snap) $("saved").textContent = `Saved on this device · ${clock(snap.savedAt)}`;
    if (!persisted && navigator.storage && navigator.storage.persist) { persisted = true; navigator.storage.persist().catch(() => {}); }
  } catch (e) { $("saved").textContent = "Not saved on this device: use Save draft file"; }
  saving = false; if (again) { again = false; save(); }
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushSave(); });
window.addEventListener("pagehide", flushSave);

/* ---------- files out ---------- */
const safeName = s => s.replace(/[^A-Za-z0-9 ._-]+/g, " ").replace(/\s+/g, " ").trim();
const baseName = () => safeName(`${S.vendorName} ${S.vendorNo} Order Split${S.header.po ? " PO " + S.header.po : ""} ${S.header.orderDate || today()}`);
function deliver(blob, name, type) {
  const file = new File([blob], name, { type });
  if (isIOS && navigator.canShare && navigator.canShare({ files: [file] })) {
    return navigator.share({ files: [file], title: name }).catch(e => { if (e && e.name !== "AbortError") download(blob, name); });
  }
  download(blob, name);
}
function download(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast(`Saved ${name}`);
}
const orderedLines = () => allLines().filter(l => lineQty(l.key) > 0);
const descFor = l => (l.desc || "") + (l.nLines > 1 ? ` (line ${l.line} of ${l.nLines})` : "");
const shipToText = () => { const s = SHIP_TO.find(x => x[0] === S.header.shipTo); return s ? [`${s[0]} · ${s[1]}`, s[2]] : ["Not chosen", ""]; };

$("exportPdf").addEventListener("click", () => {
  const ls = orderedLines();
  if (!ls.length) { toast("Nothing to export yet: type some quantities first."); return; }
  if (!window.jspdf) { toast("The PDF tools are still loading. Try again in a moment."); return; }
  const { jsPDF } = window.jspdf; const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "letter" });
  const W = doc.internal.pageSize.getWidth(), H = S.header, { by, units, dollars } = sums();
  if (logoData) doc.addImage(logoData, "PNG", 36, 26, 54, 57);
  doc.setTextColor(23, 24, 27); doc.setFont("helvetica", "bold"); doc.setFontSize(18); doc.text("Order Split", 100, 46);
  doc.setFontSize(13); doc.text(`${S.vendorName}   #${S.vendorNo}`, 100, 64);
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(110); doc.text(`Inventory report printed ${S.printed}`, 100, 77);
  doc.setFontSize(8); doc.text("BILL TO", W - 216, 34);
  doc.setTextColor(23, 24, 27); doc.setFontSize(9); BILL_TO.forEach((t, i) => doc.text(t, W - 216, 46 + i * 11));
  const fields = [["PO#", H.po], ["By", H.by], ["Order date", fmtFull(H.orderDate)], ["Ship date", fmtFull(H.shipDate)], ["Cancel date", fmtFull(H.cancelDate)]];
  fields.forEach(([k, v], i) => {
    const x = 36 + i * 92;
    doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(110); doc.text(k.toUpperCase(), x, 104);
    doc.setFont("helvetica", "bold"); doc.setFontSize(10.5); doc.setTextColor(23, 24, 27); doc.text(v || "—", x, 118);
  });
  const [stName, stAddr] = shipToText();
  doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(110); doc.text("SHIP TO", 510, 104);
  doc.setFont("helvetica", "bold"); doc.setFontSize(10.5); doc.setTextColor(23, 24, 27); doc.text(stName, 510, 118);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text(stAddr, 510, 130);
  let y = 140;
  if (H.note) { doc.setFontSize(9); doc.text(doc.splitTextToSize(`Note: ${H.note}`, W - 72), 36, y); y += 14; }
  const head = [["Item #", "Vendor Item", "Description", "Retail", "$Cost", "C", "NH", "LH", "D", "SV", "Qty", "$ Total"]];
  const body = [];
  ls.forEach(l => { const q = S.qty[l.key] || {}, lq = lineQty(l.key), c = lineCost(l);
    body.push([l.item, l.vendor, descFor(l), l.retail ? money(l.retail) : "", money(c), ...STORES.map(s => q[s] || ""), lq, money(lq * c)]);
    const nt = (S.notes[l.key] || "").trim();
    if (nt) body.push([{ content: `Note: ${nt}`, colSpan: 12, styles: { fontStyle: "italic", fontSize: 8.5, textColor: [122, 75, 0], fillColor: [255, 248, 230], halign: "left" } }]);
  });
  const foot = [["", "", `Total  ·  ${ls.length} line${ls.length === 1 ? "" : "s"}`, "", "", ...STORES.map(s => by[s] || ""), units, money(dollars)]];
  const align = i => i >= 5 && i <= 10 ? "center" : (i === 3 || i === 4 || i === 11 ? "right" : "left");
  doc.autoTable({
    startY: y + 4, head, body, foot, theme: "grid", showFoot: "lastPage",
    styles: { font: "helvetica", fontSize: 8.5, cellPadding: 3.5, lineColor: [215, 216, 219], lineWidth: 0.5, textColor: [23, 24, 27] },
    headStyles: { fillColor: [47, 49, 54], textColor: 255, fontStyle: "bold" },
    footStyles: { fillColor: [242, 243, 244], textColor: [23, 24, 27], fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 48 }, 1: { cellWidth: 78 }, 3: { cellWidth: 46 }, 4: { cellWidth: 46 }, 5: { cellWidth: 30 }, 6: { cellWidth: 30 },
      7: { cellWidth: 30 }, 8: { cellWidth: 30 }, 9: { cellWidth: 30 }, 10: { cellWidth: 34, fontStyle: "bold" }, 11: { cellWidth: 60 } },
    didParseCell: d => { if (d.cell.colSpan === 1) d.cell.styles.halign = align(d.column.index); },
    margin: { left: 36, right: 36, bottom: 46 },
  });
  const Hh = doc.internal.pageSize.getHeight();
  const other = allLines().filter(l => !lineQty(l.key) && (S.notes[l.key] || "").trim());
  if (other.length) {
    let y2 = doc.lastAutoTable.finalY + 24;
    if (y2 > Hh - 100) { doc.addPage(); y2 = 50; }
    doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor(23, 24, 27); doc.text("Notes on items not ordered", 36, y2);
    doc.autoTable({
      startY: y2 + 6, head: [["Item #", "Vendor Item", "Description", "Note"]], body: other.map(l => [l.item, l.vendor, descFor(l), S.notes[l.key].trim()]),
      theme: "grid", styles: { font: "helvetica", fontSize: 8.5, cellPadding: 3.5, lineColor: [215, 216, 219], lineWidth: 0.5, textColor: [23, 24, 27] },
      headStyles: { fillColor: [90, 92, 98], textColor: 255, fontStyle: "bold" },
      columnStyles: { 0: { cellWidth: 48 }, 1: { cellWidth: 78 }, 2: { cellWidth: 210 } }, margin: { left: 36, right: 36, bottom: 46 },
    });
  }
  const n = doc.internal.getNumberOfPages();
  for (let p = 1; p <= n; p++) {
    doc.setPage(p); doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(23, 24, 27);
    doc.text(SPECIAL, 36, Hh - 24);
    doc.setFont("helvetica", "normal"); doc.setTextColor(110);
    doc.text(`${S.vendorName} #${S.vendorNo}  ·  page ${p} of ${n}`, W - 36, Hh - 24, { align: "right" });
  }
  deliver(doc.output("blob"), baseName() + ".pdf", "application/pdf");
});

$("exportXlsx").addEventListener("click", () => {
  const ls = orderedLines();
  if (!ls.length) { toast("Nothing to export yet: type some quantities first."); return; }
  if (!window.XLSX) { toast("The Excel tools are still loading. Try again in a moment."); return; }
  const H = S.header, [stName, stAddr] = shipToText();
  const rows = [
    [`Order Split — ${S.vendorName} (#${S.vendorNo})`],
    ["PO#", H.po, "", "By", H.by],
    ["Order date", fmtFull(H.orderDate), "", "Ship date", fmtFull(H.shipDate), "", "Cancel date", fmtFull(H.cancelDate)],
    ["Ship to", `${stName}${stAddr ? ", " + stAddr : ""}`],
    ["Bill to", BILL_TO.join(", ")],
    ["Note", H.note],
    ["Inventory report", `Restocking List printed ${S.printed}`],
    [],
    ["Item #", "Vendor Item", "Description", "Retail", "$Cost", "C", "NH", "LH", "D", "SV", "Qty", "$ Total", "Note"],
  ];
  const first = rows.length + 1;
  ls.forEach(l => { const q = S.qty[l.key] || {}; rows.push([l.item, l.vendor, descFor(l), l.retail || null, lineCost(l), ...STORES.map(s => q[s] || null), null, null, (S.notes[l.key] || "").trim() || null]); });
  const last = rows.length;
  rows.push(["", "", "Total", null, null, null, null, null, null, null, null, null]);
  rows.push([]); rows.push([SPECIAL]);
  const other = allLines().filter(l => !lineQty(l.key) && (S.notes[l.key] || "").trim());
  if (other.length) {
    rows.push([]); rows.push(["Notes on items not ordered"]); rows.push(["Item #", "Vendor Item", "Description", "Note"]);
    other.forEach(l => rows.push([l.item, l.vendor, descFor(l), S.notes[l.key].trim()]));
  }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const cur = "$#,##0.00";
  for (let r = first; r <= last; r++) {
    const l = ls[r - first], lq = lineQty(l.key);
    ws[`K${r}`] = { t: "n", v: lq, f: `SUM(F${r}:J${r})` };
    ws[`L${r}`] = { t: "n", v: lq * lineCost(l), f: `K${r}*E${r}`, z: cur };
    if (ws[`D${r}`]) ws[`D${r}`].z = cur; if (ws[`E${r}`]) ws[`E${r}`].z = cur;
  }
  const t = last + 1, { by, units, dollars } = sums();
  "FGHIJ".split("").forEach((col, i) => { ws[`${col}${t}`] = { t: "n", v: by[STORES[i]], f: `SUM(${col}${first}:${col}${last})` }; });
  ws[`K${t}`] = { t: "n", v: units, f: `SUM(K${first}:K${last})` };
  ws[`L${t}`] = { t: "n", v: dollars, f: `SUM(L${first}:L${last})`, z: cur };
  ws["!cols"] = [10, 16, 36, 9, 9, 6, 6, 6, 6, 6, 7, 11, 40].map(w => ({ wch: w }));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Order Split");
  const out = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  deliver(new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), baseName() + ".xlsx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
});

$("saveDraftFile").addEventListener("click", () => {
  const data = JSON.stringify(Object.assign({ app: "order-split", fileVersion: 1 }, S));
  deliver(new Blob([data], { type: "application/json" }), baseName() + " draft.json", "application/json");
});

/* ---------- start-up ---------- */
(async () => {
  try { const s = await store.kvGet("settings"); if (s) settings = Object.assign(settings, s); } catch (e) { /* defaults */ }
  applyTextSize();
  listDrafts();
  try { const b = await (await fetch("logo.png")).blob(); const r = new FileReader(); r.onload = () => { logoData = r.result; }; r.readAsDataURL(b); } catch (e) { /* export without logo */ }
})();
if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";
const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
if (standalone) $("installHint").hidden = true;
const offline = $("offline");
const setOffline = (ok, text) => { offline.classList.toggle("ok", ok); offline.querySelector("span").textContent = text; };
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").then(reg => {
    const watch = w => w && w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) $("updateBtn").hidden = false; });
    if (reg.waiting && navigator.serviceWorker.controller) $("updateBtn").hidden = false;
    reg.addEventListener("updatefound", () => watch(reg.installing));
    $("updateBtn").addEventListener("click", () => { flushSave(); (reg.waiting || {}).postMessage && reg.waiting.postMessage("skip"); setTimeout(() => location.reload(), 400); });
  }).catch(() => setOffline(false, "Offline mode isn't available from this address"));
  navigator.serviceWorker.ready.then(() => setOffline(true, `Ready to work offline · v${VERSION}`));
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!reloading && $("updateBtn").hidden === false) { reloading = true; location.reload(); } });
} else setOffline(false, "This browser can't run offline");
}
