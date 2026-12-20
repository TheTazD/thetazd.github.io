/* Set & Pulse: family training log. Plain JS, no build step. */
(function () {
"use strict";

/* ---------------- helpers ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const DAY = 864e5;
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const fmtDate = ms => new Date(ms).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const fmtShort = ms => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const fmtTime = ms => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const fmtDur = s => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60), r = s % 60; return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m` : `${m}:${String(r).padStart(2, "0")}`; };
const fmtNum = (n, d = 0) => (n == null || isNaN(n)) ? "–" : Number(n).toLocaleString("en-GB", { maximumFractionDigits: d });
const dayStart = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
const parseDay = s => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, m - 1, d).getTime(); };
const dayKey = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const addDays = (ms, n) => { const d = new Date(ms); d.setDate(d.getDate() + n); return d.getTime(); };
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
let toastT;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2600); }
const ls = {
  get(k, f) { try { const v = localStorage.getItem("sp1." + k); return v ? JSON.parse(v) : f; } catch { return f; } },
  set(k, v) { try { localStorage.setItem("sp1." + k, JSON.stringify(v)); } catch { } },
  del(k) { try { localStorage.removeItem("sp1." + k); } catch { } }
};
function confirmBtn(btn, label, fn) { // two-tap confirm, no dialogs
  let armed = false; const orig = btn.textContent;
  btn.onclick = () => { if (!armed) { armed = true; btn.textContent = label; setTimeout(() => { armed = false; btn.textContent = orig; }, 3500); return; } fn(); };
}
const ICON = {
  run: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="14" cy="4" r="2"/><path d="M8 21l3-6 3 2v4M6 12l3-3 4 1 3 3h3"/></svg>`,
  row: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 17h18M6 17l4-8 5 3 3-5"/><circle cx="10" cy="7" r="2"/></svg>`,
  strength: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12"/></svg>`,
  bench: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v3M5 6l2 2M19 6l-2 2"/><circle cx="12" cy="14" r="7"/><path d="M12 14l3-3"/></svg>`,
  cardio: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="14" cy="4" r="2"/><path d="M8 21l3-6 3 2v4M6 12l3-3 4 1 3 3h3"/></svg>`,
  free: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>`
};

/* ---------------- API ---------------- */
const API_OK = typeof SUPABASE_URL === "string" && /^https?:\/\//.test(SUPABASE_URL) && SUPABASE_KEY;
async function api(fn, args = {}) {
  const headers = { "Content-Type": "application/json", apikey: SUPABASE_KEY };
  if (!SUPABASE_KEY.startsWith("sb_")) headers.Authorization = "Bearer " + SUPABASE_KEY;
  let res;
  try { res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers, body: JSON.stringify(args) }); }
  catch (e) { const err = new Error("offline"); err.offline = true; throw err; }
  const text = await res.text();
  let body = null; try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!res.ok) {
    const msg = (body && body.message) || res.statusText || "error";
    const err = new Error(msg); err.code = msg; err.status = res.status;
    if (msg === "signed_out") { signOutLocal(); }
    throw err;
  }
  return body;
}

/* ---------------- state ---------------- */
const S = { people: [], uidCur: null, token: null, me: null, progs: [], logs: [], loaded: false, pending: null, syncing: false, offline: false };
function pendKey() { return "pending." + S.uidCur; }
function loadPending() { S.pending = ls.get(pendKey(), { logs: {}, progs: {}, delLogs: [], delProgs: [], settings: null }); }
function savePending() { ls.set(pendKey(), S.pending); }
function hasPending() { const p = S.pending; return p && (Object.keys(p.logs).length || Object.keys(p.progs).length || p.delLogs.length || p.delProgs.length || p.settings); }
function cacheData() { ls.set("cache." + S.uidCur, { me: S.me, progs: S.progs, logs: S.logs.slice(0, 300) }); }

function saveLog(log) {
  log.updatedAt = Date.now();
  const i = S.logs.findIndex(l => l.id === log.id);
  if (i >= 0) S.logs[i] = log; else S.logs.unshift(log);
  S.logs.sort((a, b) => b.startedAt - a.startedAt);
  S.pending.logs[log.id] = log; savePending(); cacheData(); flushSoon();
}
function deleteLog(id) {
  S.logs = S.logs.filter(l => l.id !== id); delete S.pending.logs[id];
  S.pending.delLogs.push(id); savePending(); cacheData(); flushSoon();
}
function saveProg(p) {
  p.updatedAt = Date.now();
  const i = S.progs.findIndex(x => x.id === p.id);
  if (i >= 0) S.progs[i] = p; else S.progs.push(p);
  S.pending.progs[p.id] = p; savePending(); cacheData(); flushSoon();
}
function deleteProg(id) {
  S.progs = S.progs.filter(p => p.id !== id); delete S.pending.progs[id];
  S.pending.delProgs.push(id); savePending(); cacheData(); flushSoon();
}
function saveSettings(st) { S.me.settings = st; S.pending.settings = st; savePending(); cacheData(); flushSoon(); }

let flushT;
function flushSoon(ms = 400) { clearTimeout(flushT); flushT = setTimeout(flush, ms); }
async function flush() {
  if (S.syncing) { S.again = true; return; }
  if (!S.token || !S.pending) return;
  S.syncing = true;
  const P = S.pending;
  try {
    for (const id of Object.keys(P.progs)) { const p = P.progs[id]; await api("fit_save_programme", { p_token: S.token, p_data: p }); if (P.progs[id] === p) delete P.progs[id]; savePending(); }
    for (const id of Object.keys(P.logs)) { const l = P.logs[id]; await api("fit_save_log", { p_token: S.token, p_data: l }); if (P.logs[id] === l) delete P.logs[id]; savePending(); }
    while (P.delLogs.length) { await api("fit_delete_log", { p_token: S.token, p_id: P.delLogs[0] }); P.delLogs.shift(); savePending(); }
    while (P.delProgs.length) { await api("fit_delete_programme", { p_token: S.token, p_id: P.delProgs[0] }); P.delProgs.shift(); savePending(); }
    if (P.settings) { const st = P.settings; await api("fit_save_settings", { p_token: S.token, p_settings: st }); if (P.settings === st) P.settings = null; savePending(); }
    S.offline = false;
  } catch (e) {
    if (e.offline) S.offline = true;
    else if (e.code !== "signed_out") toast("Couldn't save: " + e.message);
  }
  S.syncing = false; syncPill();
  if (S.again) { S.again = false; if (hasPending()) return flushSoon(100); }
  if (hasPending()) { clearTimeout(flushT); flushT = setTimeout(flush, S.offline ? 20000 : 3000); }
}
window.addEventListener("online", () => flushSoon(100));
function syncPill() {
  const p = $("#syncPill"); if (!p) return;
  if (hasPending()) { p.hidden = false; p.className = "pill warn"; p.textContent = S.offline ? "Saved on phone" : "Saving…"; }
  else p.hidden = true;
}

/* ---------------- auth ---------------- */
function tokens() { return ls.get("tokens", {}); }
function signOutLocal() { const t = tokens(); delete t[S.uidCur]; ls.set("tokens", t); S.token = null; S.me = null; S.loaded = false; ls.del("current"); location.hash = "who"; }
async function openUser(id) {
  const t = tokens()[id]; if (!t) { location.hash = "pin-" + id; return; }
  S.uidCur = id; S.token = t; ls.set("current", id); loadPending();
  const cached = ls.get("cache." + id, null);
  if (cached) { S.me = cached.me; S.progs = cached.progs; S.logs = cached.logs; S.loaded = true; }
  try {
    const d = await api("fit_load", { p_token: t });
    S.me = d.user; S.progs = d.programmes || []; S.logs = d.logs || []; S.loaded = true; S.offline = false;
    // pending local changes win over what the server sent
    for (const p of Object.values(S.pending.progs)) { const i = S.progs.findIndex(x => x.id === p.id); if (i >= 0) S.progs[i] = p; else S.progs.push(p); }
    for (const l of Object.values(S.pending.logs)) { const i = S.logs.findIndex(x => x.id === l.id); if (i >= 0) S.logs[i] = l; else S.logs.push(l); }
    S.logs = S.logs.filter(l => !S.pending.delLogs.includes(l.id)).sort((a, b) => b.startedAt - a.startedAt);
    S.progs = S.progs.filter(p => !S.pending.delProgs.includes(p.id));
    if (S.pending.settings) S.me.settings = S.pending.settings;
    cacheData(); flushSoon(200);
  } catch (e) {
    if (e.code === "signed_out") return;
    if (e.offline && cached) { S.offline = true; toast("No connection. Showing what's saved on this phone."); }
    else if (!cached) { S.loaded = false; throw e; }
  }
}

/* ---------------- training maths ---------------- */
const isTimed = ex => ex.measure === "secs";
const e1rm = (w, r) => (w > 0 && r > 0 && r <= 12) ? w * (1 + r / 30) : 0;
function logVolume(log) { return (log.sets || []).reduce((a, s) => a + ((s.measure !== "secs" && s.weight > 0) ? s.weight * s.reps : 0), 0); }
function hrSeries(log) { const f = log.hr || [], t0 = log.hrT0 || 0, out = []; for (let i = 0; i + 1 < f.length; i += 2) out.push([t0 + f[i] * 1000, f[i + 1]]); return out; }
const DEFAULT_MAX = 180;
function maxHr() { const m = S.me && S.me.settings && S.me.settings.maxHr; return m > 0 ? m : DEFAULT_MAX; }
const ZONES = [[.5, .6, "Zone 1"], [.6, .7, "Zone 2"], [.7, .8, "Zone 3"], [.8, .9, "Zone 4"], [.9, 9, "Zone 5"]];
function hrStats(log, target) {
  const hr = hrSeries(log); if (hr.length < 2) return null;
  const mx = maxHr(); let wsum = 0, tsum = 0, peak = 0, inT = 0; const zmin = [0, 0, 0, 0, 0];
  for (let i = 0; i < hr.length; i++) {
    const dt = i < hr.length - 1 ? Math.min(60, (hr[i + 1][0] - hr[i][0]) / 1000) : 5;
    const b = hr[i][1]; wsum += b * dt; tsum += dt; peak = Math.max(peak, b);
    const p = b / mx; ZONES.forEach((z, k) => { if (p >= z[0] && p < z[1]) zmin[k] += dt / 60; });
    if (target && b >= target[0] && b <= target[1]) inT += dt;
  }
  return { avg: wsum / tsum, peak, zmin, trimp: zmin.reduce((a, m, k) => a + m * (k + 1), 0), minutes: tsum / 60, inTarget: target ? inT / tsum : null };
}
function nearestBpm(hr, t, maxGap = 20000) { let best = null, bd = Infinity; for (const [ts, b] of hr) { const d = Math.abs(ts - t); if (d < bd) { bd = d; best = b; } } return bd <= maxGap ? best : null; }
function setEffort(log) {
  const hr = hrSeries(log); const sets = [...(log.sets || [])].sort((a, b) => a.t - b.t);
  return sets.map((s, i) => {
    if (!hr.length) return { s, peak: null, drop: null };
    const prev = i > 0 ? sets[i - 1].t : s.t - 180000, from = Math.max(prev, s.t - 120000), to = s.t + 15000;
    let peak = null, pt = null;
    for (const [ts, b] of hr) if (ts >= from && ts <= to && (peak == null || b > peak)) { peak = b; pt = ts; }
    let drop = null;
    if (peak != null) { const next = sets[i + 1]?.t ?? Infinity; if (pt + 60000 < next) { const b60 = nearestBpm(hr, pt + 60000); if (b60 != null) drop = peak - b60; } }
    return { s, peak, drop };
  });
}
function parseHr(text, from, to) {
  // Fast shortcut format: all the times, a line with ---, then all the heart rates in the same order.
  const blocks = String(text || "").split(/\r?\n\s*-{3,}\s*\r?\n/);
  if (blocks.length === 2) {
    const ts = blocks[0].split(/\r?\n/).map(x => x.trim()).filter(Boolean), bs = blocks[1].split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    if (ts.length && ts.length === bs.length) text = ts.map((t, i) => t + "," + bs[i]).join("\n");
  }
  const re = /(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|[+-]\d{2}:?\d{2})?/;
  const reUK = /(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/;
  const out = []; let total = 0;
  String(text || "").split(/\r?\n/).forEach(line => {
    let t, rest; const m = line.match(re);
    if (m) { let tz = m[3] || ""; if (/^[+-]\d{4}$/.test(tz)) tz = tz.slice(0, 3) + ":" + tz.slice(3); t = Date.parse(`${m[1]}T${m[2]}${tz}`); rest = line.slice(m.index + m[0].length); }
    else { const u = line.match(reUK); if (!u) return; t = new Date(+u[3], +u[2] - 1, +u[1], +u[4], +u[5], +(u[6] || 0)).getTime(); rest = line.slice(u.index + u[0].length); }
    if (isNaN(t)) return;
    const n = rest.match(/(\d+(?:[.,]\d+)?)/); if (!n) return;
    const b = parseFloat(n[1].replace(",", ".")); if (!(b >= 30 && b <= 240)) return;
    total++; if (t >= from && t <= to) out.push([t, b]);
  });
  out.sort((a, b) => a[0] - b[0]);
  return { total, kept: out.filter((p, i) => i === 0 || p[0] !== out[i - 1][0] || p[1] !== out[i - 1][1]) };
}
function setText(s) { if (s.measure === "band") return `${bandOf(s.band)[0] === "none" ? "No band" : bandOf(s.band)[1].split(" (")[0] + " band"} × ${fmtNum(s.reps)}`; return s.measure === "secs" ? `${fmtNum(s.reps)} s${s.weight > 0 ? ` @ ${fmtNum(s.weight, 2)} kg` : ""}` : `${s.weight > 0 ? fmtNum(s.weight, 2) + " kg" : "BW"} × ${fmtNum(s.reps)}`; }
function repsText(t, ex) { const r = t.repsFrom && t.repsFrom < t.reps ? `${t.repsFrom}–${t.reps}` : `${t.reps}`; return `${r}${isTimed(ex) ? " s" : ""}`; }
function targetText(ex, t) { t = t || ex; return `${t.sets || 0} × ${repsText(t, ex)}${t.weight > 0 ? ` @ ${fmtNum(t.weight, 2)} kg` : ""}${t.rest ? ` · rest ${fmtDur(t.rest)}` : ""}`; }
function pace500(seconds, metres) { return metres > 0 ? fmtDur(seconds / (metres / 500)) : "–"; }

/* ---------------- programme logic ---------------- */
function progStart(p) { return parseDay(p.startDate); }
function progWeek(p, now = Date.now()) { return Math.floor((dayStart(now) - progStart(p)) / (7 * DAY)) + 1; }
function progEnd(p) { return addDays(progStart(p), (p.weeks || 4) * 7 - 1); }
function weekDef(sess, n) { const ws = sess.weeks || []; return ws.find(w => w.n === n) || [...ws].reverse().find(w => w.n <= n) || ws[0] || { n, ex: {}, parts: [] }; }
function weekLabel(p, n) { return p.weekLabels && p.weekLabels[n] ? p.weekLabels[n] : ""; }
function schedule(p, week) {
  const ws = addDays(progStart(p), (week - 1) * 7), wd = new Date(ws).getDay(), out = [];
  (p.sessions || []).forEach(s => { if (s.weeksOnly && !s.weeksOnly.includes(week)) return; const def = (s.weeks || []).find(w => w.n === week); if (def && def.skip) return;
    (s.days || []).forEach(d => out.push({ sess: s, week, date: addDays(ws, (d - wd + 7) % 7) })); });
  return out.sort((a, b) => a.date - b.date);
}
function doneLog(p, key, week) { return S.logs.find(l => l.programmeId === p.id && l.sessionKey === key && l.week === week && l.status === "done"); }
function activeLog() { return S.logs.find(l => l.status === "active"); }
function statusOf(item) {
  const today = dayStart(Date.now());
  if (doneLog(item.prog || item.p, item.sess.key, item.week)) return "done";
  if (item.date < today) return item.sess.optional ? "optional" : "missed";
  if (item.date === today) return "today";
  return "upcoming";
}
function todayPlan(p) {
  const w = progWeek(p), weeks = p.weeks || 4;
  if (w < 1) return { state: "before", startsIn: Math.round((progStart(p) - dayStart(Date.now())) / DAY) };
  if (w > weeks) return { state: "finished" };
  const items = schedule(p, w).map(i => ({ ...i, p, st: statusOf({ ...i, p }) }));
  let next = items.find(i => i.st === "upcoming");
  if (!next && w < weeks) next = schedule(p, w + 1).map(i => ({ ...i, p, st: "upcoming" }))[0];
  return { state: "on", week: w, missed: items.filter(i => i.st === "missed"), today: items.filter(i => i.st === "today"), next, items };
}
function reviewInfo(p) {
  const every = (p.reviewEvery || 4) * 7, since = Math.max(0, Math.round((dayStart(Date.now()) - progStart(p)) / DAY));
  const k = Math.floor(since / every) + 1, date = addDays(progStart(p), k * every);
  return { date, days: Math.round((date - dayStart(Date.now())) / DAY) };
}
function progCounts(p) {
  const w = Math.min(progWeek(p), p.weeks || 4); let planned = 0, done = 0;
  for (let i = 1; i <= w; i++) schedule(p, i).forEach(it => { if (it.sess.optional) return; if (it.date <= dayStart(Date.now())) { planned++; if (doneLog(p, it.sess.key, i)) done++; } });
  let total = 0; for (let i = 1; i <= (p.weeks || 4); i++) total += schedule(p, i).filter(it => !it.sess.optional).length;
  const allDone = S.logs.filter(l => { if (l.programmeId !== p.id || l.status !== "done") return false; const ss = (p.sessions || []).find(x => x.key === l.sessionKey); return !(ss && ss.optional); }).length;
  return { planned, done, total, allDone };
}
function sessRoute(p, s, week) { return `#sess-${p.id}~${s.key}~${week}`; }

/* ---------------- routing ---------------- */
let restTick = null;
window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });
function parts() { const h = decodeURIComponent((location.hash || "").slice(1)); const i = h.indexOf("-"); return i < 0 ? [h, ""] : [h.slice(0, i), h.slice(i + 1)]; }
function setTab(name) { $$("#tabs a").forEach(a => a.toggleAttribute("aria-current", false)); const a = $(`#tabs a[data-tab="${name}"]`); if (a) a.setAttribute("aria-current", "page"); }
function topBar(title, back, sub) {
  const me = S.me;
  return `<header class="top">${back ? `<a class="btn ghost back" href="${back}" aria-label="Back">←</a>` : ""}<div class="title">${sub ? `<div class="eyebrow">${esc(sub)}</div>` : ""}<h1>${esc(title)}</h1></div>
    <span id="syncPill" class="pill warn" hidden></span>${me ? `<a class="me-chip" href="#me"><span class="av s c-${esc(me.colour || "blue")}">${esc(me.name[0])}</span>${esc(me.name)}</a>` : ""}</header>`;
}
async function render() {
  clearInterval(restTick); clearInterval(cdTimer); cdTimer = null;
  const app = $("#app"); const [view, arg] = parts();
  document.body.dataset.c = S.me && S.me.colour && view !== "who" && view !== "pin" ? S.me.colour : "blue";
  if (!API_OK) { app.innerHTML = `<div class="card stack"><h2>Not set up yet</h2><p class="muted">Add the Supabase address and key at the top of index.html.</p></div>`; return; }
  if (view === "who" || view === "pin" || !S.uidCur && !ls.get("current", null)) {
    $("#tabs").hidden = true;
    if (view === "pin") return renderPin(app, arg);
    return renderWho(app);
  }
  if (!S.loaded || !S.me) {
    const cur = S.uidCur || ls.get("current", null);
    app.innerHTML = `<div class="card empty">Loading…</div>`;
    try { await openUser(cur); } catch (e) { app.innerHTML = `<div class="card stack"><h2>Can't load your training</h2><p class="muted">${esc(e.offline ? "No internet connection. Check your signal and try again." : e.message)}</p><button class="primary" onclick="location.reload()">Try again</button><a class="btn" href="#who">Switch person</a></div>`; return; }
    if (!S.me) return;
  }
  $("#tabs").hidden = false;
  const views = { review: renderReview, pain: renderPainForm, body: renderBodyForm, bench: renderBench, cardio: renderCardioForm, home: renderHome, prog: renderProg, sess: renderSessPreview, live: renderLive, log: renderLog, history: renderHistory, fitness: renderFitness, pprog: renderProgProgress, me: renderMe, edit: renderEdit, rowform: renderRowForm, import: renderImport };
  const fn = views[view] || renderHome;
  setTab({ review: "home", pain: "fitness", body: "fitness", bench: "fitness", cardio: "home", home: "home", prog: "home", sess: "home", live: "home", pprog: "home", edit: "home", rowform: "home", import: "home", history: "history", log: "history", fitness: "fitness", me: "me" }[view] || "home");
  fn(app, arg);
  syncPill();
}

/* ---------------- who + pin ---------------- */
async function renderWho(app) {
  app.innerHTML = `<header class="top"><div class="title"><div class="eyebrow">Set &amp; Pulse</div><h1>Who's training?</h1></div></header><div class="people" id="people"><div class="card empty" style="grid-column:1/-1">Loading…</div></div>`;
  try { S.people = await api("fit_people"); ls.set("people", S.people); }
  catch (e) { S.people = ls.get("people", []); if (!S.people.length) { $("#people").innerHTML = `<div class="card stack" style="grid-column:1/-1"><p>${e.offline ? "No internet connection." : "Can't reach the training database. If this is the first time, run the setup script in Supabase."}</p><button onclick="location.reload()">Try again</button></div>`; return; } }
  $("#people").innerHTML = S.people.map(p => `<a class="person" href="#" data-u="${esc(p.id)}"><span class="av l c-${esc(p.colour || "blue")}">${esc(p.name[0])}</span>${esc(p.name)}</a>`).join("");
  $$("#people [data-u]").forEach(a => a.onclick = async e => { e.preventDefault(); const id = a.dataset.u; if (tokens()[id]) { S.uidCur = id; S.loaded = false; ls.set("current", id); location.hash = "home"; } else location.hash = "pin-" + id; });
}
function renderPin(app, id) {
  const person = (S.people.length ? S.people : ls.get("people", [])).find(p => p.id === id) || { id, name: id, colour: "blue", hasPin: true };
  let pin = "", first = "", stage = person.hasPin ? "enter" : "new";
  const draw = msg => {
    const head = stage === "enter" ? "Enter your PIN" : stage === "new" ? "Choose a 4-digit PIN" : "Type it again to confirm";
    app.innerHTML = `<header class="top"><a class="btn ghost back" href="#who" aria-label="Back">←</a><div class="title"><div class="eyebrow">Set &amp; Pulse</div><h1>${esc(person.name)}</h1></div></header>
      <div class="stack" style="align-items:center;text-align:center"><span class="av l c-${esc(person.colour || "blue")}">${esc(person.name[0])}</span><h2>${head}</h2>
      ${stage !== "enter" ? `<p class="small muted">You'll use this PIN to open your training on any phone. Don't share it.</p>` : ""}
      <div class="pin-dots" aria-label="${pin.length} of 4 digits entered">${[0, 1, 2, 3].map(i => `<i class="${i < pin.length ? "on" : ""}"></i>`).join("")}</div>
      <p class="small" id="pinMsg" style="min-height:20px;color:var(--pulse)">${esc(msg || "")}</p>
      <div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-k="${n}">${n}</button>`).join("")}<span></span><button data-k="0">0</button><button data-k="del" aria-label="Delete">⌫</button></div></div>`;
    $$(".pad [data-k]").forEach(b => b.onclick = () => press(b.dataset.k));
  };
  const press = async k => {
    if (k === "del") { pin = pin.slice(0, -1); return draw(); }
    if (pin.length >= 4) return; pin += k; draw();
    if (pin.length < 4) return;
    if (stage === "new") { first = pin; pin = ""; stage = "confirm"; return draw(); }
    if (stage === "confirm" && pin !== first) { pin = ""; first = ""; stage = "new"; return draw("Those didn't match. Choose your PIN again."); }
    try {
      const r = await api("fit_login", { p_user: id, p_pin: pin });
      if (r.ok) { const t = tokens(); t[id] = r.token; ls.set("tokens", t); S.uidCur = id; S.loaded = false; ls.set("current", id); location.hash = "home"; if (r.firstTime) toast("PIN set. Welcome, " + person.name + "!"); return; }
      pin = ""; draw(r.locked ? `Too many wrong tries. Try again in ${r.minutes} minutes.` : `Wrong PIN. ${plural(r.triesLeft, "try")} left before a 15-minute lock.`);
    } catch (e) { pin = ""; draw(e.offline ? "No internet connection." : e.message); }
  };
  draw();
}

/* ---------------- HOME ---------------- */
function todayCards(p) {
  const tp = todayPlan(p);
  if (tp.state === "before") return `<div class="card"><div class="eyebrow">${esc(p.name)}</div><p>Starts in ${plural(tp.startsIn, "day")}, ${fmtDate(progStart(p))}.</p></div>`;
  if (tp.state === "finished") return `<div class="card"><div class="eyebrow">${esc(p.name)}</div><p><b>Programme finished.</b> Time for the review and a new plan.</p></div>`;
  let h = "";
  tp.missed.forEach(i => h += sessCard(p, i, "missed"));
  tp.today.forEach(i => h += sessCard(p, i, "today"));
  if (!tp.missed.length && !tp.today.length) h += `<div class="card"><div class="eyebrow">${esc(p.name)} · Rest day</div>${tp.next ? `<p>Next: <a href="${sessRoute(p, tp.next.sess, tp.next.week)}"><b>${esc(tp.next.sess.name)}</b></a> on ${fmtDate(tp.next.date)}.</p>` : "<p>Nothing else this week.</p>"}</div>`;
  return h;
}
function sessCard(p, i, st, inProg) {
  const label = st === "missed" ? `<span class="pill warn">${inProg ? "Missed" : `Missed ${DOW[new Date(i.date).getDay()]}, catch up`}</span>` : st === "today" ? `<span class="pill live">Today</span>` : st === "done" ? `<span class="pill good">Done</span>` : st === "optional" ? `<span class="pill">Optional</span>` : inProg || !i.date ? "" : `<span class="pill">${fmtDate(i.date)}</span>`;
  const wd = weekDef(i.sess, i.week);
  const sum = i.sess.kind === "row" ? (wd.parts || []).map(x => x.part).join(" · ") : i.sess.kind === "run" ? (wd.title || "") : `${(i.sess.exercises || []).length} exercises`;
  return `<a class="card link sess${st === "today" || st === "missed" ? " hi" : ""}" href="${sessRoute(p, i.sess, i.week)}"><span class="kind">${ICON[i.sess.kind] || ICON.free}</span><div class="meta grow"><div class="eyebrow">${inProg ? (i.date ? fmtDate(i.date) : "Any day") : `${esc(p.name)} · Week ${i.week}`}</div><h3>${esc(i.sess.name)}</h3><p class="small muted">${esc(i.sess.focus || "")}${sum ? " · " + esc(sum) : ""}</p></div>${label}</a>`;
}
function renderHome(app) {
  const live = activeLog();
  let h = topBar(`Hi, ${S.me.name}`, null, new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })) + `<div class="stack">`;
  if (S.me.isAdmin) { const lb = (S.me.settings || {}).lastBackup; if (!lb || Date.now() - lb > 30 * DAY) h += `<a class="notice warn" href="#me" style="text-decoration:none;color:inherit">${lb ? "It's been over a month since the last family backup." : "The family's data hasn't been backed up yet."} <b>Back up now →</b></a>`; }
  syncUpcoming();
  newBadges().forEach(b => h += `<a class="notice" href="#fitness" style="text-decoration:none;color:inherit;display:flex;gap:10px;align-items:center"><span style="font-size:26px">${b.icon}</span><span><b>New badge: ${esc(b.name)}</b><br><span class="small">${esc(b.how)}</span></span></a>`);
  try { if (isAdult()) h += morningCard(morningStatus(), false); } catch (e) { console.error(e); }
  if (live) h += `<a class="card link sess hi" href="#live"><span class="kind">${ICON.strength}</span><div class="meta grow"><div class="eyebrow">In progress since ${fmtTime(live.startedAt)}</div><h3>${esc(live.name)}</h3></div><span class="btn primary">Continue</span></a>`;
  const active = S.progs.filter(p => !p.archived);
  if (active.length) {
    h += `<section class="stack tight"><h2>Today's session</h2>${active.map(todayCards).join("")}</section>`;
    try { h += weekCard(); } catch (e) { console.error(e); }
    h += `<section class="stack tight"><h2>Your programmes</h2>`;
    active.forEach(p => {
      const w = progWeek(p), c = progCounts(p), rv = reviewInfo(p);
      const wtxt = w < 1 ? "Not started" : w > (p.weeks || 4) ? "Finished" : `Week ${w} of ${p.weeks || 4}${weekLabel(p, w) ? " · " + weekLabel(p, w) : ""}`;
      h += `<a class="card link stack tight" href="#prog-${esc(p.id)}"><div class="row between nowrap"><h3>${esc(p.name)}</h3><span class="pill">Review in ${plural(rv.days, "day")}</span></div><p class="small muted">${esc(wtxt)} · ${c.allDone} of ${c.total} sessions done</p><div class="bar"><i style="width:${Math.min(100, c.allDone / Math.max(1, c.total) * 100)}%"></i></div></a>`;
      const since = Math.round((dayStart(Date.now()) - progStart(p)) / DAY), every = (p.reviewEvery || 4) * 7;
      if (w >= 1 && (rv.days <= 3 || (since >= every && since % every < 3) || w > (p.weeks || 4))) h += `<a class="btn primary wide" href="#review-${esc(p.id)}">Review report: ${esc(p.name)}</a>`;
    });
    h += `</section>`;
  } else {
    h += `<div class="card flat empty stack"><h3>No programme yet</h3><p>Create your own, or import one Tiago or Claude has made for you.</p></div>`;
  }
  h += `<div class="row"><a class="btn" href="#edit-new">+ New programme</a><a class="btn" href="#import">Import a file</a><a class="btn ghost" href="#sess-free">Free session</a></div>
    <div class="row">${(S.me.settings || {}).icuKey ? `<button id="homeIcu">Get runs from Intervals.icu</button>` : ""}<a class="btn" href="#cardio">Log a run or other workout</a><a class="btn" href="#bench">Record benchmark tests</a><a class="btn" href="#pain">Log a niggle</a></div></div>`;
  app.innerHTML = h;
  const hi = $("#homeIcu"); if (hi) hi.onclick = () => icuSync(hi);
}

/* ---------------- PROGRAMME ---------------- */
let progWeekSel = {};
function renderProg(app, id) {
  const p = S.progs.find(x => x.id === id); if (!p) { location.hash = "home"; return; }
  const w = progWeek(p), weeks = p.weeks || 4, rv = reviewInfo(p), c = progCounts(p);
  const sel = progWeekSel[id] || Math.min(Math.max(1, w), weeks);
  const tp = todayPlan(p);
  const pick = tp.state === "on" ? (tp.missed[0] || tp.today[0] || null) : null;
  let h = topBar(p.name, "#home", w < 1 ? `Starts ${fmtDate(progStart(p))}` : w > weeks ? "Finished" : `Week ${w} of ${weeks}${weekLabel(p, w) ? " · " + weekLabel(p, w) : ""}`) + `<div class="stack">`;
  h += `<div class="stats">
    <div class="stat"><div class="eyebrow">Week</div><div class="v">${Math.max(0, Math.min(w, weeks))}<small> of ${weeks}</small></div></div>
    <div class="stat"><div class="eyebrow">Review</div><div class="v">${rv.days}<small> days</small></div><div class="tiny muted">${fmtDate(rv.date)}</div></div>
    <div class="stat"><div class="eyebrow">Done so far</div><div class="v">${c.done}<small> of ${c.planned}</small></div></div></div>`;
  h += pick ? `<a class="btn primary wide" href="${sessRoute(p, pick.sess, pick.week)}">Today's session: ${esc(pick.sess.name)}${pick.st === "missed" ? " (catch up)" : ""}</a>`
    : `<div class="notice">${tp.state === "on" ? (tp.next ? `Rest day. Next up: <b>${esc(tp.next.sess.name)}</b> on ${fmtDate(tp.next.date)}.` : "All done for this week.") : tp.state === "before" ? `Starts ${fmtDate(progStart(p))}.` : "Programme finished: time for the review."}</div>`;
  h += `<section class="stack tight"><div class="row between"><h2>Sessions</h2></div><div class="chips" role="group" aria-label="Week">${Array.from({ length: weeks }, (_, i) => `<button class="chip" data-w="${i + 1}" aria-pressed="${sel === i + 1}">Week ${i + 1}${i + 1 === w ? " ·  now" : ""}</button>`).join("")}</div>`;
  if (weekLabel(p, sel)) h += `<p class="small muted">${esc(weekLabel(p, sel))}</p>`;
  h += `<div class="list">`;
  const sch = schedule(p, sel);
  sch.forEach(i => h += sessCard(p, i, statusOf({ ...i, p }), true));
  (p.sessions || []).filter(s => !(s.days || []).length).forEach(s => h += sessCard(p, { sess: s, week: sel, date: 0 }, doneLog(p, s.key, sel) ? "done" : "any", true));
  h += `</div></section>`;
  h += `<div class="row"><a class="btn" href="#pprog-${esc(p.id)}">Programme progress</a><a class="btn" href="#edit-${esc(p.id)}">Edit programme</a></div>`;
  if (p.notes) h += `<details><summary>About this programme</summary><p class="small muted" style="margin-top:6px;white-space:pre-wrap">${esc(p.notes)}</p></details>`;
  h += `</div>`;
  app.innerHTML = h;
  $$("[data-w]").forEach(b => b.onclick = () => { progWeekSel[id] = +b.dataset.w; render(); });
}

/* ---------------- SESSION PREVIEW (+ Start) ---------------- */
/* What to aim for this time, from the last time this exercise was done. Double progression:
   once every set reaches the top of the rep range, go up a step; otherwise stay and add reps. */
function suggestFor(ex, prev) {
  if (!prev || !prev.sets.length) return null;
  const top = +ex.reps || 0, n = Math.max(1, +ex.sets || prev.sets.length), ps = prev.sets;
  const allTop = top > 0 && ps.length >= n && ps.every(x => x.reps >= top);
  if (ex.measure === "band" && !isAssisted(ex.name)) { const last = ps[ps.length - 1], i = BANDS.findIndex(b => b[0] === (last.band || "medium"));
    if (allTop && i < BANDS.length - 1) return { band: BANDS[i + 1][0], text: `You hit ${top} on every set last time: try the ${BANDS[i + 1][1].split(" (")[0].toLowerCase()} band.` };
    return allTop ? { text: "Every set at the top of the range with the heaviest band: slow the movement down or add a pause." } : { band: last.band, text: `Same band as last time; aim for ${top} on every set.` }; }
  if (ex.measure === "band") { const last = ps[ps.length - 1], i = BANDS.findIndex(b => b[0] === (last.band || "medium"));
    if (allTop && i > 0) return { band: BANDS[i - 1][0], text: `You hit ${top} on every set last time: try the ${BANDS[i - 1][1].split(" (")[0].toLowerCase()} ${BANDS[i - 1][0] === "none" ? "(no band)" : "band"}.` };
    return allTop ? { text: "Every set at the top of the range with no band: add a slow 3-second lowering." } : { band: last.band, text: `Same band as last time; aim for ${top} on every set.` }; }
  if (ex.measure === "secs") return allTop ? { reps: top + 5, text: `You held ${top} s on every set: try ${top + 5} s.` } : null;
  const w = Math.max(...ps.map(x => x.weight || 0));
  if (!(w > 0)) return allTop ? { text: `You hit ${top} on every set last time: add 2 reps, or slow the lowering to 3 seconds.` } : null;
  if (allTop) { const step = w >= 10 ? 2.5 : 1, nw = Math.round((w + step) * 10) / 10; return { weight: nw, text: `You hit ${top} reps on every set at ${fmtNum(w, 2)} kg: try ${fmtNum(nw, 2)} kg. Drop back if your form slips.` }; }
  return { weight: w, text: `Stay at ${fmtNum(w, 2)} kg until every set reaches ${top} reps.` };
}
function lastFor(name, excludeId) {
  for (const l of S.logs) { if (l.id === excludeId || l.status === "active") continue; const sets = (l.sets || []).filter(s => s.exName === name); if (sets.length) return { log: l, sets }; }
  return null;
}
function renderSessPreview(app, arg) {
  if (arg === "free") {
    app.innerHTML = topBar("Free session", "#home") + `<div class="stack"><p class="muted">A session that isn't part of a programme. Add exercises as you go.</p><button class="primary wide" id="go">Start free session</button><button class="wide" id="goRow">Log a row by hand</button></div>`;
    $("#go").onclick = () => startStrength(null, null, null); $("#goRow").onclick = () => location.hash = "rowform-free"; return;
  }
  const [pid, key, wk] = arg.split("~"); const p = S.progs.find(x => x.id === pid); const s = p && (p.sessions || []).find(x => x.key === key);
  if (!s) { location.hash = "home"; return; }
  const week = +wk || 1, wd = weekDef(s, week); const it = schedule(p, week).find(i => i.sess.key === key);
  const done = doneLog(p, key, week);
  let h = topBar(s.name, "#prog-" + p.id, `${p.name} · Week ${week}${it ? " · " + fmtDate(it.date) : ""}`) + `<div class="stack">`;
  if (s.focus) h += `<p class="muted">${esc(s.focus)}</p>`;
  if (done) h += `<a class="notice" href="#log-${esc(done.id)}" style="text-decoration:none;color:inherit">Done on ${fmtDate(done.startedAt)}. <b>See the session →</b></a>`;
  if (wd.notes) h += `<div class="notice">${esc(wd.notes)}</div>`;
  if (s.kind === "run") {
    h += `<section class="card stack"><h2>${esc(wd.title || s.name)}</h2><ol class="steps" style="margin:0">${(wd.steps || []).map(x => `<li>${esc(x)}</li>`).join("")}</ol>${wd.km ? `<p class="small muted">About ${fmtNum(wd.km, 1)} km.</p>` : ""}</section>`;
    if (wd.icu) h += `<details class="card"><summary>Workout for Intervals.icu / Garmin</summary><div class="stack" style="margin-top:8px"><pre id="icuText" style="white-space:pre-wrap;font-family:var(--mono);font-size:12px;background:var(--sunk);padding:10px;border-radius:8px;margin:0">${esc(wd.icu)}</pre><button id="icuCopy">Copy workout</button><p class="tiny muted">In Intervals.icu, open the day in the calendar, add a workout, and paste this into the workout text. It goes to the watch automatically.</p></div></details>`;
    const k = (S.me.settings || {}).icuKey;
    h += `<div class="sticky-foot stack tight">${k ? `<button class="primary wide" id="icuSync">Get my runs from Intervals.icu</button>` : ""}<a class="btn ${k ? "" : "primary "}wide" href="#cardio-${esc(p.id)}~${esc(key)}~${week}">Log this run by hand</a></div>`;
  } else if (s.kind === "row") {
    h += `<div class="card"><div class="tablewrap"><table><thead><tr><th>Part</th><th>Time</th><th>Heart rate</th><th>Rate</th></tr></thead><tbody>${(wd.parts || []).map(x => `<tr><td><b>${esc(x.part)}</b></td><td>${esc(x.time)}</td><td>${esc(x.hr)}</td><td>${esc(x.rate)}</td></tr>`).join("")}</tbody></table></div></div>`;
    h += `<p class="small muted">Row on the machine with Ergzone running, then bring the result in: import the Ergzone file (ask Claude to "sync my rows"), or type it in.</p>`;
    h += `<div class="sticky-foot stack tight"><a class="btn primary wide" href="#rowform-${esc(p.id)}~${esc(key)}~${week}">Log this row by hand</a><a class="btn wide" href="#import">Import Ergzone file</a></div>`;
  } else {
    h += `<div class="list">${(s.exercises || []).map(ex => {
      const t = { ...(wd.ex || {})[ex.id] }; const prev = lastFor(ex.name);
      return `<div class="card stack tight"><div class="row between nowrap"><h3>${esc(ex.name)}</h3><span class="target">${esc(targetText(ex, t))}</span></div>${ex.note || t.note ? `<p class="small muted">${esc([ex.note, t.note].filter(Boolean).join(" "))}</p>` : ""}${prev ? `<p class="small">Last time: ${prev.sets.map(setText).map(esc).join(", ")}</p>` : ""}</div>`;
    }).join("")}</div>`;
    const live = activeLog();
    h += `<div class="sticky-foot">${live ? `<a class="btn wide" href="#live">Finish "${esc(live.name)}" first</a>` : `<button class="primary wide" id="start">Start session</button>`}</div>`;
  }
  h += `</div>`;
  app.innerHTML = h;
  const st = $("#start"); if (st) st.onclick = () => startStrength(p, s, week);
  const cp = $("#icuCopy"); if (cp) cp.onclick = async () => { try { await navigator.clipboard.writeText(wd.icu); toast("Copied"); } catch { const r = document.createRange(); r.selectNodeContents($("#icuText")); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); toast("Selected: tap Copy"); } };
  const sy = $("#icuSync"); if (sy) sy.onclick = () => icuSync(sy);
}
function startStrength(p, s, week) {
  if (activeLog()) { location.hash = "live"; return; }
  let exercises = [], notes = "";
  if (s) {
    const wd = weekDef(s, week); notes = wd.notes || "";
    exercises = (s.exercises || []).map(ex => { const t = (wd.ex || {})[ex.id] || {}; return { id: ex.id, name: ex.name, measure: ex.measure || "reps", note: [ex.note, t.note].filter(Boolean).join(" "), sets: t.sets || 3, reps: t.reps || 10, repsFrom: t.repsFrom || 0, weight: t.weight || 0, rest: t.rest || 90 }; });
  }
  const log = { id: uid(), kind: "strength", status: "active", programmeId: p ? p.id : "", planName: p ? p.name : "", sessionKey: s ? s.key : "", week: week || 0, name: s ? s.name : "Free session", startedAt: Date.now(), endedAt: 0, exercises, sets: [], hr: [], hrT0: 0, notes: "", sessionNotes: notes };
  saveLog(log); location.hash = "live"; requestWake();
}
let wake = null;
async function requestWake() { try { if ("wakeLock" in navigator) wake = await navigator.wakeLock.request("screen"); } catch { } }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.loaded && activeLog()) requestWake(); });

/* ---------------- LIVE LOGGER ---------------- */
const draft = {};
function renderLive(app) {
  const log = activeLog(); if (!log) { location.hash = "home"; return; }
  const sets = log.sets || []; const lastSet = sets.length ? sets.reduce((a, b) => a.t > b.t ? a : b) : null;
  let h = topBar(log.name, "#home", `${log.planName ? log.planName + " · " : ""}${log.week ? "Week " + log.week + " · " : ""}started ${fmtTime(log.startedAt)}`) + `<div class="stack">`;
  h += `<div class="row between"><span class="small muted">Elapsed</span><span class="pill live num" id="elapsed">0:00</span></div>`;
  if (log.sessionNotes) h += `<details class="notice" style="border:0;padding:10px 12px"><summary style="min-height:0;color:inherit">Warm-up and notes</summary><p class="small" style="margin-top:6px">${esc(log.sessionNotes)}</p></details>`;
  if (lastSet) { const ex = (log.exercises || []).find(e => e.id === lastSet.exId); const rest = ex && ex.rest ? ex.rest : 0;
    h += `<div class="restbar" id="restbar" data-t="${lastSet.t}" data-rest="${rest}"><div><div class="small">Rest${rest ? ` · target ${fmtDur(rest)}` : ""}</div><div class="clock" id="restclock">0:00</div></div><div class="small" style="text-align:right">Last: ${esc(lastSet.exName)}<br>${esc(setText(lastSet))}</div></div>`; }
  (log.exercises || []).forEach(ex => {
    const mine = sets.filter(s => s.exId === ex.id), prev = lastFor(ex.name, log.id), sug = suggestFor(ex, prev);
    const lastBand = mine.length ? mine[mine.length - 1].band : sug && sug.band ? sug.band : prev ? prev.sets[prev.sets.length - 1].band : null;
    const d = draft[ex.id] || { b: lastBand || "medium", w: mine.length ? mine[mine.length - 1].weight : sug && sug.weight ? sug.weight : (prev ? prev.sets[prev.sets.length - 1].weight : ex.weight || 0), r: mine.length ? mine[mine.length - 1].reps : sug && sug.reps ? sug.reps : ex.reps || 0 };
    draft[ex.id] = d; const done = ex.sets && mine.length >= ex.sets; const tm = isTimed(ex);
    h += `<div class="card ex" id="ex-${esc(ex.id)}">
      <div class="ex-head"><div class="grow"><h3>${esc(ex.name)}</h3><div class="target">${esc(targetText(ex))}</div>${ex.note ? `<div class="small muted">${esc(ex.note)}</div>` : ""}${prev ? `<div class="small">Last time: ${prev.sets.map(setText).map(esc).join(", ")}</div>` : ""}${sug && !mine.length ? `<div class="small" style="color:var(--accent)">➜ ${esc(sug.text)}</div>` : ""}</div>${done ? `<span class="pill good">Done</span>` : `<span class="pill num">${mine.length}/${ex.sets || "–"}</span>`}</div>
      ${mine.length ? `<div>${mine.map((s, i) => `<div class="setline"><span class="n">${i + 1}</span><span class="num">${esc(setText(s))}</span><span class="when">${fmtTime(s.t)}</span><button class="ghost danger" data-del="${esc(s.id)}" aria-label="Delete set ${i + 1}">Delete</button></div>`).join("")}</div>` : ""}
      <div class="entry">
        ${ex.measure === "band" ? `<label class="f">Band<select id="b-${esc(ex.id)}" style="min-height:48px">${BANDS.map(x => `<option value="${x[0]}" ${x[0] === (d.b || "medium") ? "selected" : ""}>${esc(bandLabel(x, isAssisted(ex.name)))}</option>`).join("")}</select></label>` : `<label class="f">Weight (kg)${tm ? ", optional" : ""}<div class="step"><button data-adj="${esc(ex.id)}|w|-2.5" aria-label="Less weight">−</button><input id="w-${esc(ex.id)}" inputmode="decimal" value="${d.w || 0}" aria-label="Weight in kg"><button data-adj="${esc(ex.id)}|w|2.5" aria-label="More weight">+</button></div></label>`}
        <label class="f">${tm ? "Seconds" : "Reps"}<div class="step"><button data-adj="${esc(ex.id)}|r|${tm ? -5 : -1}" aria-label="Fewer">−</button><input id="r-${esc(ex.id)}" inputmode="numeric" value="${d.r || 0}" aria-label="${tm ? "Seconds" : "Reps"}"><button data-adj="${esc(ex.id)}|r|${tm ? 5 : 1}" aria-label="More">+</button></div></label>
        <button class="primary go" data-log="${esc(ex.id)}">Log set ${mine.length + 1}</button>
      </div></div>`;
  });
  h += `<details class="card" style="border-top:1px solid var(--line)"><summary>Add an exercise</summary><div class="stack" style="margin-top:10px">
    <label class="f">Exercise name<input id="nxName" placeholder="e.g. Farmer's carry"></label>
    <div class="row nowrap"><label class="f grow">Sets<input id="nxSets" inputmode="numeric" value="3"></label><label class="f grow">Reps<input id="nxReps" inputmode="numeric" value="10"></label><label class="f grow">kg<input id="nxW" inputmode="decimal" value="0"></label></div>
    <button id="nxGo">Add to this session</button></div></details>`;
  h += `<label class="f">Notes<textarea id="logNotes" style="font-family:var(--body);font-size:14px;min-height:70px" placeholder="How it felt, niggles, swaps">${esc(log.notes || "")}</textarea></label>`;
  h += cooldownCard(log);
  h += `<button class="pulse wide" id="finish">Finish session</button><p class="small muted">After finishing, end the workout on your watch too, then add the heart rate.</p><button class="ghost danger" id="discard">Discard this session</button></div>`;
  app.innerHTML = h;
  $$("[data-adj]").forEach(b => b.onclick = () => { const [id, k, delta] = b.dataset.adj.split("|"); const inp = $(`#${k}-${CSS.escape(id)}`); let v = parseFloat(inp.value) || 0; v = Math.max(0, Math.round((v + parseFloat(delta)) * 100) / 100); inp.value = v; draft[id][k] = v; });
  $$(".step input").forEach(inp => inp.oninput = () => { const k = inp.id[0], id = inp.id.slice(2); draft[id][k] = parseFloat(inp.value) || 0; });
  $$("[data-log]").forEach(b => b.onclick = () => {
    const ex = log.exercises.find(e => e.id === b.dataset.log);
    const wEl = $(`#w-${CSS.escape(ex.id)}`), bEl = $(`#b-${CSS.escape(ex.id)}`); const w = wEl ? parseFloat(wEl.value) || 0 : 0, r = parseFloat($(`#r-${CSS.escape(ex.id)}`).value) || 0;
    if (r <= 0) return toast(isTimed(ex) ? "Enter the seconds first." : "Enter the reps first.");
    const set = { id: uid(), exId: ex.id, exName: ex.name, measure: ex.measure || "reps", weight: w, reps: r, t: Date.now() };
    if (bEl) { set.band = bEl.value; draft[ex.id].b = bEl.value; }
    log.sets.push(set);
    saveLog(log); toast("Set logged"); render();
  });
  $$("[data-del]").forEach(b => confirmBtn(b, "Sure?", () => { log.sets = log.sets.filter(s => s.id !== b.dataset.del); saveLog(log); render(); }));
  $("#nxGo").onclick = () => { const name = $("#nxName").value.trim(); if (!name) return toast("Give the exercise a name.");
    log.exercises.push({ id: uid(), name, sets: parseInt($("#nxSets").value) || 3, reps: parseInt($("#nxReps").value) || 10, weight: parseFloat($("#nxW").value) || 0, rest: 90, measure: "reps" }); saveLog(log); render(); };
  let nt; $("#logNotes").oninput = e => { clearTimeout(nt); nt = setTimeout(() => { log.notes = e.target.value; saveLog(log); }, 800); };
  $("#finish").onclick = () => { log.notes = $("#logNotes").value; log.status = "done"; log.endedAt = Date.now(); saveLog(log); try { wake && wake.release(); } catch { } location.hash = "log-" + log.id; };
  confirmBtn($("#discard"), "Tap again to discard", () => { deleteLog(log.id); location.hash = "home"; });
  const tick = () => { const el = $("#elapsed"); if (el) el.textContent = fmtDur((Date.now() - log.startedAt) / 1000); const rb = $("#restbar"); if (!rb) return; const s = (Date.now() - Number(rb.dataset.t)) / 1000, rest = Number(rb.dataset.rest); $("#restclock").textContent = fmtDur(s); rb.classList.toggle("over", rest > 0 && s > rest); };
  tick(); restTick = setInterval(tick, 1000);
  bindCooldown(log);
}

/* ---------------- COOL-DOWN ---------------- */
const STRETCHES = [
  { id: "ham", name: "Hamstrings", how: "Sit with legs straight and reach towards your toes. Keep your back long.", sides: 1 },
  { id: "hipflex", name: "Hip flexors", how: "Half-kneeling lunge. Tuck your hips under and shift gently forward.", sides: 2 },
  { id: "glute", name: "Glutes (figure-four)", how: "On your back, cross one ankle over the other knee and pull that leg towards you.", sides: 2 },
  { id: "quad", name: "Quads", how: "Stand tall, hold your ankle behind you, knees together. Hold the rack for balance.", sides: 2 },
  { id: "chest", name: "Chest and shoulders (doorway)", how: "Forearms on a doorframe at shoulder height, step through until the chest opens.", sides: 1 },
  { id: "back", name: "Upper back (child's pose)", how: "Kneel, sit back towards your heels and reach your arms forward.", sides: 1 }
];
const CD_SECS = 30;
let cdTimer = null, cdAudio = null;
function cdSteps() { const out = []; STRETCHES.forEach(s => { if (s.sides === 2) { out.push({ s, side: "Left side" }); out.push({ s, side: "Right side" }); } else out.push({ s, side: "" }); }); return out; }
function cooldownCard(log) {
  const done = (log.cooldown && log.cooldown.done) || [];
  const total = cdSteps().length * CD_SECS;
  return `<section class="card stack" id="cdCard"><div class="row between"><h3>Cool-down stretches</h3><span class="pill num" id="cdCount">${done.length}/${STRETCHES.length}</span></div>
    <p class="small muted">30 seconds each, both sides where it says so: about ${Math.round(total / 60)} minutes. Gentle stretch only, never pain. Skip any stretch that hurts a joint.</p>
    <div id="cdNow" class="stack tight" hidden><div class="eyebrow" id="cdSide"></div><h2 id="cdName"></h2><p class="small" id="cdHow"></p><div class="row between nowrap"><span class="num" id="cdClock" style="font-size:40px;font-family:var(--mono)">0:30</span><div class="row nowrap"><button id="cdPause">Pause</button><button id="cdSkip">Skip</button></div></div><div class="bar"><i id="cdBar" style="width:0%"></i></div></div>
    <div class="list" id="cdList">${STRETCHES.map(s => `<label class="row nowrap small" style="gap:10px;align-items:flex-start"><input type="checkbox" data-cd="${s.id}" ${done.includes(s.id) ? "checked" : ""} style="width:auto;min-height:0;margin-top:3px"><span><b>${esc(s.name)}</b>${s.sides === 2 ? " · each side" : ""}<br><span class="muted">${esc(s.how)}</span></span></label>`).join("")}</div>
    <button class="primary wide" id="cdStart">${done.length ? "Restart cool-down timer" : "Start cool-down timer"}</button></section>`;
}
function cdBeep() { try { cdAudio = cdAudio || new (window.AudioContext || window.webkitAudioContext)(); const o = cdAudio.createOscillator(), g = cdAudio.createGain(); o.frequency.value = 880; g.gain.value = .15; o.connect(g); g.connect(cdAudio.destination); o.start(); o.stop(cdAudio.currentTime + .25); } catch { } try { navigator.vibrate && navigator.vibrate(200); } catch { } }
function bindCooldown(log) {
  const mark = (id, on) => { log.cooldown = log.cooldown || { done: [] }; const d = new Set(log.cooldown.done); on ? d.add(id) : d.delete(id); log.cooldown.done = STRETCHES.map(s => s.id).filter(x => d.has(x)); saveLog(log);
    const c = $("#cdCount"); if (c) c.textContent = `${log.cooldown.done.length}/${STRETCHES.length}`; const box = $(`[data-cd="${id}"]`); if (box) box.checked = on; };
  $$("[data-cd]").forEach(b => b.onchange = () => mark(b.dataset.cd, b.checked));
  const steps = cdSteps(); let i = 0, left = CD_SECS, paused = false;
  const show = () => { const st = steps[i]; $("#cdNow").hidden = false; $("#cdName").textContent = st.s.name; $("#cdSide").textContent = `${i + 1} of ${steps.length}${st.side ? " · " + st.side : ""}`; $("#cdHow").textContent = st.s.how; $("#cdClock").textContent = fmtDur(left); $("#cdBar").style.width = `${(CD_SECS - left) / CD_SECS * 100}%`; };
  const finish = () => { clearInterval(cdTimer); cdTimer = null; $("#cdNow").hidden = true; $("#cdStart").textContent = "Cool-down done ✓"; toast("Cool-down done. Tap Finish session."); };
  const next = () => { const st = steps[i]; if (!st.side || st.side === "Right side") mark(st.s.id, true); i++; left = CD_SECS; cdBeep(); if (i >= steps.length) return finish(); show(); };
  $("#cdStart").onclick = () => { clearInterval(cdTimer); i = 0; left = CD_SECS; paused = false; $("#cdPause").textContent = "Pause"; cdBeep(); requestWake(); show();
    cdTimer = setInterval(() => { if (paused) return; left--; if (left <= 0) next(); else show(); }, 1000); };
  $("#cdPause").onclick = () => { paused = !paused; $("#cdPause").textContent = paused ? "Resume" : "Pause"; };
  $("#cdSkip").onclick = () => { left = CD_SECS; i++; if (i >= steps.length) { clearInterval(cdTimer); cdTimer = null; $("#cdNow").hidden = true; return; } show(); };
}

/* ---------------- BACKUP ---------------- */
async function familyBackup(btn) {
  const label = btn.textContent; btn.disabled = true; btn.textContent = "Preparing…";
  try {
    const data = await api("fit_export_all", { p_token: S.token });
    const name = `set-and-pulse-backup-${dayKey(Date.now())}.json`;
    const file = new File([JSON.stringify(data)], name, { type: "application/json" });
    let saved = false;
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: "Set & Pulse backup" }); saved = true; } catch (e) { if (e.name === "AbortError") { btn.disabled = false; btn.textContent = label; return; } }
    }
    if (!saved) { const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); }
    saveSettings({ ...(S.me.settings || {}), lastBackup: Date.now() });
    toast(`Backup ready: ${plural(data.logs.length, "session")}, ${plural(data.programmes.length, "programme")}. Choose Save to Files.`);
    render();
  } catch (e) { toast(e.offline ? "No connection." : e.message === "Could not find the function public.fit_export_all(p_token) in the schema cache" || /fit_export_all/.test(e.message) ? "Run the backup script in Supabase first." : e.message); }
  btn.disabled = false; btn.textContent = label;
}
let restoreData = null;
async function familyRestore(text) {
  const msg = $("#bkMsg");
  try { restoreData = JSON.parse(text); if (restoreData.format !== "setpulse-backup") throw new Error(); } catch { msg.textContent = "That file isn't a Set & Pulse backup."; msg.style.color = "var(--pulse)"; return; }
  msg.style.color = ""; msg.innerHTML = `Backup from ${esc(fmtDate(Date.parse(restoreData.exportedAt)))}: ${plural(restoreData.logs.length, "session")}, ${plural(restoreData.programmes.length, "programme")}. Restoring adds anything missing and puts back the saved versions. It never deletes anything. <button id="bkConfirm" class="pulse" style="margin-top:6px">Restore now</button>`;
  $("#bkConfirm").onclick = async () => { try { const r = await api("fit_restore_all", { p_token: S.token, p_backup: restoreData }); msg.textContent = `Restored ${plural(r.logs, "session")} and ${plural(r.programmes, "programme")}. Reloading…`; S.loaded = false; setTimeout(() => location.reload(), 1200); } catch (e) { msg.textContent = e.message; msg.style.color = "var(--pulse)"; } };
}

/* ---------------- INTERVALS.ICU ---------------- */
function matchRun(t) {
  const day = dayStart(t);
  for (const p of S.progs) { const w = progWeek(p, t); if (w < 1 || w > (p.weeks || 4)) continue;
    const sch = schedule(p, w).filter(i => i.sess.kind === "run");
    const same = sch.find(i => i.date === day && !doneLog(p, i.sess.key, w)); if (same) return { p, s: same.sess, w };
    const open = sch.find(i => !i.sess.optional && !doneLog(p, i.sess.key, w) && i.date <= day + DAY && i.date >= day - 3 * DAY); if (open) return { p, s: open.sess, w }; }
  return null;
}
async function icuSync(btn) {
  const key = (S.me.settings || {}).icuKey; if (!key) return toast("Add your Intervals.icu API key under Me first.");
  const label = btn.textContent; btn.disabled = true; btn.textContent = "Getting runs…";
  const auth = { Authorization: "Basic " + btoa("API_KEY:" + key) };
  try {
    const oldest = dayKey(Date.now() - 21 * DAY), newest = dayKey(Date.now() + DAY);
    const res = await fetch(`https://intervals.icu/api/v1/athlete/0/activities?oldest=${oldest}&newest=${newest}`, { headers: auth });
    if (res.status === 401 || res.status === 403) throw new Error("Intervals.icu didn't accept the API key. Check it under Me.");
    if (!res.ok) throw new Error("Intervals.icu answered with an error (" + res.status + ").");
    const acts = (await res.json()).filter(a => /run/i.test(a.type || ""));
    let added = 0;
    for (const a of acts) {
      const id = "icu-" + a.id; if (S.logs.find(l => l.id === id)) continue;
      const t = Date.parse(a.start_date || a.start_date_local); const secs = Math.round(a.moving_time || a.elapsed_time || 0); if (!t || !secs) continue;
      const m = matchRun(t);
      const log = { id, kind: "cardio", status: "done", programmeId: m ? m.p.id : "", planName: m ? m.p.name : "", sessionKey: m ? m.s.key : "", week: m ? m.w : 0, name: m ? (weekDef(m.s, m.w).title || m.s.name) : (a.name || "Run"),
        startedAt: t, endedAt: t + Math.round(a.elapsed_time || secs) * 1000, sets: [], exercises: [], hr: [], hrT0: 0, notes: "",
        cardio: { type: "Run", seconds: secs, km: Math.round((a.distance || 0) / 10) / 100, avgHr: Math.round(a.average_heartrate || 0), maxHr: Math.round(a.max_heartrate || 0), source: "Intervals.icu" } };
      try { // heart rate through the run, every 5 s
        const sr = await fetch(`https://intervals.icu/api/v1/activity/${encodeURIComponent(a.id)}/streams.json?types=time,heartrate`, { headers: auth });
        if (sr.ok) { const streams = await sr.json(); const T = (streams.find(x => x.type === "time") || {}).data || [], H = (streams.find(x => x.type === "heartrate") || {}).data || []; const flat = []; let last = -5;
          for (let i = 0; i < Math.min(T.length, H.length); i++) if (H[i] > 0 && T[i] - last >= 5) { flat.push(T[i], Math.round(H[i])); last = T[i]; }
          if (flat.length > 4) { log.hrT0 = t; log.hr = flat; } }
      } catch { }
      saveLog(log); added++;
    }
    toast(added ? `${plural(added, "run")} added` : "No new runs in the last 3 weeks"); render();
  } catch (e) { toast(e.message === "Failed to fetch" ? "Couldn't reach Intervals.icu. Check your connection." : e.message); }
  btn.disabled = false; btn.textContent = label;
}

/* ---------------- ROW FORM ---------------- */
function renderRowForm(app, arg) {
  let p = null, s = null, week = 0, date = Date.now();
  if (arg !== "free") { const [pid, key, wk] = arg.split("~"); p = S.progs.find(x => x.id === pid); s = p && (p.sessions || []).find(x => x.key === key); week = +wk || 0;
    const it = p && schedule(p, week).find(i => i.sess.key === key); if (it && it.date <= Date.now()) date = it.date + (Date.now() - dayStart(Date.now())); }
  const wd = s ? weekDef(s, week) : null; const mins = wd && wd.minutes ? wd.minutes : 25;
  const d0 = new Date(date);
  app.innerHTML = topBar(s ? s.name : "Log a row", s ? sessRoute(p, s, week) : "#home", s ? `${p.name} · Week ${week}` : "Not in a programme") + `<form class="stack" id="rf">
    <div class="row nowrap"><label class="f grow">Date<input type="date" id="rfDate" value="${dayKey(date)}"></label><label class="f grow">Start time<input type="time" id="rfTime" value="${String(d0.getHours()).padStart(2, "0")}:${String(d0.getMinutes()).padStart(2, "0")}"></label></div>
    <div class="row nowrap"><label class="f grow">Minutes<input id="rfMin" inputmode="numeric" value="${mins}"></label><label class="f grow">Seconds<input id="rfSec" inputmode="numeric" value="0"></label><label class="f grow">Distance (m)<input id="rfDist" inputmode="numeric" placeholder="e.g. 2230"></label></div>
    <div class="row nowrap"><label class="f grow">Avg stroke rate<input id="rfSpm" inputmode="numeric" placeholder="spm"></label><label class="f grow">Avg HR<input id="rfHr" inputmode="numeric" placeholder="bpm"></label><label class="f grow">Max HR<input id="rfMax" inputmode="numeric" placeholder="bpm"></label></div>
    <label class="f">Notes<textarea id="rfNotes" style="font-family:var(--body);font-size:14px;min-height:60px"></textarea></label>
    <button class="primary wide" type="submit">Save row</button>
    <p class="small muted">You can add the full heart rate afterwards from your watch, on the row's page.</p></form>`;
  $("#rf").onsubmit = e => {
    e.preventDefault();
    const [y, m, d] = $("#rfDate").value.split("-").map(Number), [hh, mm] = ($("#rfTime").value || "12:00").split(":").map(Number);
    const start = new Date(y, m - 1, d, hh, mm).getTime(), secs = (parseInt($("#rfMin").value) || 0) * 60 + (parseInt($("#rfSec").value) || 0);
    if (!secs) return toast("Enter how long you rowed.");
    const log = { id: uid(), kind: "row", status: "done", programmeId: p ? p.id : "", planName: p ? p.name : "", sessionKey: s ? s.key : "", week, name: s ? s.name : "Row", startedAt: start, endedAt: start + secs * 1000, sets: [], exercises: [], hr: [], hrT0: 0, notes: $("#rfNotes").value,
      row: { source: "manual", distance: parseFloat($("#rfDist").value) || 0, seconds: secs, avgSpm: parseFloat($("#rfSpm").value) || 0, avgHr: parseFloat($("#rfHr").value) || 0, maxHr: parseFloat($("#rfMax").value) || 0 } };
    saveLog(log); toast("Row saved"); location.hash = "log-" + log.id;
  };
}

/* ---------------- IMPORT ---------------- */
function matchRow(r) {
  const day = dayStart(r.startedAt);
  for (const p of S.progs) {
    const w = progWeek(p, r.startedAt); if (w < 1 || w > (p.weeks || 4)) continue;
    const sch = schedule(p, w).filter(i => i.sess.kind === "row");
    const same = sch.find(i => i.date === day && !doneLog(p, i.sess.key, w));
    if (same) return { p, s: same.sess, w };
    const open = sch.find(i => !doneLog(p, i.sess.key, w) && i.date <= day + DAY);
    if (open) return { p, s: open.sess, w };
  }
  return null;
}
function importData(obj) {
  const out = { rows: [], progs: [], skipped: 0 };
  if (!obj || obj.format !== "setpulse-import") throw new Error("This isn't a Set & Pulse file.");
  (obj.programmes || []).forEach(pr => { if (!pr.id || !pr.sessions) return; saveProg(pr); out.progs.push(pr); });
  (obj.rows || []).sort((a, b) => a.startedAt - b.startedAt).forEach(r => {
    const id = "erg-" + (r.extId || uid());
    if (S.logs.find(l => l.id === id)) { out.skipped++; return; }
    const m = matchRow(r);
    const log = { id, kind: "row", status: "done", programmeId: m ? m.p.id : "", planName: m ? m.p.name : "", sessionKey: m ? m.s.key : "", week: m ? m.w : 0, name: m ? m.s.name : (r.title || "Row"), startedAt: r.startedAt, endedAt: r.startedAt + r.seconds * 1000, sets: [], exercises: [], hrT0: r.startedAt, hr: r.hr || [], notes: "",
      row: { source: r.source || "Ergzone", extId: r.extId, title: r.title, distance: r.distance, seconds: r.seconds, avgSpm: r.avgSpm, avgHr: r.avgHr, maxHr: r.maxHr, calories: r.calories, spm: r.spm || [], dist: r.dist || [], rests: r.rests || [] } };
    saveLog(log); out.rows.push(log);
  });
  return out;
}
function renderImport(app) {
  app.innerHTML = topBar("Import a file", "#home") + `<div class="stack">
    <p class="muted">For rowing sessions from Ergzone, or a programme someone made for you. Claude checks Ergzone twice a day (12:41 and 21:41) and sends you a file when there's a new row. You can also ask Claude to "sync my rows" any time.</p>
    <label class="btn primary wide">Choose file<input type="file" id="impFile" accept=".json,application/json,text/plain" hidden></label>
    <details><summary>Or paste the file's contents</summary><div class="stack" style="margin-top:8px"><textarea id="impText" placeholder='{"format":"setpulse-import", ...}'></textarea><button id="impGo">Import</button></div></details>
    <div id="impOut"></div></div>`;
  const run = text => {
    try {
      const r = importData(JSON.parse(text));
      $("#impOut").innerHTML = `<div class="card stack"><h3>Imported</h3>${r.progs.map(p => `<a href="#prog-${esc(p.id)}">Programme: ${esc(p.name)}</a>`).join("")}${r.rows.map(l => { const rr = rowRecovery(l); return `<a href="#log-${esc(l.id)}">${esc(l.name)} · ${fmtDate(l.startedAt)}${l.week ? " · Week " + l.week : " · not matched to a programme"}</a>${rr ? `<p class="small">Heart rate recovery: −${fmtNum(rr.d1)} bpm after 1 min${rr.d3 != null ? `, −${fmtNum(rr.d3)} after 3 min` : ""}. Added to your Fitness benchmarks.</p>` : ""}`; }).join("")}${r.skipped ? `<p class="small muted">${plural(r.skipped, "row")} already in your log, skipped.</p>` : ""}${!r.rows.length && !r.progs.length && !r.skipped ? "<p>Nothing to import in that file.</p>" : ""}</div>`;
    } catch (e) { $("#impOut").innerHTML = `<div class="notice warn">${esc(e.message.startsWith("Unexpected") ? "That file couldn't be read. Make sure it's the whole file from Claude." : e.message)}</div>`; }
  };
  $("#impFile").onchange = e => { const f = e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => run(String(rd.result)); rd.readAsText(f); };
  $("#impGo").onclick = () => run($("#impText").value);
}

/* ---------------- LOG DETAIL ---------------- */
function sessFor(log) { const p = S.progs.find(x => x.id === log.programmeId); const s = p && (p.sessions || []).find(x => x.key === log.sessionKey); return { p, s }; }
function renderLog(app, id) {
  const log = S.logs.find(l => l.id === id);
  if (!log) { app.innerHTML = topBar("Session", "#history") + `<div class="card empty">That session isn't in your log.</div>`; return; }
  if (log.status === "active") { location.hash = "live"; return; }
  if (log.kind === "bench") { location.hash = "bench-" + log.id; return; }
  const { p, s } = sessFor(log); const target = s && s.targetHr;
  const end = log.endedAt || (log.sets || []).reduce((a, x) => Math.max(a, x.t), log.startedAt);
  const st = hrStats(log, target), row = log.row;
  let h = topBar(log.name, "#history", `${log.planName ? log.planName + " · " : ""}${log.week ? "Week " + log.week + " · " : ""}${fmtDate(log.startedAt)}, ${fmtTime(log.startedAt)}`) + `<div class="stack">`;
  if (log.cardio) {
    const c = log.cardio;
    h += `<div class="stats"><div class="stat"><div class="eyebrow">Time</div><div class="v num">${fmtDur(c.seconds)}</div></div>${c.km ? `<div class="stat"><div class="eyebrow">Distance</div><div class="v">${fmtNum(c.km, 2)}<small> km</small></div></div><div class="stat"><div class="eyebrow">Pace</div><div class="v num">${paceKm(c.seconds, c.km)}<small> /km</small></div></div>` : ""}<div class="stat"><div class="eyebrow">Avg HR</div><div class="v" style="color:var(--pulse)">${fmtNum(st ? st.avg : c.avgHr)}<small> bpm</small></div></div>${st ? `<div class="stat"><div class="eyebrow">Effort</div><div class="v">${fmtNum(st.trimp)}<small> pts</small></div></div>` : ""}</div>`;
  } else if (row) {
    h += `<div class="stats">
      <div class="stat"><div class="eyebrow">Time</div><div class="v num">${fmtDur(row.seconds)}</div></div>
      <div class="stat"><div class="eyebrow">Distance</div><div class="v">${fmtNum(row.distance)}<small> m</small></div></div>
      <div class="stat"><div class="eyebrow">Avg rate</div><div class="v">${fmtNum(row.avgSpm)}<small> spm</small></div></div>
      <div class="stat"><div class="eyebrow">Avg HR</div><div class="v" style="color:var(--pulse)">${fmtNum(st ? st.avg : row.avgHr)}<small> bpm</small></div></div>
      <div class="stat"><div class="eyebrow">Max HR</div><div class="v">${fmtNum(st ? st.peak : row.maxHr)}<small> bpm</small></div></div>
      ${st && st.inTarget != null ? `<div class="stat"><div class="eyebrow">In target</div><div class="v">${fmtNum(st.inTarget * 100)}<small>%</small></div><div class="tiny muted">${target[0]}–${target[1]} bpm</div></div>` : ""}
      ${st ? `<div class="stat"><div class="eyebrow">Effort</div><div class="v">${fmtNum(st.trimp)}<small> pts</small></div></div>` : ""}</div>`;
    const rr = rowRecovery(log);
    if (rr) h += `<section class="card stack"><h3>Recovery after the last hard effort</h3><div class="stats"><div class="stat"><div class="eyebrow">At the end</div><div class="v">${fmtNum(rr.start)}<small> bpm</small></div></div><div class="stat"><div class="eyebrow">After 1 min</div><div class="v" style="color:var(--good)">−${fmtNum(rr.d1)}<small> bpm</small></div></div>${rr.d3 != null ? `<div class="stat"><div class="eyebrow">After 3 min</div><div class="v" style="color:var(--good)">−${fmtNum(rr.d3)}<small> bpm</small></div></div>` : ""}</div>${rr.restLen && rr.restLen < 175 && rr.d3 != null ? `<p class="small muted">This row's last rest was ${fmtDur(rr.restLen)}, so the 3-minute figure includes easy rowing after it. Set the last rest to 3:00 in Ergzone for a true 3-minute reading.</p>` : ""}<p class="small muted">The 1-minute drop goes into your heart rate recovery benchmark on the Fitness tab. A bigger drop means a fitter heart: 12 or more is normal, 20+ good, 30+ excellent.</p></section>`;
    if (row.distance && row.seconds) h += `<p class="small muted">Average split ${pace500(row.seconds, row.distance)} /500 m${row.source ? ` · from ${esc(row.source === "manual" ? "typed in" : row.source)}` : ""}. The Merach's distance and watts may read inaccurately, so go by heart rate and effort.</p>`;
  } else {
    h += `<div class="stats">
      <div class="stat"><div class="eyebrow">Duration</div><div class="v num">${fmtDur((end - log.startedAt) / 1000)}</div></div>
      <div class="stat"><div class="eyebrow">Sets</div><div class="v">${(log.sets || []).length}</div></div>
      <div class="stat"><div class="eyebrow">Volume</div><div class="v">${fmtNum(logVolume(log))}<small> kg</small></div></div>
      ${st ? `<div class="stat"><div class="eyebrow">Avg HR</div><div class="v" style="color:var(--pulse)">${fmtNum(st.avg)}<small> bpm</small></div></div><div class="stat"><div class="eyebrow">Peak HR</div><div class="v">${fmtNum(st.peak)}<small> bpm</small></div></div><div class="stat"><div class="eyebrow">Effort</div><div class="v">${fmtNum(st.trimp)}<small> pts</small></div></div>` : ""}</div>`;
  }
  if (st) {
    h += `<section class="card stack"><div class="row between"><h3>Heart rate</h3><span class="pill hr">${hrSeries(log).length} readings</span></div>${hrCoverage(log) || ""}<div class="chart" id="hrChart"></div>
      <p class="small muted">${row ? (target ? `The band shows your target, ${target[0]}–${target[1]} bpm.` : "") : (log.sets || []).length ? "Shaded bands mark each set you logged." : ""} Tap the chart for details.</p></section>`;
    if (row && row.spm && row.spm.length > 4) h += `<section class="card stack"><h3>Stroke rate</h3><div class="chart" id="spmChart"></div></section>`;
    h += `<section class="card stack"><div class="row between"><h3>Time in zones</h3><span class="small muted">max HR ${maxHr()}${S.me.settings && S.me.settings.maxHr ? "" : " (default)"}</span></div><div class="zones">
      ${ZONES.map((z, k) => `<div class="zone"><span>${z[2]} <span class="muted small">${Math.round(z[0] * maxHr())}${k < 4 ? "–" + Math.round(z[1] * maxHr()) : "+"}</span></span><div class="zb"><i style="width:${Math.min(100, st.zmin[k] / Math.max(.01, st.minutes) * 100)}%"></i></div><span class="num small" style="text-align:right">${fmtNum(st.zmin[k], 1)} min</span></div>`).join("")}</div>
      ${S.me.settings && S.me.settings.maxHr ? "" : `<p class="small muted">Zones use a default max heart rate of ${DEFAULT_MAX}. Set yours under Me.</p>`}
      <p class="small muted">Effort points = minutes in each zone × the zone number, added up. Higher means a harder session for your heart.</p></section>`;
  }
  if (log.kind === "strength" || (!log.kind && (log.sets || []).length)) { const n = ((log.cooldown && log.cooldown.done) || []).length; h += `<p class="small ${n === STRETCHES.length ? "" : "muted"}">Cool-down stretches: ${n} of ${STRETCHES.length}${n === STRETCHES.length ? " ✓" : ""}</p>`; }
  const eff = setEffort(log);
  if (eff.length) {
    const counts = {};
    h += `<section class="card stack"><h3>Sets</h3><div class="tablewrap"><table><thead><tr><th>Exercise</th><th class="c">Set</th><th class="r">Load</th>${st ? `<th class="r">Peak</th><th class="r">Drop 60s</th>` : ""}</tr></thead><tbody>${eff.map(({ s: x, peak, drop }) => { counts[x.exId] = (counts[x.exId] || 0) + 1; return `<tr><td>${esc(x.exName)}</td><td class="c">${counts[x.exId]}</td><td class="r">${esc(setText(x))}</td>${st ? `<td class="r">${peak ?? "–"}</td><td class="r">${drop != null ? "−" + drop : "–"}</td>` : ""}</tr>`; }).join("")}</tbody></table></div>
      ${st ? `<p class="small muted">Peak is your highest heart rate during the set. Drop 60s is how far it fell a minute later: a bigger drop means quicker recovery.</p>` : ""}</section>`;
  }
  // re-assign to a programme session
  const opts = []; S.progs.forEach(pp => { const w = progWeek(pp, log.startedAt); if (w >= 1 && w <= (pp.weeks || 4)) (pp.sessions || []).filter(x => x.kind === (log.kind === "row" ? "row" : log.kind === "cardio" ? "run" : "strength")).forEach(x => opts.push({ v: `${pp.id}~${x.key}~${w}`, t: `${pp.name}: ${x.name}, week ${w}` })); });
  if (opts.length) h += `<label class="f">Counts as<select id="assign"><option value="">Not part of a programme</option>${opts.map(o => `<option value="${esc(o.v)}" ${o.v === `${log.programmeId}~${log.sessionKey}~${log.week}` ? "selected" : ""}>${esc(o.t)}</option>`).join("")}</select></label>`;
  if (!st || (log.kind === "row" && row && row.source === "manual") || log.kind === "strength" || !log.kind || (log.cardio && log.cardio.source !== "Intervals.icu")) h += hrImportCard(log, end, !!st);
  if (log.kind === "cardio" || log.kind === "row") h += cooldownCard(log);
  h += `<label class="f">Notes<textarea id="lnotes" style="font-family:var(--body);font-size:14px;min-height:60px">${esc(log.notes || "")}</textarea></label>`;
  h += `<button class="ghost danger" id="delLog">Delete this session</button></div>`;
  app.innerHTML = h;
  if (st) drawHrChart($("#hrChart"), log, row ? target : null);
  if ($("#spmChart")) { const sp = []; for (let i = 0; i + 1 < row.spm.length; i += 2) if (row.spm[i + 1] >= 10) sp.push({ x: log.startedAt + row.spm[i] * 1000, v: row.spm[i + 1] }); drawSeries($("#spmChart"), sp, { unit: "spm" }); }
  const a = $("#assign"); if (a) a.onchange = () => { const v = a.value; if (!v) { log.programmeId = ""; log.sessionKey = ""; log.week = 0; log.planName = ""; } else { const [pid, key, w] = v.split("~"); const pp = S.progs.find(x => x.id === pid); const ss = pp.sessions.find(x => x.key === key); log.programmeId = pid; log.sessionKey = key; log.week = +w; log.planName = pp.name; log.name = ss.name; } saveLog(log); toast("Updated"); render(); };
  let nt; $("#lnotes").oninput = e => { clearTimeout(nt); nt = setTimeout(() => { log.notes = e.target.value; saveLog(log); }, 800); };
  bindHrImport(log, end);
  if ($("#cdCard")) bindCooldown(log);
  confirmBtn($("#delLog"), "Tap again to delete for good", () => { deleteLog(log.id); location.hash = "history"; });
}
function hrCoverage(log) { // how much of the session the heart rate covers
  const hr = hrSeries(log); if (hr.length < 2 || !log.startedAt) return null;
  const end = log.endedAt || hr[hr.length - 1][0], lateStart = hr[0][0] - log.startedAt, earlyEnd = end - hr[hr.length - 1][0];
  if (lateStart < 4 * 60000 && earlyEnd < 4 * 60000) return null;
  return `<p class="small" style="color:var(--warn)">Heart rate only covers ${fmtTime(hr[0][0])}–${fmtTime(hr[hr.length - 1][0])}, but the session ran ${fmtTime(log.startedAt)}–${fmtTime(end)}.${lateStart >= 4 * 60000 ? ` The first ${Math.round(lateStart / 60000)} min are missing: your Shortcut's limit is probably cutting them off. In the Shortcut, set the <b>Find Health Samples</b> limit to <b>2000</b>, then use <b>Replace heart rate</b> below.` : ""}</p>`;
}
function hrImportCard(log, end, has) {
  return `<section class="card stack"><div class="row between"><h3>${has ? "Replace heart rate" : "Add heart rate"}</h3>${has ? "" : `<span class="pill warn">Missing</span>`}</div>
    <p class="small muted">End the workout on your watch first. Then tap <b>1. Get heart rate</b>, wait for the "ready" message, come back here and tap <b>2. Paste heart rate</b>. Only readings from ${fmtTime(log.startedAt - 120000)} to ${fmtTime(end + 120000)} are kept.</p>
    <div class="stack tight"><a class="btn primary wide" id="hrRun" href="shortcuts://run-shortcut?name=${encodeURIComponent(shortcutName())}">1. Get heart rate</a><button class="pulse wide" id="hrClip">2. Paste heart rate</button></div>
    <details><summary>Paste or choose a file by hand</summary><div class="stack" style="margin-top:8px">
    <textarea id="hrPaste" placeholder="2026-11-24T07:49:12Z,92"></textarea>
    <div class="row"><button id="hrImport">Import heart rate</button><label class="btn">Choose a file<input type="file" id="hrFile" accept=".txt,.csv,text/plain" hidden></label></div></div></details>
    <p class="small" id="hrMsg"></p>${shortcutHelp()}</section>`;
}
function bindHrImport(log, end) {
  const b = $("#hrImport"); if (!b) return;
  const go = text => {
    const res = parseHr(text, log.startedAt - 120000, end + 120000), msg = $("#hrMsg");
    if (!res.total) { msg.textContent = "No heart rate readings found. Each line needs a date and time, then the bpm."; msg.style.color = "var(--pulse)"; return; }
    if (!res.kept.length) { msg.textContent = `Found ${res.total} readings, but none from this session's time. Run the shortcut again soon after the session.`; msg.style.color = "var(--pulse)"; return; }
    const t0 = res.kept[0][0], flat = []; res.kept.forEach(([t, bpm]) => flat.push(Math.round((t - t0) / 1000), Math.round(bpm)));
    log.hrT0 = t0; log.hr = flat; saveLog(log); toast(`${res.kept.length} heart rate readings added`); render();
  };
  b.onclick = () => go($("#hrPaste").value);
  const run = $("#hrRun"); if (run) run.addEventListener("click", () => ls.set("hrPending", { id: log.id, t: Date.now() }));
  const pend = ls.get("hrPending", null); if (pend && pend.id === log.id && Date.now() - pend.t < 15 * 60000) highlightPaste();
  $("#hrClip").onclick = async () => {
    try { const text = await navigator.clipboard.readText(); if (!text.trim()) throw new Error("empty"); ls.del("hrPending"); go(text); }
    catch (e) { const msg = $("#hrMsg"); msg.style.color = "var(--pulse)"; msg.textContent = e.message === "empty" ? "The clipboard is empty. Run the shortcut first." : "This phone didn't allow reading the clipboard. Open \"Paste or choose a file by hand\", press and hold in the box, and tap Paste."; }
  };
  $("#hrFile").onchange = e => { const f = e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => go(String(rd.result)); rd.readAsText(f); };
}
function highlightPaste() {
  const c = $("#hrClip"); if (!c) return;
  c.scrollIntoView({ block: "center" }); c.style.outline = "3px solid var(--pulse)"; c.style.outlineOffset = "3px"; c.textContent = "2. Paste heart rate (ready)";
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState !== "visible") return; const pend = ls.get("hrPending", null); if (pend && location.hash === "#log-" + pend.id && Date.now() - pend.t < 15 * 60000) highlightPaste(); });
function shortcutName() { return (S.me && S.me.settings && S.me.settings.shortcutName) || "Workout HR"; }
function shortcutHelp() {
  return `<details><summary>Set up the heart rate shortcut</summary><div class="stack small" style="margin-top:8px">
  <ol class="steps">
    <li>In <b>Shortcuts</b>, tap <b>+</b> and name it <code>Workout HR</code>.</li>
    <li><b>Find Health Samples</b>: Type is Heart Rate, Start Date is in the last 1 day. Sort by Start Date, Order <b>Latest First</b>, Limit <b>on, 2000</b>. During a workout the watch can take a reading every second or two, so a lower limit cuts off the start of long sessions.</li>
    <li><b>Text</b>: insert <i>Health Samples</i>, tap it, choose <b>Start Date</b>, format <b>ISO 8601</b> with time. New line, type <code>---</code>, new line, insert <i>Health Samples</i> again and choose <b>Value</b>.</li>
    <li><b>Copy to Clipboard</b>. No Repeat needed, so it runs in seconds.</li>
    <li><b>Show Alert</b>: "Heart rate ready. Go back to Set &amp; Pulse and tap Paste heart rate." Turn off Show Cancel Button.</li>
    <li>Coming back to Set &amp; Pulse, the Paste button is already highlighted on the session you started from.</li>
    <li>First run: allow Health access. If it says it can't share that many items, turn on Settings → Apps → Shortcuts → Advanced → Allow Sharing Large Amounts of Data.</li>
  </ol><p>You get all the times, a line with <code>---</code>, then all the heart rates. The older one-line-per-reading format (<code>2026-11-24T21:26:41Z,93</code>) works too.</p></div></details>`;
}

/* ---------------- charts ---------------- */
function frame(el, H) { return { W: Math.max(280, el.clientWidth || 320), H, m: { l: 36, r: 10, t: 10, b: 24 } }; }
function ticks(min, max, n = 4) { if (min === max) { min -= 1; max += 1; } const span = max - min, raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw))); const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= raw); const a = Math.floor(min / step + 1e-9) * step, b = Math.ceil(max / step - 1e-9) * step, out = []; for (let v = a; v <= b + step / 1e6; v += step) out.push(+v.toFixed(6)); return out; }
function hover(el, svg, pts, fmt) {
  const tip = document.createElement("div"); tip.className = "tip"; el.appendChild(tip);
  const cross = svg.querySelector(".cross"), dot = svg.querySelector(".hdot");
  const move = ev => { const r = svg.getBoundingClientRect(), sx = r.width / svg.viewBox.baseVal.width, x = (ev.clientX - r.left) / sx; let best = null, bd = Infinity; for (const p of pts) { const d = Math.abs(p.px - x); if (d < bd) { bd = d; best = p; } } if (!best) return;
    cross.setAttribute("x1", best.px); cross.setAttribute("x2", best.px); cross.style.opacity = 1; if (dot) { dot.setAttribute("cx", best.px); dot.setAttribute("cy", best.py); dot.style.opacity = 1; }
    tip.textContent = fmt(best); tip.classList.add("on"); tip.style.left = Math.min(r.width - 60, Math.max(60, best.px * sx)) + "px"; tip.style.top = (best.py * sx) + "px"; };
  const out = () => { tip.classList.remove("on"); cross.style.opacity = 0; if (dot) dot.style.opacity = 0; };
  svg.addEventListener("pointermove", move); svg.addEventListener("pointerdown", move); svg.addEventListener("pointerleave", out);
}
function timeAxis(X, t0, t1, H) { const mins = (t1 - t0) / 60000, st = mins > 90 ? 20 : mins > 40 ? 10 : 5; let s = ""; for (let k = 0; k <= mins; k += st) s += `<text x="${X(t0 + k * 60000).toFixed(1)}" y="${H - 6}" text-anchor="middle">${k}m</text>`; return s; }
function drawHrChart(el, log, band) {
  const hr = hrSeries(log); if (hr.length < 2) return;
  const { W, H, m } = frame(el, 220), sEnd = log.endedAt || Date.now();
  const t0 = Math.min(hr[0][0], log.startedAt || hr[0][0]), t1 = Math.max(hr[hr.length - 1][0], log.startedAt ? sEnd : 0);
  let lo = Math.min(...hr.map(h => h[1])), hi = Math.max(...hr.map(h => h[1])); if (band) { lo = Math.min(lo, band[0]); hi = Math.max(hi, band[1]); }
  const yt = ticks(Math.floor((lo - 5) / 10) * 10, Math.ceil((hi + 5) / 10) * 10), y0 = yt[0], y1 = yt[yt.length - 1];
  const X = t => m.l + (t - t0) / (t1 - t0 || 1) * (W - m.l - m.r), Y = b => m.t + (1 - (b - y0) / (y1 - y0 || 1)) * (H - m.t - m.b);
  const pts = hr.map(([t, b]) => ({ px: X(t), py: Y(b), t, b }));
  const line = pts.map((p, i) => (i && p.t - pts[i - 1].t < 120000 ? "L" : "M") + p.px.toFixed(1) + "," + p.py.toFixed(1)).join(""); // a gap of 2 min+ is left as a gap
  const sets = [...(log.sets || [])].sort((a, b) => a.t - b.t).filter(s => s.t >= t0 - 60000 && s.t <= t1 + 60000);
  const bands = sets.map(s => { const a = X(Math.max(t0, s.t - 45000)), b = X(Math.min(t1, s.t)); return `<rect x="${a.toFixed(1)}" y="${m.t}" width="${Math.max(2, b - a).toFixed(1)}" height="${H - m.t - m.b}" fill="var(--accent)" opacity=".14" rx="2"></rect>`; }).join("");
  const tb = band ? `<rect x="${m.l}" y="${Y(band[1]).toFixed(1)}" width="${W - m.l - m.r}" height="${(Y(band[0]) - Y(band[1])).toFixed(1)}" fill="var(--good)" opacity=".13"/>` : "";
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Heart rate from ${Math.round(lo)} to ${Math.round(hi)} bpm"><g class="grid">${yt.map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/>`).join("")}</g>${yt.map(v => `<text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`).join("")}
    ${tb}${bands}<path d="${line}" fill="none" stroke="var(--pulse)" stroke-width="2" stroke-linejoin="round"/>${timeAxis(X, t0, t1, H)}
    <line class="cross" y1="${m.t}" y2="${H - m.b}" stroke="var(--ink-3)" stroke-dasharray="3 3" style="opacity:0"/><circle class="hdot" r="4.5" fill="var(--pulse)" stroke="var(--surface)" stroke-width="2" style="opacity:0"/><rect x="0" y="0" width="${W}" height="${H}" fill="transparent"/></svg>`;
  hover(el, el.querySelector("svg"), pts, p => { const s = sets.find(s => p.t >= s.t - 45000 && p.t <= s.t + 5000); return `${Math.round(p.b)} bpm · ${fmtTime(p.t)} (${fmtDur(Math.max(0, p.t - (log.startedAt || t0)) / 1000)} in)${s ? " · " + s.exName : ""}`; });
}
function drawSeries(el, data, { unit }) { // time series, single line
  if (data.length < 2) return; const { W, H, m } = frame(el, 150), t0 = data[0].x, t1 = data[data.length - 1].x;
  const lo = Math.min(...data.map(d => d.v)), hi = Math.max(...data.map(d => d.v)); const yt = ticks(Math.floor(lo - 2), Math.ceil(hi + 2), 3), y0 = yt[0], y1 = yt[yt.length - 1];
  const X = t => m.l + (t - t0) / (t1 - t0 || 1) * (W - m.l - m.r), Y = v => m.t + (1 - (v - y0) / (y1 - y0 || 1)) * (H - m.t - m.b);
  const pts = data.map(d => ({ px: X(d.x), py: Y(d.v), d })); const line = pts.map((p, i) => (i ? "L" : "M") + p.px.toFixed(1) + "," + p.py.toFixed(1)).join("");
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img"><g class="grid">${yt.map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/>`).join("")}</g>${yt.map(v => `<text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${fmtNum(v)}</text>`).join("")}<path d="${line}" fill="none" stroke="var(--accent)" stroke-width="2"/>${timeAxis(X, t0, t1, H)}<line class="cross" y1="${m.t}" y2="${H - m.b}" stroke="var(--ink-3)" stroke-dasharray="3 3" style="opacity:0"/><circle class="hdot" r="4.5" fill="var(--accent)" stroke="var(--surface)" stroke-width="2" style="opacity:0"/><rect x="0" y="0" width="${W}" height="${H}" fill="transparent"/></svg>`;
  hover(el, el.querySelector("svg"), pts, p => `${fmtNum(p.d.v)} ${unit} · ${fmtDur((p.d.x - t0) / 1000)}`);
}
function drawLine(el, data, { fmt, unit, color = "var(--accent)" }) {
  if (!data.length) { el.innerHTML = `<p class="small muted">Not enough data yet.</p>`; return; }
  if (data.length === 1) { el.innerHTML = `<p class="small muted">One session so far (${esc(data[0].label)}): <b>${esc(fmt(data[0].v))}${unit ? " " + esc(unit) : ""}</b>. The trend line appears after the next one.</p>`; return; }
  const { W, H, m } = frame(el, 170); const vals = data.map(d => d.v); let lo = Math.min(...vals), hi = Math.max(...vals); if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * .15, yt = ticks(lo >= 0 ? Math.max(0, lo - pad) : lo - pad, hi + pad), y0 = yt[0], y1 = yt[yt.length - 1];
  const X = i => data.length === 1 ? (m.l + W - m.r) / 2 : m.l + i / (data.length - 1) * (W - m.l - m.r), Y = v => m.t + (1 - (v - y0) / (y1 - y0 || 1)) * (H - m.t - m.b);
  const pts = data.map((d, i) => ({ px: X(i), py: Y(d.v), d })), line = pts.map((p, i) => (i ? "L" : "M") + p.px.toFixed(1) + "," + p.py.toFixed(1)).join(""), every = Math.ceil(data.length / 5), last = pts[pts.length - 1];
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img"><g class="grid">${yt.map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/>`).join("")}</g>${yt.map(v => `<text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${fmtNum(v, 1)}</text>`).join("")}
    ${pts.map((p, i) => (i % every === 0 || i === pts.length - 1) ? `<text x="${p.px.toFixed(1)}" y="${H - 6}" text-anchor="middle">${esc(p.d.label)}</text>` : "").join("")}
    <path d="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>${pts.map(p => `<circle cx="${p.px.toFixed(1)}" cy="${p.py.toFixed(1)}" r="3" fill="${color}"/>`).join("")}<circle cx="${last.px.toFixed(1)}" cy="${last.py.toFixed(1)}" r="5.5" fill="${color}" stroke="var(--surface)" stroke-width="2"/>
    <line class="cross" y1="${m.t}" y2="${H - m.b}" stroke="var(--ink-3)" stroke-dasharray="3 3" style="opacity:0"/><circle class="hdot" r="5" fill="${color}" stroke="var(--surface)" stroke-width="2" style="opacity:0"/><rect x="0" y="0" width="${W}" height="${H}" fill="transparent"/></svg>`;
  hover(el, el.querySelector("svg"), pts, p => `${p.d.label}: ${fmt(p.d.v)}${unit ? " " + unit : ""}${p.d.note ? " · " + p.d.note : ""}`);
}
function drawBars(el, data, { fmt, unit, color = "var(--accent)" }) {
  if (!data.length) { el.innerHTML = `<p class="small muted">Not enough data yet.</p>`; return; }
  const { W, H, m } = frame(el, 160), hi = Math.max(...data.map(d => d.v), 1), yt = ticks(0, hi * 1.1), y1 = yt[yt.length - 1];
  const bw = (W - m.l - m.r) / data.length, g = Math.min(8, bw * .25), Y = v => m.t + (1 - v / y1) * (H - m.t - m.b);
  const pts = data.map((d, i) => ({ px: m.l + i * bw + bw / 2, py: Y(d.v), d })), every = Math.ceil(data.length / 5);
  const bp = (x, y, w, h) => { const r = Math.min(4, w / 2, h); return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`; };
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img"><g class="grid">${yt.map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/>`).join("")}</g>${yt.map(v => `<text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${fmtNum(v)}</text>`).join("")}
    ${pts.map((p, i) => { const x = m.l + i * bw + g / 2, w = Math.max(2, bw - g), h = Math.max(0, Y(0) - p.py); return h > 0 ? `<path d="${bp(x, p.py, w, h)}" fill="${color}"/>` : ""; }).join("")}
    ${pts.map((p, i) => (i % every === 0 || i === pts.length - 1) ? `<text x="${p.px.toFixed(1)}" y="${H - 6}" text-anchor="middle">${esc(p.d.label)}</text>` : "").join("")}
    <line class="cross" y1="${m.t}" y2="${H - m.b}" stroke="var(--ink-3)" stroke-dasharray="3 3" style="opacity:0"/><rect x="0" y="0" width="${W}" height="${H}" fill="transparent"/></svg>`;
  hover(el, el.querySelector("svg"), pts, p => `${p.d.label}: ${fmt(p.d.v)}${unit ? " " + unit : ""}${p.d.note ? " · " + p.d.note : ""}`);
}

/* ---------------- HISTORY ---------------- */
function logCard(l) {
  const st = hrStats(l), end = l.endedAt || l.startedAt;
  if (l.kind === "bench") return `<a class="card link sess" href="#bench-${esc(l.id)}"><span class="kind">${ICON.bench}</span><div class="meta grow"><div class="eyebrow">${fmtDate(l.startedAt)}</div><h3>Benchmark tests</h3><p class="small muted">${MEASURES.filter(m => benchValue(l.bench, m.k) != null).map(m => m.name).join(", ")}</p></div></a>`;
  const sub = l.kind === "cardio" && l.cardio ? `${fmtDur(l.cardio.seconds)}${l.cardio.km ? " · " + fmtNum(l.cardio.km, 2) + " km" : ""}${l.cardio.km ? " · " + paceKm(l.cardio.seconds, l.cardio.km) + " /km" : ""}` : l.kind === "row" && l.row ? `${fmtDur(l.row.seconds)} · ${fmtNum(l.row.distance)} m${l.row.avgSpm ? " · " + l.row.avgSpm + " spm" : ""}` : `${fmtDur((end - l.startedAt) / 1000)} · ${(l.sets || []).length} sets · ${fmtNum(logVolume(l))} kg`;
  const hrp = st ? `<span class="pill hr">♥ ${fmtNum(st.avg)}</span>` : l.row && l.row.avgHr ? `<span class="pill hr">♥ ${fmtNum(l.row.avgHr)}</span>` : l.cardio && l.cardio.avgHr ? `<span class="pill hr">♥ ${fmtNum(l.cardio.avgHr)}</span>` : `<span class="pill">No HR</span>`;
  return `<a class="card link sess" href="#log-${esc(l.id)}"><span class="kind">${ICON[l.kind] || ICON.free}</span><div class="meta grow"><div class="eyebrow">${fmtDate(l.startedAt)} · ${fmtTime(l.startedAt)}${l.planName ? " · " + esc(l.planName) : ""}</div><h3>${esc(l.name)}</h3><p class="small muted">${sub}</p></div>${hrp}</a>`;
}
function renderHistory(app) {
  const done = S.logs.filter(l => l.status === "done");
  let h = topBar("History", null, `${plural(done.length, "session")}`) + `<div class="list">`;
  if (!done.length) h += `<div class="card flat empty"><h3>No sessions yet</h3><p>Everything you finish, from any programme, shows up here.</p></div>`;
  let lastMonth = "";
  done.forEach(l => { const mo = new Date(l.startedAt).toLocaleDateString("en-GB", { month: "long", year: "numeric" }); if (mo !== lastMonth) { h += `<div class="eyebrow" style="margin-top:6px">${mo}</div>`; lastMonth = mo; } h += logCard(l); });
  app.innerHTML = h + `</div>`;
}

/* ---------------- PROGRESS (shared pieces) ---------------- */
let exPick = {};
function exerciseSection(scopeLogs, key) {
  const names = [...new Set(scopeLogs.flatMap(l => (l.sets || []).map(s => s.exName)))].sort();
  if (!names.length) return { html: `<section class="card stack"><h3>Strength</h3><p class="small muted">Log a strength session to see your weights and reps here.</p></section>`, bind() { } };
  if (!exPick[key] || !names.includes(exPick[key])) exPick[key] = names[0];
  const html = `<section class="card stack"><h3>Strength</h3><select id="exPick-${key}" aria-label="Exercise">${names.map(n => `<option ${n === exPick[key] ? "selected" : ""}>${esc(n)}</option>`).join("")}</select><div id="exSum-${key}"></div>
    <div><div class="eyebrow" id="exL1-${key}">Top set</div><div class="chart" id="exC1-${key}"></div></div><div><div class="eyebrow" id="exL2-${key}">Volume</div><div class="chart" id="exC2-${key}"></div></div></section>`;
  const bind = () => {
    const draw = () => {
      const n = exPick[key];
      const rows = scopeLogs.slice().reverse().map(l => { const ss = (l.sets || []).filter(s => s.exName === n); if (!ss.length) return null; const tm = ss[0].measure === "secs"; const top = ss.reduce((a, s) => (s.weight > a.weight || (s.weight === a.weight && s.reps > a.reps)) ? s : a, ss[0]);
        if (ss[0].measure === "band") { const bestS = ss.reduce((a, s) => bandEq(s) > bandEq(a) ? s : a, ss[0]); return { l, tm: false, band: true, assisted: isAssisted(n), top: bestS, best: bandEq(bestS), maxR: Math.max(...ss.map(s => s.reps)), vol: 0, reps: ss.reduce((a, s) => a + s.reps, 0) }; }
        return { l, tm, top, best: tm ? Math.max(...ss.map(s => s.reps)) : Math.max(...ss.map(s => e1rm(s.weight, s.reps))), maxR: Math.max(...ss.map(s => s.reps)), vol: ss.reduce((a, s) => a + (tm ? 0 : s.weight * s.reps), 0), reps: ss.reduce((a, s) => a + s.reps, 0) }; }).filter(Boolean);
      const lab = r => fmtShort(r.l.startedAt) + (r.l.week ? ` W${r.l.week}` : "");
      const r0 = rows[rows.length - 1], rF = rows[0];
      $(`#exSum-${key}`).innerHTML = `<div class="stats"><div class="stat"><div class="eyebrow">Last top set</div><div class="v" style="font-size:20px">${esc(setText(r0.top))}</div></div><div class="stat"><div class="eyebrow">Sessions</div><div class="v">${rows.length}</div></div>${rows.length > 1 && rF.best > 0 ? `<div class="stat"><div class="eyebrow">Change</div><div class="v" style="font-size:20px;color:${r0.best >= rF.best ? "var(--good)" : "var(--pulse)"}">${r0.best >= rF.best ? "+" : ""}${fmtNum((r0.best / rF.best - 1) * 100)}%</div></div>` : ""}</div>`;
      if (rows[0].band) { $(`#exL1-${key}`).textContent = rows[0].assisted ? "Best set, in equivalent unassisted reps" : "Best set, in reps adjusted for band strength (light band = 1×)"; drawLine($(`#exC1-${key}`), rows.map(r => ({ label: lab(r), v: r.best, note: setText(r.top) })), { fmt: v => fmtNum(v, 1), unit: "reps" }); $(`#exL2-${key}`).textContent = "Total reps per session"; drawBars($(`#exC2-${key}`), rows.map(r => ({ label: lab(r), v: r.reps })), { fmt: v => fmtNum(v), unit: "reps" }); }
      else if (rows[0].tm) { $(`#exL1-${key}`).textContent = "Longest hold (seconds)"; drawLine($(`#exC1-${key}`), rows.map(r => ({ label: lab(r), v: r.best })), { fmt: v => fmtNum(v), unit: "s" }); $(`#exL2-${key}`).textContent = "Total seconds per session"; drawBars($(`#exC2-${key}`), rows.map(r => ({ label: lab(r), v: r.reps })), { fmt: v => fmtNum(v), unit: "s" }); }
      else if (rows.some(r => r.best > 0)) { $(`#exL1-${key}`).textContent = "Estimated 1-rep max (kg)"; drawLine($(`#exC1-${key}`), rows.filter(r => r.best > 0).map(r => ({ label: lab(r), v: r.best, note: setText(r.top) })), { fmt: v => fmtNum(v, 1), unit: "kg" }); $(`#exL2-${key}`).textContent = "Volume per session (kg × reps)"; drawBars($(`#exC2-${key}`), rows.map(r => ({ label: lab(r), v: r.vol })), { fmt: v => fmtNum(v), unit: "kg" }); }
      else { $(`#exL1-${key}`).textContent = "Most reps in a set"; drawLine($(`#exC1-${key}`), rows.map(r => ({ label: lab(r), v: r.maxR })), { fmt: v => fmtNum(v), unit: "reps" }); $(`#exL2-${key}`).textContent = "Total reps per session"; drawBars($(`#exC2-${key}`), rows.map(r => ({ label: lab(r), v: r.reps })), { fmt: v => fmtNum(v), unit: "reps" }); }
    };
    draw(); $(`#exPick-${key}`).onchange = e => { exPick[key] = e.target.value; draw(); };
  };
  return { html, bind };
}
function heartSection(scopeLogs, key, targetFor) {
  const xs = scopeLogs.slice().reverse().map(l => ({ l, st: hrStats(l, targetFor ? targetFor(l) : null) })).filter(x => x.st);
  if (!xs.length) return { html: `<section class="card stack"><h3>Heart and effort</h3><p class="small muted">Add heart rate to a session to see this.</p></section>`, bind() { } };
  const html = `<section class="card stack"><h3>Heart and effort</h3><div><div class="eyebrow">Effort points per session</div><div class="chart" id="hE-${key}"></div></div><div><div class="eyebrow">Average heart rate (bpm)</div><div class="chart" id="hA-${key}"></div></div>
    <div><div class="eyebrow">Strength: kg moved per effort point</div><div class="chart" id="hW-${key}"></div><p class="small muted" style="margin-top:6px">If this rises, you're moving more weight for the same cost to your heart.</p></div>
    <div><div class="eyebrow">Recovery: average drop 60 s after a set (bpm)</div><div class="chart" id="hR-${key}"></div></div></section>`;
  const bind = () => {
    const lab = x => fmtShort(x.l.startedAt);
    drawBars($(`#hE-${key}`), xs.map(x => ({ label: lab(x), v: Math.round(x.st.trimp), note: x.l.name })), { fmt: v => fmtNum(v), unit: "pts", color: "var(--pulse)" });
    drawLine($(`#hA-${key}`), xs.map(x => ({ label: lab(x), v: x.st.avg, note: x.l.name })), { fmt: v => fmtNum(v), unit: "bpm", color: "var(--pulse)" });
    drawLine($(`#hW-${key}`), xs.filter(x => (x.l.kind === "strength" || !x.l.kind) && x.st.trimp > 0 && logVolume(x.l) > 0).map(x => ({ label: lab(x), v: logVolume(x.l) / x.st.trimp, note: x.l.name })), { fmt: v => fmtNum(v, 1), unit: "kg/pt" });
    drawLine($(`#hR-${key}`), xs.map(x => { const d = setEffort(x.l).map(e => e.drop).filter(v => v != null); return d.length ? { label: lab(x), v: d.reduce((a, b) => a + b, 0) / d.length, note: x.l.name } : null; }).filter(Boolean), { fmt: v => fmtNum(v, 1), unit: "bpm" });
  };
  return { html, bind };
}
function rowSection(scopeLogs, key, targetFor) {
  const rows = scopeLogs.filter(l => l.kind === "row" && l.row).slice().reverse();
  if (!rows.length) return { html: "", bind() { } };
  const html = `<section class="card stack"><h3>Rowing</h3><div class="tablewrap"><table><thead><tr><th>Date</th><th>Session</th><th class="r">Time</th><th class="r">Metres</th><th class="r">spm</th><th class="r">Avg HR</th><th class="r">In target</th></tr></thead><tbody>${rows.slice().reverse().map(l => { const t = targetFor(l), st = hrStats(l, t); return `<tr><td>${fmtShort(l.startedAt)}</td><td><a href="#log-${esc(l.id)}">${esc(l.name)}</a></td><td class="r">${fmtDur(l.row.seconds)}</td><td class="r">${fmtNum(l.row.distance)}</td><td class="r">${fmtNum(l.row.avgSpm)}</td><td class="r">${fmtNum(st ? st.avg : l.row.avgHr)}</td><td class="r">${st && st.inTarget != null ? fmtNum(st.inTarget * 100) + "%" : "–"}</td></tr>`; }).join("")}</tbody></table></div>
    <div><div class="eyebrow">Metres per minute</div><div class="chart" id="rM-${key}"></div><p class="small muted" style="margin-top:6px">The Merach's distance may read inaccurately, so compare rows with each other rather than with other machines.</p></div>
    <div><div class="eyebrow">Time in target heart rate zone (%)</div><div class="chart" id="rT-${key}"></div></div></section>`;
  const bind = () => {
    drawLine($(`#rM-${key}`), rows.filter(l => l.row.distance && l.row.seconds).map(l => ({ label: fmtShort(l.startedAt), v: l.row.distance / (l.row.seconds / 60), note: l.name })), { fmt: v => fmtNum(v, 1), unit: "m/min" });
    drawLine($(`#rT-${key}`), rows.map(l => { const st = hrStats(l, targetFor(l)); return st && st.inTarget != null ? { label: fmtShort(l.startedAt), v: st.inTarget * 100, note: l.name } : null; }).filter(Boolean), { fmt: v => fmtNum(v), unit: "%", color: "var(--good)" });
  };
  return { html, bind };
}
const targetForLog = l => { const { s } = sessFor(l); return s && s.targetHr ? s.targetHr : null; };

function renderProgProgress(app, id) {
  const p = S.progs.find(x => x.id === id); if (!p) { location.hash = "home"; return; }
  const w = progWeek(p), weeks = p.weeks || 4, rv = reviewInfo(p), c = progCounts(p);
  const logs = S.logs.filter(l => l.programmeId === p.id && l.status === "done");
  let h = topBar("Programme progress", "#prog-" + p.id, p.name) + `<div class="stack">`;
  h += `<div class="stats"><div class="stat"><div class="eyebrow">Week</div><div class="v">${Math.max(0, Math.min(w, weeks))}<small> of ${weeks}</small></div><div class="tiny muted">${fmtShort(progStart(p))} – ${fmtShort(progEnd(p))}</div></div>
    <div class="stat"><div class="eyebrow">Next review</div><div class="v">${rv.days}<small> days</small></div><div class="tiny muted">${fmtDate(rv.date)}</div></div>
    <div class="stat"><div class="eyebrow">Kept up</div><div class="v">${c.planned ? fmtNum(c.done / c.planned * 100) : "–"}<small>%</small></div><div class="tiny muted">${c.done} of ${c.planned} due so far</div></div></div>`;
  // grid
  const keys = (p.sessions || []).filter(s => (s.days || []).length && !s.optional);
  h += `<section class="card stack"><h3>Sessions done</h3><div class="tablewrap"><table><thead><tr><th>Week</th>${keys.map(s => `<th class="c">${esc(s.name)}</th>`).join("")}</tr></thead><tbody>`;
  for (let i = 1; i <= weeks; i++) {
    h += `<tr><td>${i}${weekLabel(p, i) ? ` <span class="tiny muted">${esc(weekLabel(p, i))}</span>` : ""}</td>`;
    keys.forEach(s => { const it = schedule(p, i).find(x => x.sess.key === s.key); if (!it && !doneLog(p, s.key, i)) { h += `<td class="c tiny muted">–</td>`; return; } const st = it ? statusOf({ ...it, p }) : "upcoming"; const dl = doneLog(p, s.key, i);
      h += `<td class="c">${dl ? `<a href="#log-${esc(dl.id)}" aria-label="Done"><span class="dot done"></span></a>` : `<span class="dot ${st}" title="${st}"></span>`}</td>`; });
    h += `</tr>`;
  }
  h += `</tbody></table></div><p class="tiny muted"><span class="dot done"></span> done &nbsp; <span class="dot missed"></span> missed &nbsp; <span class="dot today"></span> today &nbsp; <span class="dot"></span> to come</p></section>`;
  const ex = exerciseSection(logs.filter(l => l.kind !== "row"), "p"), hs = heartSection(logs, "p", targetForLog), rs = rowSection(logs, "p", targetForLog);
  h += ex.html + hs.html + rs.html;
  h += `<a class="btn primary wide" href="#review-${esc(p.id)}">Review report for this block</a><p class="small muted">Formal reassessment and programme review every ${plural(p.reviewEvery || 4, "week")}. The next one is due ${fmtDate(rv.date)}. The review report sums up the block and can be copied to Claude to plan the next one.</p></div>`;
  app.innerHTML = h; ex.bind(); hs.bind(); rs.bind();
}
/* ---------------- BENCHMARKS + SCORES ---------------- */
const BANDS = [["none", "No band", 1], ["light", "Light (least help)", .8], ["medium", "Medium", .6], ["heavy", "Heavy", .45], ["xheavy", "Extra heavy (most help)", .3]];
const bandOf = k => BANDS.find(b => b[0] === k) || BANDS[0];
const eqReps = (reps, band) => (reps || 0) * bandOf(band)[2];
/* Bands work two ways. On pull-ups, chin-ups and dips the band HELPS, so a heavier band means less effort.
   On everything else (pull-aparts, band rows, banded bridges…) the band RESISTS, so a heavier band means more effort. */
const isAssisted = name => /assist|pull[- ]?ups?|chin[- ]?ups?|\bdips?\b/i.test(name || "");
const RESIST = { none: .5, light: 1, medium: 1.6, heavy: 2.2, xheavy: 3 }; // rough tension of typical bands, light = 1
const bandEq = x => isAssisted(x.exName) ? eqReps(x.reps, x.band) : (x.reps || 0) * (RESIST[x.band] || 1);
const bandLabel = (b, assisted) => assisted ? b[1] : b[0] === "none" ? "No band" : b[1].split(" (")[0] + (b[0] === "light" ? " (least resistance)" : b[0] === "xheavy" ? " (most resistance)" : "");
function ageNow() { const by = S.me && S.me.settings && S.me.settings.birthYear; return by ? new Date().getFullYear() - by : null; }
function sexNow() { return S.me && S.me.settings && S.me.settings.sex; }
/* Rough typical ranges by age and sex. [usual, good]: "usual" scores 50, "good" scores 80.
   Sources in spirit: ACSM push-up norms, FitnessGram healthy zones for 10-17s, common resting heart rate charts,
   and the clinical rule that a heart rate drop under 12 bpm in the first minute is poor. Estimates only. */
function norm(measure, age, sex) {
  const kid = age < 13, teen = age >= 13 && age < 18, m = sex === "m";
  const pick = (k, t, a20, a30, a40, a50) => kid ? k : teen ? t : age < 30 ? a20 : age < 40 ? a30 : age < 50 ? a40 : a50;
  switch (measure) {
    case "pushups": return m ? pick([8, 18], [13, 26], [22, 35], [17, 29], [13, 22], [10, 20]) : pick([7, 15], [7, 15], [10, 20], [8, 18], [6, 15], [5, 12]);
    case "plank": return m ? pick([40, 90], [45, 100], [60, 120], [60, 120], [50, 100], [45, 90]) : pick([40, 90], [40, 90], [50, 110], [50, 110], [45, 90], [40, 80]);
    case "pullups": return m ? pick([1, 5], [2, 8], [5, 12], [5, 12], [3, 8], [2, 6]) : pick([1, 4], [1, 4], [1, 5], [1, 5], [1, 4], [0.5, 3]);
    case "rhr": return m ? pick([80, 68], [76, 64], [72, 60], [73, 61], [74, 62], [74, 63]) : pick([82, 70], [78, 66], [74, 62], [74, 63], [75, 64], [76, 64]);
    case "hrr": return [15, 30];
  }
  return null;
}
function measureScore(measure, value, age, sex) {
  const n = norm(measure, age, sex); if (!n || value == null || isNaN(value)) return null;
  const [usual, good] = n; const s = 50 + (value - usual) / (good - usual) * 30;
  return Math.max(5, Math.min(100, Math.round(s)));
}
const MEASURES = [
  { k: "pushups", name: "Push-ups", short: "", unit: "reps", up: true, scored: true },
  { k: "plank", name: "Plank", short: "s", unit: "s", up: true, scored: true },
  { k: "pullups", name: "Pull-ups*", short: "", unit: "equivalent reps", up: true, scored: true, dec: 1 },
  { k: "rhr", name: "Resting HR", short: "", unit: "bpm", up: false, scored: true },
  { k: "hrr", name: "HR recovery", short: "", unit: "bpm drop in 1 min", up: true, scored: true },
  { k: "row10", name: "10-min row", short: "m", unit: "m", up: true, scored: false },
  { k: "weight", name: "Weight", short: "kg", unit: "kg", up: null, scored: false, dec: 1 }
];
function benchValue(b, k) {
  if (!b) return null;
  if (k === "pullups") return b.pullups != null && b.pullups !== "" ? eqReps(+b.pullups, b.band) : null;
  if (k === "hrr") return b.rowHrEnd > 0 && b.rowHr1 > 0 ? b.rowHrEnd - b.rowHr1 : null;
  const v = b[k]; return v === "" || v == null || isNaN(+v) || +v <= 0 ? null : +v;
}
function benchLogs() { return S.logs.filter(l => l.kind === "bench" && l.status === "done").sort((a, b) => a.startedAt - b.startedAt); }

/* ---------------- ACHES AND PAINS ---------------- */
const AREAS = ["Lower back", "Upper back", "Neck", "Left shoulder", "Right shoulder", "Left elbow", "Right elbow", "Left wrist", "Right wrist", "Left hip", "Right hip", "Left knee", "Right knee", "Left hamstring", "Right hamstring", "Left calf", "Right calf", "Left shin", "Right shin", "Left ankle or foot", "Right ankle or foot"];
function painAreas() { return [...new Set(readings("pain").map(l => l.pain.area))]; }
function painStatus(area) { // latest score, change from the previous one, and what was done the day of or before a rise
  const ps = readings("pain").filter(l => l.pain.area === area); if (!ps.length) return null;
  const last = ps[ps.length - 1], prev = ps.length > 1 ? ps[ps.length - 2] : null, rise = prev ? last.pain.score - prev.pain.score : null;
  const sess = S.logs.filter(l => l.status === "done" && l.startedAt <= last.startedAt + 2 * 3600e3 && l.startedAt >= dayStart(last.startedAt) - DAY);
  const recent = ps.filter(l => l.startedAt >= last.startedAt - 7 * DAY);
  return { area, last, prev, rise, sess, days: recent.length, high: last.pain.score >= 5, lasting: ps.length >= 2 && last.pain.score >= 3 && last.startedAt - ps.find(l => l.pain.score >= 3 && !ps.slice(ps.indexOf(l)).some(x => x.pain.score < 3)).startedAt >= 7 * DAY };
}
function painSection() {
  const areas = painAreas(); let h = `<section class="card stack"><div class="row between nowrap"><h3>Aches and pains</h3><a class="btn" href="#pain">Log a niggle</a></div>`;
  if (!areas.length) return h + `<p class="small muted">Something sore or tight? Log it with a score from 0 (none) to 10 (worst). Log it again over the next days, including when it's back to 0, and the app shows whether it's settling and which sessions came before it got worse.</p></section>`;
  const st = areas.map(painStatus).filter(Boolean).sort((a, b) => b.last.startedAt - a.last.startedAt);
  st.forEach(x => {
    const sc = x.last.pain.score, col = sc >= 5 ? "var(--pulse)" : sc >= 3 ? "var(--warn)" : "var(--good)";
    h += `<div class="stack tight" style="border-top:1px solid var(--line);padding-top:8px"><div class="row between nowrap"><b>${esc(x.area)}</b><span><b style="color:${col}">${sc}/10</b> <span class="tiny muted">${fmtShort(x.last.startedAt)}</span></span></div>`;
    if (x.rise != null && x.rise !== 0) h += `<p class="small">${x.rise > 0 ? `Up ${x.rise}` : `Down ${-x.rise}`} since ${fmtShort(x.prev.startedAt)}.${x.rise >= 2 && x.sess.length ? ` Before it got worse: ${x.sess.map(l => `<a href="#log-${esc(l.id)}">${esc(l.name)}</a> (${fmtShort(l.startedAt)})`).join(", ")}.` : ""}</p>`;
    if (x.last.pain.note) h += `<p class="small muted">${esc(x.last.pain.note)}</p>`;
    if (x.high) h += `<p class="small" style="color:var(--pulse)">Score 5 or more: skip or swap exercises that load this area until it settles.</p>`;
    if (x.lasting) h += `<p class="small" style="color:var(--pulse)">Still there after a week: worth getting it checked by a GP or physio.</p>`;
    h += `</div>`;
  });
  h += `<select id="painPick" aria-label="Area">${st.map(x => `<option>${esc(x.area)}</option>`).join("")}</select><div class="chart" id="painChart"></div>
    <div class="list">${readings("pain").slice(-6).reverse().map(l => `<a class="row between nowrap" href="#pain-${esc(l.id)}" style="text-decoration:none;color:inherit;padding:4px 0;border-top:1px solid var(--line)"><span class="small">${esc(l.pain.area)} <span class="tiny muted">${fmtShort(l.startedAt)}</span></span><b class="small">${l.pain.score}/10</b></a>`).join("")}</div>
    <p class="tiny muted">A guide for your training, not a diagnosis. Sharp pain, swelling, numbness or pain at night needs a GP or physio.</p></section>`;
  return h;
}
function bindPain() { const pp = $("#painPick"); if (!pp) return; const draw = () => drawLine($("#painChart"), readings("pain").filter(l => l.pain.area === pp.value).map(l => ({ label: fmtShort(l.startedAt), v: l.pain.score })), { fmt: v => fmtNum(v), unit: "/10", color: "var(--pulse)" }); pp.onchange = draw; draw(); }
function renderPainForm(app, id) {
  const ed = id ? S.logs.find(l => l.id === id && l.kind === "pain") : null, pn = ed ? ed.pain : {};
  const known = [...new Set([...painAreas(), ...AREAS])];
  const t0 = ed ? ed.startedAt : Date.now(), d0 = new Date(t0);
  app.innerHTML = topBar(ed ? "Niggle" : "Log a niggle", "#fitness", "Aches, pains and tightness") + `<form class="stack" id="pf">
    <label class="f">Where<select id="pArea">${known.map(a => `<option ${a === pn.area ? "selected" : ""}>${esc(a)}</option>`).join("")}<option value="__other">Somewhere else…</option></select></label>
    <label class="f" id="pOtherWrap" hidden>Describe where<input id="pOther" placeholder="e.g. Left Achilles"></label>
    <div class="stack tight"><div class="row between"><span class="small"><b>How bad</b> (0 none, 10 worst)</span><b id="pVal" style="font-size:22px">${pn.score != null ? pn.score : 3}</b></div><input type="range" id="pScore" min="0" max="10" step="1" value="${pn.score != null ? pn.score : 3}" style="width:100%;min-height:32px"></div>
    <div class="row nowrap"><label class="f grow">Date<input type="date" id="pDate" value="${dayKey(t0)}"></label><label class="f grow">Time<input type="time" id="pTime" value="${String(d0.getHours()).padStart(2, "0")}:${String(d0.getMinutes()).padStart(2, "0")}"></label></div>
    <label class="f">Notes (optional)<textarea id="pNote" style="font-family:var(--body);font-size:14px;min-height:60px" placeholder="e.g. sore going downstairs, after squats">${esc(pn.note || "")}</textarea></label>
    <button class="primary wide" type="submit">Save</button>${ed ? `<button type="button" class="ghost danger" id="pDel">Delete</button>` : ""}
    <p class="small muted">Log it again over the next few days, including when it's back to 0, so you can see it settle.</p></form>`;
  const sync = () => { $("#pOtherWrap").hidden = $("#pArea").value !== "__other"; }; $("#pArea").onchange = sync; sync();
  $("#pScore").oninput = () => $("#pVal").textContent = $("#pScore").value;
  $("#pf").onsubmit = e => { e.preventDefault();
    const area = $("#pArea").value === "__other" ? $("#pOther").value.trim() : $("#pArea").value; if (!area) return toast("Say where it hurts.");
    const [y, m, d] = $("#pDate").value.split("-").map(Number), [hh, mm] = ($("#pTime").value || "12:00").split(":").map(Number), t = new Date(y, m - 1, d, hh, mm).getTime();
    const log = ed || { id: uid(), kind: "pain", status: "reading", name: "Niggle", sets: [], exercises: [], hr: [], hrT0: 0 };
    Object.assign(log, { startedAt: t, endedAt: t, pain: { area, score: +$("#pScore").value, note: $("#pNote").value.trim() } }); saveLog(log); toast("Saved"); location.hash = "fitness"; };
  if ($("#pDel")) confirmBtn($("#pDel"), "Tap again to delete", () => { deleteLog(ed.id); location.hash = "fitness"; });
}

/* ---------------- STREAKS AND BADGES ---------------- */
function weekDone(w) { return w.planned ? w.done >= w.planned : w.sessions >= 2; }
function streakInfo() { // weeks in a row with every planned session done (or 2+ sessions without a programme)
  const done = S.logs.filter(l => l.status === "done"); if (!done.length) return { current: 0, best: 0, hits: [] };
  const first = weekStartOf(Math.min(...done.map(l => l.startedAt))), thisW = weekStartOf(Date.now());
  let run = 0, best = 0, current = 0; const hits = [];
  for (let ws = first; ws <= thisW; ws = addDays(ws, 7)) {
    const w = weekSummary(ws), ok = weekDone(w);
    if (ws === thisW) { current = ok ? run + 1 : run; if (ok) { run++; hits.push({ n: run, t: ws }); } }
    else if (ok) { run++; hits.push({ n: run, t: addDays(ws, 6) }); } else run = 0;
    best = Math.max(best, run);
  }
  return { current, best, hits };
}
function badges() {
  const done = S.logs.filter(l => l.status === "done").sort((a, b) => a.startedAt - b.startedAt), out = [];
  const add = (id, icon, name, how, t) => out.push({ id, icon, name, how, t: t || null });
  [1, 10, 25, 50, 100].forEach(n => add("s" + n, n === 1 ? "🌱" : "💪", n === 1 ? "First session" : `${n} sessions`, n === 1 ? "Finish your first session." : `Finish ${n} sessions.`, done[n - 1] && done[n - 1].startedAt));
  const sk = streakInfo(); [2, 4, 8, 12].forEach(n => { const h = sk.hits.find(x => x.n === n); add("k" + n, "🔥", `${n}-week streak`, `Do every planned session ${n} weeks in a row.`, h && h.t); });
  const pbs = personalBests(0, Infinity); [1, 10, 25, 50].forEach(n => add("p" + n, "🏅", n === 1 ? "First personal best" : `${n} personal bests`, n === 1 ? "Beat your best on any exercise, row, run or test." : `Set ${n} personal bests.`, pbs[n - 1] && pbs[n - 1].t));
  const bl = benchLogs(); add("b1", "📋", "First fitness test", "Record your benchmark tests.", bl[0] && bl[0].startedAt);
  const bpb = pbs.find(p => p.label && MEASURES.some(m => m.name.replace("*", "") === p.label)); add("b2", "📈", "Test beaten", "Beat one of your benchmark test results.", bpb && bpb.t);
  const pu = done.find(l => (l.sets || []).some(x => x.measure === "band" && isAssisted(x.exName) && x.band === "none" && x.reps >= 1)) || bl.find(l => l.bench && l.bench.band === "none" && +l.bench.pullups >= 1);
  add("pu", "🧗", "Pull-up unlocked", "Do a pull-up with no band.", pu && pu.startedAt);
  const cds = done.filter(l => l.cooldown && (l.cooldown.done || []).length >= STRETCHES.length); add("cd", "🧘", "Stretched ×10", "Finish all the cool-down stretches 10 times.", cds[9] && cds[9].startedAt);
  const fin = S.progs.find(p => progWeek(p) > (p.weeks || 4) && progCounts(p).total && progCounts(p).allDone >= progCounts(p).total); add("pg", "🏆", "Programme complete", "Do every session in a programme.", fin && progEnd(fin));
  const runs = done.filter(l => l.kind === "cardio" && l.cardio && l.cardio.type === "Run"); const r10 = runs.find(l => l.cardio.km >= 10); add("r10", "🏃", "10 km run", "Run 10 km in one go.", r10 && r10.startedAt);
  return { list: out, streak: sk };
}
function newBadges() { try { return badges().list.filter(b => b.t && b.t > Date.now() - 3 * DAY && b.t <= Date.now() + DAY); } catch (e) { console.error(e); return []; } }
function badgeSection() { try { return badgeSectionInner(); } catch (e) { console.error(e); return ""; } }
function badgeSectionInner() {
  const { list, streak } = badges(), got = list.filter(b => b.t), seen = {};
  const todo = list.filter(b => { if (b.t) return false; const fam = /^[skp]\d/.test(b.id) ? b.id[0] : b.id; if (seen[fam]) return false; seen[fam] = 1; return true; }); // only the next one of each series
  return `<section class="card stack"><div class="row between nowrap"><h3>Badges</h3><span class="small">${streak.current ? `🔥 <b>${plural(streak.current, "week")}</b> in a row` : `<span class="muted">Best streak: ${plural(streak.best, "week")}</span>`}</span></div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px">${got.concat(todo).map(b => `<div class="stat" style="text-align:center;padding:10px 6px;${b.t ? "" : "opacity:.45;filter:grayscale(1)"}" title="${esc(b.how)}"><div style="font-size:28px;line-height:1.2">${b.icon}</div><div class="small"><b>${esc(b.name)}</b></div><div class="tiny muted">${b.t ? fmtShort(b.t) : esc(b.how)}</div></div>`).join("")}</div>
    <p class="tiny muted">${got.length} earned; faded ones are next to earn. A streak week means every planned session done that week (or at least 2 sessions if you're not on a programme).</p></section>`;
}

/* ---------------- REVIEW REPORT (every 4 weeks) ---------------- */
function reviewWindow(p) {
  const every = (p.reviewEvery || 4) * 7, since = Math.round((dayStart(Date.now()) - progStart(p)) / DAY);
  let k = Math.floor(Math.max(0, since) / every); if (k > 0 && since - k * every < 3) k--; // just after a review: show the block that ended
  const start = addDays(progStart(p), k * every), end = Math.min(addDays(start, every), addDays(progEnd(p), 1));
  return { start, end, w1: k * (p.reviewEvery || 4) + 1, w2: Math.min(p.weeks || 4, (k + 1) * (p.reviewEvery || 4)) };
}
function renderReview(app, id) {
  const p = S.progs.find(x => x.id === id); if (!p) { location.hash = "home"; return; }
  const W = reviewWindow(p), inW = l => l.startedAt >= W.start && l.startedAt < W.end, now = Date.now();
  const done = S.logs.filter(l => l.status === "done" && inW(l)), T = []; // T = plain text for Claude
  const line = t => T.push(t);
  let h = topBar("Review report", "#pprog-" + p.id, `${p.name} · weeks ${W.w1}–${W.w2}`) + `<div class="stack">`;
  line(`Set & Pulse review: ${S.me.name}, ${p.name}, weeks ${W.w1}–${W.w2} (${fmtDate(W.start)} to ${fmtDate(addDays(W.end, -1))})`);
  const st = S.me.settings || {}; if (st.birthYear) line(`Age ${ageNow()}, ${st.sex === "f" ? "female" : st.sex === "m" ? "male" : ""}${st.maxHr ? `, max HR ${st.maxHr}` : ""}`);
  // sessions
  const keys = (p.sessions || []).filter(s => !s.optional); let pl = 0, dn = 0; const per = {};
  for (let w = W.w1; w <= W.w2; w++) schedule(p, w).forEach(it => { if (it.sess.optional || it.date >= Math.min(W.end, dayStart(now) + DAY)) return; pl++; const d = doneLog(p, it.sess.key, w); if (d) dn++; const o = per[it.sess.name] = per[it.sess.name] || { pl: 0, dn: 0 }; o.pl++; if (d) o.dn++; });
  const mins = done.reduce((a, l) => a + ((l.endedAt || l.startedAt) - l.startedAt) / 60000, 0);
  h += `<div class="stats"><div class="stat"><div class="eyebrow">Sessions</div><div class="v">${dn}<small> of ${pl}</small></div></div><div class="stat"><div class="eyebrow">Kept up</div><div class="v">${pl ? Math.round(dn / pl * 100) : "–"}<small>%</small></div></div><div class="stat"><div class="eyebrow">Time</div><div class="v" style="font-size:20px">${fmtMins(mins)}</div></div></div>`;
  h += `<section class="card stack"><h3>Sessions</h3><div class="list">${Object.entries(per).map(([n, o]) => `<div class="row between nowrap"><span>${esc(n)}</span><b>${o.dn}/${o.pl}</b></div>`).join("")}</div></section>`;
  line(`\nSESSIONS: ${dn} of ${pl} planned done (${pl ? Math.round(dn / pl * 100) : 0}%), ${fmtMins(mins)} in total.`); Object.entries(per).forEach(([n, o]) => line(`- ${n}: ${o.dn}/${o.pl}`));
  const extra = done.filter(l => l.programmeId !== p.id && l.kind !== "bench"); if (extra.length) line(`- Other sessions: ${extra.map(l => `${l.name} (${fmtShort(l.startedAt)})`).join(", ")}`);
  // strength
  const sv = x => x.measure === "secs" ? x.reps : x.measure === "band" ? bandEq(x) : (e1rm(x.weight, x.reps) || x.reps);
  const byEx = {}; done.filter(l => l.kind === "strength" || !l.kind).forEach(l => (l.sets || []).forEach(x => { const o = byEx[x.exName] = byEx[x.exName] || {}; const b = o[l.id] = o[l.id] || { t: l.startedAt, best: x }; if (sv(x) > sv(b.best)) b.best = x; }));
  const exRows = Object.entries(byEx).map(([n, o]) => { const a = Object.values(o).sort((x, y) => x.t - y.t), f = a[0].best, la = a[a.length - 1].best, c = sv(f) > 0 && a.length > 1 ? sv(la) / sv(f) - 1 : null; return { n, f, la, c, k: a.length }; });
  if (exRows.length) { h += `<section class="card stack"><h3>Strength: first → latest best set</h3><div class="tablewrap"><table><thead><tr><th>Exercise</th><th class="r">First</th><th class="r">Latest</th><th class="r">Change</th></tr></thead><tbody>${exRows.map(r => `<tr><td>${esc(r.n)}</td><td class="r">${esc(setText(r.f))}</td><td class="r">${esc(setText(r.la))}</td><td class="r">${r.c == null ? "–" : `<span style="color:${r.c >= 0 ? "var(--good)" : "var(--pulse)"}">${pct(r.c)}</span>`}</td></tr>`).join("")}</tbody></table></div><p class="tiny muted">Change uses estimated one-rep max for weighted sets, so heavier weight for fewer reps can still count as progress.</p></section>`;
    line(`\nSTRENGTH (best set, first session → latest):`); exRows.forEach(r => line(`- ${r.n}: ${setText(r.f)} → ${setText(r.la)}${r.c != null ? ` (${pct(r.c)})` : ""}, ${plural(r.k, "session")}`)); }
  // rows
  const rows = done.filter(l => l.kind === "row" && l.row);
  if (rows.length) { const byK = {}; rows.forEach(l => (byK[l.name] = byK[l.name] || []).push(l));
    h += `<section class="card stack"><h3>Rows</h3><div class="tablewrap"><table><thead><tr><th>Row</th><th>Date</th><th class="r">m/min</th><th class="r">Avg HR</th><th class="r">Recovery</th></tr></thead><tbody>`; line(`\nROWS:`);
    Object.entries(byK).forEach(([n, ls]) => ls.sort((a, b) => a.startedAt - b.startedAt).forEach(l => { const st2 = hrStats(l), mm = l.row.seconds ? l.row.distance / l.row.seconds * 60 : null, hr = st2 ? st2.avg : l.row.avgHr, rr = rowRecovery(l);
      h += `<tr><td><a href="#log-${esc(l.id)}">${esc(n)}</a></td><td>${fmtShort(l.startedAt)}</td><td class="r">${fmtNum(mm, 1)}</td><td class="r">${fmtNum(hr)}</td><td class="r">${rr && rr.d1 != null ? `−${rr.d1}` : "–"}</td></tr>`;
      line(`- ${n}, ${fmtShort(l.startedAt)}: ${fmtNum(l.row.distance)} m in ${fmtDur(l.row.seconds)} (${fmtNum(mm, 1)} m/min), avg HR ${fmtNum(hr)}, ${l.row.avgSpm || "–"} spm${rr && rr.d1 != null ? `, HR drop ${rr.d1} bpm after 1 min${rr.d3 != null ? ` and ${rr.d3} after 3 min` : ""}` : ""}`); }));
    h += `</tbody></table></div><p class="tiny muted">For the same kind of row, more metres per minute at the same or lower heart rate means your aerobic fitness is improving. Recovery is the heart rate drop in the minute after the last hard effort.</p></section>`; }
  // runs and other
  const runs = done.filter(l => l.kind === "cardio" && l.cardio);
  if (runs.length) { const km = runs.reduce((a, l) => a + (l.cardio.km || 0), 0); h += `<section class="card stack"><h3>Runs and other workouts</h3><p>${plural(runs.length, "workout")}${km ? `, ${fmtNum(km, 1)} km` : ""}.</p></section>`;
    line(`\nRUNS AND OTHER:`); runs.forEach(l => line(`- ${l.cardio.type} ${fmtShort(l.startedAt)}: ${fmtDur(l.cardio.seconds)}${l.cardio.km ? `, ${fmtNum(l.cardio.km, 2)} km (${paceKm(l.cardio.seconds, l.cardio.km)}/km)` : ""}${(hrStats(l) || {}).avg ? `, avg HR ${fmtNum(hrStats(l).avg)}` : ""}`)); }
  // heart
  const effort = done.map(l => ({ l, st: hrStats(l) })).filter(x => x.st);
  if (effort.length) line(`\nHEART RATE: ${plural(effort.length, "session")} with heart rate; average ${fmtNum(avg(effort.map(x => x.st.avg)))} bpm.`);
  // tests
  const bl = benchLogs(), bIn = bl.filter(inW), bPrev = bl.filter(l => l.startedAt < W.start);
  if (bIn.length || bPrev.length) { const latest = bIn[bIn.length - 1] || null, before = bPrev[bPrev.length - 1] || null;
    h += `<section class="card stack"><h3>Benchmark tests</h3>${latest ? "" : `<p class="small" style="color:var(--warn)">No tests recorded in this block yet: <a href="#bench">record them now</a>.</p>`}<div class="tablewrap"><table><thead><tr><th>Test</th><th class="r">Before</th><th class="r">This block</th></tr></thead><tbody>${MEASURES.map(m => { const a = before ? benchValue(before.bench, m.k) : null, b = latest ? benchValue(latest.bench, m.k) : null; return a == null && b == null ? "" : `<tr><td>${esc(m.name)}</td><td class="r">${fmtNum(a, m.dec || 0)}</td><td class="r">${fmtNum(b, m.dec || 0)}</td></tr>`; }).join("")}</tbody></table></div></section>`;
    line(`\nBENCHMARK TESTS (before → this block):`); MEASURES.forEach(m => { const a = before ? benchValue(before.bench, m.k) : null, b = latest ? benchValue(latest.bench, m.k) : null; if (a != null || b != null) line(`- ${m.name}: ${fmtNum(a, m.dec || 0)} → ${fmtNum(b, m.dec || 0)} ${m.unit}`); }); }
  // morning + body
  const msAll = readings("morning"), mIn = msAll.map((l, i) => ({ l, i })).filter(x => inW(x.l));
  if (mIn.length) { const ev = mIn.map(x => evalMorning(msAll, x.i)), hv = ev.map(r => r.hrv).filter(Boolean), rh = ev.map(r => r.rhr).filter(Boolean), sl = ev.map(r => r.sleep).filter(Boolean), easy = ev.filter(r => r.flags.length).length;
    const txt = `${plural(mIn.length, "morning")}: average HRV ${fmtNum(avg(hv))} ms, resting HR ${fmtNum(avg(rh))} bpm${sl.length ? `, sleep ${fmtNum(avg(sl), 1)} h` : ""}; ${plural(easy, "go-easy day")}.`;
    h += `<section class="card stack"><h3>Morning readings</h3><p>${txt}</p></section>`; line(`\nMORNING READINGS: ${txt}`); }
  const bIn2 = readings("body").filter(inW); if (bIn2.length) { const f = bIn2[0].body, la = bIn2[bIn2.length - 1].body; const txt = BODY.filter(b => la[b.k] > 0).map(b => `${b.k === "bmi" ? "BMI" : b.name.toLowerCase()} ${fmtNum(f[b.k], b.dec)} → ${fmtNum(la[b.k], b.dec)}${b.unit === "%" ? "%" : b.unit ? " " + b.unit : ""}`).join(", ");
    h += `<section class="card stack"><h3>Body</h3><p class="small">${esc(txt)}</p></section>`; line(`\nBODY: ${txt}`); }
  // pain + notes
  const pIn = readings("pain").filter(inW); if (pIn.length) { const ar = [...new Set(pIn.map(l => l.pain.area))]; const txt = ar.map(a => { const x = pIn.filter(l => l.pain.area === a); return `${a}: worst ${Math.max(...x.map(l => l.pain.score))}/10, latest ${x[x.length - 1].pain.score}/10`; });
    h += `<section class="card stack"><h3>Aches and pains</h3>${txt.map(t => `<p class="small">${esc(t)}</p>`).join("")}</section>`; line(`\nACHES AND PAINS:`); txt.forEach(t => line("- " + t)); pIn.filter(l => l.pain.note).forEach(l => line(`  (${fmtShort(l.startedAt)} ${l.pain.area}: ${l.pain.note})`)); }
  const notes = done.filter(l => (l.notes || "").trim()); if (notes.length) { line(`\nSESSION NOTES:`); notes.forEach(l => line(`- ${fmtShort(l.startedAt)} ${l.name}: ${l.notes.trim()}`));
    h += `<section class="card stack"><h3>Your notes</h3>${notes.map(l => `<p class="small"><b>${fmtShort(l.startedAt)} ${esc(l.name)}:</b> ${esc(l.notes.trim())}</p>`).join("")}</section>`; }
  h += `<section class="card stack"><h3>Plan the next block with Claude</h3><p class="small muted">Copies this whole report as text. Paste it into a chat with Claude and ask for the next ${plural(p.reviewEvery || 4, "week")}.</p><button class="primary wide" id="rvCopy">Copy report for Claude</button><textarea id="rvText" readonly style="font-size:12px;min-height:120px">${esc(T.join("\n"))}</textarea></section></div>`;
  app.innerHTML = h;
  $("#rvCopy").onclick = async () => { try { await navigator.clipboard.writeText($("#rvText").value); toast("Copied: paste it into Claude"); } catch { $("#rvText").select(); toast("Selected: tap Copy"); } };
}

const COLOURS = ["blue", "coral", "violet", "green", "teal", "pink", "gold"];
/* ---------------- WEEKLY SUMMARY + PERSONAL BESTS ---------------- */
function weekStartOf(ms) { const d = dayStart(ms); return addDays(d, -((new Date(d).getDay() + 6) % 7)); } // Monday
function personalBests(t0, t1) { // new bests set between t0 and t1, compared with everything before
  const out = [], best = {};
  const consider = (key, label, v, text, l, up = true) => {
    if (v == null || !(v > 0)) return; const b = best[key], better = b == null || (up ? v > b.v + 1e-9 : v < b.v - 1e-9);
    if (b != null && better && l.startedAt >= t0 && l.startedAt < t1) out.push({ label, text, prev: b.text, id: l.id, t: l.startedAt });
    if (better) best[key] = { v, text };
  };
  S.logs.filter(l => l.status === "done").sort((a, b) => a.startedAt - b.startedAt).forEach(l => {
    if (l.kind === "strength" || !l.kind) { const per = {}; (l.sets || []).forEach(x => { const v = x.measure === "secs" ? x.reps : x.measure === "band" ? bandEq(x) : (e1rm(x.weight, x.reps) || x.reps); if (!per[x.exName] || v > per[x.exName].v) per[x.exName] = { v, x }; });
      Object.entries(per).forEach(([n, o]) => consider("ex:" + n, n, o.v, setText(o.x), l)); }
    if (l.kind === "row" && l.row && l.row.distance > 0) { consider("row:dist", "Longest row", l.row.distance, `${fmtNum(l.row.distance)} m`, l);
      if (l.row.seconds >= 600) consider("row:pace", "Row distance per minute (10 min+)", l.row.distance / l.row.seconds * 60, `${fmtNum(l.row.distance / l.row.seconds * 60, 1)} m/min`, l); }
    if (l.kind === "cardio" && l.cardio && l.cardio.type === "Run" && l.cardio.km > 0) { consider("run:km", "Longest run", l.cardio.km, `${fmtNum(l.cardio.km, 1)} km`, l);
      if (l.cardio.km >= 3) consider("run:pace", "Fastest run pace (3 km+)", l.cardio.seconds / l.cardio.km, `${paceKm(l.cardio.seconds, l.cardio.km)} /km`, l, false); }
    if (l.kind === "bench") MEASURES.filter(m => m.up !== null && m.k !== "rhr").forEach(m => { const v = benchValue(l.bench, m.k); consider("b:" + m.k, m.name.replace("*", ""), v, `${fmtNum(v, m.dec || 0)}${m.short ? " " + m.short : ""}`, l, m.up); });
  });
  return out;
}
function weekSummary(ws) {
  const we = addDays(ws, 7), today = dayStart(Date.now()); let planned = 0, done = 0, due = 0;
  S.progs.filter(p => !p.archived).forEach(p => { const a = Math.max(1, progWeek(p, ws)), b = Math.min(p.weeks || 4, progWeek(p, we - 1));
    for (let w = a; w <= b; w++) schedule(p, w).forEach(it => { if (it.date < ws || it.date >= we || it.sess.optional) return; planned++; if (it.date <= today) due++; if (doneLog(p, it.sess.key, w)) done++; }); });
  const logs = S.logs.filter(l => l.status === "done" && l.startedAt >= ws && l.startedAt < we);
  const mins = logs.reduce((a, l) => a + ((l.endedAt || l.startedAt) - l.startedAt) / 60000, 0);
  return { ws, we, planned, done, due, sessions: logs.length, mins, pbs: personalBests(ws, we) };
}
const fmtMins = m => m >= 60 ? `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, "0")} m` : `${Math.round(m)} min`;
const weekRange = ws => `${fmtShort(ws)} – ${fmtShort(addDays(ws, 6))}`;
function weekCard() {
  const tw = weekSummary(weekStartOf(Date.now())), lw = weekSummary(addDays(weekStartOf(Date.now()), -7));
  if (!tw.planned && !tw.sessions && !lw.sessions) return "";
  const allDone = tw.planned && tw.done >= tw.planned;
  let sk = { current: 0 }; try { sk = streakInfo(); } catch (e) { console.error(e); }
  let h = `<section class="card stack"><div class="row between nowrap"><h3>This week</h3><span class="small muted">${sk.current ? `🔥 ${plural(sk.current, "week")} in a row · ` : ""}${weekRange(tw.ws)}</span></div>
    <div class="stats"><div class="stat"><div class="eyebrow">Planned</div><div class="v">${tw.done}<small> of ${tw.planned}</small></div></div><div class="stat"><div class="eyebrow">Time</div><div class="v" style="font-size:20px">${fmtMins(tw.mins)}</div></div><div class="stat"><div class="eyebrow">New bests</div><div class="v">${tw.pbs.length}</div></div></div>`;
  if (tw.planned) h += `<div class="bar" style="height:6px;border-radius:3px;background:var(--sunk);overflow:hidden"><div style="height:100%;width:${Math.round(Math.min(1, tw.done / tw.planned) * 100)}%;background:var(--good)"></div></div>`;
  if (allDone) h += `<p class="small"><b style="color:var(--good)">Every planned session done this week.</b></p>`;
  else if (tw.due > tw.done) h += `<p class="small muted">${plural(tw.due - tw.done, "session")} due so far still to do.</p>`;
  if (tw.pbs.length) h += `<div class="list">${tw.pbs.slice(-4).reverse().map(b => `<a class="row between nowrap" href="#log-${esc(b.id)}" style="text-decoration:none;color:inherit"><span class="small">🏅 ${esc(b.label)}</span><b class="small">${esc(b.text)}</b></a>`).join("")}</div>`;
  if (lw.planned || lw.sessions) h += `<p class="small muted" style="border-top:1px solid var(--line);padding-top:8px">Last week: ${lw.planned ? `${lw.done} of ${lw.planned} planned` : plural(lw.sessions, "session")} · ${fmtMins(lw.mins)}${lw.pbs.length ? ` · ${plural(lw.pbs.length, "new best")}` : ""}</p>`;
  return h + `</section>`;
}
function weeksSection() {
  const t = weekStartOf(Date.now()), rows = [];
  for (let i = 0; i < 8; i++) { const w = weekSummary(addDays(t, -7 * i)); if (w.planned || w.sessions) rows.push(w); }
  if (!rows.length) return "";
  const recent = personalBests(Date.now() - 28 * DAY, Infinity);
  return `<section class="card stack"><h3>Week by week</h3><div class="tablewrap"><table><thead><tr><th>Week of</th><th class="r">Planned</th><th class="r">Sessions</th><th class="r">Time</th><th class="r">Bests</th></tr></thead><tbody>${rows.map(w => `<tr><td>${fmtShort(w.ws)}</td><td class="r">${w.planned ? `${w.done}/${w.planned}` : "–"}</td><td class="r">${w.sessions}</td><td class="r">${fmtMins(w.mins)}</td><td class="r">${w.pbs.length || "–"}</td></tr>`).join("")}</tbody></table></div>
    ${recent.length ? `<div class="eyebrow">New bests, last 4 weeks</div><div class="list">${recent.reverse().map(b => `<a class="row between nowrap" href="#log-${esc(b.id)}" style="text-decoration:none;color:inherit;padding:4px 0;border-top:1px solid var(--line)"><span class="small">${esc(b.label)} <span class="tiny muted">${fmtShort(b.t)}</span></span><span class="small"><b>${esc(b.text)}</b> <span class="tiny muted">was ${esc(b.prev)}</span></span></a>`).join("")}</div>` : ""}
    <p class="tiny muted">Weeks run Monday to Sunday. Planned counts your programme sessions (not optional ones). A best is your best-ever set on an exercise (by estimated one-rep max, or reps for bodyweight and timed exercises), your longest or fastest row or run, or a better benchmark test.</p></section>`;
}
/* The next 2 weeks' plan, kept in settings so the phone's morning notification can say what's on. */
function upcomingDays() {
  const t0 = dayStart(Date.now()), days = {}; for (let i = 0; i < 14; i++) days[dayKey(addDays(t0, i))] = [];
  S.progs.filter(p => !p.archived).forEach(p => {
    for (let w = 1; w <= (p.weeks || 4); w++) schedule(p, w).forEach(it => { const k = dayKey(it.date); if (days[k] && !doneLog(p, it.sess.key, w)) days[k].push(it.sess.name + (it.sess.optional ? " (optional)" : "")); });
    const tp = todayPlan(p); if (tp.state === "on") tp.missed.forEach(i => days[dayKey(t0)].push("catch up " + i.sess.name));
  });
  const none = !S.progs.some(p => !p.archived);
  const out = {}; Object.keys(days).forEach(k => out[k] = none ? "your own training" : days[k].join(", ")); return out;
}
function syncUpcoming() {
  if (!S.me || !S.loaded) return; try { const st = S.me.settings || {}, days = upcomingDays();
  if (st.upcoming && JSON.stringify(st.upcoming.days) === JSON.stringify(days)) return;
  saveSettings({ ...st, upcoming: { made: dayKey(Date.now()), days } }); } catch (e) { console.error(e); }
}

/* ---------------- MORNING READINGS + BODY COMPOSITION (adults) ----------------
   Stored as logs with status "reading", so they never count as sessions or show in History. */
function isAdult() { const a = ageNow(); return a != null ? a >= 18 : !["victoria", "duarte"].includes(S.me && S.me.id); }
function readings(kind) { return S.logs.filter(l => l.kind === kind && l.status === "reading" && l[kind]).sort((a, b) => a.startedAt - b.startedAt); }
const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
function evalMorning(ms, i) { // ms sorted oldest first; compares reading i with the 7 mornings before it
  const last = ms[i], m = last.morning;
  const base = ms.filter((l, j) => j < i && l.startedAt >= last.startedAt - 7.5 * DAY);
  const hB = base.map(l => +l.morning.hrv).filter(v => v > 0), rB = base.map(l => +l.morning.rhr).filter(v => v > 0);
  const r = { last, date: m.date || dayKey(last.startedAt), isToday: (m.date || dayKey(last.startedAt)) === dayKey(Date.now()), hrv: +m.hrv || null, rhr: +m.rhr || null, sleep: +m.sleep || null, need: Math.max(0, 3 - Math.max(hB.length, rB.length)), flags: [] };
  if (hB.length >= 3) { r.hrvBase = avg(hB); const sd = Math.sqrt(hB.reduce((x, v) => x + (v - r.hrvBase) ** 2, 0) / (hB.length - 1)); r.hrvLow = r.hrvBase - Math.max(sd, r.hrvBase * .07); }
  if (rB.length >= 3) r.rhrBase = avg(rB);
  if (r.hrv && r.hrvLow != null && r.hrv < r.hrvLow) r.flags.push(`HRV ${fmtNum(r.hrv)} ms is below your usual ${fmtNum(r.hrvBase)}`);
  if (r.rhr && r.rhrBase != null && r.rhr >= r.rhrBase + 5) r.flags.push(`resting heart rate ${fmtNum(r.rhr)} is ${fmtNum(r.rhr - r.rhrBase)} above your usual ${fmtNum(r.rhrBase)}`);
  if (r.sleep && r.sleep < 5) r.flags.push(`sleep was only ${fmtNum(r.sleep, 1)} hours`);
  else if (r.sleep && r.sleep < 6.5 && r.flags.length) r.flags.push(`sleep was ${fmtNum(r.sleep, 1)} hours`);
  return r;
}
function morningStatus() { const ms = readings("morning"); return ms.length ? evalMorning(ms, ms.length - 1) : null; }function morningText(r) {
  const bits = [];
  if (r.hrv) bits.push(`HRV <b>${fmtNum(r.hrv)}</b> ms${r.hrvBase != null ? ` <span class="muted">(usual ${fmtNum(r.hrvBase)})</span>` : ""}`);
  if (r.rhr) bits.push(`Resting HR <b>${fmtNum(r.rhr)}</b> bpm${r.rhrBase != null ? ` <span class="muted">(usual ${fmtNum(r.rhrBase)})</span>` : ""}`);
  if (r.sleep) bits.push(`Sleep <b>${fmtNum(r.sleep, 1)}</b> h`);
  return bits.join(" · ");
}
function morningCard(r, full) {
  if (!r) return "";
  const when = r.isToday ? "This morning" : `Last reading ${fmtShort(r.last.startedAt)}`;
  if (r.flags.length && (r.isToday || full)) return `<div class="notice warn"><b>${r.isToday ? "Go easy today." : "Go-easy day (" + fmtShort(r.last.startedAt) + ")."}</b> Your ${r.flags.join(", and your ")}. That can mean poor sleep, stress, illness coming on or tiredness from training. Keep today's session light (lighter weights, an easy row or a walk), or move it to tomorrow.<p class="small" style="margin-top:6px">${when}: ${morningText(r)}</p></div>`;
  if (!r.isToday && !full) return "";
  return `<div class="card flat"><div class="eyebrow">${when}</div><p class="small" style="margin-top:4px">${morningText(r)}</p><p class="tiny muted">${r.need ? `Building your usual level: ${plural(r.need, "more morning")} needed before the app can say when to go easy.` : "Within your usual range: good to train as planned."}</p></div>`;
}
const BODY = [
  { k: "weight", name: "Weight", unit: "kg", dec: 1 }, { k: "bmi", name: "BMI", unit: "", dec: 1 }, { k: "fat", name: "Body fat", unit: "%", dec: 1 },
  { k: "muscle", name: "Muscle", unit: "%", dec: 1 }, { k: "water", name: "Water", unit: "%", dec: 1 }, { k: "bone", name: "Bone", unit: "kg", dec: 1 }
];
function bodySection() {
  const bs = readings("body");
  let h = `<section class="card stack"><div class="row between nowrap"><h3>Body composition</h3><a class="btn" href="#body">Add reading</a></div>`;
  if (!bs.length) return h + `<p class="small muted">Copy the numbers from your scale after you weigh in. For readings you can compare, weigh at the same time each morning: after the toilet, before eating or drinking, barefoot on the same spot.</p></section>`;
  h += `<div class="tablewrap"><table><thead><tr><th></th><th class="r">Latest</th><th class="r">Change</th></tr></thead><tbody>${BODY.map(b => { const has = bs.filter(l => l.body[b.k] > 0); if (!has.length) return ""; const fv = has[0].body[b.k], lv = has[has.length - 1].body[b.k]; const d = has.length > 1 ? lv - fv : null; return `<tr><td>${b.name}</td><td class="r">${fmtNum(lv, b.dec)}${b.unit ? `<span class="tiny muted"> ${b.unit}</span>` : ""}</td><td class="r">${d == null ? "–" : (d > 0 ? "+" : d < 0 ? "−" : "") + fmtNum(Math.abs(d), b.dec)}</td></tr>`; }).join("")}</tbody></table></div>
    <p class="tiny muted">Latest ${fmtDate(bs[bs.length - 1].startedAt)}${bs.length > 1 ? `; change since your first reading on ${fmtDate(bs[0].startedAt)}` : ""}. Home scales estimate fat, muscle, water and bone from a small electrical current, so a glass of water or a workout can move them a lot. Watch the trend over several weeks, not single days. Bone is an estimate of the mineral weight of your skeleton; it barely changes.</p>
    <select id="bodyPick" aria-label="Measure">${BODY.filter(b => bs.some(l => l.body[b.k] > 0)).map(b => `<option value="${b.k}">${b.name}</option>`).join("")}</select><div class="chart" id="bodyChart"></div>
    <div class="list">${bs.slice(-5).reverse().map(l => `<a class="row between nowrap" href="#body-${esc(l.id)}" style="text-decoration:none;color:inherit;padding:6px 0;border-top:1px solid var(--line)"><span>${fmtDate(l.startedAt)}</span><span class="small muted">${fmtNum(l.body.weight, 1)} kg${l.body.fat > 0 ? ` · ${fmtNum(l.body.fat, 1)}% fat` : ""}</span></a>`).join("")}</div></section>`;
  return h;
}
function bindBody() {
  const bp = $("#bodyPick"); if (!bp) return;
  const draw = () => { const b = BODY.find(x => x.k === bp.value); drawLine($("#bodyChart"), readings("body").filter(l => l.body[b.k] > 0).map(l => ({ label: fmtShort(l.startedAt), v: +l.body[b.k] })), { fmt: v => fmtNum(v, b.dec), unit: b.unit, color: "var(--accent)" }); };
  bp.onchange = draw; draw();
}
function morningSection() {
  const ms = readings("morning"), r = morningStatus();
  let h = `<section class="card stack"><h3>Morning readings</h3>`;
  if (!ms.length) return h + `<p class="small muted">Your heart rate variability (HRV) and resting heart rate, sent from your iPhone each morning when you stop your alarm. Set it up under <a href="#me">Me</a>.</p></section>`;
  h += morningCard(r, true);
  const recent = ms.filter(l => l.startedAt > Date.now() - 42 * DAY);
  h += `<div><div class="eyebrow">HRV, last 6 weeks (ms, higher is usually better)</div><div class="chart" id="mHrv"></div></div><div><div class="eyebrow">Resting heart rate, last 6 weeks (bpm, lower is usually better)</div><div class="chart" id="mRhr"></div></div>${ms.some(l => l.morning.sleep > 0) ? `<div><div class="eyebrow">Sleep, last 6 weeks (hours)</div><div class="chart" id="mSleep"></div></div>` : ""}
    <p class="tiny muted">The app compares each morning with your previous 7 mornings. It flags a go-easy day when HRV is clearly below your usual level, resting heart rate is 5 or more above it, or you slept under 5 hours. One low morning isn't a problem; several in a row are worth taking seriously. These are training guides, not medical advice.</p></section>`;
  return h;
}
function bindMorning() {
  if (!$("#mHrv")) return; const recent = readings("morning").filter(l => l.startedAt > Date.now() - 42 * DAY);
  drawLine($("#mHrv"), recent.filter(l => l.morning.hrv > 0).map(l => ({ label: fmtShort(l.startedAt), v: +l.morning.hrv })), { fmt: v => fmtNum(v), unit: "ms", color: "var(--accent)" });
  drawLine($("#mRhr"), recent.filter(l => l.morning.rhr > 0).map(l => ({ label: fmtShort(l.startedAt), v: +l.morning.rhr })), { fmt: v => fmtNum(v), unit: "bpm", color: "var(--pulse)" });
  if ($("#mSleep")) drawBars($("#mSleep"), recent.filter(l => l.morning.sleep > 0).map(l => ({ label: fmtShort(l.startedAt), v: +l.morning.sleep })), { fmt: v => fmtNum(v, 1), unit: "h", color: "var(--accent)" });
}
function renderBodyForm(app, id) {
  const ed = id ? S.logs.find(l => l.id === id && l.kind === "body") : null; const b = ed ? ed.body : {};
  const ht = +((S.me.settings || {}).heightCm) || 0;
  const f = (k, label, mode = "decimal") => `<label class="f grow">${label}<input id="b_${k}" inputmode="${mode}" value="${b[k] > 0 ? b[k] : ""}"></label>`;
  app.innerHTML = topBar(ed ? "Scale reading" : "Add a scale reading", "#fitness", "Copy the numbers from your scale") + `<form class="stack" id="bf">
    <label class="f">Date<input type="date" id="b_date" value="${dayKey(ed ? ed.startedAt : Date.now())}"></label>
    <div class="row nowrap">${f("weight", "Weight (kg)")}${f("bmi", "BMI")}</div>
    <div class="row nowrap">${f("fat", "Body fat %")}${f("muscle", "Muscle %")}</div>
    <div class="row nowrap">${f("water", "Water %")}${f("bone", "Bone (kg)")}</div>
    <p class="small muted">${ht ? `Leave BMI blank and the app works it out from your height (${ht} cm).` : `Copy BMI from the scale, or add your height under <a href="#me">Me</a> and the app works it out.`} Only weight is needed; fill in whatever else the scale shows.</p>
    <button class="primary wide" type="submit">Save reading</button>${ed ? `<button type="button" class="ghost danger" id="bDel">Delete this reading</button>` : ""}</form>`;
  $("#bf").onsubmit = e => {
    e.preventDefault(); const g = k => { const v = parseFloat(String($("#b_" + k).value).replace(",", ".")); return v > 0 ? v : 0; };
    const body = {}; BODY.forEach(x => body[x.k] = g(x.k));
    if (!(body.weight >= 20 && body.weight <= 300)) return toast("Enter your weight in kg.");
    if (["fat", "muscle", "water"].some(k => body[k] > 100)) return toast("Percentages must be 100 or less.");
    if (!body.bmi && ht >= 100) body.bmi = Math.round(body.weight / (ht / 100) ** 2 * 10) / 10;
    const [y, m, d] = $("#b_date").value.split("-").map(Number); const t = new Date(y, m - 1, d, 7).getTime();
    const log = ed || { id: uid(), kind: "body", status: "reading", name: "Scale reading", sets: [], exercises: [], hr: [], hrT0: 0 };
    Object.assign(log, { startedAt: t, endedAt: t, body }); saveLog(log); toast("Reading saved"); location.hash = "fitness";
  };
  if ($("#bDel")) confirmBtn($("#bDel"), "Tap again to delete", () => { deleteLog(ed.id); toast("Deleted"); location.hash = "fitness"; });
}
function morningShortcutHelp(key, adult) {
  const fn = adult ? "fit_post_morning" : "fit_today", url = `${SUPABASE_URL}/rest/v1/rpc/${fn}`;
  const row = (label, val, id) => `<div class="stack tight"><div class="eyebrow">${label}</div><div class="row nowrap"><code id="${id}" style="flex:1;min-width:0;overflow-wrap:anywhere;font-size:12px;background:var(--sunk);padding:6px 8px;border-radius:8px">${esc(val)}</code><button type="button" data-copy="${id}">Copy</button></div></div>`;
  const url5 = `<li>Add <b>Get Contents of URL</b>. Paste the address below. Tap the arrow: Method <b>POST</b>. Under Headers add three: <b>apikey</b>, <b>Authorization</b> and <b>Content-Type</b>, with the values below.</li>`;
  const notif = `<li>Add <b>Get Dictionary Value</b>: get <b>Value</b> for key <b>message</b> in <b>Contents of URL</b>. Then add <b>Show Notification</b> and put the <b>Dictionary Value</b> variable in it.</li>`;
  const steps = adult ? `
    <li>Open <b>Shortcuts</b>, tap <b>Automation</b>, then <b>+</b>. Choose <b>Alarm</b>, then <b>Is Stopped</b> (your usual alarm, or Any). Choose <b>Run Immediately</b> and turn off Notify When Run. Tap <b>Next</b>, then <b>New Blank Automation</b>.</li>
    <li>Add <b>Find Health Samples</b>. Type <b>Heart Rate Variability</b>, with a filter <b>Start Date is today</b>. Sort by <b>Start Date</b>, <b>Latest First</b>, limit <b>10</b>.</li>
    <li>Add <b>Calculate Statistics</b>: <b>Average</b> of Health Samples.</li>
    <li>Add another <b>Find Health Samples</b>. Type <b>Resting Heart Rate</b>, sort by <b>Start Date</b>, <b>Latest First</b>, limit <b>1</b>.</li>
    ${url5}
    <li>Request Body <b>JSON</b>. Add three fields: <b>p_key</b> (Text) with your key; <b>p_hrv</b> (Number), then pick the <b>Statistics Result</b> variable; <b>p_rhr</b> (Number), then pick the second <b>Health Samples</b> variable.</li>
    <li><i>Optional, to add sleep:</i> before Get Contents of URL, add <b>Find Health Samples</b>, Type <b>Sleep Analysis</b>, <b>Start Date is in the last 1 day</b>, and two more filters, <b>Value is not In Bed</b> and <b>Value is not Awake</b>. Then <b>Get Details of Health Samples</b>: <b>Duration</b>. Then <b>Calculate Statistics</b>: <b>Sum</b>. In the JSON body add <b>p_sleep</b> (Number) and pick this second <b>Statistics Result</b>. Hours, minutes or seconds all work.</li>
    ${notif}
    <li>Tap <b>Done</b>. To test it now, open the automation and tap the play button: a notification should say what's on today. Refresh this app and the readings appear on Home and Fitness.</li>` : `
    <li>Open <b>Shortcuts</b>, tap <b>Automation</b>, then <b>+</b>. Choose <b>Time of Day</b>, pick a time (say 7:15) and the days you want. Choose <b>Run Immediately</b>. Tap <b>Next</b>, then <b>New Blank Automation</b>.</li>
    ${url5}
    <li>Request Body <b>JSON</b>. Add one field: <b>p_key</b> (Text) with your key.</li>
    ${notif}
    <li>Tap <b>Done</b>. To test it, open the automation and tap the play button: a notification should say what's on today.</li>`;
  return `<details><summary class="small"><b>How to build the Shortcut</b> (about ${adult ? 10 : 5} minutes, once)</summary><ol class="small stack tight" style="padding-left:18px;margin-top:8px">${steps}</ol>
    ${row("Address", url, "msUrl")}${row("apikey", SUPABASE_KEY, "msApi")}${row("Authorization", "Bearer " + SUPABASE_KEY, "msAuth")}${row("Content-Type", "application/json", "msCt")}${key ? row("p_key", key, "msKey2") : ""}
    <p class="tiny muted">${adult ? "Your Apple Watch records HRV while you sleep, so the average of today's readings (since midnight) gives a steady overnight figure. If it runs twice on the same morning, the second run just updates it. " : ""}The notification uses the plan from the last time Set &amp; Pulse was opened on any phone, so open the app every few days.</p></details>`;
}
function bindCopy() { $$("[data-copy]").forEach(b => b.onclick = async () => { const el = $("#" + b.dataset.copy); try { await navigator.clipboard.writeText(el.textContent); toast("Copied"); } catch { const r = document.createRange(); r.selectNodeContents(el); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); toast("Selected: tap Copy"); } }); }

function seriesFor(k) {
  const out = benchLogs().map(l => ({ t: l.startedAt, v: benchValue(l.bench, k), id: l.id })).filter(x => x.v != null);
  if (k === "weight") readings("body").forEach(l => { if (l.body.weight > 0) out.push({ t: l.startedAt, v: +l.body.weight, id: l.id }); });
  if (k === "rhr") { const ms = readings("morning").filter(l => l.morning.rhr > 0); // 7-day average, so one odd morning doesn't move the score
    ms.forEach(l => { const w = ms.filter(x => x.startedAt <= l.startedAt && x.startedAt > l.startedAt - 7 * DAY).map(x => +x.morning.rhr); out.push({ t: l.startedAt, v: Math.round(avg(w)), id: l.id }); }); }
  if (k === "hrr") S.logs.filter(l => l.kind === "row" && l.status === "done").forEach(l => { const r = rowRecovery(l); if (r && r.d1 != null) out.push({ t: l.startedAt, v: r.d1, id: l.id, row: true }); });
  return out.sort((a, b) => a.t - b.t);
}
/* Heart rate recovery after the last hard effort of a row: uses the rest periods Ergzone marks,
   or, failing that, the end of the last hard stretch (24 spm or more). Needs 3 minutes of data after it. */
function rowRecovery(log) {
  const row = log.row; if (!row) return null;
  const hr = hrSeries(log); if (hr.length < 10) return null;
  let startSec = null;
  const rests = (row.rests || []).filter(r => r[1] - r[0] >= 50); let restLen = null;
  if (rests.length) { const last = rests[rests.length - 1]; startSec = last[0]; restLen = last[1] - last[0] + 1; }
  else if (row.spm && row.spm.length > 4) {
    const sp = []; for (let i = 0; i + 1 < row.spm.length; i += 2) sp.push([row.spm[i], row.spm[i + 1]]);
    const hard = sp.filter(x => x[1] >= 24); if (!hard.length) return null;
    const lastHard = hard[hard.length - 1][0];
    const after = sp.filter(x => x[0] > lastHard && x[0] <= lastHard + 180);
    if (!after.length || after[after.length - 1][0] < lastHard + 170) return null;
    startSec = lastHard + 5;
  }
  if (startSec == null) return null;
  const at = log.startedAt + startSec * 1000;
  const near = (t, gap) => { let best = null, bd = Infinity; for (const [ts, b] of hr) { const d = Math.abs(ts - t); if (d < bd) { bd = d; best = b; } } return bd <= gap ? best : null; };
  let peak = null; for (const [ts, b] of hr) if (ts >= at - 15000 && ts <= at + 5000 && (peak == null || b > peak)) peak = b;
  const h1 = near(at + 60000, 10000), h3 = near(at + 180000, 15000);
  if (peak == null || h1 == null) return null;
  return { at, start: peak, h1, h3, d1: peak - h1, d3: h3 != null ? peak - h3 : null, restLen };
}
function fitnessScore(upTo = Infinity) {
  const age = ageNow(), sex = sexNow(); if (age == null || !sex) return { missing: true };
  const parts = [];
  MEASURES.filter(m => m.scored).forEach(m => { const s = seriesFor(m.k).filter(x => x.t <= upTo); if (!s.length) return; const v = s[s.length - 1].v; const sc = measureScore(m.k, v, age, sex); if (sc != null) parts.push({ m, v, sc, t: s[s.length - 1].t }); });
  if (parts.length < 2) return { parts, score: null };
  return { parts, score: Math.round(parts.reduce((a, p) => a + p.sc, 0) / parts.length) };
}
function strengthChange() { // average change across exercises, first session vs latest
  const strength = S.logs.filter(l => (l.kind === "strength" || !l.kind) && l.status === "done").sort((a, b) => a.startedAt - b.startedAt);
  const byEx = {};
  strength.forEach(l => { const per = {}; (l.sets || []).forEach(s => { const v = s.measure === "secs" ? s.reps : s.measure === "band" ? bandEq(s) : (e1rm(s.weight, s.reps) || s.reps); per[s.exName] = Math.max(per[s.exName] || 0, v); });
    Object.entries(per).forEach(([n, v]) => { (byEx[n] = byEx[n] || []).push({ t: l.startedAt, v }); }); });
  const ch = Object.values(byEx).filter(a => a.length >= 2 && a[0].v > 0).map(a => Math.max(-.5, Math.min(.5, a[a.length - 1].v / a[0].v - 1)));
  return ch.length ? { change: ch.reduce((a, b) => a + b, 0) / ch.length, n: ch.length, since: strength[0].startedAt } : null;
}
function improvement() {
  const items = [];
  MEASURES.filter(m => m.up !== null).forEach(m => { const s = seriesFor(m.k); if (s.length < 2) return; const a = s[0].v, b = s[s.length - 1].v; if (!a) return;
    const c = m.up ? b / a - 1 : a / b - 1; items.push({ name: m.name, change: Math.max(-.5, Math.min(.5, c)), since: s[0].t }); });
  const sc = strengthChange(); if (sc) items.push({ name: `Strength (${plural(sc.n, "exercise")})`, change: sc.change, since: sc.since });
  if (!items.length) return null;
  return { items, overall: items.reduce((a, x) => a + x.change, 0) / items.length, since: Math.min(...items.map(x => x.since)) };
}
function nextBenchDate() {
  const p = S.progs.find(x => !x.archived); if (p) return reviewInfo(p).date;
  const b = benchLogs(); return b.length ? addDays(dayStart(b[b.length - 1].startedAt), 28) : null;
}
const pct = c => `${c >= 0 ? "+" : "−"}${fmtNum(Math.abs(c) * 100)}%`;

function renderBench(app, arg) {
  const edit = arg ? S.logs.find(l => l.id === arg && l.kind === "bench") : null;
  const b = edit ? edit.bench : {}; const st = S.me.settings || {};
  const v = k => b[k] != null && b[k] !== "" ? esc(b[k]) : "";
  app.innerHTML = topBar(edit ? "Edit benchmarks" : "Benchmark tests", "#fitness", "Fill in the tests you did. Leave the rest blank.") + `<form class="stack" id="bf">
    <label class="f">Date<input type="date" id="bDate" value="${dayKey(edit ? edit.startedAt : Date.now())}"></label>
    <section class="card stack"><h3>Strength and endurance</h3>
      <div class="row nowrap"><label class="f grow">Push-ups (max)<input id="b_pushups" inputmode="numeric" value="${v("pushups")}"></label><label class="f grow">Plank (seconds)<input id="b_plank" inputmode="numeric" value="${v("plank")}"></label></div>
      <div class="row nowrap"><label class="f grow">Pull-ups (max)<input id="b_pullups" inputmode="numeric" value="${v("pullups")}"></label><label class="f grow">Band<select id="b_band">${BANDS.map(x => `<option value="${x[0]}" ${x[0] === (b.band || "none") ? "selected" : ""}>${esc(x[1])}</option>`).join("")}</select></label></div>
      <details><summary>How to do these tests</summary><ul class="small" style="margin:6px 0 0;padding-left:18px">
        <li><b>Push-ups:</b> full push-ups, chest down to a fist's height from the floor. Count until your form breaks.</li>
        <li><b>Plank:</b> on forearms, body straight. Stop when your hips sag or lift.</li>
        <li><b>Pull-ups:</b> start from a dead hang, chin over the bar. Note the band you used: the app turns band-assisted reps into "equivalent" pull-ups.</li>
        <li>Rest 3 minutes between tests. Do them fresh, at the start of a session.</li></ul></details></section>
    <section class="card stack"><h3>Heart and lungs</h3>
      <div class="row nowrap"><label class="f grow">10-min row (metres)<input id="b_row10" inputmode="numeric" value="${v("row10")}"></label></div>
      <div class="row nowrap"><label class="f grow">HR at the end of the row<input id="b_rowHrEnd" inputmode="numeric" value="${v("rowHrEnd")}"></label><label class="f grow">HR 1 minute later<input id="b_rowHr1" inputmode="numeric" value="${v("rowHr1")}"></label></div>
      <details><summary>How to do the row test</summary><p class="small" style="margin-top:6px">Warm up for 5 minutes, then row 10 minutes as far as you can at an even, hard pace. As you stop, read your heart rate on the watch, then sit still and read it again exactly 1 minute later. The drop shows how fast you recover. Use the same damper setting every time; the distance is for comparing with yourself, not with other rowers.</p></details>
      <div class="row nowrap"><label class="f grow">Resting heart rate (bpm)<input id="b_rhr" inputmode="numeric" value="${v("rhr")}"></label><button type="button" id="rhrPaste" style="align-self:flex-end">Paste</button></div>
      <details><summary>Get resting heart rate from your watch</summary><ol class="steps small"><li>New shortcut <code>Resting HR</code>: <b>Find Health Samples</b>, Type is <b>Resting Heart Rate</b>, last 7 days, Latest First, Limit 7.</li><li><b>Text</b>: insert <i>Health Samples</i> and choose <b>Value</b>.</li><li><b>Copy to Clipboard</b>, then <b>Show Alert</b> "Resting HR ready".</li><li>Run it, come back and tap <b>Paste</b>: the app uses the 7-day average.</li></ol></details></section>
    ${st.trackWeight ? `<section class="card stack"><h3>Body</h3><label class="f">Weight (kg)<input id="b_weight" inputmode="decimal" value="${v("weight")}"></label></section>` : ""}
    <button class="primary wide" type="submit">Save benchmarks</button>${edit ? `<button type="button" class="ghost danger" id="bDel">Delete this entry</button>` : ""}</form>`;
  $("#rhrPaste").onclick = async () => {
    try { const t = await navigator.clipboard.readText(); const nums = t.split(/\r?\n/).map(x => x.trim()).filter(x => /^\d+(\.\d+)?$/.test(x)).map(Number).filter(x => x >= 30 && x <= 130);
      let vals = nums; if (!vals.length) vals = parseHr(t, 0, Infinity).kept.map(k => k[1]).filter(x => x <= 130);
      if (!vals.length) return toast("No resting heart rate found on the clipboard.");
      $("#b_rhr").value = Math.round(vals.reduce((a, x) => a + x, 0) / vals.length); toast(`Average of ${plural(vals.length, "day")}`);
    } catch { toast("This phone didn't allow reading the clipboard. Type the number instead."); }
  };
  $("#bf").onsubmit = e => {
    e.preventDefault(); const nb = {}; let any = false;
    ["pushups", "plank", "pullups", "row10", "rowHrEnd", "rowHr1", "rhr", "weight"].forEach(k => { const el = $("#b_" + k); if (!el) return; const x = parseFloat(el.value); if (!isNaN(x) && x >= 0 && el.value !== "") { nb[k] = x; any = true; } });
    if (nb.pullups != null) nb.band = $("#b_band").value;
    if (!any) return toast("Fill in at least one test.");
    const [y, m, d] = $("#bDate").value.split("-").map(Number); const t = new Date(y, m - 1, d, 12).getTime();
    const log = edit || { id: uid(), kind: "bench", status: "done", name: "Benchmark tests", programmeId: "", sessionKey: "", week: 0, sets: [], exercises: [], hr: [], hrT0: 0, notes: "" };
    log.startedAt = t; log.endedAt = t; log.bench = nb; saveLog(log); toast("Benchmarks saved"); location.hash = "fitness";
  };
  const del = $("#bDel"); if (del) confirmBtn(del, "Tap again to delete", () => { deleteLog(edit.id); location.hash = "fitness"; });
}

function scoreRing(score, label, sub, color) {
  const r = 34, c = 2 * Math.PI * r, f = score == null ? 0 : Math.max(0, Math.min(100, score)) / 100;
  return `<div class="stat" style="display:flex;gap:12px;align-items:center"><svg viewBox="0 0 80 80" width="76" height="76" aria-hidden="true" style="flex:none"><circle cx="40" cy="40" r="${r}" fill="none" stroke="var(--line)" stroke-width="8"/><circle cx="40" cy="40" r="${r}" fill="none" stroke="${color}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 40 40)"/><text x="40" y="47" text-anchor="middle" style="font-family:var(--display);font-size:24px;font-weight:700;fill:var(--ink)">${score == null ? "–" : score}</text></svg><div style="min-width:0"><div class="eyebrow">${label}</div>${sub}</div></div>`;
}

function renderFitness(app) {
  const done = S.logs.filter(l => l.status === "done"), sessions = done.filter(l => l.kind !== "bench");
  const fs = fitnessScore(), imp = improvement(), bl = benchLogs();
  const prevFs = bl.length >= 2 ? fitnessScore(bl[bl.length - 2].startedAt) : null;
  const nb = nextBenchDate();
  let h = topBar("Fitness", null, "Your progress across everything") + `<div class="stack">`;
  if (fs.missing) h += `<a class="notice warn" href="#me" style="text-decoration:none;color:inherit">Add your <b>birth year</b> and <b>sex</b> under Me, so your fitness score can be compared with people of your age. →</a>`;
  // two scores
  const fsSub = fs.score == null ? `<p class="small muted">${fs.missing ? "Needs your age and sex." : "Record at least two benchmark tests to get a score."}</p>`
    : `<p class="small">${fs.score >= 80 ? "Well above average" : fs.score >= 60 ? "Above average" : fs.score >= 45 ? "Around average" : "Below average"} for your age${prevFs && prevFs.score != null ? ` · <b style="color:${fs.score >= prevFs.score ? "var(--good)" : "var(--pulse)"}">${fs.score >= prevFs.score ? "▲" : "▼"} ${Math.abs(fs.score - prevFs.score)}</b> since last test` : ""}</p><p class="tiny muted">From ${plural(fs.parts.length, "test")}</p>`;
  const impScore = imp ? Math.round(Math.max(0, Math.min(100, 50 + imp.overall * 100))) : null;
  const impSub = imp ? `<p class="small"><b style="color:${imp.overall >= 0 ? "var(--good)" : "var(--pulse)"}">${pct(imp.overall)}</b> since ${fmtShort(imp.since)}</p><p class="tiny muted">50 = no change</p>` : `<p class="small muted">Shows once you've repeated a test or an exercise.</p>`;
  h += `<div class="stats" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr))">${scoreRing(fs.score, "Fitness score", fsSub, "var(--accent)")}${scoreRing(impScore, "Improvement", impSub, "var(--good)")}</div>`;
  h += `<div class="row"><a class="btn primary" href="#bench">Record benchmark tests</a>${nb ? `<span class="small muted">Next tests due ${fmtDate(nb)}${S.progs.length ? ", at your programme review" : ""}.</span>` : ""}</div>`;
  // breakdown
  const age = ageNow(), sex = sexNow();
  h += `<section class="card stack"><h3>Your tests</h3><div class="tablewrap"><table><thead><tr><th>Test</th><th class="r">Latest</th><th class="r">Usual</th><th class="r">Score</th><th class="r">Change</th></tr></thead><tbody>`;
  MEASURES.forEach(m => {
    if (m.k === "weight" && !(S.me.settings || {}).trackWeight && !readings("body").length) return;
    const s = seriesFor(m.k); const last = s.length ? s[s.length - 1].v : null; const n = age != null && sex ? norm(m.k, age, sex) : null;
    const sc = m.scored && last != null && age != null && sex ? measureScore(m.k, last, age, sex) : null;
    const ch = s.length >= 2 && s[0].v ? (m.up === false ? s[0].v / last - 1 : last / s[0].v - 1) : null;
    h += `<tr><td style="white-space:nowrap">${esc(m.name)}</td><td class="r">${last != null ? fmtNum(last, m.dec || 0) + (m.short ? `<span class="tiny muted"> ${m.short}</span>` : "") : "–"}</td><td class="r">${n ? (m.up === false ? `≤${n[0]}` : `${fmtNum(n[0], 1)}+`) : "–"}</td><td class="r">${sc != null ? sc : m.scored ? "–" : "<span class='tiny muted'>own</span>"}</td><td class="r">${ch != null && m.up !== null ? `<span style="color:${ch >= 0 ? "var(--good)" : "var(--pulse)"}">${pct(ch)}</span>` : ch != null ? `${fmtNum(last - s[0].v, 1)}` : "–"}</td></tr>`;
  });
  h += `</tbody></table></div><p class="tiny muted">*Pull-ups are counted as equivalent unassisted reps, so band-assisted reps count for less. HR recovery is how far your heart rate drops in the minute after your last hard effort (bpm); it fills in automatically from imported rows with hard efforts, like Row B. Scores compare you with rough averages for your age and sex: 50 is about usual, 80 is good. They're estimates to track your own progress, not a medical assessment. The row and body weight only count towards improvement, because the rowing machine's distance isn't comparable with other machines.</p></section>`;
  if (imp) h += `<section class="card stack"><h3>What's improved</h3><div class="list">${imp.items.map(x => `<div class="row between nowrap"><span>${esc(x.name)}</span><b style="color:${x.change >= 0 ? "var(--good)" : "var(--pulse)"}">${pct(x.change)}</b></div>`).join("")}</div><p class="tiny muted">Each item compares your first result with your latest, capped at ±50% so one test can't swamp the rest. Strength uses your best set on each exercise from your training sessions.</p></section>`;
  if (bl.length) h += `<section class="card stack"><h3>Benchmark history</h3><div class="list">${bl.slice().reverse().map(l => `<a class="row between nowrap" href="#bench-${esc(l.id)}" style="text-decoration:none;color:inherit;padding:6px 0;border-top:1px solid var(--line)"><span>${fmtDate(l.startedAt)}</span><span class="small muted">${MEASURES.filter(m => benchValue(l.bench, m.k) != null).map(m => m.name).join(", ")}</span></a>`).join("")}</div></section>`;
  if (bl.length) h += `<section class="card stack"><h3>Test trends</h3><select id="trendPick" aria-label="Test">${MEASURES.filter(m => seriesFor(m.k).length).map(m => `<option value="${m.k}">${esc(m.name)}</option>`).join("")}</select><div class="chart" id="trendChart"></div></section>`;
  h += `<h2 style="margin-top:6px">Body and recovery</h2>` + (isAdult() ? morningSection() + bodySection() : "") + painSection() + badgeSection();
  // training trends
  const last28 = sessions.filter(l => l.startedAt > Date.now() - 28 * DAY);
  const mins = last28.reduce((a, l) => a + ((l.endedAt || l.startedAt) - l.startedAt) / 60000, 0);
  h += `<h2 style="margin-top:6px">Training</h2><div class="stats"><div class="stat"><div class="eyebrow">Last 4 weeks</div><div class="v">${last28.length}<small> sessions</small></div></div><div class="stat"><div class="eyebrow">Time trained</div><div class="v">${fmtNum(mins / 60, 1)}<small> h</small></div></div><div class="stat"><div class="eyebrow">All time</div><div class="v">${sessions.length}<small> sessions</small></div></div></div>`;
  h += weeksSection();
  const ex = exerciseSection(sessions.filter(l => l.kind === "strength" || !l.kind), "f"), hs = heartSection(sessions, "f", targetForLog), rs = rowSection(sessions, "f", targetForLog), cs = cardioSection(sessions, "f");
  h += ex.html + hs.html + rs.html + cs.html + `</div>`;
  app.innerHTML = h; ex.bind(); hs.bind(); rs.bind(); cs.bind(); bindMorning(); bindBody(); bindPain();
  const tp = $("#trendPick");
  if (tp) { const draw = () => { const m = MEASURES.find(x => x.k === tp.value); drawLine($("#trendChart"), seriesFor(m.k).map(x => ({ label: fmtShort(x.t), v: x.v })), { fmt: v => fmtNum(v, m.dec || 0), unit: m.unit, color: m.up === false ? "var(--pulse)" : "var(--accent)" }); }; tp.onchange = draw; draw(); }
}

/* ---------------- RUNS + OTHER WORKOUTS ---------------- */
const CARDIO = ["Run", "Walk", "Cycle", "Swim", "Other"];
function renderCardioForm(app, arg) {
  let p = null, s = null, week = 0, date = Date.now();
  if (arg) { const [pid, key, wk] = arg.split("~"); p = S.progs.find(x => x.id === pid); s = p && (p.sessions || []).find(x => x.key === key); week = +wk || 0;
    const it = p && schedule(p, week).find(i => i.sess.key === key); if (it && it.date <= Date.now()) date = it.date + (Date.now() - dayStart(Date.now())); }
  const wd = s ? weekDef(s, week) : null;
  const d0 = new Date(date);
  app.innerHTML = topBar(s ? s.name : "Log a workout", s ? sessRoute(p, s, week) : "#home", s ? `${p.name} · Week ${week}` : "Runs and anything not in your programme") + `<form class="stack" id="cf">
    <label class="f">Type<select id="cType">${CARDIO.map(c => `<option>${c}</option>`).join("")}</select></label>
    <label class="f">Name (optional)<input id="cName" placeholder="e.g. Runna: easy run" value="${esc(wd && wd.title ? wd.title : "")}"></label>
    <div class="row nowrap"><label class="f grow">Date<input type="date" id="cDate" value="${dayKey(date)}"></label><label class="f grow">Start time<input type="time" id="cTime" value="${String(d0.getHours()).padStart(2, "0")}:${String(d0.getMinutes()).padStart(2, "0")}"></label></div>
    <div class="row nowrap"><label class="f grow">Minutes<input id="cMin" inputmode="numeric"></label><label class="f grow">Seconds<input id="cSec" inputmode="numeric" value="0"></label><label class="f grow">Distance (km)<input id="cKm" inputmode="decimal"></label></div>
    <div class="row nowrap"><label class="f grow">Avg HR (optional)<input id="cHr" inputmode="numeric"></label></div>
    <label class="f">Notes<textarea id="cNotes" style="font-family:var(--body);font-size:14px;min-height:60px"></textarea></label>
    <button class="primary wide" type="submit">Save workout</button>
    <p class="small muted">Copy the time and distance from your watch or Runna. You can add the full heart rate afterwards on the workout's page.</p></form>`;
  $("#cf").onsubmit = e => {
    e.preventDefault(); const secs = (parseInt($("#cMin").value) || 0) * 60 + (parseInt($("#cSec").value) || 0); if (!secs) return toast("Enter how long it took.");
    const [y, m, d] = $("#cDate").value.split("-").map(Number), [hh, mm] = ($("#cTime").value || "12:00").split(":").map(Number); const start = new Date(y, m - 1, d, hh, mm).getTime();
    const type = $("#cType").value;
    const log = { id: uid(), kind: "cardio", status: "done", programmeId: p ? p.id : "", planName: p ? p.name : "", sessionKey: s ? s.key : "", week, name: $("#cName").value.trim() || (s ? s.name : type), startedAt: start, endedAt: start + secs * 1000, sets: [], exercises: [], hr: [], hrT0: 0, notes: $("#cNotes").value,
      cardio: { type, seconds: secs, km: parseFloat($("#cKm").value) || 0, avgHr: parseFloat($("#cHr").value) || 0 } };
    saveLog(log); toast("Workout saved"); location.hash = "log-" + log.id;
  };
}
const paceKm = (secs, km) => km > 0 ? fmtDur(secs / km) : "–";
function cardioSection(scopeLogs, key) {
  const runs = scopeLogs.filter(l => l.kind === "cardio" && l.cardio).sort((a, b) => a.startedAt - b.startedAt);
  if (!runs.length) return { html: "", bind() { } };
  const html = `<section class="card stack"><h3>Runs and other workouts</h3><div class="tablewrap"><table><thead><tr><th>Date</th><th>Type</th><th class="r">Time</th><th class="r">km</th><th class="r">Pace /km</th><th class="r">Avg HR</th></tr></thead><tbody>${runs.slice().reverse().map(l => { const st = hrStats(l); return `<tr><td>${fmtShort(l.startedAt)}</td><td><a href="#log-${esc(l.id)}">${esc(l.cardio.type)}</a></td><td class="r">${fmtDur(l.cardio.seconds)}</td><td class="r">${fmtNum(l.cardio.km, 2)}</td><td class="r">${paceKm(l.cardio.seconds, l.cardio.km)}</td><td class="r">${fmtNum(st ? st.avg : l.cardio.avgHr)}</td></tr>`; }).join("")}</tbody></table></div>
    <div><div class="eyebrow">Running pace (minutes per km, lower is faster)</div><div class="chart" id="cP-${key}"></div></div></section>`;
  return { html, bind() { drawLine($(`#cP-${key}`), runs.filter(l => l.cardio.type === "Run" && l.cardio.km > 0).map(l => ({ label: fmtShort(l.startedAt), v: l.cardio.seconds / l.cardio.km / 60, note: `${fmtNum(l.cardio.km, 2)} km` })), { fmt: v => fmtDur(v * 60), unit: "/km", color: "var(--accent)" }); } };
}

/* ---------------- ME / SETTINGS ---------------- */
function renderMe(app) {
  const st = S.me.settings || {};
  let h = topBar("Me", null, "Settings") + `<div class="stack">`;
  h += `<section class="card stack"><h3>About you</h3><p class="small muted">Used only to compare your fitness score with people of your age and sex.</p>
    <div class="row nowrap"><label class="f grow">Birth year<input id="sBy" inputmode="numeric" value="${st.birthYear || ""}" placeholder="e.g. 1985"></label><label class="f grow">Sex<select id="sSex"><option value="">Choose</option><option value="m" ${st.sex === "m" ? "selected" : ""}>Male</option><option value="f" ${st.sex === "f" ? "selected" : ""}>Female</option></select></label></div>
    <label class="f">Height (cm)<input id="sHt" inputmode="numeric" value="${st.heightCm || ""}" placeholder="for BMI, optional"></label>
    <label class="row nowrap small"><input type="checkbox" id="sW" ${st.trackWeight ? "checked" : ""} style="width:auto;min-height:0"> Track my body weight in benchmarks</label></section>`;
  h += `<section class="card stack"><h3>Your colour</h3><p class="small muted">Your colour for your name and buttons.</p><div class="row" role="radiogroup" aria-label="Your colour">${COLOURS.map(c => `<button type="button" class="swatch c-${c}${S.me.colour === c ? " on" : ""}" data-col="${c}" role="radio" aria-checked="${S.me.colour === c}" aria-label="${c}" title="${c}"></button>`).join("")}</div></section>`;
  h += `<section class="card stack"><h3>Heart rate</h3><p class="small muted">Your max heart rate sets the zones and effort points.</p>
    <div class="row nowrap"><label class="f grow">Max HR (bpm)<input id="sMax" inputmode="numeric" value="${st.maxHr || ""}" placeholder="${DEFAULT_MAX}"></label><label class="f grow">Resting HR (bpm)<input id="sRest" inputmode="numeric" value="${st.restHr || ""}" placeholder="optional"></label></div>
    <label class="f">Heart rate shortcut name (exactly as in the Shortcuts app)<input id="sShort" value="${esc(shortcutName())}" autocapitalize="off" autocorrect="off"></label>
    <button id="sSave">Save</button>${shortcutHelp()}</section>`;
  h += `<section class="card stack"><h3>${isAdult() ? "Morning readings and reminder (iPhone)" : "Morning reminder (iPhone)"}</h3><p class="small muted">${isAdult() ? "An iPhone Shortcut that runs when you stop your morning alarm. It sends last night's HRV and your resting heart rate here, then shows a notification with today's session and whether to go easy." : "An iPhone Shortcut that shows a notification each morning saying what's on today."} It needs a key, which only lets the Shortcut ${isAdult() ? "add morning readings and get" : "get"} that message: nothing else.</p>
    ${st.morningKey ? `<div class="stack tight"><div class="eyebrow">Your key</div><div class="row nowrap"><code id="msKey" style="flex:1;min-width:0;overflow-wrap:anywhere;font-size:12px;padding:6px 8px;border-radius:8px;background:var(--surface-2,rgba(0,0,0,.05))">${esc(st.morningKey)}</code><button type="button" data-copy="msKey">Copy</button></div></div>` : ""}
    <div class="row"><button id="msMake" ${st.morningKey ? "" : `class="primary"`}>${st.morningKey ? "Make a new key" : "Create shortcut key"}</button></div>${st.morningKey ? `<p class="tiny muted">Making a new key stops the old one working, so you'd need to paste the new key into the Shortcut.</p>` : ""}
    ${morningShortcutHelp(st.morningKey, isAdult())}</section>`;
  h += `<section class="card stack"><h3>Intervals.icu (runs)</h3><p class="small muted">To bring runs in from your Garmin through Intervals.icu: in Intervals.icu go to Settings, Developer Settings, and create an API key. Paste it here. It's saved with your account behind your PIN.</p>
    <label class="f">API key<input id="sIcu" value="${esc(st.icuKey || "")}" autocapitalize="off" autocorrect="off" spellcheck="false"></label><div class="row"><button id="sIcuSave">Save key</button>${st.icuKey ? `<button id="sIcuSync">Get my runs now</button>` : ""}</div></section>`;
  h += `<section class="card stack"><h3>Change PIN</h3><div class="row nowrap"><label class="f grow">Current PIN<input id="pOld" inputmode="numeric" maxlength="4" type="password" autocomplete="off"></label><label class="f grow">New PIN<input id="pNew" inputmode="numeric" maxlength="4" type="password" autocomplete="off"></label></div><button id="pGo">Change PIN</button></section>`;
  if (S.me.isAdmin) { const lb = st.lastBackup; const ago = lb ? Math.floor((Date.now() - lb) / DAY) : null;
    h += `<section class="card stack"><h3>Family backup</h3><p class="small muted">Saves everyone's programmes, sessions and settings (never PINs) to one file. Keep it in iCloud Drive. Do it once a month.</p>
      <p class="small ${ago == null || ago > 30 ? "" : "muted"}">${lb ? `Last backup: ${ago === 0 ? "today" : plural(ago, "day") + " ago"} (${fmtDate(lb)})` : "<b>No backup yet.</b>"}</p>
      <div class="row"><button class="primary" id="bkGo">Back up family data</button><label class="btn">Restore from a backup<input type="file" id="bkFile" accept=".json,application/json" hidden></label></div><p class="small" id="bkMsg"></p></section>`; }
  if (S.me.isAdmin) h += `<section class="card stack"><h3>Family</h3><p class="small muted">If someone forgets their PIN, reset it here. They choose a new one next time they tap their name.</p><div class="list" id="fam"></div></section>`;
  h += `<div class="row"><a class="btn" href="#who">Switch person</a><button class="ghost danger" id="lock">Lock: sign out on this phone</button></div>`;
  h += `<p class="tiny muted">Set &amp; Pulse · data saved to the family's Supabase database.</p></div>`;
  app.innerHTML = h;
  $("#sSave").onclick = () => { saveSettings({ ...st, maxHr: parseInt($("#sMax").value) || 0, restHr: parseInt($("#sRest").value) || 0, shortcutName: $("#sShort").value.trim() || "Workout HR", birthYear: (by => by > 1920 && by <= new Date().getFullYear() ? by : 0)(parseInt($("#sBy").value)), sex: $("#sSex").value, trackWeight: $("#sW").checked, heightCm: (v => v >= 100 && v <= 230 ? v : 0)(parseInt($("#sHt").value)) }); toast("Saved"); };
  ["sBy", "sSex", "sW", "sHt"].forEach(id => $("#" + id).onchange = () => $("#sSave").click());
  $("#sIcuSave").onclick = () => { saveSettings({ ...(S.me.settings || {}), icuKey: $("#sIcu").value.trim() }); toast("Saved"); render(); };
  bindCopy();
  $$("[data-col]").forEach(b => b.onclick = async () => { const c = b.dataset.col; if (c === S.me.colour) return;
    try { await api("fit_set_colour", { p_token: S.token, p_colour: c }); S.me.colour = c; const pp = S.people.find(x => x.id === S.me.id); if (pp) pp.colour = c; ls.set("people", S.people); cacheData(); toast("Colour changed"); render(); }
    catch (e) { toast(e.offline ? "No connection: try again when online." : e.message); } });
  const mk = async () => { try { const key = await api("fit_create_key", { p_token: S.token }); saveSettings({ ...(S.me.settings || {}), morningKey: key }); toast("Key created"); render(); } catch (e) { toast(e.offline ? "No connection: try again when online." : e.message); } };
  if ($("#msMake")) { if ((S.me.settings || {}).morningKey) confirmBtn($("#msMake"), "Tap again: old key stops working", mk); else $("#msMake").onclick = mk; }
  if ($("#sIcuSync")) $("#sIcuSync").onclick = () => icuSync($("#sIcuSync"));
  $("#pGo").onclick = async () => { const o = $("#pOld").value, n = $("#pNew").value; if (!/^\d{4}$/.test(n)) return toast("The new PIN must be 4 digits.");
    try { const ok = await api("fit_change_pin", { p_token: S.token, p_old: o, p_new: n }); toast(ok ? "PIN changed" : "Current PIN is wrong."); if (ok) { $("#pOld").value = ""; $("#pNew").value = ""; } } catch (e) { toast(e.offline ? "No connection." : e.message); } };
  if ($("#bkGo")) $("#bkGo").onclick = () => familyBackup($("#bkGo"));
  if ($("#bkFile")) $("#bkFile").onchange = e => { const f = e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => familyRestore(String(rd.result)); rd.readAsText(f); };
  $("#lock").onclick = async () => { try { await api("fit_logout", { p_token: S.token }); } catch { } signOutLocal(); };
  if (S.me.isAdmin) (async () => { try { const ppl = await api("fit_people"); $("#fam").innerHTML = ppl.filter(x => x.id !== S.me.id).map(x => `<div class="row between nowrap"><span class="row nowrap"><span class="av s c-${esc(x.colour)}">${esc(x.name[0])}</span>${esc(x.name)} <span class="tiny muted">${x.hasPin ? "PIN set" : "no PIN yet"}</span></span>${x.hasPin ? `<button data-reset="${esc(x.id)}">Reset PIN</button>` : ""}</div>`).join("");
    $$("[data-reset]").forEach(b => confirmBtn(b, "Tap to confirm", async () => { try { await api("fit_reset_pin", { p_token: S.token, p_user: b.dataset.reset }); toast("PIN reset"); render(); } catch (e) { toast(e.message); } })); } catch (e) { $("#fam").innerHTML = `<p class="small muted">Can't load the family list offline.</p>`; } })();
}

/* ---------------- PROGRAMME EDITOR ---------------- */
let edWeek = 1;
function renderEdit(app, id) {
  let p = id === "new" ? null : (S._draft && S._draft.id === id ? S._draft : S.progs.find(x => x.id === id));
  if (!p) { if (id !== "new") { location.hash = "home"; return; }
    p = { id: uid(), name: "New programme", startDate: dayKey(addDays(dayStart(Date.now()), (8 - new Date().getDay()) % 7 || 7)), weeks: 4, reviewEvery: 4, notes: "", sessions: [{ key: "A", name: "Session A", kind: "strength", focus: "", days: [2], exercises: [], weeks: [{ n: 1, notes: "", ex: {} }] }] };
    p._new = true; S._draft = p; location.hash = "edit-" + p.id; return; }
  if (S._draft && S._draft.id !== id) S._draft = null;
  const weeks = p.weeks || 4; edWeek = Math.min(edWeek, weeks);
  let h = topBar(p._new ? "New programme" : "Edit programme", p._new ? "#home" : "#prog-" + p.id) + `<div class="stack">
    <label class="f">Name<input id="eName" value="${esc(p.name)}"></label>
    <div class="row nowrap"><label class="f grow">Start date<input type="date" id="eStart" value="${esc(p.startDate)}"></label><label class="f grow">Weeks<input id="eWeeks" inputmode="numeric" value="${weeks}"></label><label class="f grow">Review every (weeks)<input id="eRev" inputmode="numeric" value="${p.reviewEvery || 4}"></label></div>
    <label class="f">Notes<textarea id="eNotes" style="font-family:var(--body);font-size:14px;min-height:60px">${esc(p.notes || "")}</textarea></label>
    <div class="row between"><h2>Sessions</h2><div class="chips">${Array.from({ length: weeks }, (_, i) => `<button class="chip" data-ew="${i + 1}" aria-pressed="${edWeek === i + 1}">Wk ${i + 1}</button>`).join("")}</div></div>
    <p class="small muted">Targets below are for week ${edWeek}. Use "Copy to all weeks" to repeat them.</p>`;
  (p.sessions || []).forEach((s, si) => {
    const wd = weekDef(s, edWeek);
    h += `<section class="card stack" data-si="${si}"><div class="row nowrap"><input class="sName" value="${esc(s.name)}" aria-label="Session name"><select class="sKind" aria-label="Type" style="width:auto"><option value="strength" ${s.kind !== "row" ? "selected" : ""}>Strength</option><option value="row" ${s.kind === "row" ? "selected" : ""}>Row</option></select></div>
      <input class="sFocus" value="${esc(s.focus || "")}" placeholder="Focus, e.g. Legs + pull" aria-label="Focus">
      <div><div class="eyebrow" style="margin-bottom:4px">Days</div><div class="daypick">${[1, 2, 3, 4, 5, 6, 0].map(d => `<button class="dayB" data-d="${d}" aria-pressed="${(s.days || []).includes(d)}">${DOW[d]}</button>`).join("")}</div></div>
      <label class="f">Week ${edWeek} notes<textarea class="wNotes" style="font-family:var(--body);font-size:13px;min-height:50px">${esc(wd.n === edWeek ? wd.notes || "" : "")}</textarea></label>`;
    if (s.kind === "row") {
      h += `<label class="f">Target heart rate (bpm, low–high)<div class="row nowrap"><input class="tLo" inputmode="numeric" value="${s.targetHr ? s.targetHr[0] : ""}" placeholder="low"><input class="tHi" inputmode="numeric" value="${s.targetHr ? s.targetHr[1] : ""}" placeholder="high"></div></label>
        <label class="f">Week ${edWeek} plan: one part per line, as Part | Time | Heart rate | Rate<textarea class="wParts">${esc((wd.parts || []).map(x => [x.part, x.time, x.hr, x.rate].join(" | ")).join("\n"))}</textarea></label>
        <label class="f">Week ${edWeek} total minutes<input class="wMin" inputmode="numeric" value="${wd.minutes || ""}"></label>`;
    } else {
      (s.exercises || []).forEach(ex => { const t = (wd.ex || {})[ex.id] || {};
        h += `<div class="ed-ex" data-ex="${esc(ex.id)}"><div class="row nowrap"><input class="xName" value="${esc(ex.name)}" aria-label="Exercise"><select class="xMeas" style="width:auto" aria-label="Measure"><option value="reps" ${ex.measure !== "secs" ? "selected" : ""}>Reps</option><option value="secs" ${ex.measure === "secs" ? "selected" : ""}>Secs</option><option value="band" ${ex.measure === "band" ? "selected" : ""}>Reps + band</option></select></div>
          <input class="xNote" value="${esc(ex.note || "")}" placeholder="Note (optional)" style="font-size:13px;min-height:34px">
          <div class="ed-nums"><label class="f">Sets<input class="xSets" inputmode="numeric" value="${t.sets || ""}"></label><label class="f">${ex.measure === "secs" ? "Secs" : "Reps"}<input class="xReps" inputmode="numeric" value="${t.reps || ""}"></label><label class="f">kg<input class="xW" inputmode="decimal" value="${t.weight || ""}"></label><label class="f">Rest s<input class="xRest" inputmode="numeric" value="${t.rest || ""}"></label><button class="ghost danger xDel" aria-label="Remove ${esc(ex.name)}">✕</button></div></div>`; });
      h += `<button class="ghost addEx" style="align-self:flex-start">+ Add exercise</button>`;
    }
    h += `<div class="row between"><button class="copyAll">Copy week ${edWeek} to all weeks</button><button class="ghost danger delS">Remove session</button></div></section>`;
  });
  h += `<button id="addS">+ Add session</button><button class="primary wide" id="eSave">Save programme</button>${p._new ? "" : `<button class="ghost danger" id="eDel">Delete programme</button>`}</div>`;
  app.innerHTML = h;
  const collect = () => {
    p.name = $("#eName").value.trim() || "Programme"; p.startDate = $("#eStart").value || p.startDate; p.weeks = Math.max(1, Math.min(52, parseInt($("#eWeeks").value) || 4)); p.reviewEvery = Math.max(1, parseInt($("#eRev").value) || 4); p.notes = $("#eNotes").value;
    $$("[data-si]").forEach(sec => { const s = p.sessions[+sec.dataset.si];
      const rowUI = !!$(".wParts", sec);
      s.name = $(".sName", sec).value.trim() || "Session"; s.kind = $(".sKind", sec).value; s.focus = $(".sFocus", sec).value; s.days = $$(".dayB", sec).filter(b => b.getAttribute("aria-pressed") === "true").map(b => +b.dataset.d);
      s.weeks = s.weeks || []; let w = s.weeks.find(x => x.n === edWeek); if (!w) { const base = weekDef(s, edWeek); w = JSON.parse(JSON.stringify({ ...base, n: edWeek })); s.weeks.push(w); s.weeks.sort((a, b) => a.n - b.n); }
      w.notes = $(".wNotes", sec).value;
      if (rowUI) { const lo = parseInt($(".tLo", sec).value), hi = parseInt($(".tHi", sec).value); s.targetHr = lo && hi ? [lo, hi] : null; w.minutes = parseInt($(".wMin", sec).value) || 0;
        w.parts = $(".wParts", sec).value.split("\n").map(x => x.trim()).filter(Boolean).map(x => { const [part, time, hr, rate] = x.split("|").map(y => (y || "").trim()); return { part, time, hr, rate }; }); }
      else { w.ex = w.ex || {}; $$(".ed-ex", sec).forEach(row => { const ex = s.exercises.find(e => e.id === row.dataset.ex); ex.name = $(".xName", row).value.trim() || "Exercise"; ex.measure = $(".xMeas", row).value; ex.note = $(".xNote", row).value;
        const prev = w.ex[ex.id] || {}; w.ex[ex.id] = { ...prev, sets: parseInt($(".xSets", row).value) || 0, reps: parseFloat($(".xReps", row).value) || 0, weight: parseFloat($(".xW", row).value) || 0, rest: parseInt($(".xRest", row).value) || 0 }; }); }
    });
  };
  S._draft = p;
  $$("[data-ew]").forEach(b => b.onclick = () => { collect(); edWeek = +b.dataset.ew; render(); });
  $$(".dayB").forEach(b => b.onclick = () => b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") === "true" ? "false" : "true"));
  $$(".sKind").forEach(sel => sel.onchange = () => { collect(); render(); });
  $$(".addEx").forEach(b => b.onclick = () => { collect(); const s = p.sessions[+b.closest("[data-si]").dataset.si]; const id = uid(); s.exercises = s.exercises || []; s.exercises.push({ id, name: "New exercise", measure: "reps", note: "" }); (s.weeks || []).forEach(w => { w.ex = w.ex || {}; w.ex[id] = { sets: 3, reps: 10, weight: 0, rest: 90 }; }); render(); });
  $$(".xDel").forEach(b => b.onclick = () => { collect(); const s = p.sessions[+b.closest("[data-si]").dataset.si]; const id = b.closest("[data-ex]").dataset.ex; s.exercises = s.exercises.filter(e => e.id !== id); render(); });
  $$(".copyAll").forEach(b => b.onclick = () => { collect(); const s = p.sessions[+b.closest("[data-si]").dataset.si]; const src = s.weeks.find(w => w.n === edWeek); s.weeks = Array.from({ length: p.weeks }, (_, i) => ({ ...JSON.parse(JSON.stringify(src)), n: i + 1 })); toast(`Week ${edWeek} copied to all weeks`); render(); });
  $$(".delS").forEach(b => confirmBtn(b, "Tap again to remove", () => { collect(); p.sessions.splice(+b.closest("[data-si]").dataset.si, 1); render(); }));
  $("#addS").onclick = () => { collect(); const used = p.sessions.map(s => s.key); let k = "A"; for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") if (!used.includes(c)) { k = c; break; } p.sessions.push({ key: k + (used.includes(k) ? uid().slice(-3) : ""), name: "Session " + k, kind: "strength", focus: "", days: [], exercises: [], weeks: [{ n: 1, notes: "", ex: {} }] }); render(); };
  $("#eSave").onclick = () => { collect(); delete p._new; S._draft = null; saveProg(p); toast("Programme saved"); location.hash = "prog-" + p.id; };
  const del = $("#eDel"); if (del) confirmBtn(del, "Tap again to delete (sessions stay in History)", () => { S._draft = null; deleteProg(p.id); location.hash = "home"; });
}

/* ---------------- boot ---------------- */
let rz; window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { const v = parts()[0]; if (["log", "pprog", "fitness"].includes(v)) render(); }, 250); });
if (!location.hash) location.hash = ls.get("current", null) ? "home" : "who";
S.uidCur = ls.get("current", null);
render();
})();
