(() => {
  // js/api.js
  var API_URL = typeof window !== "undefined" && window.KG_API_URL || "";
  var PW_KEY = "kg.pw";
  var DEMO_KEY = "kg.demo";
  var demo = !API_URL;
  var ls = {
    get(k) {
      try {
        return localStorage.getItem(k);
      } catch {
        return null;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem(k, v);
      } catch {
      }
    },
    del(k) {
      try {
        localStorage.removeItem(k);
      } catch {
      }
    }
  };
  var savedPassword = () => ls.get(PW_KEY);
  var forget = () => ls.del(PW_KEY);
  var uid = () => Math.random().toString(36).slice(2, 10);
  function demoDb() {
    try {
      return JSON.parse(ls.get(DEMO_KEY)) || { players: [], matches: [] };
    } catch {
      return { players: [], matches: [] };
    }
  }
  var demoSave = (db) => ls.set(DEMO_KEY, JSON.stringify(db));
  async function demoCall(action, data) {
    if (!data.pw) return { ok: false, code: "auth", error: "Passwort fehlt" };
    const db = demoDb();
    switch (action) {
      case "login":
        return { ok: true };
      case "load":
        return { ok: true, players: db.players, matches: db.matches };
      case "addPlayer": {
        const name = String(data.name || "").trim();
        if (!name) return { ok: false, error: "Name fehlt" };
        if (db.players.some((p2) => p2.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: "Diesen Namen gibt es schon" };
        const p = { id: uid(), name, created: (/* @__PURE__ */ new Date()).toISOString(), looks: data.looks || {} };
        db.players.push(p);
        demoSave(db);
        return { ok: true, player: p };
      }
      case "updatePlayer": {
        const p = db.players.find((x) => x.id === data.player.id);
        if (!p) return { ok: false, error: "Spieler nicht gefunden" };
        if (data.player.name) p.name = data.player.name.trim();
        if (data.player.looks) p.looks = data.player.looks;
        demoSave(db);
        return { ok: true, player: p };
      }
      case "deletePlayer":
        if (!data.pw2) return { ok: false, code: "auth2", error: "L\xF6sch-Passwort fehlt" };
        db.players = db.players.filter((p) => p.id !== data.id);
        demoSave(db);
        return { ok: true };
      case "saveMatch": {
        const m = data.match;
        if (!m.id) {
          m.id = uid();
          m.created = (/* @__PURE__ */ new Date()).toISOString();
        }
        m.updated = (/* @__PURE__ */ new Date()).toISOString();
        const i = db.matches.findIndex((x) => x.id === m.id);
        if (i >= 0) db.matches[i] = m;
        else db.matches.push(m);
        demoSave(db);
        return { ok: true, match: m };
      }
      case "deleteMatch":
        db.matches = db.matches.filter((m) => m.id !== data.id);
        demoSave(db);
        return { ok: true };
    }
    return { ok: false, error: "Unbekannte Aktion" };
  }
  async function call(action, data = {}) {
    const pw = data.pw ?? savedPassword();
    const body = { action, pw, ...data };
    let res;
    if (demo) res = await demoCall(action, body);
    else {
      try {
        const r = await fetch(API_URL, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "text/plain;charset=utf-8" } });
        res = await r.json();
      } catch (e) {
        res = { ok: false, error: "Keine Verbindung zur Tabelle. Bitte Internet pr\xFCfen.", code: "net" };
      }
    }
    if (!res.ok) {
      const err = new Error(res.error || "Fehler");
      err.code = res.code;
      throw err;
    }
    return res;
  }
  async function login(pw) {
    await call("login", { pw });
    ls.set(PW_KEY, pw);
  }

  // js/store.js
  var store = { players: [], matches: [], loaded: false };
  var listeners = /* @__PURE__ */ new Set();
  var onChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));
  var emit = () => listeners.forEach((f) => f());
  async function load() {
    const r = await call("load");
    store.players = r.players || [];
    store.matches = (r.matches || []).filter((m) => m.game !== "duell" || m.duell?.st === "fertig"); // laufende Kahlo-Duelle zählen noch nicht
    store.loaded = true;
    emit();
  }
  async function addPlayer(name) {
    const r = await call("addPlayer", { name });
    store.players.push(r.player);
    emit();
    return r.player;
  }
  async function updatePlayer(player2) {
    await call("updatePlayer", { player: player2 });
    const p = store.players.find((x) => x.id === player2.id);
    if (p) Object.assign(p, player2);
    emit();
  }
  async function deletePlayer(id, pw2) {
    await call("deletePlayer", { id, pw2 });
    store.players = store.players.filter((p) => p.id !== id);
    emit();
  }
  async function saveMatch(match) {
    match.names = Object.fromEntries(match.players.map((id) => [id, playerName(id, match)]));
    const r = await call("saveMatch", { match });
    const i = store.matches.findIndex((m) => m.id === r.match.id);
    if (i >= 0) store.matches[i] = r.match;
    else store.matches.push(r.match);
    emit();
    return r.match;
  }
  async function deleteMatch(id) {
    await call("deleteMatch", { id });
    store.matches = store.matches.filter((m) => m.id !== id);
    emit();
  }
  var player = (id) => store.players.find((p) => p.id === id);
  var playerName = (id, m) => player(id)?.name || m?.names?.[id] || "\u2013";
  var playersByCreated = () => [...store.players].sort((a, b) => String(a.created).localeCompare(String(b.created)) || a.name.localeCompare(b.name));
  var matchesOf = (game, filter = () => true) => store.matches.filter((m) => m.game === game && filter(m)).sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.created).localeCompare(String(b.created)));
  function perPlayer(matches, { total = (m, pid) => m.totals?.[pid], lowWins = false } = {}) {
    const map = /* @__PURE__ */ new Map();
    for (const m of matches) {
      for (const pid of m.players || []) {
        if (!map.has(pid)) map.set(pid, { id: pid, name: playerName(pid, m), games: 0, wins: 0, totals: [], dates: [], results: [] });
        const s = map.get(pid);
        s.games++;
        const won = (m.winners || []).includes(pid);
        if (won) s.wins++;
        const t = total(m, pid);
        if (t != null && t !== "") s.totals.push(+t);
        s.dates.push(m.date);
        s.results.push({ m, won, total: t != null ? +t : null });
      }
    }
    for (const s of map.values()) {
      s.rate = s.games ? s.wins / s.games : 0;
      s.avg = s.totals.length ? s.totals.reduce((a, b) => a + b, 0) / s.totals.length : null;
      s.best = s.totals.length ? lowWins ? Math.min(...s.totals) : Math.max(...s.totals) : null;
      s.worst = s.totals.length ? lowWins ? Math.max(...s.totals) : Math.min(...s.totals) : null;
      s.streak = longestStreak(s.results);
      s.current = currentStreak(s.results);
      s.last = s.dates[s.dates.length - 1];
    }
    return [...map.values()];
  }
  function longestStreak(results) {
    let best = 0, cur = 0;
    for (const r of results) {
      cur = r.won ? cur + 1 : 0;
      best = Math.max(best, cur);
    }
    return best;
  }
  function currentStreak(results) {
    let cur = 0;
    for (let i = results.length - 1; i >= 0 && results[i].won; i--) cur++;
    return cur;
  }
  // Quoten und Durchschnitte zählen erst ab genug Partien: ein Viertel der Partien des Vielspielers, mindestens 3, höchstens 10
  var RATIO = { rate: "games", avg: "games", avgPlace: "placeN", avgRound: "games", avgMid: "games", avgRest: "games", avgMist: "games", avgSec: "games", presRate: "games", shitRate: "shitG", lostAvg: "games", rwRate: "games", hitRate: "games", farmAvg: "farmN", sunAvg: "games", threatAvg: "games", accuracy: "games", bal: "games", sRate: "sDecl", cpuRate: "cpuG", jagdAvg: "jagdG", wellenAvg: "wellenG" };
  var ratioN = (s, key) => s[RATIO[key]] ?? s.games ?? 0;
  var minGames = (list2, key = "rate") => Math.max(key === "sRate" ? 5 : 3, Math.min(10, Math.ceil(Math.max(0, ...list2.map((s) => ratioN(s, key))) / 4)));
  var qual = (list2, key = "rate") => {
    const n = minGames(list2, key);
    return list2.filter((s) => ratioN(s, key) >= n);
  };
  var qualOnly = (list2, html) => qual(list2).length ? html : `<p class="empty">Durchschnitte gibt es ab ${minGames(list2)} Partien je Spieler.</p>`;
  function tileNote(list2, key, note = "") {
    if (!RATIO[key]) return note;
    const re = /,?\s*\bab \d+ (Partien|Quizzen|Wordles|Runden|Spielen)/, w = note.match(re)?.[1];
    const rest = note.replace(re, "").replace(/^[,\s]+/, "");
    return `${rest ? rest + ", " : ""}ab ${minGames(list2, key)} ${!w || w === "Runden" ? "Partien" : w}`;
  }
  var top = (list2, key, { min = 1, low = false, filter = (s) => s.games >= min } = {}) => {
    const l = (RATIO[key] ? qual(list2, key) : list2).filter((s) => (RATIO[key] && min > 1 ? true : filter(s)) && s[key] != null);
    if (!l.length) return null;
    const v = low ? Math.min(...l.map((s) => s[key])) : Math.max(...l.map((s) => s[key]));
    return { value: v, who: l.filter((s) => s[key] === v) };
  };
  function places(totals, lowWins = false) {
    const ids = Object.keys(totals);
    const sorted = [...ids].sort((a, b) => lowWins ? totals[a] - totals[b] : totals[b] - totals[a]);
    const out = {};
    sorted.forEach((id, i) => {
      out[id] = i > 0 && totals[id] === totals[sorted[i - 1]] ? out[sorted[i - 1]] : i + 1;
    });
    return out;
  }
  var DKEY = (g2) => `kg.draft.${g2}`;
  var draft = {
    get(g2) {
      try {
        return JSON.parse(localStorage.getItem(DKEY(g2)));
      } catch {
        return null;
      }
    },
    set(g2, v) {
      try {
        localStorage.setItem(DKEY(g2), JSON.stringify(v));
      } catch {
      }
    },
    clear(g2) {
      try {
        localStorage.removeItem(DKEY(g2));
      } catch {
      }
    }
  };

  // js/ui.js
  var $ = (s, el = document) => el.querySelector(s);
  var $$ = (s, el = document) => [...el.querySelectorAll(s)];
  var esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  var today = () => {
    const d = /* @__PURE__ */ new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 10);
  };
  var fmtDate = (iso, opts = { day: "2-digit", month: "2-digit", year: "numeric" }) => {
    if (!iso) return "\u2013";
    const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("de-DE", opts);
  };
  var fmtNum = (n, d = 1) => n == null || Number.isNaN(n) ? "\u2013" : (+n).toLocaleString("de-DE", { maximumFractionDigits: d, minimumFractionDigits: 0 });
  var fmtPct = (r) => r == null ? "\u2013" : `${Math.round(r * 100)} %`;
  var plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  var toastT;
  function toast(html, { icon = "", ms = 3600 } = {}) {
    let t = $("#toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "toast";
      t.className = "toast";
      t.setAttribute("role", "status");
      t.setAttribute("aria-live", "polite");
      document.body.append(t);
    }
    t.innerHTML = `${icon}<div>${html}</div>`;
    requestAnimationFrame(() => t.classList.add("show"));
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove("show"), ms);
  }
  function modal({ title = "", body = "", actions = [{ label: "OK", value: true, primary: true }], onMount, cls = "" } = {}) {
    return new Promise((resolve) => {
      const wrap = document.createElement("div");
      wrap.className = `modal-wrap ${cls}`;
      wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      ${title ? `<h2 class="modal-title">${esc(title)}</h2>` : ""}
      <div class="modal-body">${body}</div>
      <div class="modal-actions">${actions.map((a, i) => `<button type="button" class="btn ${a.primary ? "btn-primary" : a.danger ? "btn-danger" : "btn-ghost"}" data-i="${i}">${esc(a.label)}</button>`).join("")}</div>
    </div>`;
      const close = (v) => {
        wrap.classList.remove("open");
        setTimeout(() => wrap.remove(), 200);
        document.removeEventListener("keydown", onKey);
        resolve(v);
      };
      const onKey = (e) => {
        if (e.key === "Escape") close(void 0);
      };
      wrap.addEventListener("click", async (e) => {
        if (e.target === wrap) return close(void 0);
        const b = e.target.closest(".modal-actions [data-i]");
        if (!b) return;
        const a = actions[+b.dataset.i];
        if (a.handler) {
          const r = await a.handler(wrap);
          if (r === false) return;
          close(r ?? a.value);
        } else close(a.value);
      });
      document.addEventListener("keydown", onKey);
      document.body.append(wrap);
      requestAnimationFrame(() => wrap.classList.add("open"));
      onMount?.(wrap);
      setTimeout(() => (wrap.querySelector("input,select,textarea") || wrap.querySelector(".btn-primary"))?.focus(), 60);
    });
  }
  var confirmBox = (text, { title = "Sicher?", ok = "Ja", danger = false } = {}) => modal({ title, body: `<p>${text}</p>`, actions: [{ label: "Abbrechen", value: false }, { label: ok, value: true, primary: !danger, danger }] });
  var seg = (name, options, value, cls = "") => `<div class="seg ${cls}" role="group" data-seg="${name}">${options.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${v === value}">${l}</button>`).join("")}</div>`;
  var details = (summary, inner, open = false) => `<details class="more" ${open ? "open" : ""}><summary><span>${summary}</span><i aria-hidden="true"></i></summary><div class="more-body">${inner}</div></details>`;
  var tipEl;
  function tip() {
    if (!tipEl) {
      tipEl = document.createElement("div");
      tipEl.className = "chart-tip";
      document.body.append(tipEl);
      document.addEventListener("pointermove", (e) => {
        const t = e.target.closest?.("[data-tip]");
        if (!t) {
          tipEl.classList.remove("show");
          return;
        }
        tipEl.innerHTML = t.dataset.tip;
        const x = Math.min(window.innerWidth - tipEl.offsetWidth - 8, e.clientX + 12), y = Math.max(8, e.clientY - tipEl.offsetHeight - 12);
        tipEl.style.transform = `translate(${x}px,${y}px)`;
        tipEl.classList.add("show");
      });
    }
  }
  function lineChart(series, { height = 200, yLabel = "", xLabels = [] } = {}) {
    tip();
    const W = 640, H = height, L = 36, R = 12, T = 12, B = 26;
    const all2 = series.flatMap((s) => s.points.map((p) => p.y));
    if (!all2.length) return '<p class="empty">Noch keine Daten.</p>';
    let lo = Math.min(...all2), hi = Math.max(...all2);
    if (lo === hi) {
      lo -= 1;
      hi += 1;
    }
    const pad = (hi - lo) * 0.1;
    lo = Math.floor(lo - pad);
    hi = Math.ceil(hi + pad);
    // Breite nach der Zahl der Stellen auf der x-Achse, nicht nach der längsten Reihe (sonst laufen Punkte rechts aus dem Bild)
    const n = Math.max(2, xLabels.length, ...series.flatMap((s) => s.points.map((p, i) => (p.i ?? i) + 1)));
    const X = (i) => L + (W - L - R) * i / (n - 1), Y = (v) => T + (H - T - B) * (hi - v) / (hi - lo);
    const ticks = niceTicks(lo, hi, 4);
    let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(yLabel)}">`;
    svg += ticks.map((t) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}"/><text class="ax" x="${L - 6}" y="${Y(t) + 4}" text-anchor="end">${fmtNum(t, 0)}</text>`).join("");
    const step = Math.ceil(n / 6);
    xLabels.forEach((l, i) => {
      if (i % step === 0 && xLabels.length - 1 - i >= step / 2 || i === xLabels.length - 1) svg += `<text class="ax" x="${X(i)}" y="${H - 6}" text-anchor="middle">${esc(l)}</text>`;
    });
    for (const s of series) {
      if (!s.points.length) continue;
      const d = s.points.map((p, i) => `${i ? "L" : "M"}${X(p.i ?? i).toFixed(1)},${Y(p.y).toFixed(1)}`).join("");
      svg += `<path class="line" d="${d}" stroke="${s.color}"/>`;
      svg += s.points.map((p, i) => `<circle class="dot" cx="${X(p.i ?? i)}" cy="${Y(p.y)}" r="4" fill="${s.color}"/><circle class="hit" cx="${X(p.i ?? i)}" cy="${Y(p.y)}" r="12" data-tip="<b>${esc(s.name)}</b><br>${esc(p.label ?? "")} ${fmtNum(p.y)}"/>`).join("");
    }
    svg += "</svg>";
    const legend = series.length > 1 ? `<div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join("")}</div>` : "";
    return `<div class="chart-wrap">${svg}${legend}</div>`;
  }
  function barChart(items, { max, unit = "", digits = 1 } = {}) {
    tip();
    if (!items.length) return '<p class="empty">Noch nicht genug Daten.</p>';
    const m = max ?? Math.max(...items.map((i) => i.value), 1e-4);
    return `<div class="bars">${items.map((i) => `<div class="bar-row" data-tip="<b>${esc(i.label)}</b><br>${fmtNum(i.value, digits)}${unit}${i.note ? " \xB7 " + esc(i.note) : ""}">
      <span class="bar-label">${i.icon || ""}${esc(i.label)}</span>
      <span class="bar-track"><span class="bar-fill" style="width:${Math.max(2, i.value / m * 100)}%;background:${i.color || "var(--accent)"}"></span></span>
      <span class="bar-val">${fmtNum(i.value, digits)}${unit}</span></div>`).join("")}</div>`;
  }
  function stackBar(parts, { label = "" } = {}) {
    tip();
    const total = parts.reduce((a, p) => a + p.value, 0);
    if (!total) return "";
    return `<div class="stack" aria-label="${esc(label)}">${parts.filter((p) => p.value).map((p) => `<span style="flex:${p.value};background:${p.color}" data-tip="<b>${esc(p.label)}</b><br>${p.value}\xD7 (${Math.round(p.value / total * 100)} %)"></span>`).join("")}</div>`;
  }
  function niceTicks(lo, hi, n) {
    const span = hi - lo, step0 = span / n, mag = 10 ** Math.floor(Math.log10(step0));
    const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= step0) || mag * 10;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
    return out;
  }

  // js/games/common.js
  var PREMIUM_NAMES = ["roland", "andrea", "tristan", "livius"];
  var isPremium = (p) => p?.looks?.premium != null ? !!p.looks.premium : PREMIUM_NAMES.includes(String(p?.name || "").trim().toLowerCase());
  var HEART_NAMES = ["julia"];
  var hasHeart = (p) => p?.looks?.heart != null ? !!p.looks.heart : HEART_NAMES.includes(String(p?.name || "").trim().toLowerCase());
  var heartBadge = (cls = "") => `<svg class="hbadge ${cls}" viewBox="0 0 24 24" role="img" aria-label="Herz"><title>Herz</title><path d="M12 21s-7.5-4.6-9.6-9.3C1 8.4 3 5 6.4 5c2.1 0 3.6 1.2 4.6 2.7h2C14 6.2 15.5 5 17.6 5 21 5 23 8.4 21.6 11.7 19.5 16.4 12 21 12 21z" fill="#E0263C"/><path d="M6.6 7.4c-1.3.2-2.2 1.2-2.4 2.4" stroke="#fff" stroke-opacity=".55" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>`;
  var nameBadges = (p, cls = "") => `${isPremium(p) ? kBadge(cls) : ""}${hasHeart(p) ? heartBadge(cls) : ""}`;
  var K_PATH = "M40 0V660H202V378Q250 394 286.5 423.5Q323 453 349.0 491.0Q375 529 392.0 572.5Q409 616 418 660H600Q588 603 565.5 552.5Q543 502 509.0 460.0Q475 418 430.0 385.5Q385 353 328 332V324Q389 329 429.0 316.5Q469 304 494.0 280.0Q519 256 533.5 225.5Q548 195 558 164L611 0H431L393 147Q384 183 367.5 205.5Q351 228 325.0 238.0Q299 248 259 248H202V0Z";
  var kBadge = (cls = "") => `<svg class="kbadge ${cls}" viewBox="0 0 64 64" role="img" aria-label="Premium"><title>Premium</title><rect width="64" height="64" rx="14" fill="#1C1B19"/><rect x="2.5" y="2.5" width="59" height="59" rx="12" fill="none" stroke="#E2B53E" stroke-width="3"/><path transform="translate(12.27 52.00) scale(0.06061 -0.06061)" fill="#E9BE45" d="${K_PATH}"/></svg>`;
  function playerPicker(el, { game, selected, min = 1, max = 8, single = false, label = "Wer hat mitgespielt?", onChange: onChange2 = () => {
  } }) {
    let open = false, q = "";
    const chip = (p) => `<button class="chip" type="button" data-id="${p.id}" aria-pressed="${selected.has(p.id)}">${game.avatar(p, "dot")}<span>${esc(p.name)}</span>${nameBadges(p)}</button>`;
    const parts = () => {
      const ps = playersByCreated(), prem = ps.filter(isPremium);
      const split = prem.length > 0 && ps.length > prem.length;
      if (!split) return { split, main: ps, rest: [] };
      const main = [...prem, ...ps.filter((p) => !isPremium(p) && selected.has(p.id))];
      return { split, main, rest: ps.filter((p) => !isPremium(p) && !selected.has(p.id)) };
    };
    const restChips = (rest) => {
      const l = q ? rest.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())) : rest;
      return l.map(chip).join("") || '<span class="muted small">Niemand gefunden.</span>';
    };
    const draw = () => {
      const { split, main, rest } = parts();
      el.innerHTML = `<span class="field-label">${esc(label)}</span>
      <div class="chips">${main.map(chip).join("")}
      ${split && rest.length ? `<button class="chip more-p" type="button" data-more aria-expanded="${open}"><span>${open ? "Weniger anzeigen" : `Weitere Spieler (${rest.length})`}</span><i class="chev-d" aria-hidden="true"></i></button>` : ""}
      <button class="chip add" type="button" data-add aria-expanded="false">+ Neuer Spieler</button></div>
      ${split && open && rest.length ? `<div class="pp-more">${rest.length > 8 ? `<input class="pp-q" data-q placeholder="Spieler suchen …" value="${esc(q)}" aria-label="Spieler suchen" autocomplete="off">` : ""}<div class="chips" data-rest>${restChips(rest)}</div></div>` : ""}
      <form class="add-row hidden" data-form><input placeholder="Name" maxlength="24" autocomplete="off" aria-label="Name des neuen Spielers"><button class="btn btn-primary" type="submit">Hinzuf\xFCgen</button></form>
      ${!single && max < 99 ? `<p class="hint">${min === max ? `${min} Spieler` : `${min}–${max} Spieler`}</p>` : ""}`;
    };
    draw();
    el.addEventListener("input", (e) => {
      if (!e.target.matches("[data-q]")) return;
      q = e.target.value.trim();
      const box = $("[data-rest]", el);
      if (box) box.innerHTML = restChips(parts().rest);
    });
    el.addEventListener("click", (e) => {
      const c = e.target.closest(".chip[data-id]");
      if (c) {
        const id = c.dataset.id;
        if (single) {
          selected.clear();
          selected.add(id);
        } else if (selected.has(id)) selected.delete(id);
        else if (selected.size < max) selected.add(id);
        else {
          toast(`H\xF6chstens ${max} Spieler.`);
          return;
        }
        draw();
        onChange2();
        return;
      }
      if (e.target.closest("[data-more]")) {
        open = !open;
        if (!open) q = "";
        draw();
        if (open) $("[data-q]", el)?.focus();
        return;
      }
      if (e.target.closest("[data-add]")) {
        const f = $("[data-form]", el);
        f.classList.toggle("hidden");
        e.target.closest("[data-add]").setAttribute("aria-expanded", !f.classList.contains("hidden"));
        if (!f.classList.contains("hidden")) $("input", f).focus();
      }
    });
    el.addEventListener("submit", async (e) => {
      e.preventDefault();
      const inp = $("[data-form] input", el), name = inp.value.trim();
      if (!name) return;
      try {
        const p = await addPlayer(name);
        if (single) selected.clear();
        if (single || selected.size < max) selected.add(p.id);
        draw();
        onChange2();
      } catch (err) {
        toast(esc(err.message));
      }
    });
    return { redraw: draw };
  }
  function statTile(title, value, who2, note = "", cls = "") {
    return `<article class="stat ${cls}"><h3>${esc(title)}</h3><p class="stat-val">${value}</p>${who2 ? `<p class="stat-who">${who2}</p>` : ""}${note ? `<p class="stat-note">${note}</p>` : ""}</article>`;
  }
  var whoList = (game, list2) => list2.map((s) => `<span class="who">${game.avatar(s.player || { id: s.id, name: s.name }, "mini")}${esc(s.name)}</span>`).join("");
  function leaderboard(game, stats2, cols, { sort = "wins" } = {}) {
    if (!stats2.length) return '<p class="empty">Noch keine Partien in dieser Auswahl.</p>';
    const ok = Object.fromEntries(["rate", "avg", sort, ...cols.map((c) => c.key)].filter((k) => RATIO[k]).map((k) => [k, new Set(qual(stats2, k))]));
    const val = (s, k) => ok[k] && !ok[k].has(s) ? null : s[k];
    const sorted = [...stats2].sort((a, b) => (val(b, sort) ?? -1e9) - (val(a, sort) ?? -1e9) || (val(b, "rate") ?? -1) - (val(a, "rate") ?? -1) || (val(b, "avg") ?? -1e9) - (val(a, "avg") ?? -1e9) || b.games - a.games);
    const cell = (c, s) => ok[c.key] && !ok[c.key].has(s) ? '<span class="muted">\u2013</span>' : c.fmt ? c.fmt(s[c.key], s) : s[c.key] ?? "\u2013";
    const hid = cols.find((c) => ok[c.key] && ok[c.key].size < stats2.length);
    return `<div class="table-wrap"><table class="lb">
    <thead><tr><th class="l">Spieler</th>${cols.map((c) => `<th>${esc(c.label)}</th>`).join("")}</tr></thead>
    <tbody>${sorted.map((s, i) => `<tr><td class="l"><span class="rank">${i + 1}</span>${game.avatar({ id: s.id, name: s.name }, "mini")}<span class="nm">${esc(s.name)}</span></td>${cols.map((c) => `<td>${cell(c, s)}</td>`).join("")}</tr>`).join("")}</tbody>
  </table></div>${hid ? `<p class="hint">Quoten und Durchschnitte gibt es ab ${minGames(stats2, hid.key)} Partien.</p>` : ""}`;
  }
  function historyList(el, ctx, { matches, line: line2, onEdit, empty }) {
    const g2 = ctx.game;
    const list2 = [...matches].reverse();
    if (!list2.length && empty) {
      el.innerHTML = empty;
      return;
    }
    if (!list2.length) {
      el.innerHTML = `<div class="empty-state"><p>Noch keine Partie eingetragen.</p><button class="btn btn-primary" type="button" data-new>Erste Partie eintragen</button></div>`;
      $("[data-new]", el).onclick = () => ctx.go("neu");
      return;
    }
    el.innerHTML = `<ul class="hist">${list2.map((m) => `<li class="hist-item" data-id="${m.id}">
      <div class="hist-head"><span class="hist-date">${fmtDate(m.date)}</span><span class="hist-tags">${(m.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</span></div>
      <div class="hist-body">${line2(m)}</div>
      <div class="hist-actions">${onEdit ? '<button class="btn btn-ghost sm" type="button" data-edit>Bearbeiten</button>' : ""}<button class="btn btn-ghost sm" type="button" data-del>L\xF6schen</button></div>
    </li>`).join("")}</ul>`;
    el.addEventListener("click", async (e) => {
      const li = e.target.closest(".hist-item");
      if (!li) return;
      const m = matches.find((x) => x.id === li.dataset.id);
      if (e.target.closest("[data-del]")) {
        if (!await confirmBox(`Partie vom ${fmtDate(m.date)} wirklich l\xF6schen?`, { ok: "L\xF6schen", danger: true })) return;
        try {
          await deleteMatch(m.id);
          toast("Partie gel\xF6scht.");
          ctx.rerender();
        } catch (err) {
          toast(esc(err.message));
        }
      }
      if (e.target.closest("[data-edit]")) onEdit(m);
    });
  }
  function rankedLine(game, m, { lowWins = false, unit = "" } = {}) {
    const ids = [...m.players].sort((a, b) => (m.places?.[a] ?? 9) - (m.places?.[b] ?? 9));
    return `<ol class="res">${ids.map((id) => `<li class="${(m.winners || []).includes(id) ? "win" : ""}">${game.avatar({ id, name: playerName(id, m) }, "mini")}<span class="nm">${esc(playerName(id, m))}</span>${m.totals?.[id] != null ? `<b>${fmtNum(m.totals[id])}${unit}</b>` : ""}</li>`).join("")}</ol>`;
  }
  function trendChart(game, matches, value, { colors, label = "", byDay } = {}) {
    const ids = [...new Set(matches.flatMap((m) => m.players))];
    const dd = (k) => fmtDate(k, { day: "2-digit", month: "2-digit" });
    if (byDay) {
      // Eine Stelle je Tag (z. B. Tagesquiz): sortiert nach Spieltag, mehrere Werte am selben Tag werden gemittelt
      const days = [...new Set(matches.map(byDay).filter(Boolean))].sort();
      const pos = new Map(days.map((d, i) => [d, i]));
      const series2 = ids.map((id, k) => {
        const acc = new Map();
        matches.forEach((m) => {
          if (!m.players.includes(id)) return;
          const d = byDay(m), v = value(m, id);
          if (!d || v == null) return;
          const a = acc.get(d) || { sum: 0, n: 0 };
          a.sum += +v; a.n++; acc.set(d, a);
        });
        const pts = [...acc.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([d, a]) => ({ i: pos.get(d), y: a.sum / a.n, label: dd(d) }));
        return { name: playerName(id, matches.find((m) => m.players.includes(id))), color: colors(id, k), points: pts };
      }).filter((s) => s.points.length);
      return lineChart(series2, { yLabel: label, xLabels: days.map(dd) });
    }
    const series = ids.map((id, k) => {
      const pts = [];
      matches.forEach((m, i) => {
        if (m.players.includes(id)) {
          const v = value(m, id);
          if (v != null) pts.push({ i, y: v, label: dd(m.date) });
        }
      });
      return { name: playerName(id, matches.find((m) => m.players.includes(id))), color: colors(id, k), points: pts };
    }).filter((s) => s.points.length);
    return lineChart(series, { yLabel: label, xLabels: matches.map((m) => dd(m.date)) });
  }
  function headToHead(game, matches, a, b, { lowWins = false } = {}) {
    const both = matches.filter((m) => m.players.includes(a) && m.players.includes(b));
    if (!both.length) return '<p class="empty">Die beiden haben noch nicht zusammen gespielt.</p>';
    let wa = 0, wb = 0;
    for (const m of both) {
      if (m.totals) {
        const x = m.totals[a], y = m.totals[b];
        if (x == null || y == null) continue;
        if (lowWins ? x < y : x > y) wa++;
        else if (x !== y) wb++;
      } else {
        if ((m.winners || []).includes(a)) wa++;
        if ((m.winners || []).includes(b)) wb++;
      }
    }
    const na = playerName(a, both[0]), nb = playerName(b, both[0]);
    return `<div class="h2h"><div>${game.avatar({ id: a, name: na }, "big")}<b>${esc(na)}</b><span class="h2h-n">${wa}</span></div><span class="h2h-vs">${plural(both.length, "gemeinsame Partie", "gemeinsame Partien")}</span><div>${game.avatar({ id: b, name: nb }, "big")}<b>${esc(nb)}</b><span class="h2h-n">${wb}</span></div></div>`;
  }
  function h2hBlock(el, game, matches, opts) {
    const ids = [...new Set(matches.flatMap((m) => m.players))];
    if (ids.length < 2) {
      el.innerHTML = '<p class="empty">Daf\xFCr braucht es mindestens zwei Spieler.</p>';
      return;
    }
    let a = ids[0], b = ids[1];
    const name = (id) => playerName(id, matches.find((m) => m.players.includes(id)));
    const draw = () => {
      el.innerHTML = `<div class="h2h-pick"><select data-a aria-label="Erster Spieler">${ids.map((i) => `<option value="${i}" ${i === a ? "selected" : ""}>${esc(name(i))}</option>`).join("")}</select>
      <span>gegen</span><select data-b aria-label="Zweiter Spieler">${ids.map((i) => `<option value="${i}" ${i === b ? "selected" : ""}>${esc(name(i))}</option>`).join("")}</select></div>${headToHead(game, matches, a, b, opts)}`;
      $("[data-a]", el).onchange = (e) => {
        a = e.target.value;
        draw();
      };
      $("[data-b]", el).onchange = (e) => {
        b = e.target.value;
        draw();
      };
    };
    draw();
  }
  function roundsGame(cfg) {
    function totalsOf(rounds, players) {
      const t = Object.fromEntries(players.map((p) => [p, 0]));
      for (const r of rounds) for (const p of players) t[p] += +(r.final?.[p] ?? r.scores[p] ?? 0);
      return t;
    }
    function finalize(round, players) {
      const final = { ...round.scores };
      if (cfg.extra === "closer" && round.closer) {
        const c = round.closer, v = +final[c];
        const others = players.filter((p) => p !== c).map((p) => +final[p]);
        if (v > 0 && others.some((o) => o <= v)) {
          final[c] = v * 2;
          round.doubled = true;
        } else round.doubled = false;
      }
      if (cfg.extra === "roundWinner" && round.winner) final[round.winner] = 0;
      if (cfg.extra === "flip7") for (const p of round.flip7 || []) final[p] = (+final[p] || 0) + 15;
      round.final = final;
      return round;
    }
    const maxR = (n) => cfg.maxRounds ? cfg.maxRounds(n) : null;
    function ended(totals, dd) {
      return cfg.target != null && Object.values(totals).some((v) => v >= cfg.target) || dd && maxR(dd.players.length) != null && dd.rounds.length >= maxR(dd.players.length);
    }
    function newTab(el, ctx) {
      const g2 = ctx.game;
      let d = draft.get(cfg.id);
      if (!d) return setup();
      live();
      function setup() {
        const sel = /* @__PURE__ */ new Set();
        el.innerHTML = `${rulesPanel(g2)}<section class="panel">
          <div class="row"><label class="field"><span>Gespielt am</span><input type="date" id="rDate" value="${today()}"></label></div>
          <div id="rPick"></div>
          <button class="btn btn-primary wide" type="button" id="rStart" disabled>Spiel starten</button>
          <p class="hint">${cfg.labels.startHint}</p>
        </section>`;
        const btn = $("#rStart", el);
        playerPicker($("#rPick", el), { game: g2, selected: sel, min: cfg.min, max: cfg.max, onChange: () => btn.disabled = sel.size < cfg.min });
        btn.onclick = () => {
          d = { date: $("#rDate", el).value || today(), players: [...sel], rounds: [] };
          draft.set(cfg.id, d);
          live();
        };
      }
      function live() {
        const P = d.players, totals = totalsOf(d.rounds, P), pl = places(totals, cfg.lowWins);
        const isEnd = ended(totals, d), mr = maxR(P.length);
        const order = [...P].sort((a, b) => pl[a] - pl[b]);
        el.innerHTML = `${rulesPanel(g2)}
        <section class="panel score-head">
          <div class="sh-top"><span>${fmtDate(d.date)}</span><span>${mr ? `Runde ${Math.min(d.rounds.length, mr)} von ${mr}` : plural(d.rounds.length, "Runde", "Runden")}${cfg.target ? ` \xB7 Ziel ${cfg.target}` : ""}</span></div>
          <ol class="standings">${order.map((p) => `<li class="${pl[p] === 1 && d.rounds.length ? "lead" : ""}">
            <span class="st-place">${pl[p]}.</span>${g2.avatar({ id: p, name: playerName(p) }, "dot")}<span class="nm">${esc(playerName(p))}</span><b>${fmtNum(totals[p], 0)}</b>
            ${cfg.target ? `<span class="prog"><i style="width:${Math.min(100, Math.max(0, totals[p] / cfg.target * 100))}%"></i></span>` : ""}</li>`).join("")}</ol>
        </section>
        ${isEnd ? `<section class="panel end-note"><p><b>${esc(order.filter((p) => pl[p] === 1).map((p) => playerName(p)).join(" & "))}</b> ${cfg.target != null && !mr ? `hat ${cfg.target} Punkte geknackt` : "liegt vorne \u2013 alle Runden sind gespielt"}. Jetzt speichern!</p></section>` : roundForm()}
        ${d.rounds.length ? roundTable(P) : ""}
        <div class="live-actions">
          ${d.rounds.length ? '<button class="btn btn-ghost" type="button" data-undo>Letzte Runde l\xF6schen</button>' : ""}
          <button class="btn btn-ghost" type="button" data-cancel>Abbrechen</button>
          <button class="btn btn-primary" type="button" data-finish ${d.rounds.length ? "" : "disabled"}>Spiel beenden & speichern</button>
        </div>`;
        bindRound(P);
        $("[data-undo]", el)?.addEventListener("click", () => {
          d.rounds.pop();
          draft.set(cfg.id, d);
          live();
        });
        $("[data-cancel]", el).onclick = async () => {
          if (await confirmBox("Laufendes Spiel verwerfen? Die Runden gehen verloren.", { ok: "Verwerfen", danger: true })) {
            draft.clear(cfg.id);
            d = null;
            setup();
          }
        };
        $("[data-finish]", el).onclick = () => finish(totals, pl);
      }
      function roundForm() {
        const P = d.players, n = d.rounds.length + 1;
        return `<section class="panel round-form">
        <h2 class="panel-title">Runde ${n}${cfg.extra === "wizard" ? ` <small class="muted">\xB7 ${plural(n, "Karte", "Karten")} je Spieler</small>` : ""}</h2>
        ${cfg.extra === "roundWinner" ? `<span class="field-label">Wer hat die Runde gewonnen?</span><div class="chips" data-rw>${P.map((p) => `<button class="chip" type="button" data-id="${p}" aria-pressed="false">${g2.avatar({ id: p, name: playerName(p) }, "dot")}<span>${esc(playerName(p))}</span></button>`).join("")}</div>` : ""}
        <div class="rinputs">${P.map((p) => `<div class="rin" data-p="${p}">
            <span class="rin-name">${g2.avatar({ id: p, name: playerName(p) }, "dot")}${esc(playerName(p))}</span>
            ${cfg.extra === "wizard" ? `<span class="rin-wz"><label><small>Ansage</small><input type="number" inputmode="numeric" min="0" max="${n}" data-bid="${p}" placeholder="0" aria-label="Ansage ${esc(playerName(p))}"></label><label><small>Stiche</small><input type="number" inputmode="numeric" min="0" max="${n}" data-tricks="${p}" placeholder="0" aria-label="Stiche ${esc(playerName(p))}"></label></span>` : `<span class="rin-num">${cfg.negative ? `<button type="button" class="pm" data-pm="${p}" aria-label="Vorzeichen umdrehen">\xB1</button>` : ""}<input type="${cfg.negative ? "text" : "number"}" inputmode="numeric" pattern="-?[0-9]*" step="1" data-score="${p}" placeholder="0" aria-label="Punkte ${esc(playerName(p))}"></span>`}
            ${cfg.extra === "closer" ? `<label class="tick"><input type="radio" name="closer" value="${p}"><span>hat beendet</span></label>` : ""}
            ${cfg.extra === "flip7" ? `<label class="tick"><input type="checkbox" data-f7="${p}"><span>Flip 7! <b>+15</b></span></label>` : ""}
          </div>`).join("")}</div>
        ${cfg.labels.roundHint ? `<p class="hint">${cfg.labels.roundHint}</p>` : ""}
        <button class="btn btn-primary wide" type="button" data-add-round>Runde ${n} eintragen</button>
      </section>`;
      }
      function bindRound(P) {
        let winner = null;
        $("[data-rw]", el)?.addEventListener("click", (e) => {
          const c = e.target.closest(".chip");
          if (!c) return;
          winner = c.dataset.id;
          $$("[data-rw] .chip", el).forEach((x) => x.setAttribute("aria-pressed", x === c));
          $$(".rin", el).forEach((r) => {
            const inp = $("input[data-score]", r);
            const w = r.dataset.p === winner;
            r.classList.toggle("is-winner", w);
            inp.disabled = w;
            if (w) inp.value = 0;
          });
        });
        $$("[data-pm]", el).forEach((b) => b.addEventListener("click", () => {
          const inp = $(`[data-score="${b.dataset.pm}"]`, el);
          const v = parseInt(inp.value || "0", 10) || 0;
          inp.value = v === 0 ? inp.value.startsWith("-") ? "" : "-" : -v;
          inp.focus();
        }));
        $("[data-add-round]", el)?.addEventListener("click", () => {
          const scores = {}, n = d.rounds.length + 1;
          let bids, tricks;
          if (cfg.extra === "wizard") {
            bids = {};
            tricks = {};
            for (const p of P) {
              bids[p] = parseInt($(`[data-bid="${p}"]`, el).value, 10) || 0;
              tricks[p] = parseInt($(`[data-tricks="${p}"]`, el).value, 10) || 0;
            }
            const sum = Object.values(tricks).reduce((a, b) => a + b, 0);
            if (sum !== n) return toast(`In Runde ${n} gibt es ${plural(n, "Stich", "Stiche")} \u2013 eingetragen sind ${sum}.`);
            for (const p of P) scores[p] = bids[p] === tricks[p] ? 20 + 10 * tricks[p] : -10 * Math.abs(bids[p] - tricks[p]);
          } else for (const p of P) {
            const v = $(`[data-score="${p}"]`, el).value.trim();
            scores[p] = v === "" ? 0 : parseInt(v, 10) || 0;
          }
          if (cfg.extra === "roundWinner" && !winner) return toast("W\xE4hle zuerst, wer die Runde gewonnen hat.");
          const round = { scores };
          if (bids) {
            round.bids = bids;
            round.tricks = tricks;
          }
          if (cfg.extra === "closer") round.closer = $('input[name="closer"]:checked', el)?.value || null;
          if (cfg.extra === "flip7") round.flip7 = P.filter((p) => $(`[data-f7="${p}"]`, el).checked);
          if (cfg.extra === "roundWinner") round.winner = winner;
          finalize(round, P);
          d.rounds.push(round);
          draft.set(cfg.id, d);
          if (round.doubled) toast(`Verdoppelt: ${esc(playerName(round.closer))} hatte nicht die wenigsten Punkte.`);
          live();
          const totals = totalsOf(d.rounds, P);
          if (ended(totals, d)) toast("Spiel vorbei \u2013 jetzt beenden & speichern.");
        });
      }
      function roundTable(P) {
        return `<section class="panel"><h2 class="panel-title">Runden</h2><div class="table-wrap"><table class="rt">
        <thead><tr><th>#</th>${P.map((p) => `<th>${esc(playerName(p))}</th>`).join("")}</tr></thead>
        <tbody>${d.rounds.map((r, i) => `<tr><td>${i + 1}</td>${P.map((p) => {
          const v = r.final?.[p] ?? r.scores[p];
          const mark = (cfg.extra === "closer" && r.closer === p ? r.doubled ? ' <span class="mk" title="verdoppelt">\xD72</span>' : ' <span class="mk" title="hat beendet">\u25CF</span>' : "") + (cfg.extra === "flip7" && r.flip7?.includes(p) ? ' <span class="mk" title="Flip 7">7</span>' : "") + (cfg.extra === "roundWinner" && r.winner === p ? ' <span class="mk" title="Rundensieg">\u2605</span>' : "") + (r.bids ? ` <span class="mk wz ${r.bids[p] === r.tricks[p] ? "hit" : ""}" title="Ansage / Stiche">${r.bids[p]}/${r.tricks[p]}</span>` : "");
          return `<td>${fmtNum(v, 0)}${mark}</td>`;
        }).join("")}</tr>`).join("")}</tbody>
        <tfoot><tr><td>\u03A3</td>${P.map((p) => `<td><b>${fmtNum(totalsOf(d.rounds, P)[p], 0)}</b></td>`).join("")}</tr></tfoot>
      </table></div></section>`;
      }
      async function finish(totals, pl) {
        const winners = d.players.filter((p) => pl[p] === 1);
        const m = { game: cfg.id, date: d.date, players: d.players, rounds: d.rounds, totals, places: pl, winners, tags: [plural(d.rounds.length, "Runde", "Runden")] };
        try {
          await saveMatch(m);
          draft.clear(cfg.id);
          toast(`<b>Gespeichert.</b> ${esc(winners.map((p) => playerName(p)).join(" & "))} ${winners.length > 1 ? "gewinnen" : "gewinnt"} mit ${fmtNum(totals[winners[0]], 0)} Punkten.`, { icon: g2.winIcon?.() || "" });
          ctx.go("verlauf");
        } catch (err) {
          toast(esc(err.message));
        }
      }
    }
    function stats2(matches) {
      const base = perPlayer(matches, { lowWins: cfg.lowWins });
      for (const s of base) {
        const rs = [];
        let doubled = 0, closes = 0, f7 = 0, busts = 0, rwins = 0, hits = 0, bidRounds = 0, bidSum = 0, hitRun = 0, hitBest = 0;
        for (const { m } of s.results) for (const r of m.rounds || []) {
          const v = +(r.final?.[s.id] ?? r.scores?.[s.id]);
          if (Number.isNaN(v)) continue;
          rs.push(v);
          if (r.closer === s.id) {
            closes++;
            if (r.doubled) doubled++;
          }
          if (r.flip7?.includes(s.id)) f7++;
          if (cfg.extra === "flip7" && v === 0) busts++;
          if (r.winner === s.id) rwins++;
          if (r.bids && r.bids[s.id] != null) {
            bidRounds++;
            bidSum += r.bids[s.id];
            if (r.bids[s.id] === r.tricks[s.id]) {
              hits++;
              hitRun++;
              hitBest = Math.max(hitBest, hitRun);
            } else hitRun = 0;
          }
        }
        Object.assign(s, {
          rounds: rs.length,
          avgRound: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
          bestRound: rs.length ? cfg.lowWins ? Math.min(...rs) : Math.max(...rs) : null,
          doubled,
          closes,
          f7,
          busts,
          rwins,
          rwRate: rs.length ? rwins / rs.length : 0,
          hits,
          hitRate: bidRounds ? hits / bidRounds : null,
          avgBid: bidRounds ? bidSum / bidRounds : null,
          hitBest
        });
      }
      return base;
    }
    return { newTab, stats: stats2, totalsOf };
  }


  // js/games/rules.js
  var RULES = {
    duell: { goal: "In 6 Runden mit je 3 Fragen mehr Punkte holen als der andere.", items: [
      "Gespielt wird online in der App Kahlo-Duell, abwechselnd und wann ihr wollt. Fertige Duelle erscheinen von selbst hier.",
      "Wer eine Runde eröffnet, lässt die Inseln kreisen und wählt eine der 3, die nach vorn fliegen (40 Kategorien gibt es). Beide bekommen dieselben Fragen und je Frage 20 Sekunden.",
      "Bei gleicher Punktzahl endet das Duell unentschieden. Wer aufgibt, verliert.",
      "Training gegen den Computer wird nicht eingetragen."
    ] },
    quiz: { goal: "Jeden Tag zwei Quizze: 10 Fragen zu den Nachrichten und 10 zum Allgemeinwissen. Meiste richtige Antworten gewinnt.", items: [
      "Gespielt wird in der App Kahlo-Quiz. Sie l\xE4uft nach dem ersten \xD6ffnen auch ohne Internet.",
      "Jeden Morgen um 6 Uhr gibt es zwei neue Quizze. Alle bekommen dieselben Fragen in derselben Reihenfolge, keine Frage kommt zweimal.",
      "Vier Antworten pro Frage, eine stimmt. Nach jeder Antwort gibt es eine kurze Erkl\xE4rung.",
      "Bei Gleichstand gewinnt die schnellere Zeit. Die Uhr l\xE4uft nur, solange eine Frage offen ist.",
      "Jeder spielt jedes Quiz einmal. Die letzten 30 Tage kann man nachspielen. Das z\xE4hlt f\xFCr den jeweiligen Tag und wird als nachgespielt markiert.",
      "Nachrichten und Allgemeinwissen werden je Tag getrennt gewertet."
    ] },
    wordle: { goal: "Ein Wort mit f\xFCnf Buchstaben in h\xF6chstens sechs Versuchen erraten.", items: [
      "Gespielt wird in der App Kahlo-Quiz, jeden Morgen um 6 Uhr ein neues Wort, f\xFCr alle dasselbe. Verpasste Tage lassen sich nachspielen.",
      "Gr\xFCn: Buchstabe stimmt und steht richtig. Gelb: kommt vor, aber an anderer Stelle. Grau: kommt nicht vor.",
      "Jeder Versuch muss ein echtes Wort sein. \xC4, \xD6 und \xDC sind eigene Buchstaben.",
      "Wenigste Versuche gewinnt den Tag, bei Gleichstand die schnellere Zeit ab dem ersten Buchstaben."
    ] },
    sudoku: { goal: "Das 9\xD79-Feld so f\xFCllen, dass in jeder Zeile, jeder Spalte und jedem 3\xD73-Block jede Zahl von 1 bis 9 genau einmal steht.", items: [
      "Gespielt wird in der Sudoku-App. Sie l\xE4uft nach dem ersten \xD6ffnen auch ohne Internet.",
      "Stufen: Leicht (etwa 40 vorgegebene Zahlen), Mittel (32), Schwer (27), Experte (23, braucht mehr als die einfachen Techniken).",
      "Tagesr\xE4tsel: Jeden Tag gibt es f\xFCr alle dasselbe R\xE4tsel (Stufe Mittel). Die schnellste gel\xF6ste Zeit gewinnt den Tag.",
      "Fehler und Hinweise werden mitgez\xE4hlt. Perfekt ist ein R\xE4tsel ohne beides.",
      "Offline gel\xF6ste R\xE4tsel werden \xFCbertragen, sobald das Handy wieder Internet hat und die App offen ist."
    ] },
    floriferous: { goal: "Nach drei Tagen im Garten die meisten Punkte haben.", items: [
      "Das Spiel dauert 3 Tage. Jeden Tag liegt ein Raster aus Karten aus (offen, verdeckt und Steine).",
      "Pro Zug nimmst du eine Karte aus der nächsten Spalte. Wer höher in der Spalte nimmt, ist im nächsten Zug früher dran.",
      "Desire-Karten unten in der Spalte bringen viele Punkte, setzen dich aber in der Zugfolge nach hinten.",
      "Am Tagesende werden die Missionen gewertet: Wer die Bedingung erfüllt, setzt eine eigene Holzblume darauf. Früher heißt mehr Punkte.",
      "Am Ende zählen: Missionen, Steine, Desires, Kitsch und das Blumengesteck.",
      "Solo spielst du gegen die Krähe. Deine Punkte ergeben die Stimmung von Anxious bis Nirvana."
    ] },
    herbaceous: { goal: "Kräuter sammeln und so in die vier Gefäße topfen, dass am Ende die meisten Punkte drinstecken.", items: [
      "Vorbereitung: Jeder hat vier Gefäße. Aus den 72 Kräuterkarten kommen zu dritt 12 und zu zweit 24 ungesehen aus dem Spiel.",
      "Dein Zug: Erst darfst du ein Gefäß füllen (noch nicht in deinem ersten Zug), dann musst du pflanzen, solange Karten im Stapel sind.",
      "Pflanzen: Karte ziehen und entscheiden, ob sie in deinen Garten oder in den Gemeinschaftsgarten kommt. Die zweite Karte geht an den anderen Ort.",
      "Topfen: Nimm passende Karten aus deinem Garten und dem Gemeinschaftsgarten. Pro Zug nur ein Gefäß, jedes Gefäß nur einmal im Spiel.",
      "Großer Topf, 1 bis 7 gleiche Kräuter: 2, 6, 10, 14, 18, 20 oder 22 Punkte.",
      "Holzkasten, lauter verschiedene Kräuter: 2 bis 7 Karten bringen 3, 4, 6, 8, 12 oder 14 Punkte.",
      "Kleine Töpfe, 1 bis 6 Paare, jedes Paar eine andere Sorte: 4, 8, 12, 14, 16 oder 18 Punkte.",
      "Einmachglas, 3 beliebige Kräuter: 6 Punkte (2 je Karte). Nur hier dürfen Minze (+1), Schnittlauch (+2) und Thymian (+3) hinein.",
      "Kräuterkeks: Wer als Erster Minze, Schnittlauch und Thymian zusammen im Glas hat, bekommt 5 Punkte extra.",
      "Ist der Stapel leer, wird reihum weiter getopft, bis niemand mehr kann oder will. Jedes übrige Kraut im eigenen Garten zählt 1 Punkt.",
      "Gleichstand: Das wertvollere Einmachglas gewinnt, sonst teilt ihr euch den Sieg.",
      "Teams (2 gegen 2): Partner sitzen sich gegenüber. Man pflanzt 3 Karten: eigener Garten, Garten des Partners, Gemeinschaftsgarten. Die Punkte beider zählen zusammen, in der Expertenwertung nur die des Schwächeren.",
      "Solo: 36 Karten kommen weg. Start mit 1 Karte in der Ablage, 2 im Gemeinschaftsgarten und 3 im eigenen Garten. Topfen geht ab dem ersten Zug.",
      "Solo pflanzt man 3 Karten: eigener Garten, Gemeinschaftsgarten, Ablage. Liegt eine fünfte Karte im Gemeinschaftsgarten, wird er geleert. Nach der letzten Karte darf man noch einmal topfen."
    ] },
    harmonies: { goal: "Mit Spielsteinen eine Landschaft bauen, Tiere darin ansiedeln und am Ende die meisten Punkte haben.", items: [
      "Dein Zug: Du nimmst alle 3 Steine von einem Feld der Tischmitte und legst sie auf deinen Plan. Das ist Pflicht.",
      "Dazu darfst du einmal pro Zug eine Tierkarte nehmen (höchstens 4 unfertige gleichzeitig) und beliebig viele Tierwürfel legen, in jeder Reihenfolge.",
      "Stapeln: Grau auf Grau (bis 3 hoch), Braun auf Braun (bis 2), Grün auf ein oder zwei Braune, Rot auf einen grauen, braunen oder roten Stein. Blau und Gelb liegen immer allein.",
      "Tierwürfel: Das Muster der Karte muss genau so auf deinem Plan liegen, gedreht ist erlaubt. Auf ein Feld mit Würfel kommt kein Stein mehr.",
      "Ende: Der Beutel ist leer oder jemand hat höchstens 2 freie Felder. Die Runde wird noch fertig gespielt.",
      "Bäume mit Grün obendrauf: 1, 3 oder 7 Punkte bei Höhe 1, 2 oder 3.",
      "Berge: ebenfalls 1, 3 oder 7 Punkte, aber nur neben einem anderen Berg.",
      "Felder: 5 Punkte je Gruppe aus mindestens 2 gelben Steinen, egal wie groß.",
      "Gebäude: 5 Punkte, wenn ringsum mindestens 3 verschiedene Farben liegen. Es zählt der oberste Stein.",
      "Wasser auf Seite A: Nur der längste Fluss zählt. 2 bis 6 Steine bringen 2, 5, 8, 11 oder 15 Punkte, jeder weitere Stein 4.",
      "Wasser auf Seite B: 5 Punkte je Insel. Eine Insel hat man immer.",
      "Tierkarten: Es zählt die oberste Zahl, auf der kein Würfel mehr liegt. Unfertige Karten zählen mit, eine Karte mit allen Würfeln bringt 0.",
      "Naturgeister (Variante): Jeder wählt am Anfang 1 von 2 Karten. Sie bringt am Ende nur Punkte, wenn ihr Würfel liegt.",
      "Gleichstand: Mehr gelegte Tierwürfel gewinnen, sonst teilt ihr euch den Sieg.",
      "Solo: 3 Felder in der Mitte und 3 offene Tierkarten. Nach jedem Zug kommen die 6 übrigen Steine aus dem Spiel. Ohne genommene Tierkarte darfst du eine austauschen. Ziel sind möglichst viele Sonnen."
    ] },
    voegel: { goal: "Gefährdete Vögel in die eigene Auslage holen, Arten retten und am Ende die meisten Punkte haben.", items: [
      "Dauer: 8 Runden zu zweit oder zu viert, 9 Runden zu dritt. Jeder startet mit 6 Karten.",
      "Rundenbeginn: 9 Karten kommen auf den Plan, die Szenariokarte zeigt, welche verdeckt liegen. Dann werden alle Würfel geworfen. Die 2 schwarzen gelten die ganze Runde für alle.",
      "Dein Zug, Schritt 1: Such dir einen weißen Würfel aus und nutze seinen Vorteil in diesem Zug.",
      "Schritt 2: Spiel eine Handkarte und nimm dafür 3 Karten vom Plan. Ei, Schnabel und Vogelzug nehmen eine Spalte, Nest, Flug und Feder eine Zeile, Gesang eine Diagonale.",
      "Genommene Bedrohungen müssen sofort in deine Auslage. Ist die Spalte voll, muss dort ein Vogel weichen.",
      "Schritt 3: Leg bis zu 2 Vögel von der Hand in deine Auslage. In jede der 7 Wunderspalten passen 3 Karten. Einen Vogel darfst du ersetzen, eine Bedrohung nicht.",
      "Weiße Würfel: 2 Bonuspunkte nehmen, eine verdeckte Karte ansehen, bis zu 3 Vögel auslegen, zwei Karten auf dem Plan tauschen, eine eigene Bedrohung entfernen oder einen schwarzen Würfel ignorieren.",
      "Schwarze Würfel: ein bestimmtes Wunder oder rote Vögel dürfen nicht ausgelegt werden, eine Handkarte geht verloren, oder es passiert nichts.",
      "Gleiche Art, bernsteinfarben: Ab dem zweiten Vogel zählt jeder 7 Punkte.",
      "Gleiche Art, rot: Zwei Vögel zählen je 8, drei Vögel je 10 Punkte.",
      "Reihe mit 7 Vögeln, einer je Wunder und keine Bedrohung dabei: eine Medaille für 7 Punkte, höchstens 3.",
      "Am Ende: sichtbare Zahlen der Vögel, 2 je Bonusplättchen, 7 je Medaille, minus 3 je Bedrohung.",
      "Sofortsieg: Wer 21 Vögel und keine Bedrohung ausliegen hat, gewinnt auf der Stelle.",
      "Gleichstand: Die Anleitung sagt dazu nichts. Hier teilt ihr euch den Sieg."
    ] },
    schlag: {
      fluegel: { t: "Flügelschlag", goal: "Nach 4 Runden mit Vögeln, Eiern, Futter und Zielen die meisten Punkte haben.", items: [
        "Start: 5 Vogelkarten und 5 verschiedene Futtermarker. Für jede behaltene Karte gibst du 1 Futter ab. Von 2 Bonuskarten behältst du 1.",
        "Die Runden haben 8, 7, 6 und 5 Züge. Je Zug eine Aktion: Vogel spielen, Futter nehmen, Eier legen oder Karten ziehen.",
        "Nach Futter, Eiern oder Karten aktivierst du die braunen Fähigkeiten dieser Reihe von rechts nach links.",
        "Rundenziel, grüne Tafel: Platz 1, 2 und 3 bringen in Runde 1 4/1/0, in Runde 2 5/2/1, in Runde 3 6/3/2 und in Runde 4 7/4/3 Punkte. Ohne Zielobjekt gibt es nichts.",
        "Gleichstand beim Ziel: Die Punkte der belegten Plätze werden addiert, geteilt und abgerundet. Der nächste Platz bleibt leer.",
        "Rundenziel, blaue Tafel: 1 Punkt je Zielobjekt, höchstens 5.",
        "Am Ende zählen die Punkte auf Vögeln, Bonuskarten und Rundenzielen. Dazu je 1 Punkt für jedes Ei, jedes gelagerte Futter und jede Karte unter einem Vogel.",
        "Gleichstand: Mehr ungenutztes Futter gewinnt, sonst teilt ihr euch den Sieg.",
        "Ozeanien: In jedem Lebensraum bringt der meiste bezahlte Nektar 5, der zweitmeiste 2 Punkte. Bei Gleichstand wird geteilt und abgerundet.",
        "Asien: Im Duell zu zweit zählt jeder Duellmarker der größten Gruppe 1 Punkt. Zu sechst und siebt gibt es bei Gleichstand volle Punkte.",
        "Mittel- und Südamerika: Jeder Marker auf der Kolibri-Punktetafel bringt oder kostet die Punkte seiner Reihe."
      ] },
      flossen: { t: "Flossenschlag", goal: "Nach 4 Wochen mit Fischen, Eiern, Jungfischen, Schwärmen und Erfolgen die meisten Punkte haben.", items: [
        "Start: 2 Startfische und 3 Fischkarten, alle offen. Jeder hat 6 Taucher, also 6 Züge je Woche.",
        "Je Zug spielst du einen Fisch oder tauchst an einer der 3 Tauchstellen und nimmst die Boni der Zonen mit.",
        "3 Jungfische auf einem Feld werden sofort zu einem Schwarm. Auf jedem Feld darf nur ein Schwarm liegen.",
        "Wochenerfolge gibt es nach Woche 1 bis 3. Seite A: 1 Punkt je Ei oder Jungfisch, dann 2 je voller Reihe, dann 2 je Schwarm.",
        "Seite B: Es zählen die ausgelegten Erfolge. Wer die meisten Punkte holt, bekommt 3 dazu, bei Gleichstand alle Beteiligten.",
        "Am Ende: zuerst alle „Am Spielende“-Fähigkeiten ohne Punkte ausführen, dann werten.",
        "Punkte: gelbe „Am Spielende“-Fähigkeiten und aufgedruckte Zahlen der sichtbaren Fische. Dazu 1 je Ei, Jungfisch und gefressenem Fisch, 6 je Schwarm.",
        "Gefressene Fische zählen immer nur 1 Punkt, ihre Zahl und Fähigkeit nicht mehr.",
        "Gleichstand: Mehr verfügbare Fischkarten gewinnen, sonst teilt ihr euch den Sieg.",
        "Haie & Riffe: 1 Punkt je Koralle. Ein volles Riff mit 6 Korallen bringt extra: blau 6, violett 8, grün 5."
      ] }
    },
    skyjo: { goal: "Möglichst wenig Punkte sammeln.", items: [
      "Jeder hat 12 verdeckte Karten (3 × 4) und deckt zu Beginn 2 davon auf.",
      "Im Zug: eine Karte vom Stapel oder der Ablage nehmen und gegen eine eigene tauschen. Oder die gezogene Karte abwerfen und dafür eine eigene aufdecken.",
      "Drei gleiche Zahlen in einer Spalte kommen sofort weg.",
      "Wer als Erster alle Karten aufgedeckt hat, beendet die Runde. Alle anderen haben noch einen Zug.",
      "Hat der Beender nicht die wenigsten Punkte, zählen seine Punkte doppelt (nur wenn sie positiv sind).",
      "Laut Regel endet das Spiel, sobald jemand 100 Punkte hat. Wenigste Punkte gewinnen."
    ] },
    flip7: { goal: "Als Erster 200 Punkte erreichen.", items: [
      "Reihum: noch eine Karte ziehen oder stehen bleiben und die Punkte der Runde sichern.",
      "Ziehst du eine Zahl, die du schon hast, bist du raus und bekommst 0 Punkte.",
      "7 verschiedene Zahlen = Flip 7: 15 Bonuspunkte, und die Runde endet sofort.",
      "Bonuskarten: +2 bis +10 dazu, ×2 verdoppelt die Zahlenkarten.",
      "Aktionen: Freeze (jemand muss stehen bleiben), Flip Three (3 Karten ziehen), Second Chance (eine doppelte Zahl abwehren).",
      "Wer nach einer Runde 200 oder mehr hat, beendet das Spiel. Höchste Punktzahl gewinnt."
    ] },
    feuilles: { goal: "Als Erster alle Karten loswerden.", items: [
      "3 bis 6 Spieler. Auf dem Tisch entsteht eine Zahlenreihe.",
      "Im Zug legst du eine oder mehrere gleiche Zahlen an: unten links (niedriger) oder oben rechts (höher).",
      "Legst du mehrere gleiche Karten, müssen die nächsten mindestens genauso viele legen.",
      "Wer nicht kann oder will, passt, nimmt eine offene Karte vom Tisch und ist für diese Runde raus.",
      "Wertung in KahloGames: Der Rundensieger bekommt 0 Punkte, alle anderen zählen die Zahlen ihrer Restkarten.",
      "Am Ende gewinnt die niedrigste Summe."
    ] },
    virus: { goal: "Als Erster 4 gesunde Organe in verschiedenen Farben vor sich haben.", items: [
      "Jeder hat immer 3 Handkarten. Im Zug spielst du 1 Karte oder wirfst beliebig viele ab und ziehst auf 3 nach.",
      "Virus auf ein fremdes Organ: Es ist infiziert. Ein zweites Virus zerstört es.",
      "Medizin auf ein infiziertes Organ heilt es. Zwei Medizinen machen es für immer immun.",
      "Farben müssen passen. Bunte Karten (Joker) passen überall.",
      "Behandlungen: Transplantation, Organdieb, Ansteckung, Latexhandschuh, Kunstfehler.",
      "Ein immunes Organ zählt als gesund und kann nicht mehr angegriffen werden."
    ] },
    dog: {
      royal: { t: "Dog Royal", goal: "Alle Figuren ins Ziel bringen (im Team alle 8).", items: [
        "2 bis 6 Spieler. Bei 4 und 6 spielen die Gegenübersitzenden als Team, sonst jeder für sich.",
        "Jede Runde gibt es 5 Karten. Partner tauschen 1 Karte verdeckt. Ohne Team gibt jeder 1 Karte nach links.",
        "Jeder hat König, Ritter, Bürger und Narr. Überholen darf man nur gleich- oder rangniedrigere Figuren. Grüne Karten heben das auf.",
        "Den König kann nur ein anderer König schlagen. Sonst schlägt jede Figur jede.",
        "Eine Figur auf dem eigenen Startfeld blockiert und ist geschützt. Der Ritter darf blockierte Startfelder überspringen.",
        "Sieg: Das Team mit allen 8 Figuren im Ziel. Ohne Team gewinnt, wer zuerst 4 im Ziel hat."
      ] },
      backdog: { t: "Backdog", goal: "Alle Figuren ins Ziel bringen.", items: [
        "Grundregeln wie bei DOG: Karte spielen, Figur bewegen, Karte muss ganz ausgeführt werden.",
        "Wer keine Karte ausführen kann, scheidet für die Runde aus.",
        "Startfeld: Eine eigene Figur dort ist geschützt und blockiert.",
        "Wer auf einer Figur landet, schlägt sie zurück in den Start.",
        "Backdog-Sonderregeln: hier noch nicht eingetragen."
      ] },
      agent: { t: "Agent Dog", goal: "Alle Figuren ins Ziel bringen (im Team alle 8).", items: [
        "2 bis 4 Spieler. Zu viert spielen Rot/Grün gegen Blau/Gelb, sonst jeder für sich.",
        "Jede Runde gibt es 5 Karten. Im Team tauscht ihr zu Beginn je 1 Karte. Über Karten wird nicht geredet.",
        "Endet eine Figur auf einem Loch, taucht sie unter: Ihre Farbe ist verdeckt und jeder darf sie bewegen.",
        "Agententreffpunkt: Wer dort endet, zieht die nächste Figur dahinter vor, und sie taucht sofort unter.",
        "Neue Karten: Tauschkarte (zwei untergetauchte Figuren tauschen) und Partnerkarte (4 Punkte frei verteilen).",
        "Wer eine eigene oder eine Teamfigur schlägt, scheidet aus der Runde aus."
      ] }
    },
    wizard: { goal: "Genau so viele Stiche machen, wie man angesagt hat.", items: [
      "60 Karten: 4 Farben von 1 bis 13 plus 4 Zauberer und 4 Narren.",
      "Runde 1 bekommt jeder 1 Karte, Runde 2 zwei usw. Die nächste Karte vom Stapel bestimmt Trumpf.",
      "Vor jeder Runde sagt jeder an, wie viele Stiche er macht.",
      "Farbe bedienen ist Pflicht. Zauberer und Narren darf man immer spielen.",
      "Der erste Zauberer gewinnt den Stich. Narren verlieren immer.",
      "Ansage getroffen: 20 + 10 je Stich. Daneben: −10 je Stich Abweichung."
    ] },
    dominion: { goal: "Am Ende die meisten Siegpunkte im Deck haben.", items: [
      "Start: 7 Kupfer und 3 Anwesen. 5 Karten auf die Hand.",
      "Zug in drei Phasen: 1 Aktion ausspielen, 1 Karte kaufen, dann aufräumen und 5 neue Karten ziehen.",
      "Karten wie +1 Aktion oder +1 Kauf erlauben mehr.",
      "Siegpunkte: Anwesen 1, Herzogtum 3, Provinz 6. Flüche zählen −1.",
      "Ende: Die Provinzen sind leer oder 3 beliebige Stapel sind leer.",
      "Gleichstand: Wer weniger Züge hatte, gewinnt. Sonst wird der Sieg geteilt."
    ] },
    catan: {
      normal: { t: "Catan", goal: "Als Erster 10 Siegpunkte im eigenen Zug.", items: [
        "Würfeln: Felder mit der Zahl geben allen angrenzenden Siedlungen 1 Rohstoff, Städten 2.",
        "Eine 7: Wer mehr als 7 Karten hat, gibt die Hälfte ab. Der Räuber zieht um und klaut 1 Karte.",
        "Bauen: Straße (Holz, Lehm), Siedlung (Holz, Lehm, Getreide, Wolle), Stadt (2 Getreide, 3 Erz), Entwicklungskarte (Erz, Getreide, Wolle).",
        "Handeln mit Mitspielern oder 4:1 mit der Bank, an Häfen 3:1 oder 2:1.",
        "Siedlung 1 Punkt, Stadt 2 Punkte, Siegpunktkarte 1 Punkt.",
        "Längste Handelsstraße (ab 5) und Größte Rittermacht (ab 3 Rittern) zählen je 2 Punkte."
      ] },
      energie: { t: "Catan Energie", goal: "10 Siegpunkte, wenn der Beutel nicht vorher leer ist.", items: [
        "Grundregeln wie Catan, für 3 bis 4 Spieler.",
        "Kraftwerke: braune (fossil) verschmutzen, grüne sind nachhaltig. Sie liefern Energie, die wie ein Joker wirkt.",
        "Zu Zugbeginn zieht man Chips aus dem Beutel. Volle Leisten lösen Ereignisse aus: grau trifft Verschmutzer, grün belohnt Nachhaltige.",
        "Umweltschäden blockieren Erträge, bis man Energie abgibt.",
        "Der Umweltinspektor ersetzt den Räuber.",
        "Ist der Beutel leer, gewinnt, wer netto die meisten grünen Kraftwerke hat, egal wie viele Siegpunkte."
      ] },
      raumfahrer: { t: "Raumfahrer (Sternenfahrer)", goal: "Als Erster 15 Siegpunkte im eigenen Zug.", items: [
        "Start mit 2 Kolonien und 1 Raumhafen, also 4 Punkte.",
        "Zug: würfeln und Erträge, handeln und bauen, dann mit dem Mutterschiff fliegen.",
        "Mutterschiff schütteln: Bunte Kugeln ergeben die Geschwindigkeit. Die schwarze Kugel bringt eine Begegnung.",
        "Kolonie 1 Punkt, Raumhafen 2 Punkte. Handelsstationen bringen Freundschaftskarten.",
        "Piraten besiegen und Eisplaneten terraformen bringt Medaillen (1 Punkt).",
        "Ausbauten am Mutterschiff: Kanonen, Frachtmodule, Antriebe."
      ] },
      mensch: { t: "Aufbruch der Menschheit", goal: "Als Erster 10 Siegpunkte im eigenen Zug.", items: [
        "Für 3 bis 4 Spieler. Start in Afrika mit 3 Lagern und 1 Entdecker, dazu 1 Fell und 1 Knochen.",
        "Würfeln: Jedes Lager an einem Feld mit der Zahl bringt 1 Rohstoff. Entdecker bringen nichts.",
        "Eine 7: Wer mehr als 7 Karten hat, gibt die Hälfte ab. Neandertaler oder Säbelzahntiger zieht um, blockiert das Feld und man klaut 1 Karte.",
        "Bauen: Entdecker (Fell, Fleisch), Entdecker bewegen (Fell oder Fleisch, 1 bis 3 Schritte), Lager (Fell, Knochen, Feuerstein). Tauschen mit dem Vorrat 3:1.",
        "Fortschritt: 1. Stufe Feuerstein, 2. Knochen, 3. Knochen und Feuerstein, 4. Fleisch, Knochen und Feuerstein.",
        "Je 1 Punkt: Lagerplatz-Plättchen, Jagd-Marker, Fortschritts-Marker (als Erster auf Stufe 4). Lager auf dem Plan zählen nicht.",
        "Alle vier Lagerplatz-Farben: Der Erste bekommt 2 Punkte (Schnellster Sammler), jeder weitere 1 Punkt (Sammler).",
        "Erfolgreichster Jäger (1 Punkt): ab 2 Entdeckungs-Plättchen. Er wechselt, sobald ein anderer mehr hat."
      ] }
    },
    schiffe: { goal: "Als Erster die ganze gegnerische Flotte versenken.", items: [
      "Jeder versteckt seine Flotte auf dem eigenen Feld. Die Schiffe stehen gerade und berühren sich nicht.",
      "Abwechselnd ein Feld ansagen, z. B. „B7“. Der andere antwortet „Wasser“, „Treffer“ oder „Versenkt“.",
      "Nach einem Treffer darf man je nach Hausregel nochmal schießen.",
      "Ein Schiff ist versenkt, wenn alle seine Felder getroffen sind.",
      "Wer alle Schiffe des Gegners versenkt, gewinnt."
    ] },
    karten: {
      maumau: { t: "Mau Mau", goal: "Als Erster alle Karten loswerden.", items: [
        "Jeder bekommt 5 bis 7 Karten. Eine Karte liegt offen in der Mitte.",
        "Man legt eine Karte gleicher Farbe oder gleichen Werts. Wer nicht kann, zieht eine Karte.",
        "7: Der Nächste zieht 2. Mit einer weiteren 7 gibt man weiter (+2).",
        "8: Der Nächste setzt aus.",
        "Bube: Darf auf alles und man wünscht sich eine Farbe. Bube auf Bube gilt nicht.",
        "Bei der vorletzten Karte „Mau“ sagen, beim Ablegen der letzten „Mau Mau“. Vergessen heißt 1 Strafkarte."
      ] },
      bluff: { t: "Bluff", goal: "Als Erster alle Karten loswerden.", items: [
        "Alle Karten werden verteilt.",
        "Reihum legt man 1 bis 4 Karten verdeckt ab und sagt an, was es ist, z. B. „zwei Könige“.",
        "Man darf lügen. Welche Werte erlaubt sind, regelt eure Hausregel (gleicher Wert oder aufsteigend).",
        "Jeder darf „Bluff!“ rufen. Die zuletzt gelegten Karten werden aufgedeckt.",
        "War gelogen, nimmt der Lügner den ganzen Stapel. War es wahr, nimmt ihn der Rufer.",
        "Wer zuerst keine Karten mehr hat, gewinnt."
      ] },
      shithead: { t: "Shit Head", goal: "Nicht als Letzter Karten haben, denn der ist der Shit Head.", items: [
        "Jeder bekommt 3 verdeckte Karten, darauf 3 offene, dazu 3 Handkarten. Vor dem Start darf man Hand und offene Karten tauschen.",
        "Man legt gleich hoch oder höher, auch mehrere gleiche Karten auf einmal. Wer nicht kann, nimmt den Stapel.",
        "Solange der Stapel da ist, zieht man auf 3 Handkarten nach.",
        "Sonderkarten (Hausregeln variieren): 2 = Neustart, 10 = Stapel verbrennen, vier Gleiche verbrennen ebenfalls.",
        "Ist die Hand leer, spielt man die offenen Karten, danach blind die verdeckten.",
        "Wer zuletzt noch Karten hat, ist der Shit Head und gibt die nächste Runde."
      ] },
      arschloch: { t: "Arschloch", goal: "Als Erster raus und Präsident werden.", items: [
        "Alle Karten werden verteilt. Der Ausspieler legt eine, zwei, drei oder vier gleiche Karten.",
        "Die Nächsten müssen gleich viele, aber höhere Karten legen oder passen.",
        "Passen alle, räumt der Letzte ab und spielt neu aus.",
        "Wer zuerst raus ist, wird Präsident. Danach folgen Vize-Präsident und Volk. Der Vorletzte wird Vize-Arschloch, der Letzte Arschloch.",
        "Nächste Runde: Das Arschloch gibt seine 2 besten Karten an den Präsidenten und bekommt 2 beliebige zurück. Die Vizes tauschen je 1 Karte.",
        "KahloGames-Wertung: pro Runde Rangpunkte (Präsident = Spielerzahl − 1, Arschloch = 0)."
      ] },
      elfer: { t: "11er raus", goal: "Als Erster alle Karten ablegen.", items: [
        "Gespielt wird mit Zahlen 1 bis 20 in vier Farben.",
        "Wer eine 11 hat, legt sie aus. Jede Farbe beginnt mit ihrer 11.",
        "An die 11 legt man nach oben (12, 13 …) und nach unten (10, 9 …) in derselben Farbe an.",
        "Wer nicht anlegen kann, zieht bis zu 3 Karten, bis eine passt.",
        "Wer zuerst keine Karten mehr hat, gewinnt."
      ] },
      canasta: { t: "Canasta", goal: "Als Erste Seite 5000 Punkte erreichen.", items: [
        "Zu viert im Team (gegenüber), zu zweit oder zu dritt jeder für sich. 2 Pakete plus 4 Joker.",
        "Man meldet Sätze aus mindestens 3 gleichen Werten. Joker und Zweien sind wild, aber höchstens 3 in einem Satz.",
        "Erstmeldung braucht mindestens: unter 0 → 15, ab 0 → 50, ab 1500 → 90, ab 3000 → 120 Punkte.",
        "Canasta = 7 Karten: rein 500, gemischt 300. Ausmachen geht erst mit mindestens einem Canasta.",
        "Ausmachen +100, verdeckt ausmachen +200. Rote Dreien je 100, alle vier 800. Ohne eigene Meldung zählen sie minus.",
        "Kartenwerte: Joker 50, Ass und 2 je 20, K bis 8 je 10, 7 bis 4 und schwarze 3 je 5. Ausgelegte Karten zählen plus, Karten auf der Hand minus."
      ] },
      skat: { t: "Skat", goal: "Als Alleinspieler mindestens 61 Augen holen.", items: [
        "3 Spieler bekommen je 10 Karten, 2 liegen im Skat. Zu viert setzt der Geber aus.",
        "Reizen: 18, 20, 22, 23, 24, 27, 30 … Wer am höchsten reizt, ist Alleinspieler und darf den Skat aufnehmen. Ohne Skat ist es ein Handspiel.",
        "Spielwert = Grundwert × Stufen. Grundwert: Karo 9, Herz 10, Pik 11, Kreuz 12, Grand 24.",
        "Stufen: Spitzen (mit/ohne) + 1 für das Spiel, dazu je 1 für Hand, Schneider, Schneider angesagt, Schwarz, Schwarz angesagt, Ouvert.",
        "Null: 23, Null Hand 35, Null ouvert 46, Null ouvert Hand 59. Der Alleinspieler darf keinen Stich machen.",
        "Verloren zählt doppelt minus. Überreizt: Der nächsthöhere passende Wert zählt doppelt minus. Bei Seeger-Fabian zusätzlich ±50 und 40 (zu viert 30) für jeden Gegner."
      ] },
      schwimmen: { t: "Schwimmen", goal: "Als Letzter noch im Spiel sein.", items: [
        "Jeder hat 3 Karten, 3 liegen offen in der Mitte. Jeder hat 3 Leben.",
        "Im Zug: eine Karte tauschen, alle drei tauschen, schieben oder klopfen. Nach dem Klopfen hat jeder noch einen Zug.",
        "Gezählt wird eine Farbe: Ass 11, Bildkarten 10, sonst der Kartenwert. Drei gleiche Werte zählen 30,5.",
        "31 auf der Hand beendet die Runde sofort. Drei Asse sind Feuer: Alle anderen verlieren ein Leben.",
        "Wer die wenigsten Punkte hat, verliert ein Leben. Wer kein Leben mehr hat, schwimmt. Verliert er nochmal, ist er raus.",
        "Wer als Letzter übrig ist, gewinnt."
      ] }
    },
    carcassonne: { goal: "Nach dem letzten Pl\xE4ttchen und der Schlusswertung die meisten Punkte haben.", items: [
      "Zug: ein Pl\xE4ttchen ziehen und passend anlegen, Stra\xDFe an Stra\xDFe, Stadt an Stadt, Wiese an Wiese.",
      "Danach darf man einen eigenen Meeple auf das neue Pl\xE4ttchen setzen: als Wegelagerer, Ritter, M\xF6nch oder Bauer. Nur in ein Gebiet, in dem noch keiner steht.",
      "Fertige Stra\xDFe: 1 Punkt je Pl\xE4ttchen. Fertige Stadt: 2 Punkte je Pl\xE4ttchen und 2 je Wappen. Fertiges Kloster (ringsum 8 Pl\xE4ttchen): 9 Punkte. Danach kommen die Meeple zur\xFCck.",
      "Stehen mehrere Meeple in einem Gebiet, punktet, wer dort die meisten hat. Bei Gleichstand bekommen alle Beteiligten die vollen Punkte.",
      "Ist das letzte Pl\xE4ttchen gelegt, folgt die Schlusswertung: unfertige Stra\xDFen, St\xE4dte und Kl\xF6ster bringen 1 Punkt je Pl\xE4ttchen (und je Wappen), Bauern 3 Punkte je fertiger Stadt an ihrer Wiese.",
      "Die Wertungstafel geht bis 49. Wer dar\xFCber hinaus zieht, nimmt ein 50/100-Pl\xE4ttchen. Hier dr\xFCckt ihr daf\xFCr +50."
    ] },
    ligretto: { goal: "Nach den vereinbarten Runden die meisten Punkte haben.", items: [
      "Jeder hat ein eigenes Kartenspiel (4 Farben, 1 bis 10). Vor sich: der Ligretto-Stapel mit 10 Karten und eine Reihe offener Karten. Der Rest ist auf der Hand.",
      "Alle spielen gleichzeitig, ohne Reihenfolge!",
      "Jede 1 eröffnet einen Stapel in der Mitte. Darauf kommt die 2 derselben Farbe, dann die 3 usw. bis 10.",
      "Aus der Hand werden immer 3 Karten umgedreht, aber nur die oberste darf gespielt werden. Lücken in der Reihe füllt man aus dem Ligretto-Stapel.",
      "Wer seinen Ligretto-Stapel leer hat, ruft „Ligretto Stop!“, und die Runde endet sofort.",
      "Wertung: +1 für jede eigene Karte in der Mitte, −2 für jede Karte, die noch im Ligretto-Stapel liegt."
    ] }
  };
  var rulesOpen = {};
  if (typeof document !== "undefined") document.addEventListener("toggle", (e) => {
    const d = e.target;
    if (d?.matches?.("details.rules")) rulesOpen[d.dataset.rules] = d.open;
  }, true);
  var bookIcon = '<svg class="rules-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/><path d="M9 8h7M9 11.5h5"/></svg>';
  var rulesList = (r) => `${r.goal ? `<p class="rules-goal"><b>Ziel:</b> ${esc(r.goal)}</p>` : ""}<ul class="rules-list">${r.items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`;
  function rulesHTML(game, variant) {
    const R = RULES[game.id];
    if (!R) return "";
    let title = "Regeln", body;
    if (R.items) body = rulesList(R);
    else if (variant && variant !== "all" && R[variant]) {
      title = `Regeln \xB7 ${R[variant].t}`;
      body = rulesList(R[variant]);
    } else body = Object.values(R).map((r) => `<details class="rules-sub"><summary>${esc(r.t)}</summary>${rulesList(r)}</details>`).join("");
    return `<section class="panel rules-panel"><details class="more rules" data-rules="${game.id}" ${rulesOpen[game.id] ? "open" : ""}><summary><span>${bookIcon}${esc(title)}</span><i aria-hidden="true"></i></summary><div class="more-body">${body}</div></details></section>`;
  }
  var rulesPanel = (game, variant) => `<div class="rules-slot">${rulesHTML(game, variant)}</div>`;
  function updateRules(el, game, variant) {
    const s = el.querySelector(".rules-slot");
    if (s) s.innerHTML = rulesHTML(game, variant);
  }

  // js/games/floriferous.js
  var BASE = typeof window !== "undefined" && window.KG_ASSETS != null ? window.KG_ASSETS : "assets/flori/";
  var A = (n) => `${BASE}${n}.webp`;
  if (typeof document !== "undefined") {
    const r = document.documentElement.style;
    const abs = (f) => `url("${new URL(BASE + f, document.baseURI).href}")`;
    r.setProperty("--fl-paper", abs("paper.jpg"));
    r.setProperty("--fl-washes", abs("washes.webp"));
    r.setProperty("--fl-tile", abs("bg_pink.webp"));
  }
  var img = (n, cls = "", alt = "") => `<img class="${cls}" src="${A(n)}" alt="${esc(alt)}" loading="lazy" decoding="async">`;
  var CATS = [
    { key: "missionen", name: "Missionen", icon: "cat_mission" },
    { key: "steine", name: "Steine", icon: "cat_stone" },
    { key: "desires", name: "Desires", icon: "cat_desire" },
    { key: "kitsch", name: "Kitsch", icon: "cat_kitsch" },
    { key: "gesteck", name: "Blumengesteck", icon: "cat_bouquet" }
  ];
  var MOODS = ["Anxious", "Chill", "Cool as a Cucumber", "Really Relaxed", "Utter Zen", "Nirvana"];
  var MOOD_COL = ["#F3D3E0", "#EAB0C8", "#DE88AE", "#CC5F95", "#B03E7C", "#84205C"];
  var LIMITS = { standard: [21, 27, 33, 39, 45], extended: [49, 53, 57, 61, 65] };
  var moodOf = (pts, size) => {
    const l = LIMITS[size] || LIMITS.standard;
    let i = 0;
    while (i < l.length && pts >= l[i]) i++;
    return i;
  };
  var moodRange = (i, size) => {
    const l = LIMITS[size];
    return i === 0 ? `unter ${l[0]}` : i === 5 ? `ab ${l[4]}` : `${l[i - 1]}\u2013${l[i] - 1}`;
  };
  var FLOWERS = [["mum", "Chrysantheme"], ["daisy", "Margerite"], ["poppy", "Mohn"], ["tulip", "Tulpe"], ["lily", "Lilie"]];
  var COLORS = [["pink", "Pink", "#D2408A"], ["yellow", "Gelb", "#E3AC1E"], ["white", "Wei\xDF", "#8F889C"], ["purple", "Lila", "#6A51A5"], ["orange", "Orange", "#E4562C"]];
  var INSECTS = [["butterfly", "Schmetterling"], ["moth", "Falter"], ["bee", "Biene"], ["ladybug", "Marienk\xE4fer"], ["beetle", "K\xE4fer"]];
  function assignLooks() {
    const used = /* @__PURE__ */ new Set(), out = /* @__PURE__ */ new Map();
    const ps = playersByCreated();
    ps.forEach((p) => {
      const l = p.looks?.floriferous;
      if (l) {
        out.set(p.id, l);
        used.add(l.flower + l.color);
      }
    });
    let k = 0;
    ps.forEach((p, i) => {
      if (out.has(p.id)) return;
      let f, c, guard = 0;
      do {
        f = k % 5;
        c = (k + Math.floor(k / 5)) % 5;
        k++;
      } while (used.has(FLOWERS[f][0] + COLORS[c][0]) && guard++ < 30);
      used.add(FLOWERS[f][0] + COLORS[c][0]);
      out.set(p.id, { flower: FLOWERS[f][0], color: COLORS[c][0], insect: INSECTS[(i * 2 + Math.floor(i / 5)) % 5][0] });
    });
    return out;
  }
  var lookCache = { key: "", map: /* @__PURE__ */ new Map() };
  function lookOf(p) {
    const key = store.players.map((x) => x.id + JSON.stringify(x.looks?.floriferous || "")).join("|");
    if (key !== lookCache.key) lookCache = { key, map: assignLooks() };
    return lookCache.map.get(p.id) || { flower: "poppy", color: "white", insect: "ladybug" };
  }
  var colorHex = (c) => (COLORS.find((x) => x[0] === c) || COLORS[2])[2];
  function avatar(p, size = "dot") {
    const l = lookOf(p);
    return `<span class="av av-${size} fl-av" aria-hidden="true">${img(`head_${l.flower}_${l.color}`)}</span>`;
  }
  function lookEditor(el, p, looks, set) {
    let l = { ...looks.floriferous || lookOf(p) };
    const draw = () => {
      el.innerHTML = `<div class="look-prev">${cardArt(l)}</div>
      <span class="field-label">Blume</span><div class="look-opts">${FLOWERS.map(([k, n]) => `<button type="button" class="look-opt ${l.flower === k ? "on" : ""}" data-f="${k}" aria-label="${n}" title="${n}">${img(`head_${k}_${l.color}`)}</button>`).join("")}</div>
      <span class="field-label">Farbe</span><div class="look-opts">${COLORS.map(([k, n, hex2]) => `<button type="button" class="look-opt sw ${l.color === k ? "on" : ""}" data-c="${k}" aria-label="${n}" title="${n}"><i style="background:${hex2}"></i></button>`).join("")}</div>
      <span class="field-label">Insekt</span><div class="look-opts">${INSECTS.map(([k, n]) => `<button type="button" class="look-opt ${l.insect === k ? "on" : ""}" data-ins="${k}" aria-label="${n}" title="${n}">${img(`ins_${k}`)}</button>`).join("")}</div>`;
    };
    draw();
    el.addEventListener("click", (e) => {
      const b = e.target.closest(".look-opt");
      if (!b) return;
      if (b.dataset.f) l.flower = b.dataset.f;
      if (b.dataset.c) l.color = b.dataset.c;
      if (b.dataset.ins) l.insect = b.dataset.ins;
      set({ ...looks, floriferous: { ...l } });
      draw();
    });
  }
  function cardArt(l) {
    return `<div class="card-art">${img(`bg_${l.color}`, "ca-bg")}${img(`fl_${l.flower}_${l.color}`, "ca-fl")}${img(`ins_${l.insect}`, `ca-ins ins-${l.insect}`)}</div>`;
  }
  var filt = (mode, size) => (m) => (m.mode || "multi") === mode && (size === "all" || (m.variant || "standard") === size);
  function floriStats(matches) {
    const st = perPlayer(matches);
    for (const s of st) {
      s.cat = {};
      s.catBest = {};
      for (const c of CATS) {
        const v = s.results.map((r) => +(r.m.scores?.[s.id]?.[c.key] ?? 0));
        s.cat[c.key] = v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
        s.catBest[c.key] = v.length ? Math.max(...v) : 0;
      }
      s.moods = [0, 0, 0, 0, 0, 0];
      s.results.forEach((r) => {
        if (r.total != null) s.moods[moodOf(r.total, r.m.variant || "standard")]++;
      });
      s.nirvana = s.moods[5];
      s.moodAvg = s.games ? s.moods.reduce((a, n, i) => a + n * i, 0) / s.games : null;
      s.strong = CATS.reduce((a, c) => s.cat[c.key] > s.cat[a.key] ? c : a, CATS[0]);
      const last5 = s.totals.slice(-5);
      s.form = last5.length ? last5.reduce((a, b) => a + b, 0) / last5.length : null;
      s.player = { id: s.id, name: s.name };
    }
    return st;
  }
  var moodLabel = (i) => `<span class="mood-chip m${i}">${MOODS[i]}</span>`;
  var view = { mode: "multi", size: "standard" };
  function filterBar() {
    return `<div class="filters">${seg("mode", [["multi", "Multiplayer"], ["solo", "Solo"]], view.mode, "seg-big")}${seg("size", [["standard", "Standard"], ["extended", "Extended"]], view.size)}</div>`;
  }
  function bindFilters(el, redraw) {
    $$("[data-seg]", el).forEach((s) => s.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      view[s.dataset.seg] = b.dataset.v;
      redraw();
    }));
  }
  function dashboard(el, ctx) {
    const g2 = ctx.game;
    const all2 = matchesOf("floriferous");
    const ms = all2.filter(filt(view.mode, view.size));
    const st = floriStats(ms);
    const solo = view.mode === "solo";
    const tiles = [];
    const t = (title, key, fmt, opts) => {
      const r = top(st, key, opts);
      tiles.push(statTile(title, r ? fmt(r.value) : "\u2013", r ? whoList(g2, r.who) : '<span class="muted">noch niemand</span>', tileNote(st, key, opts?.note)));
    };
    t(solo ? "Meiste Solo-Partien" : "Meiste Partien", "games", (v) => v);
    if (!solo) {
      t("Meiste Siege", "wins", (v) => v);
      t("Beste Siegquote", "rate", fmtPct, { min: 3, note: "ab 3 Partien" });
    }
    t("Bester Schnitt", "avg", (v) => fmtNum(v), { min: 1 });
    t("Rekord", "best", (v) => fmtNum(v, 0));
    t("Nirvana erreicht", "nirvana", (v) => `${v}\xD7`, { filter: (s) => s.nirvana > 0 });
    if (!solo) t("L\xE4ngste Siegesserie", "streak", (v) => plural(v, "Sieg", "Siege"), { filter: (s) => s.streak > 0 });
    const kings = CATS.map((c) => {
      const l = qual(st);
      if (!l.length) return "";
      const best = l.reduce((a, b) => b.cat[c.key] > a.cat[c.key] ? b : a);
      return `<li>${img(c.icon, "ci")}<span class="k-cat">${c.name}</span><span class="who">${avatar(best.player, "mini")}${esc(best.name)}</span><b>\xD8 ${fmtNum(best.cat[c.key])}</b></li>`;
    }).join("");
    const recent = [...ms].reverse().slice(0, 3);
    el.innerHTML = `${filterBar()}${rulesPanel(g2)}
    ${ms.length ? `
    <div class="stats-grid">${tiles.join("")}</div>
    <section class="panel"><h2 class="ribbon">Kategorie-K\xF6nige</h2>${qualOnly(st, `<ul class="kings">${kings}</ul>`)}</section>
    <section class="panel"><h2 class="ribbon">Zuletzt gespielt</h2>${recent.map((m) => histLine(g2, m, true)).join("")}
      <button class="btn btn-ghost wide" type="button" data-all>Alle Partien</button></section>` : `<div class="empty-state panel"><p>Noch keine ${solo ? "Solo-" : ""}Partie im ${view.size === "extended" ? "Extended" : "Standard"}-Spiel.</p><button class="btn btn-primary" type="button" data-new>Partie eintragen</button></div>`}`;
    bindFilters(el, () => dashboard(el, ctx));
    $("[data-new]", el)?.addEventListener("click", () => ctx.go("neu"));
    $("[data-all]", el)?.addEventListener("click", () => ctx.go("verlauf"));
  }
  var editing = null;
  function newGame(el, ctx) {
    const g2 = ctx.game;
    const e = editing;
    editing = null;
    const S = {
      id: e?.id,
      created: e?.created,
      date: e?.date || today(),
      mode: e?.mode || view.mode || "multi",
      size: e?.variant || view.size || "standard",
      selected: new Set(e?.players || []),
      scores: JSON.parse(JSON.stringify(e?.scores || {}))
    };
    const sc = (id) => {
      var _a;
      return (_a = S.scores)[id] || (_a[id] = Object.fromEntries(CATS.map((c) => [c.key, 0])));
    };
    const total = (id) => CATS.reduce((a, c) => a + (+sc(id)[c.key] || 0), 0);
    el.innerHTML = `${rulesPanel(g2)}
    <section class="panel" aria-label="Spiel einrichten">
      ${img("splash_orange", "deco", "")}
      <div class="setup-grid">
        <label class="field"><span>Gespielt am</span><input type="date" id="fDate" value="${S.date}"></label>
        <div><span class="field-label">Spielart</span>
          <div class="modes">
            <button class="mode" type="button" data-mode="solo" aria-pressed="${S.mode === "solo"}">${img("mode_solo", "ico")}<span>Solo<small>allein gespielt</small></span></button>
            <button class="mode" type="button" data-mode="multi" aria-pressed="${S.mode === "multi"}">${img("mode_multi", "ico")}<span>Multiplayer<small>2\u20134 Spieler</small></span></button>
          </div></div>
        <div><span class="field-label">Umfang</span>${seg("size", [["standard", "Standard"], ["extended", "Extended"]], S.size)}</div>
      </div>
    </section>
    <section class="panel" id="fPick">${img("splash_green", "deco deco-bl", "")}<div></div></section>
    <div class="cards" id="fCards"></div>
    <div class="save-wrap">${img("splash_blue", "deco deco-save", "")}<button class="save" type="button" id="fSave">${img("bee")}${S.id ? "\xC4nderungen speichern" : "Spiel speichern"}</button></div>`;
    const picker = playerPicker($("#fPick > div", el), { game: g2, selected: S.selected, min: S.mode === "solo" ? 1 : 2, max: S.mode === "solo" ? 1 : 4, single: S.mode === "solo", label: S.mode === "solo" ? "Wer hat gespielt?" : "Wer hat mitgespielt?", onChange: () => cards() });
    function cards() {
      const list2 = playersByCreated().filter((p) => S.selected.has(p.id));
      [...S.selected].filter((id) => !list2.some((p) => p.id === id)).forEach((id) => list2.push({ id, name: playerName(id, e) }));
      $("#fCards", el).innerHTML = list2.map((p) => {
        const l = lookOf(p), s = sc(p.id);
        return `<article class="pcard" data-id="${p.id}">
        <div class="pcard-art">${cardArt(l)}
          <div class="crown">${img("butterfly")}</div>
          <div class="pcard-label ribbon">${img(`pb_${l.flower}_${l.color}`, "badge")}${esc(p.name)}</div>
          <div class="total" aria-label="Summe">${img("total")}<span>0</span></div>
        </div>
        <ul class="cats">${CATS.map((c) => `<li class="cat">${img(c.icon, "ci")}<span class="cat-name" id="${p.id}-${c.key}">${c.name}</span>
          <span class="step"><button type="button" data-d="-1" data-k="${c.key}" aria-label="${c.name} minus 1">\u2212</button>
          <input type="number" inputmode="numeric" min="0" max="99" value="${s[c.key] || ""}" placeholder="0" data-k="${c.key}" aria-labelledby="${p.id}-${c.key}">
          <button type="button" data-d="1" data-k="${c.key}" aria-label="${c.name} plus 1">+</button></span></li>`).join("")}</ul>
        <div class="mood"><div class="mood-txt"><small>Stimmung</small><span class="mt">\u2013</span></div><div class="mood-scale">${MOODS.map(() => "<i></i>").join("")}</div></div>
      </article>`;
      }).join("") || '<p class="empty">W\xE4hle oben, wer gespielt hat.</p>';
      list2.forEach((p) => update(p.id, false));
      leader();
    }
    function update(id, bump = true) {
      const card3 = $(`.pcard[data-id="${id}"]`, el);
      if (!card3) return;
      const t = total(id), m = moodOf(t, S.size), span = $(".total span", card3);
      if (span.textContent != t) {
        span.textContent = t;
        if (bump) {
          const tt = $(".total", card3);
          tt.classList.remove("bump");
          void tt.offsetWidth;
          tt.classList.add("bump");
        }
      }
      $(".mt", card3).textContent = MOODS[m];
      $$(".mood-scale i", card3).forEach((x, i) => {
        x.classList.toggle("on", i <= m);
        x.style.background = i <= m ? MOOD_COL[m] : "";
      });
    }
    function leader() {
      const cs = $$(".pcard", el);
      let best = -1, who2 = [];
      cs.forEach((c) => {
        const t = total(c.dataset.id);
        if (t > best) {
          best = t;
          who2 = [c];
        } else if (t === best) who2.push(c);
      });
      cs.forEach((c) => c.classList.toggle("leader", S.mode === "multi" && best > 0 && who2.includes(c)));
    }
    el.addEventListener("click", (ev) => {
      const mode = ev.target.closest("[data-mode]");
      if (mode) {
        S.mode = mode.dataset.mode;
        $$("[data-mode]", el).forEach((b) => b.setAttribute("aria-pressed", b === mode));
        if (S.mode === "solo" && S.selected.size > 1) {
          const first = [...S.selected][0];
          S.selected.clear();
          S.selected.add(first);
        }
        const holder = $("#fPick > div", el);
        const fresh = holder.cloneNode(false);
        holder.replaceWith(fresh);
        playerPicker(fresh, { game: g2, selected: S.selected, min: S.mode === "solo" ? 1 : 2, max: S.mode === "solo" ? 1 : 4, single: S.mode === "solo", label: S.mode === "solo" ? "Wer hat gespielt?" : "Wer hat mitgespielt?", onChange: () => cards() });
        cards();
        return;
      }
      const sz = ev.target.closest('[data-seg="size"] button');
      if (sz) {
        S.size = sz.dataset.v;
        $$('[data-seg="size"] button', el).forEach((b) => b.setAttribute("aria-pressed", b === sz));
        $$(".pcard", el).forEach((c) => update(c.dataset.id, false));
        return;
      }
      const st = ev.target.closest(".step button");
      if (st) {
        const id = st.closest(".pcard").dataset.id, k = st.dataset.k, s = sc(id);
        s[k] = Math.max(0, Math.min(99, (+s[k] || 0) + +st.dataset.d));
        st.parentElement.querySelector("input").value = s[k] || "";
        update(id);
        leader();
        return;
      }
      if (ev.target.closest("#fSave")) save();
    });
    el.addEventListener("input", (ev) => {
      const inp = ev.target.closest(".step input");
      if (!inp) return;
      const id = inp.closest(".pcard").dataset.id;
      sc(id)[inp.dataset.k] = Math.max(0, Math.min(99, parseInt(inp.value, 10) || 0));
      update(id);
      leader();
    });
    async function save() {
      const ids = [...S.selected];
      if (S.mode === "multi" && ids.length < 2) return toast("W\xE4hle mindestens zwei Spieler.", { icon: img("ladybug") });
      if (!ids.length) return toast("W\xE4hle einen Spieler.", { icon: img("ladybug") });
      const totals = Object.fromEntries(ids.map((id) => [id, total(id)]));
      if (Object.values(totals).every((v) => v === 0)) return toast("Es sind noch keine Punkte eingetragen.", { icon: img("ladybug") });
      const pl = places(totals);
      const winners = S.mode === "multi" ? ids.filter((id) => pl[id] === 1) : [];
      const scores = Object.fromEntries(ids.map((id) => [id, sc(id)]));
      const m = {
        id: S.id,
        created: S.created,
        game: "floriferous",
        date: $("#fDate", el).value || today(),
        mode: S.mode,
        variant: S.size,
        players: ids,
        scores,
        totals,
        places: pl,
        winners,
        tags: [S.mode === "solo" ? "Solo" : "Multiplayer", S.size === "extended" ? "Extended" : "Standard"]
      };
      const btn = $("#fSave", el);
      btn.disabled = true;
      try {
        await saveMatch(m);
        fly();
        const lead = ids.filter((id) => pl[id] === 1);
        const best = totals[lead[0]];
        toast(`<b>Spiel gespeichert</b>${S.mode === "solo" ? `${esc(playerName(lead[0]))}: ${best} Punkte \u2013 ${MOODS[moodOf(best, S.size)]}` : `${esc(lead.map((id) => playerName(id)).join(" & "))} ${lead.length > 1 ? "gewinnen" : "gewinnt"} mit ${best} Punkten \u2013 ${MOODS[moodOf(best, S.size)]}`}`, { icon: img("butterfly") });
        view.mode = S.mode;
        view.size = S.size;
        setTimeout(() => ctx.go("dashboard"), 900);
      } catch (err) {
        toast(esc(err.message));
        btn.disabled = false;
      }
    }
    cards();
  }
  function fly() {
    const f = document.createElement("div");
    f.className = "flight go";
    f.innerHTML = img("bee");
    document.body.append(f);
    setTimeout(() => f.remove(), 2400);
  }
  function statistik(el, ctx) {
    const g2 = ctx.game;
    const ms = matchesOf("floriferous").filter(filt(view.mode, view.size));
    const st = floriStats(ms).sort((a, b) => (b.moodAvg ?? 0) - (a.moodAvg ?? 0));
    const solo = view.mode === "solo";
    if (!ms.length) {
      el.innerHTML = `${filterBar()}<div class="empty-state panel"><p>F\xFCr diese Auswahl gibt es noch keine Partien.</p></div>`;
      bindFilters(el, () => statistik(el, ctx));
      return;
    }
    const moodRows = st.map((s) => `<li><span class="who">${avatar(s.player, "mini")}${esc(s.name)}</span>
      ${stackBar(s.moods.map((n, i) => ({ label: MOODS[i], value: n, color: MOOD_COL[i] })), { label: `Stimmungen ${s.name}` })}
      ${moodLabel(Math.round(s.moodAvg))}</li>`).join("");
    const cols = solo ? [{ key: "games", label: "Partien" }, { key: "avg", label: "\xD8 Punkte", fmt: (v) => fmtNum(v) }, { key: "best", label: "Rekord" }, { key: "worst", label: "Tiefster" }] : [{ key: "games", label: "Partien" }, { key: "wins", label: "Siege" }, { key: "rate", label: "Quote", fmt: fmtPct }, { key: "avg", label: "\xD8 Punkte", fmt: (v) => fmtNum(v) }, { key: "best", label: "Rekord" }];
    const catMax = Object.fromEntries(CATS.map((c) => [c.key, Math.max(...qual(st).map((s) => s.cat[c.key]))]));
    const catBlocks = `<div class="table-wrap"><table class="lb cat-t"><thead><tr><th class="l">Spieler</th>${CATS.map((c) => `<th title="${c.name}">${img(c.icon, "ci")}<span class="sr">${c.name}</span></th>`).join("")}</tr></thead>
    <tbody>${qual(st).map((s) => `<tr><td class="l">${avatar(s.player, "mini")}<span class="nm">${esc(s.name)}</span></td>${CATS.map((c) => `<td class="${s.cat[c.key] === catMax[c.key] ? "best" : ""}">${fmtNum(s.cat[c.key])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
    <p class="hint">Durchschnitt pro Partie. Fett = bester Wert der Kategorie.</p>`;
    const more = `
    <h3 class="sub-h">Punkte-Verlauf</h3>${trendChart(g2, ms, (m, id) => m.totals?.[id], { colors: (id) => colorHex(lookOf({ id }).color), label: "Punkte je Partie" })}
    <h3 class="sub-h">St\xE4rkste Kategorie</h3><ul class="kings">${qual(st).map((s) => `<li>${img(s.strong.icon, "ci")}<span class="who">${avatar(s.player, "mini")}${esc(s.name)}</span><span class="k-cat">${s.strong.name}</span><b>\xD8 ${fmtNum(s.cat[s.strong.key])}</b></li>`).join("")}</ul>
    <h3 class="sub-h">Kategorie-Rekorde</h3><ul class="kings">${CATS.map((c) => {
      const b = st.reduce((a, x) => x.catBest[c.key] > a.catBest[c.key] ? x : a);
      return `<li>${img(c.icon, "ci")}<span class="k-cat">${c.name}</span><span class="who">${avatar(b.player, "mini")}${esc(b.name)}</span><b>${b.catBest[c.key]}</b></li>`;
    }).join("")}</ul>
    <h3 class="sub-h">Form (\xD8 der letzten 5 Partien)</h3>${barChart(qual(st).filter((s) => s.form != null).map((s) => ({ label: s.name, value: s.form, icon: avatar(s.player, "mini"), note: `gesamt \xD8 ${fmtNum(s.avg)}` })).sort((a, b) => b.value - a.value))}
    ${solo ? "" : `<h3 class="sub-h">L\xE4ngste Siegesserie</h3>${barChart(st.filter((s) => s.streak).map((s) => ({ label: s.name, value: s.streak, icon: avatar(s.player, "mini"), note: s.current ? `aktuell ${s.current}` : "" })).sort((a, b) => b.value - a.value), { digits: 0 })}
    <h3 class="sub-h">\xD8 Punkte nach Spielerzahl</h3>${byCount(ms)}
    <h3 class="sub-h">Kopf an Kopf</h3><div id="h2h"></div>`}
    <h3 class="sub-h">Stimmungs-Tabelle</h3>${moodTable()}`;
    el.innerHTML = `${filterBar()}
    <section class="panel"><h2 class="ribbon">Stimmungen</h2><p class="hint">Wie entspannt war der Garten? Verteilung je Spieler, rechts die typische Stimmung.</p><ul class="moods">${moodRows}</ul>
      <div class="legend">${MOODS.map((m, i) => `<span><i style="background:${MOOD_COL[i]}"></i>${m}</span>`).join("")}</div></section>
    <section class="panel"><h2 class="ribbon">Rangliste</h2>${leaderboard(g2, st, cols, { sort: solo ? "avg" : "wins" })}</section>
    <section class="panel"><h2 class="ribbon">\xD8 je Kategorie</h2>${qualOnly(st, catBlocks)}</section>
    <section class="panel">${details("Mehr Statistiken", more)}</section>`;
    bindFilters(el, () => statistik(el, ctx));
    const h = $("#h2h", el);
    if (h) h2hBlock(h, g2, ms);
  }
  function byCount(ms) {
    const groups = {};
    ms.forEach((m) => {
      const n = m.players.length;
      (groups[n] || (groups[n] = [])).push(...Object.values(m.totals || {}));
    });
    return barChart(Object.entries(groups).sort().map(([n, v]) => ({ label: `${n} Spieler`, value: v.reduce((a, b) => a + b, 0) / v.length, note: plural(v.length / +n, "Partie", "Partien") })));
  }
  function moodTable() {
    return `<div class="table-wrap"><table class="lb mood-t"><thead><tr><th class="l">Your Mood</th><th>Standard</th><th>Extended</th></tr></thead><tbody>
    ${MOODS.map((m, i) => `<tr><td class="l">${moodLabel(i)}</td><td>${moodRange(i, "standard")}</td><td>${moodRange(i, "extended")}</td></tr>`).join("")}</tbody></table></div>`;
  }
  function histLine(g2, m, compact = false) {
    const ids = [...m.players].sort((a, b) => (m.places?.[a] ?? 9) - (m.places?.[b] ?? 9));
    const size = m.variant || "standard";
    return `<div class="fh ${compact ? "compact" : ""}">${compact ? `<div class="fh-date">${fmtDate(m.date)} \xB7 ${m.mode === "solo" ? "Solo" : "Multiplayer"} \xB7 ${size === "extended" ? "Extended" : "Standard"}</div>` : ""}
    <ol class="res">${ids.map((id) => `<li class="${(m.winners || []).includes(id) ? "win" : ""}">${avatar({ id, name: playerName(id, m) }, "mini")}<span class="nm">${esc(playerName(id, m))}</span>${moodLabel(moodOf(m.totals?.[id] ?? 0, size))}<b>${m.totals?.[id] ?? "\u2013"}</b></li>`).join("")}</ol></div>`;
  }
  function verlauf(el, ctx) {
    const ms = matchesOf("floriferous");
    historyList(el, ctx, { matches: ms, line: (m) => histLine(ctx.game, m), onEdit: (m) => {
      editing = m;
      ctx.go("neu");
    } });
  }
  var floriferous_default = {
    id: "floriferous",
    name: "Floriferous",
    theme: "theme-flori",
    themeColor: "#F6E3EA",
    dot: "#D2408A",
    logo: () => `<div class="lg-flori">${img("head_mum_pink", "lg-f1")}${img("head_daisy_yellow", "lg-f2")}${img("ins_bee", "lg-bee")}<span>Floriferous</span></div>`,
    header: () => `<div class="fl-hero">${img("hero", "fl-hero-art")}${img("bee", "fl-hero-bee")}</div>
    ${img("splash_pink", "fl-title-splash")}<h1 class="fl-title">Floriferous</h1><div class="ribbon fl-sub">Punkte vom Spielabend</div>`,
    decor: () => `<div class="fl-bg" aria-hidden="true"></div><div class="fl-side l" aria-hidden="true">${img("side_l")}</div><div class="fl-side r" aria-hidden="true">${img("side_r")}</div>`,
    tabIcon: (t) => img({ dashboard: "head_daisy_yellow", neu: "head_mum_pink", statistik: "head_tulip_purple", verlauf: "head_poppy_white" }[t]),
    avatar,
    lookEditor,
    winIcon: () => img("butterfly"),
    tabs: { dashboard, neu: newGame, statistik, verlauf }
  };

  // js/games/herbaceous.js
  // Punkte je Gefäß nach Kartenzahl (Index = Karten bzw. Paare), Werte von den Gefäßkarten
  var HB_PTS = {
    topf: [0, 2, 6, 10, 14, 18, 20, 22],
    kasten: [0, 0, 3, 4, 6, 8, 12, 14],
    toepfe: [0, 4, 8, 12, 14, 16, 18],
    glas: [0, 2, 4, 6]
  };
  var HB_CATS = [
    { key: "topf", name: "Großer Topf", icon: "hb_topf", hint: "gleiche Kräuter", unit: "Karten" },
    { key: "kasten", name: "Holzkasten", icon: "hb_kasten", hint: "lauter verschiedene Kräuter", unit: "Karten" },
    { key: "toepfe", name: "Kleine Töpfe", icon: "hb_toepfe", hint: "verschiedene Paare", unit: "Paare" },
    { key: "glas", name: "Einmachglas", icon: "hb_glas", hint: "3 beliebige Kräuter" },
    { key: "garten", name: "Garten", icon: "hb_garten", hint: "übrige Kräuter im eigenen Garten", unit: "Karten" },
    { key: "keks", name: "Kräuterkeks", icon: "hb_keks", hint: "zuerst Minze, Schnittlauch und Thymian im Glas" }
  ];
  var HB_KEKS = 5, HB_GMAX = 72;
  var HB_SPECIAL = [[0, "Normales Kraut", "hb_s_salbei"], [1, "Minze", "hb_s_minze"], [2, "Schnittlauch", "hb_s_schnittlauch"], [3, "Thymian", "hb_s_thymian"]];
  var HB_MODES = { solo: "Solo", multi: "Multiplayer", team: "Teams" };
  var HB_RANKS = ["Keimling", "Topfgucker", "Beetplaner", "Grüner Daumen", "Kräuterprofi", "Kräuterlegende"];
  var HB_RANK_COL = ["#DCE8C6", "#BFD69B", "#9CBF72", "#76A24F", "#4F8240", "#2E5E33"];
  var HB_LIM = [37, 42, 47, 52, 57];
  var hbRank = (pts) => HB_LIM.filter((l) => pts >= l).length;
  var hbRankRange = (i) => i === 0 ? `unter ${HB_LIM[0]}` : i === 5 ? `ab ${HB_LIM[4]}` : `${HB_LIM[i - 1]}–${HB_LIM[i] - 1}`;
  var hbRankChip = (i) => `<span class="mood-chip hb-r${i}">${HB_RANKS[i]}</span>`;
  var HB_HERBS = [["lavendel", "Lavendel"], ["salbei", "Salbei"], ["safran", "Safran"], ["rosmarin", "Rosmarin"], ["minze", "Minze"], ["schnittlauch", "Schnittlauch"], ["lorbeer", "Lorbeer"], ["dill", "Dill"], ["thymian", "Thymian"], ["estragon", "Estragon"]];
  var hbEmpty = () => ({ topf: 0, kasten: 0, toepfe: 0, glas: [], garten: 0, keks: false });
  var hbJar = (s) => HB_PTS.glas[s.glas.length] + s.glas.reduce((a, b) => a + b, 0);
  var hbFull = (s) => [1, 2, 3].every((v) => s.glas.includes(v));
  function hbPoints(s) {
    const p = { topf: HB_PTS.topf[s.topf] || 0, kasten: HB_PTS.kasten[s.kasten] || 0, toepfe: HB_PTS.toepfe[s.toepfe] || 0, glas: hbJar(s), garten: +s.garten || 0, keks: s.keks ? HB_KEKS : 0 };
    p.summe = p.topf + p.kasten + p.toepfe + p.glas + p.garten + p.keks;
    return p;
  }
  // Rangfolge nach Punkten, bei Gleichstand entscheidet das Einmachglas, danach geteilter Platz
  function hbPlaces(ids, val) {
    const cmp = (a, b) => {
      const x = val(a), y = val(b);
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i];
      return 0;
    };
    return Object.fromEntries(ids.map((id) => [id, 1 + ids.filter((o) => cmp(o, id) < 0).length]));
  }
  var hbTeamOf = (S, id) => S.teams?.[id] === "B" ? "B" : "A";
  // Ergebnis einer Partie; im Teamspiel zählt die Summe, in der Expertenwertung der schwächere Partner
  function hbResult(S, ids) {
    const pts = Object.fromEntries(ids.map((id) => [id, hbPoints(S.scores[id] || hbEmpty())]));
    const totals = Object.fromEntries(ids.map((id) => [id, pts[id].summe]));
    if (S.mode !== "team") {
      const pl2 = hbPlaces(ids, (id) => [totals[id], pts[id].glas]);
      return { pts, totals, places: pl2, winners: S.mode === "multi" ? ids.filter((id) => pl2[id] === 1) : [] };
    }
    const T = {};
    for (const t of ["A", "B"]) {
      const m = ids.filter((id) => hbTeamOf(S, id) === t), v = m.map((id) => totals[id]), g = m.map((id) => pts[id].glas);
      T[t] = { ids: m, total: m.length ? S.expert ? Math.min(...v) : v.reduce((a, b) => a + b, 0) : 0, glas: g.reduce((a, b) => a + b, 0), glasMax: Math.max(0, ...g) };
    }
    const tp = hbPlaces(["A", "B"], (t) => [T[t].total, T[t].glas, T[t].glasMax]);
    return { pts, totals, team: T, places: Object.fromEntries(ids.map((id) => [id, tp[hbTeamOf(S, id)]])), winners: ids.filter((id) => tp[hbTeamOf(S, id)] === 1) };
  }
  var hbCache = { key: "", map: /* @__PURE__ */ new Map() };
  function hbLook(p) {
    const key = store.players.map((x) => x.id + JSON.stringify(x.looks?.herbaceous || "")).join("|");
    if (key !== hbCache.key) {
      const map = /* @__PURE__ */ new Map(), used = /* @__PURE__ */ new Set(), ps = playersByCreated();
      ps.forEach((x) => {
        const l = x.looks?.herbaceous;
        if (l) {
          map.set(x.id, l);
          used.add(l.herb);
        }
      });
      let k = 0;
      ps.forEach((x, i) => {
        if (map.has(x.id)) return;
        for (let g = 0; g < HB_HERBS.length && used.has(HB_HERBS[k % HB_HERBS.length][0]); g++) k++;
        const herb = HB_HERBS[k % HB_HERBS.length][0];
        used.add(herb);
        map.set(x.id, { herb, color: ["yellow", "purple", "pink", "orange", "white"][(k + Math.floor(k / 5)) % 5], insect: INSECTS[(i * 2 + 1) % 5][0] });
        k++;
      });
      hbCache = { key, map };
    }
    return hbCache.map.get(p.id) || { herb: "minze", color: "white", insect: "ladybug" };
  }
  var hbColor = (id) => colorHex(hbLook({ id }).color);
  function hbAvatar(p, size = "dot") {
    const l = hbLook(p);
    return `<span class="av av-${size} hb-av" style="--c:${colorHex(l.color)}" aria-hidden="true">${img(`hb_s_${l.herb}`)}</span>`;
  }
  var hbArt = (l) => `<div class="card-art">${img(`bg_${l.color}`, "ca-bg")}${img(`hb_${l.herb}`, "hb-ca")}${img(`ins_${l.insect}`, `ca-ins ins-${l.insect}`)}</div>`;
  function hbLookEditor(el, p, looks, set) {
    let l = { ...looks.herbaceous || hbLook(p) };
    const opt = (attr, k, n, on, inner, cls = "") => `<button type="button" class="look-opt ${cls} ${on ? "on" : ""}" data-${attr}="${k}" aria-label="${n}" title="${n}">${inner}</button>`;
    const draw = () => {
      el.innerHTML = `<div class="look-prev">${hbArt(l)}</div>
      <span class="field-label">Kraut</span><div class="look-opts hb-looks">${HB_HERBS.map(([k, n]) => opt("herb", k, n, l.herb === k, img(`hb_s_${k}`))).join("")}</div>
      <span class="field-label">Farbe</span><div class="look-opts">${COLORS.map(([k, n, h]) => opt("c", k, n, l.color === k, `<i style="background:${h}"></i>`, "sw")).join("")}</div>
      <span class="field-label">Gartengast</span><div class="look-opts">${INSECTS.map(([k, n]) => opt("ins", k, n, l.insect === k, img(`ins_${k}`))).join("")}</div>`;
    };
    draw();
    el.addEventListener("click", (e) => {
      const b = e.target.closest(".look-opt");
      if (!b) return;
      if (b.dataset.herb) l.herb = b.dataset.herb;
      if (b.dataset.c) l.color = b.dataset.c;
      if (b.dataset.ins) l.insect = b.dataset.ins;
      set({ ...looks, herbaceous: { ...l } });
      draw();
    });
  }
  var hbView = { mode: "multi" };
  var hbFilter = () => `<div class="filters">${seg("hbmode", [["multi", "Multiplayer"], ["solo", "Solo"], ["team", "Teams"]], hbView.mode, "seg-big")}</div>`;
  var hbBind = (el, redraw) => $('[data-seg="hbmode"]', el)?.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    hbView.mode = b.dataset.v;
    redraw();
  });
  var hbMatches = () => matchesOf("herbaceous", (m) => (m.mode || "multi") === hbView.mode);
  function hbStats(ms) {
    const st = perPlayer(ms);
    for (const s of st) {
      const ps = s.results.map((r) => r.m.points?.[s.id]).filter(Boolean), raw = s.results.map((r) => r.m.scores?.[s.id]).filter(Boolean);
      s.player = { id: s.id, name: s.name };
      s.cat = {};
      s.catBest = {};
      for (const c of HB_CATS) {
        const v = ps.map((p) => +p[c.key] || 0);
        s.cat[c.key] = kcAvg(v) ?? 0;
        s.catBest[c.key] = v.length ? Math.max(...v) : 0;
      }
      s.kekse = raw.filter((r) => r.keks).length;
      s.special = raw.reduce((a, r) => a + (r.glas || []).filter((x) => x > 0).length, 0);
      s.maxTopf = raw.length ? Math.max(...raw.map((r) => +r.topf || 0)) : 0;
      s.alleVoll = raw.filter((r) => r.topf && r.kasten && r.toepfe && (r.glas || []).length).length;
      s.ranks = [0, 0, 0, 0, 0, 0];
      s.totals.forEach((t) => s.ranks[hbRank(t)]++);
      const last5 = s.totals.slice(-5);
      s.form = kcAvg(last5);
      s.strong = HB_CATS.reduce((a, c) => s.cat[c.key] > s.cat[a.key] ? c : a, HB_CATS[0]);
    }
    return st;
  }
  function hbLine(m, compact = false) {
    const ids = [...m.players].sort((a, b) => (m.places?.[a] ?? 9) - (m.places?.[b] ?? 9) || (m.teams?.[a] || "").localeCompare(m.teams?.[b] || ""));
    const solo = m.mode === "solo", tt = m.teamTotals;
    return `<div class="fh ${compact ? "compact" : ""}">${compact ? `<div class="fh-date">${fmtDate(m.date)} · ${(m.tags || []).map(esc).join(" · ")}</div>` : ""}
    ${tt ? `<p class="hb-tt"><span>Team A <b>${tt.A}</b></span><span>Team B <b>${tt.B}</b></span></p>` : ""}
    <ol class="res">${ids.map((id) => `<li class="${(m.winners || []).includes(id) ? "win" : ""}">${hbAvatar({ id }, "mini")}<span class="nm">${esc(playerName(id, m))}${m.teams ? ` <small class="muted">Team ${m.teams[id]}</small>` : ""}</span>${m.scores?.[id]?.keks ? img("hb_keks", "hb-k", "Kräuterkeks") : ""}${solo ? hbRankChip(hbRank(m.totals?.[id] ?? 0)) : ""}<b>${m.totals?.[id] ?? "–"}</b></li>`).join("")}</ol></div>`;
  }
  function hbDash(el, ctx) {
    const ms = hbMatches(), st = hbStats(ms), solo = hbView.mode === "solo";
    const T = (title, key, fmt, o = {}) => {
      const r = top(st, key, o);
      return statTile(title, r ? fmt(r.value) : "–", r ? whoList(hbg, r.who) : '<span class="muted">noch niemand</span>', tileNote(st, key, o.note));
    };
    const x = (v) => `${v}×`;
    const tiles = [
      T(solo ? "Meiste Solo-Partien" : "Meiste Partien", "games", (v) => v),
      ...solo ? [] : [T("Meiste Siege", "wins", (v) => v, { filter: (s) => s.wins > 0 }), T("Beste Siegquote", "rate", fmtPct, { min: 3, note: "ab 3 Partien" })],
      T("Bester Schnitt", "avg", (v) => fmtNum(v)),
      T("Rekord", "best", (v) => fmtNum(v, 0)),
      T("Meiste Kräuterkekse", "kekse", x, { filter: (s) => s.kekse > 0 }),
      T("Spezialkräuter im Glas", "special", (v) => v, { filter: (s) => s.special > 0 }),
      T("Größter Topf", "maxTopf", (v) => plural(v, "Karte", "Karten"), { filter: (s) => s.maxTopf > 0, note: "gleiche Kräuter" }),
      ...solo ? [] : [T("Längste Siegesserie", "streak", (v) => plural(v, "Sieg", "Siege"), { filter: (s) => s.streak > 0 })]
    ];
    const kings = HB_CATS.map((c) => {
      const q = qual(st), b = q.length ? q.reduce((a, s) => s.cat[c.key] > a.cat[c.key] ? s : a) : null;
      return b && b.cat[c.key] > 0 ? `<li>${img(c.icon, "ci")}<span class="k-cat">${c.name}</span><span class="who">${hbAvatar(b.player, "mini")}${esc(b.name)}</span><b>Ø ${fmtNum(b.cat[c.key])}</b></li>` : "";
    }).join("");
    el.innerHTML = `${hbFilter()}${rulesPanel(hbg)}${ms.length ? `<div class="stats-grid">${tiles.join("")}</div>
    <section class="panel"><h2 class="ribbon">Gefäß-Könige</h2>${qualOnly(st, `<ul class="kings">${kings}</ul>`)}</section>
    <section class="panel"><h2 class="ribbon">Zuletzt gespielt</h2>${[...ms].reverse().slice(0, 3).map((m) => hbLine(m, true)).join("")}<button class="btn btn-ghost wide" type="button" data-all>Alle Partien</button></section>` : `<div class="empty-state panel"><p>Noch keine ${{ solo: "Solo-Partie", multi: "Partie", team: "Team-Partie" }[hbView.mode]} eingetragen.</p><button class="btn btn-primary" type="button" data-new>Partie eintragen</button></div>`}`;
    hbBind(el, () => hbDash(el, ctx));
    $("[data-new]", el)?.addEventListener("click", () => ctx.go("neu"));
    $("[data-all]", el)?.addEventListener("click", () => ctx.go("verlauf"));
  }
  var hbEditing = null;
  function hbNew(el, ctx) {
    const e = hbEditing;
    hbEditing = null;
    const S = { id: e?.id, created: e?.created, date: e?.date || today(), mode: e?.mode || hbView.mode, expert: !!e?.expert, selected: new Set(e?.players || []), teams: { ...e?.teams || {} }, scores: JSON.parse(JSON.stringify(e?.scores || {})) };
    const sc = (id) => S.scores[id] ||= hbEmpty();
    const ids = () => [...S.selected];
    const nm = (id) => playerName(id, e);
    const mBtn = (k, ic, t) => `<button class="mode" type="button" data-mode="${k}" aria-pressed="${S.mode === k}">${img(ic, "ico")}<span>${HB_MODES[k]}<small>${t}</small></span></button>`;
    el.innerHTML = `${rulesPanel(hbg)}
    <section class="panel" aria-label="Spiel einrichten">${img("splash_green", "deco")}
      <div class="setup-grid"><label class="field"><span>Gespielt am</span><input type="date" id="hDate" value="${S.date}"></label>
      <div><span class="field-label">Spielart</span><div class="modes hb-modes">${mBtn("solo", "hb_topf", "allein gespielt")}${mBtn("multi", "hb_kasten", "2–4 Spieler")}${mBtn("team", "hb_toepfe", "2 gegen 2")}</div></div>
      <div data-exp><span class="field-label">Teamwertung</span>${seg("hbexp", [["0", "Summe"], ["1", "Experte"]], S.expert ? "1" : "0")}<p class="hint">Experte: Es zählt nur der schwächere Partner.</p></div></div>
    </section>
    <section class="panel" id="hPick"><div></div></section>
    <div data-teams></div>
    <div class="cards" id="hCards"></div>
    <div class="save-wrap">${img("splash_green", "deco deco-save")}<button class="save" type="button" id="hSave">${img("bee")}${S.id ? "Änderungen speichern" : "Spiel speichern"}</button></div>`;
    const need = () => ({ solo: [1, 1], multi: [2, 4], team: [4, 4] })[S.mode];
    function setup() {
      const [min, max] = need(), old = $("#hPick > div", el), fresh = old.cloneNode(false);
      while (S.selected.size > max) S.selected.delete([...S.selected].pop());
      old.replaceWith(fresh);
      $("[data-exp]", el).hidden = S.mode !== "team";
      playerPicker(fresh, { game: hbg, selected: S.selected, min, max, single: S.mode === "solo", label: S.mode === "solo" ? "Wer hat gespielt?" : "Wer hat mitgespielt?", onChange: cards });
      cards();
    }
    const row = (id, c, ctl) => `<li class="cat">${img(c.icon, "ci")}<span class="cat-name">${c.name}<small>${c.hint}</small></span><b class="hb-p" data-p="${c.key}">0</b><div class="hb-ctl">${ctl}</div></li>`;
    function counter(id, c) {
      const s = sc(id), tab = HB_PTS[c.key];
      if (c.key === "garten") return `<span class="step"><button type="button" data-d="-1" aria-label="Garten minus 1">−</button><input type="number" inputmode="numeric" min="0" max="${HB_GMAX}" value="${s.garten || ""}" placeholder="0" aria-label="Übrige Kräuter im Garten von ${esc(nm(id))}"><button type="button" data-d="1" aria-label="Garten plus 1">+</button></span>`;
      return `<div class="hb-nums" role="group" aria-label="${c.name}: ${c.unit}">${tab.map((p, n) => n === 0 || c.key === "kasten" && n === 1 ? "" : `<button type="button" data-k="${c.key}" data-n="${n}" aria-pressed="${s[c.key] === n}" aria-label="${n} ${c.unit}, ${p} Punkte"><b>${n}</b><small>${p}</small></button>`).join("")}</div>`;
    }
    function jar(id) {
      const s = sc(id);
      return `<div class="hb-jar">${[0, 1, 2].map((i) => {
        const v = s.glas[i], x = v == null ? null : HB_SPECIAL[v];
        return x ? `<button type="button" class="hb-slot on" data-slot="${i}" aria-label="${x[1]} entfernen">${img(x[2])}${v ? `<i>+${v}</i>` : ""}</button>` : '<span class="hb-slot"></span>';
      }).join("")}</div><div class="hb-add">${HB_SPECIAL.map(([v, n, ic]) => `<button type="button" data-add-h="${v}" ${s.glas.length > 2 ? "disabled" : ""} aria-label="${n} ins Glas">${img(ic)}<span>${v ? `${n} +${v}` : "Normal"}</span></button>`).join("")}</div>`;
    }
    const keks = (id) => {
      const s = sc(id), ok = hbFull(s);
      return `<button type="button" class="hb-keks" data-keks aria-pressed="${s.keks}" ${ok ? "" : "disabled"}>${s.keks ? "Hat den Keks" : ok ? "Keks nehmen" : "1 + 2 + 3 im Glas nötig"}</button>`;
    };
    const ctl = (id, c) => c.key === "glas" ? jar(id) : c.key === "keks" ? keks(id) : counter(id, c);
    function cards() {
      let list2 = playersByCreated().map((p) => p.id).filter((id) => S.selected.has(id));
      list2.push(...ids().filter((id) => !list2.includes(id)));
      if (S.mode === "team") {
        list2.forEach((id, i) => S.teams[id] ||= i % 2 ? "B" : "A");
        list2 = list2.sort((a, b) => hbTeamOf(S, a).localeCompare(hbTeamOf(S, b)));
      }
      // wieder ausgewählte Spieler dürfen keinen zweiten Keks mitbringen
      list2.filter((id) => sc(id).keks).slice(1).forEach((id) => sc(id).keks = false);
      $("#hCards", el).innerHTML = list2.map((id) => {
        const l = hbLook({ id });
        return `<article class="pcard" data-id="${id}"><div class="pcard-art">${hbArt(l)}<div class="crown">${img("butterfly")}</div>
          <div class="pcard-label ribbon">${hbAvatar({ id }, "mini")}${esc(nm(id))}</div><div class="total" aria-label="Summe">${img("total")}<span>0</span></div></div>
          ${S.mode === "team" ? `<div class="hb-team">${seg("team", [["A", "Team A"], ["B", "Team B"]], hbTeamOf(S, id))}</div>` : ""}
          <ul class="cats">${HB_CATS.map((c) => row(id, c, ctl(id, c)).replace('class="cat"', `class="cat hb-${c.key}"`)).join("")}</ul>
          ${S.mode === "solo" ? `<div class="mood"><div class="mood-txt"><small>Dein Rang</small><span class="mt">–</span></div><div class="mood-scale">${HB_RANKS.map(() => "<i></i>").join("")}</div></div>` : ""}</article>`;
      }).join("") || '<p class="empty">Wähle oben, wer gespielt hat.</p>';
      refresh();
    }
    function refresh() {
      const R = hbResult(S, ids());
      $$(".pcard", el).forEach((c) => {
        const id = c.dataset.id, s = sc(id), p = R.pts[id];
        HB_CATS.forEach((k) => $(`[data-p="${k.key}"]`, c).textContent = p[k.key]);
        $$("[data-n]", c).forEach((b) => b.setAttribute("aria-pressed", s[b.dataset.k] === +b.dataset.n));
        $(".total span", c).textContent = p.summe;
        c.classList.toggle("leader", p.summe > 0 && R.winners.includes(id));
        if (S.mode === "solo") {
          const r = hbRank(p.summe);
          $(".mt", c).textContent = HB_RANKS[r];
          $$(".mood-scale i", c).forEach((x, i) => x.style.background = i <= r ? HB_RANK_COL[r] : "");
        }
      });
      $("[data-teams]", el).innerHTML = S.mode === "team" && S.selected.size ? `<section class="panel hb-tt big"><span>Team A <b>${R.team.A.total}</b></span><span>Team B <b>${R.team.B.total}</b></span></section>` : "";
    }
    // Den Keks gibt es nur einmal: Der Erste mit 1 + 2 + 3 bekommt ihn, umhängen geht per Tippen
    function redoJar(id) {
      const s = sc(id);
      if (!hbFull(s)) s.keks = false;
      else if (!ids().some((o) => sc(o).keks)) s.keks = true;
      redrawJars();
    }
    function redrawJars() {
      $$(".pcard", el).forEach((c) => {
        $(".hb-glas .hb-ctl", c).innerHTML = jar(c.dataset.id);
        $(".hb-keks .hb-ctl", c).innerHTML = keks(c.dataset.id);
      });
      refresh();
    }
    el.addEventListener("click", (ev) => {
      const t = ev.target, mode = t.closest("[data-mode]");
      if (mode) {
        S.mode = mode.dataset.mode;
        $$("[data-mode]", el).forEach((b) => b.setAttribute("aria-pressed", b === mode));
        setup();
        return;
      }
      const ex = t.closest('[data-seg="hbexp"] button');
      if (ex) {
        S.expert = ex.dataset.v === "1";
        $$('[data-seg="hbexp"] button', el).forEach((b) => b.setAttribute("aria-pressed", b === ex));
        return refresh();
      }
      if (t.closest("#hSave")) return save();
      const card3 = t.closest(".pcard");
      if (!card3) return;
      const id = card3.dataset.id, s = sc(id), tm = t.closest('[data-seg="team"] button'), n = t.closest("[data-n]"), d = t.closest("[data-d]"), add = t.closest("[data-add-h]"), slot = t.closest("[data-slot]");
      if (tm) {
        S.teams[id] = tm.dataset.v;
        cards();
      } else if (n) {
        const v = +n.dataset.n;
        s[n.dataset.k] = s[n.dataset.k] === v ? 0 : v;
        refresh();
      } else if (d) {
        s.garten = Math.max(0, Math.min(HB_GMAX, (+s.garten || 0) + +d.dataset.d));
        $(".step input", card3).value = s.garten || "";
        refresh();
      } else if (add && s.glas.length < 3) {
        s.glas.push(+add.dataset.addH);
        redoJar(id);
      } else if (slot) {
        s.glas.splice(+slot.dataset.slot, 1);
        redoJar(id);
      } else if (t.closest("[data-keks]") && hbFull(s)) {
        const on = !s.keks;
        ids().forEach((o) => sc(o).keks = false);
        s.keks = on;
        redrawJars();
      }
    });
    el.addEventListener("input", (ev) => {
      const i = ev.target.closest(".step input");
      if (!i) return;
      sc(i.closest(".pcard").dataset.id).garten = Math.max(0, Math.min(HB_GMAX, parseInt(i.value, 10) || 0));
      refresh();
    });
    async function save() {
      const P = ids(), [min] = need(), bug = { icon: img("ladybug") };
      if (P.length < min) return toast({ solo: "Wähle einen Spieler.", multi: "Wähle mindestens zwei Spieler.", team: "Für Teams braucht es vier Spieler." }[S.mode], bug);
      if (S.mode === "team" && P.filter((id) => hbTeamOf(S, id) === "A").length !== 2) return toast("Jedes Team braucht genau zwei Spieler.", bug);
      // Hat jemand den Keks behalten, der nicht mehr mitspielt, zählt er hier nicht
      const R = hbResult(S, P);
      if (P.every((id) => !R.totals[id])) return toast("Es ist noch nichts eingetragen.", bug);
      const team = S.mode === "team", tie = !team && R.winners.length === 1 && P.filter((id) => R.totals[id] === R.totals[R.winners[0]]).length > 1;
      const m = {
        id: S.id,
        created: S.created,
        game: "herbaceous",
        date: $("#hDate", el).value || today(),
        mode: S.mode,
        players: P,
        scores: Object.fromEntries(P.map((id) => [id, sc(id)])),
        points: R.pts,
        totals: R.totals,
        places: R.places,
        winners: R.winners,
        ...team ? { teams: Object.fromEntries(P.map((id) => [id, hbTeamOf(S, id)])), teamTotals: { A: R.team.A.total, B: R.team.B.total }, expert: S.expert } : {},
        tags: [HB_MODES[S.mode], ...team && S.expert ? ["Expertenwertung"] : [], ...tie ? ["Glas entscheidet"] : []]
      };
      const btn = $("#hSave", el);
      btn.disabled = true;
      try {
        await saveMatch(m);
        fly();
        const w = S.mode === "solo" ? P : R.winners, best = team ? R.team[hbTeamOf(S, w[0])].total : R.totals[w[0]];
        toast(`<b>Spiel gespeichert</b>${S.mode === "solo" ? `${esc(nm(P[0]))}: ${best} Punkte – ${HB_RANKS[hbRank(best)]}` : `${esc(w.map(nm).join(" & "))} ${w.length > 1 ? "gewinnen" : "gewinnt"} mit ${best} Punkten${tie ? " dank Einmachglas" : ""}`}`, { icon: img("butterfly") });
        hbView.mode = S.mode;
        setTimeout(() => ctx.go("dashboard"), 900);
      } catch (err) {
        toast(esc(err.message));
        btn.disabled = false;
      }
    }
    setup();
  }
  function hbStat(el, ctx) {
    const ms = hbMatches(), solo = hbView.mode === "solo", st = hbStats(ms).sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0));
    if (!ms.length) {
      el.innerHTML = `${hbFilter()}<div class="empty-state panel"><p>Für diese Auswahl gibt es noch keine Partien.</p></div>`;
      hbBind(el, () => hbStat(el, ctx));
      return;
    }
    const num = (v) => fmtNum(v);
    const cols = [{ key: "games", label: "Partien" }, ...solo ? [] : [{ key: "wins", label: "Siege" }, { key: "rate", label: "Quote", fmt: fmtPct }], { key: "avg", label: "Ø Punkte", fmt: num }, { key: "best", label: "Rekord" }, ...solo ? [{ key: "worst", label: "Tiefster" }] : [], { key: "kekse", label: "Kekse" }];
    const max = Object.fromEntries(HB_CATS.map((c) => [c.key, Math.max(...qual(st).map((s) => s.cat[c.key]))]));
    const table = `<div class="table-wrap"><table class="lb cat-t"><thead><tr><th class="l">Spieler</th>${HB_CATS.map((c) => `<th title="${c.name}">${img(c.icon, "ci")}<span class="sr">${c.name}</span></th>`).join("")}</tr></thead><tbody>${qual(st).map((s) => `<tr><td class="l">${hbAvatar(s.player, "mini")}<span class="nm">${esc(s.name)}</span></td>${HB_CATS.map((c) => `<td class="${max[c.key] > 0 && s.cat[c.key] === max[c.key] ? "best" : ""}">${fmtNum(s.cat[c.key])}</td>`).join("")}</tr>`).join("")}</tbody></table></div><p class="hint">Durchschnittliche Punkte pro Partie. Fett = bester Wert.</p>`;
    const bar = (l, val, note, digits = 1) => barChart([...l].sort((a, b) => val(b) - val(a)).map((s) => ({ label: s.name, value: val(s), icon: hbAvatar(s.player, "mini"), note: note ? note(s) : "" })), { digits });
    const ranks = solo ? `<section class="panel"><h2 class="ribbon">Solo-Ränge</h2><ul class="moods">${st.map((s) => `<li><span class="who">${hbAvatar(s.player, "mini")}${esc(s.name)}</span>${stackBar(s.ranks.map((n, i) => ({ label: HB_RANKS[i], value: n, color: HB_RANK_COL[i] })), { label: `Ränge ${s.name}` })}${hbRankChip(hbRank(s.avg))}</li>`).join("")}</ul>
      <div class="table-wrap"><table class="lb mood-t"><thead><tr><th class="l">Rang</th><th>Punkte</th></tr></thead><tbody>${HB_RANKS.map((_, i) => `<tr><td class="l">${hbRankChip(i)}</td><td>${hbRankRange(i)}</td></tr>`).join("")}</tbody></table></div></section>` : "";
    const groups = {};
    ms.forEach((m) => (groups[m.players.length] ||= []).push(...Object.values(m.totals || {})));
    const streaks = st.filter((s) => s.streak);
    const more = `<h3 class="sub-h">Punkte-Verlauf</h3>${trendChart(hbg, ms, (m, id) => m.totals?.[id], { colors: hbColor, label: "Punkte je Partie" })}
    <h3 class="sub-h">Stärkstes Gefäß</h3><ul class="kings">${qual(st).map((s) => `<li>${img(s.strong.icon, "ci")}<span class="who">${hbAvatar(s.player, "mini")}${esc(s.name)}</span><span class="k-cat">${s.strong.name}</span><b>Ø ${fmtNum(s.cat[s.strong.key])}</b></li>`).join("")}</ul>
    <h3 class="sub-h">Gefäß-Rekorde</h3><ul class="kings">${HB_CATS.filter((c) => c.key !== "keks").map((c) => {
      const b = st.reduce((a, s) => s.catBest[c.key] > a.catBest[c.key] ? s : a);
      return `<li>${img(c.icon, "ci")}<span class="k-cat">${c.name}</span><span class="who">${hbAvatar(b.player, "mini")}${esc(b.name)}</span><b>${b.catBest[c.key]}</b></li>`;
    }).join("")}</ul>
    <h3 class="sub-h">Form (Ø der letzten 5 Partien)</h3>${bar(qual(st).filter((s) => s.form != null), (s) => s.form, (s) => `gesamt Ø ${fmtNum(s.avg)}`)}
    <h3 class="sub-h">Alle vier Gefäße genutzt</h3>${bar(st, (s) => s.alleVoll, (s) => `von ${plural(s.games, "Partie", "Partien")}`, 0)}
    ${solo ? "" : `${streaks.length ? `<h3 class="sub-h">Längste Siegesserie</h3>${bar(streaks, (s) => s.streak, (s) => s.current ? `aktuell ${s.current}` : "", 0)}` : ""}`}
    ${hbView.mode === "multi" ? `<h3 class="sub-h">Ø Punkte nach Spielerzahl</h3>${barChart(Object.entries(groups).sort().map(([n, v]) => ({ label: `${n} Spieler`, value: kcAvg(v), note: plural(v.length / +n, "Partie", "Partien") })))}<h3 class="sub-h">Kopf an Kopf</h3><div id="h2h"></div>` : ""}`;
    el.innerHTML = `${hbFilter()}${ranks}<section class="panel"><h2 class="ribbon">Rangliste</h2>${leaderboard(hbg, st, cols, { sort: solo ? "avg" : "wins" })}</section>
    <section class="panel"><h2 class="ribbon">Ø je Gefäß</h2>${qualOnly(st, table)}</section><section class="panel">${details("Mehr Statistiken", more)}</section>`;
    hbBind(el, () => hbStat(el, ctx));
    const h = $("#h2h", el);
    if (h) h2hBlock(h, hbg, ms);
  }
  function hbHist(el, ctx) {
    historyList(el, ctx, { matches: matchesOf("herbaceous"), line: (m) => hbLine(m), onEdit: (m) => {
      hbEditing = m;
      ctx.go("neu");
    } });
  }
  var hbg = {
    id: "herbaceous",
    name: "Herbaceous",
    theme: "theme-flori theme-herb",
    themeColor: "#E3EDD3",
    dot: "#5B8C3E",
    logo: () => `<div class="lg-herb">${img("hb_lavendel", "lh1")}${img("hb_minze", "lh2")}${img("hb_safran", "lh3")}<span>Herbaceous</span></div>`,
    header: () => `<div class="fl-hero">${img("hb_hero", "fl-hero-art")}${img("bee", "fl-hero-bee")}</div>${img("splash_green", "fl-title-splash")}<h1 class="fl-title">Herbaceous</h1><div class="ribbon fl-sub">Punkte aus dem Kräutergarten</div>`,
    decor: () => `<div class="fl-bg" aria-hidden="true"></div><div class="fl-side l" aria-hidden="true">${img("hb_side_l")}</div><div class="fl-side r" aria-hidden="true">${img("hb_side_r")}</div>`,
    tabIcon: (t) => img({ dashboard: "hb_s_lavendel", neu: "hb_topf", statistik: "hb_s_safran", verlauf: "hb_s_lorbeer" }[t]),
    avatar: hbAvatar,
    colorOf: hbColor,
    lookEditor: hbLookEditor,
    winIcon: () => img("butterfly"),
    tabs: { dashboard: hbDash, neu: hbNew, statistik: hbStat, verlauf: hbHist }
  };
  var herbaceous_default = hbg;

  // js/games/rounds.js
  function makeRoundsGame(def) {
    const engine = roundsGame(def);
    const low = def.lowWins;
    const g2 = { ...def };
    const unitBest = low ? "niedrigste" : "h\xF6chste";
    function dashboard3(el, ctx) {
      const ms = matchesOf(def.id), st = engine.stats(ms);
      if (!ms.length) {
        el.innerHTML = `${rulesPanel(g2)}<div class="empty-state panel"><p>Noch keine Partie gespielt.</p><button class="btn btn-primary" type="button" data-new>Spiel starten</button></div>`;
        $("[data-new]", el).onclick = () => ctx.go("neu");
        return;
      }
      const T = (title, key, fmt, opts = {}) => {
        const r = top(st, key, opts);
        return statTile(title, r ? fmt(r.value) : "\u2013", r ? whoList(g2, r.who) : '<span class="muted">noch niemand</span>', tileNote(st, key, opts.note));
      };
      const tiles = [
        T("Meiste Siege", "wins", (v) => v),
        T("Beste Siegquote", "rate", fmtPct, { min: 3, note: "ab 3 Partien" }),
        T(low ? "Bester \xD8-Endstand" : "Bester \xD8-Endstand", "avg", (v) => fmtNum(v), { low }),
        T(low ? "Niedrigster Endstand" : "H\xF6chster Endstand", "best", (v) => fmtNum(v, 0), { low }),
        T(low ? "Beste Runde" : "St\xE4rkste Runde", "bestRound", (v) => fmtNum(v, 0), { low }),
        T("Meiste Partien", "games", (v) => v),
        ...def.extraTiles ? def.extraTiles(st, T) : []
      ];
      const recent = [...ms].reverse().slice(0, 3);
      el.innerHTML = `${rulesPanel(g2)}<div class="stats-grid">${tiles.join("")}</div>
      <section class="panel"><h2 class="panel-title">Zuletzt gespielt</h2>${recent.map((m) => `<div class="mini-hist"><span class="hist-date">${new Date(m.date).toLocaleDateString("de-DE")}</span>${rankedLine(g2, m)}</div>`).join("")}
      <button class="btn btn-ghost wide" type="button" data-all>Alle Partien</button></section>`;
      $("[data-all]", el).onclick = () => ctx.go("verlauf");
    }
    function statistik3(el, ctx) {
      const ms = matchesOf(def.id), st = engine.stats(ms);
      if (!ms.length) {
        el.innerHTML = '<div class="empty-state panel"><p>Noch keine Partien \u2013 hier erscheinen bald Ranglisten.</p></div>';
        return;
      }
      const cols = [
        { key: "games", label: "Partien" },
        { key: "wins", label: "Siege" },
        { key: "rate", label: "Quote", fmt: fmtPct },
        { key: "avg", label: "\xD8 Endstand", fmt: (v) => fmtNum(v) },
        { key: "avgRound", label: "\xD8 / Runde", fmt: (v) => fmtNum(v) },
        ...def.extraCols || []
      ];
      const sorted = (key, dir = low ? 1 : -1) => (key === "avgRound" ? qual(st) : [...st]).filter((s) => s[key] != null).sort((a, b) => (a[key] - b[key]) * dir);
      const more = `
      <h3 class="sub-h">Endst\xE4nde im Verlauf</h3>${trendChart(g2, ms, (m, id) => m.totals?.[id], { colors: (id) => def.colorOf(id), label: "Endstand" })}
      <h3 class="sub-h">\xD8 Punkte pro Runde</h3>${barChart(sorted("avgRound").map((s) => ({ label: s.name, value: s.avgRound, icon: g2.avatar(s, "mini"), color: def.colorOf(s.id), note: plural(s.rounds, "Runde", "Runden") })))}
      <h3 class="sub-h">${low ? "Beste (niedrigste)" : "H\xF6chste"} Runde</h3>${barChart(sorted("bestRound").map((s) => ({ label: s.name, value: s.bestRound, icon: g2.avatar(s, "mini"), color: def.colorOf(s.id) })), { digits: 0 })}
      <h3 class="sub-h">L\xE4ngste Siegesserie</h3>${barChart([...st].filter((s) => s.streak).sort((a, b) => b.streak - a.streak).map((s) => ({ label: s.name, value: s.streak, icon: g2.avatar(s, "mini"), color: def.colorOf(s.id), note: s.current ? `aktuell ${s.current}` : "" })), { digits: 0 })}
      ${def.moreStats ? def.moreStats(st, ms) : ""}
      <h3 class="sub-h">Kopf an Kopf</h3><div id="h2h"></div>`;
      el.innerHTML = `<section class="panel"><h2 class="panel-title">Rangliste</h2>${leaderboard(g2, st, cols)}<p class="hint">Sortiert nach Siegen. ${low ? "Weniger Punkte sind besser." : "Mehr Punkte sind besser."}</p></section>
      <section class="panel">${details("Mehr Statistiken", more)}</section>`;
      h2hBlock($("#h2h", el), g2, ms, { lowWins: low });
    }
    function verlauf3(el, ctx) {
      historyList(el, ctx, { matches: matchesOf(def.id), line: (m) => rankedLine(g2, m) });
    }
    g2.tabs = { dashboard: dashboard3, neu: engine.newTab, statistik: statistik3, verlauf: verlauf3 };
    g2.unitBest = unitBest;
    return g2;
  }

  // js/games/palette.js
  function idx(id) {
    const ps = playersByCreated();
    const i = ps.findIndex((p) => p.id === id);
    return i >= 0 ? i : Math.abs([...String(id)].reduce((h, c) => h * 31 + c.charCodeAt(0) | 0, 7));
  }
  var cache = {};
  function pickFor(game, pal, id) {
    const key = pal.length + "|" + store.players.map((p) => `${p.id}:${p.looks?.[game]?.i ?? ""}`).join(",");
    let c = cache[game];
    if (!c || c.key !== key) {
      const map = /* @__PURE__ */ new Map(), used = /* @__PURE__ */ new Set(), ps = playersByCreated();
      ps.forEach((p) => {
        const i2 = p.looks?.[game]?.i;
        if (i2 != null && i2 < pal.length) {
          map.set(p.id, i2);
          used.add(i2);
        }
      });
      let k = 0;
      ps.forEach((p) => {
        if (map.has(p.id)) return;
        if (used.size >= pal.length) used.clear();
        while (used.has(k % pal.length)) k++;
        map.set(p.id, k % pal.length);
        used.add(k % pal.length);
        k++;
      });
      c = cache[game] = { key, map };
    }
    const i = c.map.get(id);
    return pal[i != null ? i : idx(id) % pal.length];
  }

  // js/games/skyjo.js
  var PAL = [
    { n: -2, c: "#2E3F94" },
    { n: 0, c: "#45A9DD" },
    { n: 3, c: "#3FA34D" },
    { n: 6, c: "#E8B90F" },
    { n: 11, c: "#D93A3A" },
    { n: -1, c: "#2E3F94" },
    { n: 2, c: "#3FA34D" },
    { n: 7, c: "#E8B90F" },
    { n: 9, c: "#D93A3A" },
    { n: 0, c: "#45A9DD" },
    { n: 1, c: "#3FA34D" },
    { n: 4, c: "#3FA34D" },
    { n: 5, c: "#E8B90F" },
    { n: 8, c: "#E8B90F" },
    { n: 10, c: "#D93A3A" },
    { n: 12, c: "#D93A3A" }
  ];
  var card = (n, c, extra = "") => `<span class="sk-card ${extra}" style="--c:${c}"><b>${n}</b></span>`;
  var skyjo_default = makeRoundsGame({
    id: "skyjo",
    name: "Skyjo",
    theme: "theme-skyjo",
    themeColor: "#DDEFF8",
    dot: "#45A9DD",
    lowWins: true,
    target: null,
    extra: "closer",
    negative: true,
    min: 2,
    max: 8,
    labels: { startHint: "Ihr spielt so viele Runden, wie ihr wollt \u2013 beendet das Spiel, wenn ihr fertig seid. Wenig Punkte gewinnen.", roundHint: "Wer die Runde beendet hat und nicht die wenigsten Punkte hat, bekommt seine Punkte verdoppelt (nur bei positiven Punkten)." },
    avatar: (p, size = "dot") => {
      const x = pickFor("skyjo", PAL, p.id);
      return `<span class="av av-${size}" aria-hidden="true">${card(x.n, x.c)}</span>`;
    },
    icons: { pal: PAL, current: (p) => pickFor("skyjo", PAL, p.id), render: (x) => card(x.n, x.c) },
    colorOf: (id) => pickFor("skyjo", PAL, id).c,
    logo: () => `<div class="lg-skyjo">${card(-2, "#2E3F94", "f1")}${card(5, "#E8B90F", "f2")}${card(12, "#D93A3A", "f3")}<span>Skyjo</span></div>`,
    header: () => `<div class="sk-fan" aria-hidden="true">${card(-2, "#2E3F94", "f1")}${card(0, "#45A9DD", "f2")}${card(4, "#3FA34D", "f3")}${card(8, "#E8B90F", "f4")}${card(12, "#D93A3A", "f5")}</div><h1 class="g-title">Skyjo</h1><p class="g-sub">Wenig Punkte, viel Freude</p>`,
    extraTiles: (st, T) => [T("Pechvogel", "doubled", (v) => `${v}\xD7 verdoppelt`, { filter: (s) => s.doubled > 0 })],
    extraCols: [{ key: "bestRound", label: "Beste Runde" }],
    moreStats: (st) => `<h3 class="sub-h">Runden beendet & verdoppelt</h3>${barChart(st.filter((s) => s.closes).sort((a, b) => b.closes - a.closes).map((s) => ({ label: s.name, value: s.closes, note: `${plural(s.doubled, "Mal", "Mal")} verdoppelt`, color: pickFor("skyjo", PAL, s.id).c })), { digits: 0 })}`
  });

  // js/games/flip7.js
  var PAL2 = [
    { n: 7, c: "#E63946" },
    { n: 12, c: "#1F8A70" },
    { n: 3, c: "#F28C28" },
    { n: 9, c: "#5E4AE3" },
    { n: 5, c: "#1C7ED6" },
    { n: 10, c: "#C2A100" },
    { n: 1, c: "#2B2D42" },
    { n: 8, c: "#D6336C" },
    { n: 0, c: "#6C757D" },
    { n: 2, c: "#0B7285" },
    { n: 4, c: "#E8590C" },
    { n: 6, c: "#2F9E44" },
    { n: 11, c: "#862E9C" },
    { n: "+2", c: "#F59F00" },
    { n: "+4", c: "#37B24D" },
    { n: "+6", c: "#1098AD" },
    { n: "+8", c: "#7048E8" },
    { n: "+10", c: "#C2255C" },
    { n: "\xD72", c: "#212529" }
  ];
  var tk = (n, c, cls = "") => `<span class="f7-card ${cls}" style="--c:${c}"><b>${n}</b></span>`;
  var flip7_default = makeRoundsGame({
    id: "flip7",
    name: "Flip 7",
    theme: "theme-flip7",
    themeColor: "#FFF1D6",
    dot: "#E63946",
    lowWins: false,
    target: 200,
    extra: "flip7",
    min: 2,
    max: 12,
    labels: { startHint: "Das Spiel endet nach der Runde, in der jemand 200 Punkte erreicht. Viele Punkte gewinnen.", roundHint: "Ausgeschieden (Doppelte gezogen)? Einfach 0 eintragen. Hatte jemand sieben verschiedene Zahlen, \u201EFlip 7!\u201C ankreuzen \u2013 die 15 Bonuspunkte rechnet die App automatisch dazu." },
    avatar: (p, size = "dot") => {
      const x = pickFor("flip7", PAL2, p.id);
      return `<span class="av av-${size}" aria-hidden="true">${tk(x.n, x.c)}</span>`;
    },
    icons: { pal: PAL2, current: (p) => pickFor("flip7", PAL2, p.id), render: (x) => tk(x.n, x.c) },
    colorOf: (id) => pickFor("flip7", PAL2, id).c,
    logo: () => `<div class="lg-flip7">${tk(7, "#E63946", "big")}<span>Flip&nbsp;7</span></div>`,
    header: () => `<div class="f7-hero" aria-hidden="true">${tk(1, "#2B2D42", "h1")}${tk(4, "#1C7ED6", "h2")}${tk(7, "#E63946", "h3")}${tk(10, "#C2A100", "h4")}${tk(12, "#1F8A70", "h5")}</div><h1 class="g-title">Flip 7</h1><p class="g-sub">Wer zuerst 200 Punkte hat, beendet das Spiel</p>`,
    extraTiles: (st, T) => [T("Meiste \u201EFlip 7!\u201C", "f7", (v) => `${v}\xD7`, { filter: (s) => s.f7 > 0 }), T("Meiste Nullrunden", "busts", (v) => `${v}\xD7`, { filter: (s) => s.busts > 0, note: "Runden mit 0 Punkten" })],
    extraCols: [{ key: "f7", label: "Flip 7!" }],
    moreStats: (st) => `<h3 class="sub-h">Nullrunden (ausgeschieden)</h3>${barChart(qual(st).filter((s) => s.rounds).sort((a, b) => b.busts / b.rounds - a.busts / a.rounds).map((s) => ({ label: s.name, value: s.busts / s.rounds * 100, note: `${s.busts} von ${s.rounds} Runden`, color: pickFor("flip7", PAL2, s.id).c })), { unit: " %", digits: 0 })}`
  });

  // js/games/feuilles.js
  var PAL3 = [
    { n: 1, c: "#4F7A3A" },
    { n: 13, c: "#C4572A" },
    { n: 7, c: "#C89416" },
    { n: 4, c: "#8C2F39" },
    { n: 10, c: "#2F6D6A" },
    { n: 2, c: "#7A5C99" },
    { n: 9, c: "#6B8E23" },
    { n: 5, c: "#A0522D" },
    { n: 3, c: "#3E6B8A" },
    { n: 6, c: "#B8860B" },
    { n: 8, c: "#556B2F" },
    { n: 11, c: "#9E3D5A" },
    { n: 12, c: "#CC7722" }
  ];
  var leaf = (n, c, cls = "") => `<span class="lf ${cls}" style="--c:${c}"><svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 3C9 10 6 22 12 32c3 4 8 6 8 6s5-2 8-6c6-10 3-22-8-29z" fill="var(--c)"/><path d="M20 8v30" stroke="rgba(255,255,255,.5)" stroke-width="1.4"/></svg><b>${n}</b></span>`;
  var feuilles_default = makeRoundsGame({
    id: "feuilles",
    name: "13 Feuilles",
    theme: "theme-feuilles",
    themeColor: "#F1EBDD",
    dot: "#C4572A",
    lowWins: true,
    target: null,
    extra: "roundWinner",
    min: 3,
    max: 6,
    labels: { startHint: "Pro Runde: Wer alle Karten los ist, gewinnt die Runde. Die anderen z\xE4hlen die Zahlen auf ihren Restkarten. Am Ende gewinnt die niedrigste Summe.", roundHint: "Der Rundensieger bekommt automatisch 0 Punkte." },
    avatar: (p, size = "dot") => {
      const x = pickFor("feuilles", PAL3, p.id);
      return `<span class="av av-${size}" aria-hidden="true">${leaf(x.n, x.c)}</span>`;
    },
    icons: { pal: PAL3, current: (p) => pickFor("feuilles", PAL3, p.id), render: (x) => leaf(x.n, x.c) },
    colorOf: (id) => pickFor("feuilles", PAL3, id).c,
    logo: () => `<div class="lg-feuilles"><span class="n13">13</span>${leaf("", "#4F7A3A", "l1")}${leaf("", "#C4572A", "l2")}<span class="nm">Feuilles</span></div>`,
    header: () => `<div class="fe-leaves" aria-hidden="true">${[1, 4, 7, 10, 13].map((n, i) => leaf(n, PAL3[i].c, `fl${i}`)).join("")}</div><h1 class="g-title"><span>13</span> Feuilles</h1><p class="g-sub">Werde deine Karten los</p>`,
    extraTiles: (st, T) => [T("Meiste Rundensiege", "rwins", (v) => v, { filter: (s) => s.rwins > 0 }), T("Beste Rundensieg-Quote", "rwRate", fmtPct, { filter: (s) => s.rounds >= 5, note: "ab 5 Runden" })],
    extraCols: [{ key: "rwins", label: "Rundensiege" }],
    moreStats: (st) => `<h3 class="sub-h">Rundensieg-Quote</h3>${barChart(qual(st).filter((s) => s.rounds).sort((a, b) => b.rwRate - a.rwRate).map((s) => ({ label: s.name, value: s.rwRate * 100, note: `${s.rwins} von ${s.rounds} Runden`, color: pickFor("feuilles", PAL3, s.id).c })), { unit: " %", digits: 0 })}`
  });

  // js/games/wins.js
  function makeWinsGame(def) {
    const g2 = { ...def };
    const view3 = { variant: "all" };
    const vName = (k) => (def.variants || []).find(([v]) => v === k)?.[1] || "";
    const filterBar3 = () => def.variants ? `<div class="filters">${seg("variant", [["all", "Alle"], ...def.variants], view3.variant)}</div>` : "";
    const bind = (el, redraw) => $$('[data-seg="variant"]', el).forEach((s) => s.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (b) {
        view3.variant = b.dataset.v;
        redraw();
      }
    }));
    const list2 = () => matchesOf(def.id, (m) => view3.variant === "all" || m.variant === view3.variant);
    function stats2(ms) {
      var _a;
      const st = perPlayer(ms);
      for (const s of st) {
        s.teamWins = 0;
        s.soloWins = 0;
        s.teamGames = 0;
        s.partners = {};
        for (const { m, won } of s.results) {
          const team = (m.teams || []).find((t) => t.includes(s.id));
          if (m.mode === "teams" && team) {
            s.teamGames++;
            if (won) s.teamWins++;
            for (const mate of team) if (mate !== s.id) {
              const p = (_a = s.partners)[mate] || (_a[mate] = { id: mate, name: playerName(mate, m), games: 0, wins: 0 });
              p.games++;
              if (won) p.wins++;
            }
          } else if (won) s.soloWins++;
        }
        const pl = Object.values(s.partners).filter((p) => p.games);
        s.bestPartner = pl.length ? pl.sort((a, b) => b.wins / b.games - a.wins / a.games || b.games - a.games)[0] : null;
      }
      return st;
    }
    function dashboard3(el, ctx) {
      const ms = list2(), st = stats2(ms);
      const T = (title, key, fmt, opts = {}) => {
        const r = top(st, key, opts);
        return statTile(title, r ? fmt(r.value) : "\u2013", r ? whoList(g2, r.who) : '<span class="muted">noch niemand</span>', tileNote(st, key, opts.note));
      };
      if (!ms.length) {
        el.innerHTML = `${filterBar3()}${rulesPanel(g2, view3.variant)}<div class="empty-state panel"><p>Noch keine Partie${view3.variant !== "all" ? ` in ${esc(vName(view3.variant))}` : ""}.</p><button class="btn btn-primary" type="button" data-new>Sieg eintragen</button></div>`;
        $("[data-new]", el).onclick = () => ctx.go("neu");
        bind(el, () => dashboard3(el, ctx));
        return;
      }
      const tiles = [
        T("Meiste Siege", "wins", (v) => v),
        T("Beste Siegquote", "rate", fmtPct, { min: 3, note: "ab 3 Partien" }),
        T("Meiste Partien", "games", (v) => v),
        T("L\xE4ngste Siegesserie", "streak", (v) => plural(v, "Sieg", "Siege"), { filter: (s) => s.streak > 0 }),
        ...def.teams ? [T("Meiste Teamsiege", "teamWins", (v) => v, { filter: (s) => s.teamWins > 0 }), T("Meiste Einzelsiege", "soloWins", (v) => v, { filter: (s) => s.soloWins > 0 })] : []
      ];
      const recent = [...ms].reverse().slice(0, 4);
      el.innerHTML = `${filterBar3()}${rulesPanel(g2, view3.variant)}<div class="stats-grid">${tiles.join("")}</div>
      <section class="panel"><h2 class="panel-title">Zuletzt gewonnen</h2>${recent.map(line2).join("")}<button class="btn btn-ghost wide" type="button" data-all>Alle Partien</button></section>`;
      $("[data-all]", el).onclick = () => ctx.go("verlauf");
      bind(el, () => dashboard3(el, ctx));
    }
    function line2(m) {
      const w = m.winners || [];
      const teamTxt = m.mode === "teams" && m.teams?.length ? `<div class="teams-line">${m.teams.map((t) => `<span class="team ${t.every((p) => w.includes(p)) ? "win" : ""}">${t.map((p) => `${g2.avatar({ id: p, name: playerName(p, m) }, "mini")}${esc(playerName(p, m))}`).join(" + ")}</span>`).join('<span class="vs">vs</span>')}</div>` : "";
      return `<div class="mini-hist"><span class="hist-date">${fmtDate(m.date)}${m.variant ? ` \xB7 ${esc(vName(m.variant))}` : ""}</span>
      ${def.bigWinner && w.length ? `<div class="winbig">${w.map((p) => g2.avatar({ id: p, name: playerName(p, m) }, "xl")).join("")}<p><b>${esc(w.map((p) => playerName(p, m)).join(" & "))}</b> ${w.length > 1 ? "gewinnen" : "gewinnt"}</p></div>` : `<p class="winline">${def.winIconSmall || "\u{1F3C6}"} <b>${esc(w.map((p) => playerName(p, m)).join(" & "))}</b> ${w.length > 1 ? "gewinnen" : "gewinnt"}</p>`}
      ${teamTxt || `<p class="others">${m.players.filter((p) => !w.includes(p)).map((p) => `${g2.avatar({ id: p, name: playerName(p, m) }, "mini")}${esc(playerName(p, m))}`).join(" \xB7 ")}</p>`}</div>`;
    }
    let editing3 = null;
    function neu2(el, ctx) {
      const e = editing3;
      editing3 = null;
      const S = {
        id: e?.id,
        created: e?.created,
        date: e?.date || today(),
        variant: e?.variant || (def.variants ? view3.variant !== "all" ? view3.variant : def.variants[0][0] : null),
        sel: new Set(e?.players || []),
        mode: e?.mode || "teams",
        team: {},
        winner: e?.winners?.length ? e.mode === "teams" ? `t${(e.teams || []).findIndex((t) => t.includes(e.winners[0]))}` : e.winners[0] : null
      };
      (e?.teams || []).forEach((t, i) => t.forEach((p) => S.team[p] = i));
      el.innerHTML = `${rulesPanel(g2, S.variant)}<section class="panel">
        <div class="setup-grid">
          <label class="field"><span>Gespielt am</span><input type="date" id="wDate" value="${S.date}"></label>
          ${def.variants ? `<div><span class="field-label">Variante</span>${seg("wv", def.variants, S.variant)}</div>` : ""}
        </div>
      </section>
      <section class="panel" id="wPick"></section>
      ${def.teams ? '<section class="panel" id="wTeams"></section>' : ""}
      <section class="panel" id="wWin"></section>
      <div class="save-wrap"><button class="btn btn-primary big" type="button" id="wSave">${S.id ? "\xC4nderungen speichern" : "Sieg speichern"}</button></div>`;
      playerPicker($("#wPick", el), { game: g2, selected: S.sel, min: def.min, max: def.max, onChange: () => {
        autoTeams();
        drawTeams();
        drawWin();
      } });
      $('[data-seg="wv"]', el)?.addEventListener("click", (ev) => {
        const b = ev.target.closest("button");
        if (!b) return;
        S.variant = b.dataset.v;
        $$('[data-seg="wv"] button', el).forEach((x) => x.setAttribute("aria-pressed", x === b));
        updateRules(el, g2, S.variant);
      });
      const ids = () => [...S.sel];
      const nTeams = () => Math.floor(ids().length / 2);
      const canTeams = () => def.teams && ids().length >= 4 && ids().length % 2 === 0;
      function autoTeams() {
        if (!canTeams()) return;
        const n = nTeams(), cnt = Array(n).fill(0);
        ids().forEach((p) => {
          if (S.team[p] != null && S.team[p] < n && cnt[S.team[p]] < 2) cnt[S.team[p]]++;
          else S.team[p] = null;
        });
        ids().forEach((p) => {
          if (S.team[p] == null) {
            const t = cnt.findIndex((c) => c < 2);
            S.team[p] = t;
            cnt[t]++;
          }
        });
        Object.keys(S.team).forEach((p) => {
          if (!S.sel.has(p)) delete S.team[p];
        });
      }
      const effMode = () => canTeams() ? S.mode : "ffa";
      const teamName = (i) => `Team ${"ABC"[i]}`;
      function drawTeams() {
        const box = $("#wTeams", el);
        if (!box) return;
        if (ids().length < 2) {
          box.innerHTML = '<span class="field-label">Spielmodus</span><p class="hint">Erst Spieler w\xE4hlen.</p>';
          return;
        }
        box.innerHTML = `<span class="field-label">Spielmodus</span>${seg("wm", [["teams", "Teams"], ["ffa", "Jeder gegen jeden"]], effMode())}
        ${!canTeams() ? `<p class="hint">${ids().length % 2 ? "Ungerade Spielerzahl \u2013 es spielt jeder gegen jeden." : "Teams gibt es ab 4 Spielern."}</p>` : ""}
        ${effMode() === "teams" ? `<div class="team-grid">${ids().map((p) => `<div class="team-row"><span class="who">${g2.avatar({ id: p, name: playerName(p) }, "dot")}${esc(playerName(p))}</span>
          <span class="team-btns">${Array.from({ length: nTeams() }, (_, i) => `<button type="button" class="tbtn t${i}" data-p="${p}" data-t="${i}" aria-pressed="${S.team[p] === i}">${"ABC"[i]}</button>`).join("")}</span></div>`).join("")}</div>` : ""}`;
        $('[data-seg="wm"]', box)?.addEventListener("click", (ev) => {
          const b = ev.target.closest("button");
          if (!b || !canTeams()) return;
          S.mode = b.dataset.v;
          S.winner = null;
          drawTeams();
          drawWin();
        });
        $$(".tbtn", box).forEach((b) => b.addEventListener("click", () => {
          S.team[b.dataset.p] = +b.dataset.t;
          S.winner = null;
          drawTeams();
          drawWin();
        }));
      }
      function teams() {
        const n = nTeams();
        return Array.from({ length: n }, (_, i) => ids().filter((p) => S.team[p] === i));
      }
      function drawWin() {
        const box = $("#wWin", el);
        if (ids().length < def.min) {
          box.innerHTML = '<span class="field-label">Wer hat gewonnen?</span><p class="hint">Erst Spieler w\xE4hlen.</p>';
          return;
        }
        if (effMode() === "teams") {
          box.innerHTML = `<span class="field-label">Welches Team hat gewonnen?</span><div class="win-teams">${teams().map((t, i) => `<button type="button" class="win-team t${i}" data-w="t${i}" aria-pressed="${S.winner === `t${i}`}"><span class="tn">${teamName(i)}</span>${t.map((p) => `<span class="who">${g2.avatar({ id: p, name: playerName(p) }, "dot")}${esc(playerName(p))}</span>`).join("")}</button>`).join("")}</div>`;
        } else {
          box.innerHTML = `<span class="field-label">Wer hat gewonnen?</span><div class="chips">${ids().map((p) => `<button type="button" class="chip" data-w="${p}" aria-pressed="${S.winner === p}">${g2.avatar({ id: p, name: playerName(p) }, "dot")}<span>${esc(playerName(p))}</span></button>`).join("")}</div>
          ${def.bigWinner && S.winner ? `<div class="winbig preview">${g2.avatar({ id: S.winner, name: playerName(S.winner) }, "xl")}<p><b>${esc(playerName(S.winner))}</b> gewinnt</p></div>` : ""}`;
        }
        $$("[data-w]", box).forEach((b) => b.addEventListener("click", () => {
          S.winner = b.dataset.w;
          drawWin();
        }));
      }
      autoTeams();
      drawTeams();
      drawWin();
      $("#wSave", el).onclick = async () => {
        if (ids().length < def.min) return toast(`W\xE4hle mindestens ${def.min} Spieler.`);
        if (!S.winner) return toast("W\xE4hle, wer gewonnen hat.");
        const mode = effMode();
        if (mode === "teams" && teams().some((t) => t.length !== 2)) return toast("Jedes Team braucht genau zwei Spieler.");
        const winners = mode === "teams" ? teams()[+S.winner.slice(1)] : [S.winner];
        if (!winners?.length) return toast("W\xE4hle, wer gewonnen hat.");
        const m = {
          id: S.id,
          created: S.created,
          game: def.id,
          date: $("#wDate", el).value || today(),
          players: ids(),
          winners,
          ...def.variants ? { variant: S.variant } : {},
          ...def.teams ? { mode, teams: mode === "teams" ? teams() : [] } : {},
          tags: [...def.variants ? [vName(S.variant)] : [], ...def.teams ? [mode === "teams" ? "Teams" : "Jeder gegen jeden"] : [], plural(ids().length, "Spieler", "Spieler")]
        };
        try {
          await saveMatch(m);
          toast(`<b>Gespeichert.</b> Gl\xFCckwunsch, ${esc(winners.map((p) => playerName(p)).join(" & "))}!`, { icon: def.bigWinner ? g2.avatar({ id: winners[0], name: playerName(winners[0]) }, "big") : def.winIcon?.() || "" });
          ctx.go("dashboard");
        } catch (err) {
          toast(esc(err.message));
        }
      };
    }
    function statistik3(el, ctx) {
      const ms = list2(), st = stats2(ms);
      if (!ms.length) {
        el.innerHTML = `${filterBar3()}<div class="empty-state panel"><p>Noch keine Partien in dieser Auswahl.</p></div>`;
        bind(el, () => statistik3(el, ctx));
        return;
      }
      const cols = [
        { key: "games", label: "Partien" },
        { key: "wins", label: "Siege" },
        { key: "rate", label: "Quote", fmt: fmtPct },
        { key: "streak", label: "Serie" },
        ...def.teams ? [{ key: "teamWins", label: "Team" }, { key: "soloWins", label: "Einzel" }] : []
      ];
      const ids = [...new Set(ms.flatMap((m) => m.players))];
      const series = ids.map((id) => {
        let c = 0;
        const pts = [];
        ms.forEach((m, i) => {
          if (m.players.includes(id)) {
            if (m.winners.includes(id)) c++;
            pts.push({ i, y: c, label: fmtDate(m.date, { day: "2-digit", month: "2-digit" }) + " \xB7 Siege:" });
          }
        });
        return { name: playerName(id, ms.find((m) => m.players.includes(id))), color: def.colorOf(id), points: pts };
      });
      const byN = {};
      ms.forEach((m) => m.players.forEach((p) => {
        var _a;
        const k = m.players.length;
        const o = (_a = byN[p] || (byN[p] = {}))[k] || (_a[k] = { g: 0, w: 0 });
        o.g++;
        if (m.winners.includes(p)) o.w++;
      }));
      const sizes = [...new Set(ms.map((m) => m.players.length))].sort();
      const more = `
      <h3 class="sub-h">Siege im Zeitverlauf</h3>${lineChart(series, { yLabel: "Siege gesamt", xLabels: ms.map((m) => fmtDate(m.date, { day: "2-digit", month: "2-digit" })) })}
      <h3 class="sub-h">Siegquote nach Spielerzahl</h3><div class="table-wrap"><table class="lb"><thead><tr><th class="l">Spieler</th>${sizes.map((n) => `<th>${n} Sp.</th>`).join("")}</tr></thead>
        <tbody>${st.map((s) => `<tr><td class="l">${g2.avatar(s, "mini")}<span class="nm">${esc(s.name)}</span></td>${sizes.map((n) => {
        const o = byN[s.id]?.[n];
        return `<td>${o ? `${o.g >= 3 ? fmtPct(o.w / o.g) : "\u2013"}<small> (${o.g})</small>` : "\u2013"}</td>`;
      }).join("")}</tr>`).join("")}</tbody></table></div>
      ${def.teams ? `<h3 class="sub-h">Bester Partner</h3><ul class="kings">${st.filter((s) => s.bestPartner).map((s) => `<li><span class="who">${g2.avatar(s, "mini")}${esc(s.name)}</span><span class="k-cat">mit</span><span class="who">${g2.avatar(s.bestPartner, "mini")}${esc(s.bestPartner.name)}</span><b>${s.bestPartner.wins}/${s.bestPartner.games}</b></li>`).join("") || '<li class="muted">Noch keine Teamspiele.</li>'}</ul>` : ""}
      ${def.variants && view3.variant === "all" ? `<h3 class="sub-h">Siege je Variante</h3>${variantTable(ms, st)}` : ""}
      <h3 class="sub-h">Kopf an Kopf</h3><div id="h2h"></div>`;
      el.innerHTML = `${filterBar3()}
      <section class="panel"><h2 class="panel-title">Rangliste</h2>${leaderboard(g2, st, cols)}</section>
      <section class="panel"><h2 class="panel-title">Siegquote</h2>${barChart([...qual(st)].sort((a, b) => b.rate - a.rate).map((s) => ({ label: s.name, value: s.rate * 100, icon: g2.avatar(s, "mini"), color: def.colorOf(s.id), note: `${s.wins} von ${s.games}` })), { unit: " %", digits: 0, max: 100 })}</section>
      <section class="panel">${details("Mehr Statistiken", more)}</section>`;
      bind(el, () => statistik3(el, ctx));
      h2hBlock($("#h2h", el), g2, ms);
    }
    function variantTable(ms, st) {
      return `<div class="table-wrap"><table class="lb"><thead><tr><th class="l">Spieler</th>${def.variants.map(([, n]) => `<th>${esc(n)}</th>`).join("")}</tr></thead><tbody>
      ${st.map((s) => `<tr><td class="l">${g2.avatar(s, "mini")}<span class="nm">${esc(s.name)}</span></td>${def.variants.map(([v]) => {
        const mm = ms.filter((m) => m.variant === v && m.players.includes(s.id));
        return `<td>${mm.length ? `${mm.filter((m) => m.winners.includes(s.id)).length}<small> / ${mm.length}</small>` : "\u2013"}</td>`;
      }).join("")}</tr>`).join("")}</tbody></table></div>`;
    }
    function verlauf3(el, ctx) {
      historyList(el, ctx, { matches: matchesOf(def.id), line: line2, onEdit: (m) => {
        editing3 = m;
        ctx.go("neu");
      } });
    }
    g2.tabs = { dashboard: dashboard3, neu: neu2, statistik: statistik3, verlauf: verlauf3 };
    return g2;
  }

  // js/games/virus.js
  var PAL4 = [
    { c: "#E63946", e: "grin" },
    { c: "#2F7DF6", e: "wink" },
    { c: "#22A45D", e: "o" },
    { c: "#F5B700", e: "grin" },
    { c: "#8B3FD9", e: "wink" },
    { c: "#FF7A1A", e: "o" },
    { c: "#14B8A6", e: "grin" },
    { c: "#E64CA0", e: "wink" },
    { c: "#E63946", e: "o" },
    { c: "#2F7DF6", e: "grin" },
    { c: "#22A45D", e: "wink" },
    { c: "#F5B700", e: "o" },
    { c: "#8B3FD9", e: "grin" },
    { c: "#7A4A2A", e: "wink" },
    { c: "#4B5563", e: "o" },
    { c: "#84CC16", e: "grin" }
  ];
  function blob(c, e = "grin", cls = "") {
    const spikes = Array.from({ length: 9 }, (_, i) => {
      const a = i / 9 * Math.PI * 2, x1 = 20 + Math.cos(a) * 12, y1 = 21 + Math.sin(a) * 12, x2 = 20 + Math.cos(a) * 17.5, y2 = 21 + Math.sin(a) * 17.5;
      return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/><circle cx="${x2.toFixed(1)}" cy="${y2.toFixed(1)}" r="2.3"/>`;
    }).join("");
    const eyes = e === "wink" ? '<circle cx="15.5" cy="19" r="2.4" fill="#fff"/><circle cx="15.8" cy="19.3" r="1.2" fill="#1b1b1b"/><path d="M22 19h5" stroke="#1b1b1b" stroke-width="1.8" stroke-linecap="round"/>' : '<circle cx="15.5" cy="19" r="2.6" fill="#fff"/><circle cx="24.5" cy="19" r="2.6" fill="#fff"/><circle cx="16" cy="19.4" r="1.3" fill="#1b1b1b"/><circle cx="25" cy="19.4" r="1.3" fill="#1b1b1b"/>';
    const mouth = e === "o" ? '<ellipse cx="20" cy="26" rx="2.2" ry="2.6" fill="#1b1b1b"/>' : '<path d="M15.5 24.5q4.5 4 9 0" stroke="#1b1b1b" stroke-width="1.8" fill="none" stroke-linecap="round"/>';
    return `<svg class="vb ${cls}" viewBox="0 0 40 42" aria-hidden="true"><g stroke="${c}" stroke-width="2.2" fill="${c}">${spikes}</g><circle cx="20" cy="21" r="12.5" fill="${c}"/><ellipse cx="16" cy="15" rx="4" ry="2.2" fill="#fff" opacity=".35"/>${eyes}${mouth}</svg>`;
  }
  var virus_default = makeWinsGame({
    id: "virus",
    name: "Virus!",
    theme: "theme-virus",
    themeColor: "#F4F1FF",
    dot: "#8B3FD9",
    min: 2,
    max: 6,
    avatar: (p, size = "dot") => {
      const x = pickFor("virus", PAL4, p.id);
      return `<span class="av av-${size}" aria-hidden="true">${blob(x.c, x.e)}</span>`;
    },
    icons: { pal: PAL4, current: (p) => pickFor("virus", PAL4, p.id), render: (x) => blob(x.c, x.e) },
    colorOf: (id) => pickFor("virus", PAL4, id).c,
    winIconSmall: "\u{1F9A0}",
    bigWinner: true,
    winIcon: () => blob("#22A45D", "grin", "toast-ic"),
    logo: () => `<div class="lg-virus">${blob("#E63946", "grin", "b1")}${blob("#2F7DF6", "wink", "b2")}${blob("#22A45D", "o", "b3")}${blob("#F5B700", "grin", "b4")}<span>Virus!</span></div>`,
    header: () => `<div class="vi-hero" aria-hidden="true">${blob("#E63946", "grin", "h1")}${blob("#2F7DF6", "wink", "h2")}${blob("#22A45D", "o", "h3")}${blob("#F5B700", "grin", "h4")}${blob("#8B3FD9", "wink", "h5")}</div><h1 class="g-title">Virus!</h1><p class="g-sub">Wer zuerst vier gesunde Organe hat, gewinnt</p>`
  });

  // js/games/dog.js
  var PAL5 = [
    { c: "#D62828", n: "Rot" },
    { c: "#1D4ED8", n: "Blau" },
    { c: "#15803D", n: "Gr\xFCn" },
    { c: "#EAB308", n: "Gelb" },
    { c: "#F1EFEA", n: "Wei\xDF" },
    { c: "#27272A", n: "Schwarz" },
    { c: "#EA580C", n: "Orange" },
    { c: "#7C3AED", n: "Lila" },
    { c: "#EC4899", n: "Pink" },
    { c: "#0D9488", n: "T\xFCrkis" },
    { c: "#38BDF8", n: "Hellblau" },
    { c: "#92400E", n: "Braun" },
    { c: "#9CA3AF", n: "Grau" },
    { c: "#1E3A8A", n: "Dunkelblau" },
    { c: "#84CC16", n: "Hellgr\xFCn" }
  ];
  var marble = (c, cls = "") => `<span class="marble ${cls}" style="--c:${c}"></span>`;
  var paw = `<svg viewBox="0 0 32 32" aria-hidden="true" class="paw"><ellipse cx="16" cy="21" rx="7" ry="6"/><ellipse cx="8" cy="13" rx="3" ry="4"/><ellipse cx="13.5" cy="8.5" rx="3" ry="4"/><ellipse cx="18.5" cy="8.5" rx="3" ry="4"/><ellipse cx="24" cy="13" rx="3" ry="4"/></svg>`;
  var dog_default = makeWinsGame({
    id: "dog",
    name: "Dogs",
    theme: "theme-dog",
    themeColor: "#EBDCC3",
    dot: "#1D4ED8",
    min: 2,
    max: 6,
    teams: true,
    variants: [["royal", "Dog Royal"], ["backdog", "Backdog"], ["agent", "Agent Dog"]],
    avatar: (p, size = "dot") => `<span class="av av-${size}" aria-hidden="true">${marble(pickFor("dog", PAL5, p.id).c)}</span>`,
    icons: { pal: PAL5, current: (p) => pickFor("dog", PAL5, p.id), render: (x) => marble(x.c) },
    colorOf: (id) => {
      const c = pickFor("dog", PAL5, id).c;
      return c === "#F1EFEA" ? "#A8A29E" : c;
    },
    winIconSmall: "\u{1F43E}",
    winIcon: () => paw,
    logo: () => `<div class="lg-dog"><div class="track">${["#D62828", "#1D4ED8", "#15803D", "#EAB308"].map((c) => marble(c)).join("")}</div>${paw}<span>Dogs</span></div>`,
    header: () => `<div class="dg-board" aria-hidden="true">${Array.from({ length: 14 }, (_, i) => `<i class="hole ${i % 4 === 1 ? "on" : ""}" style="${i % 4 === 1 ? `--c:${PAL5[(i >> 2) % 4].c}` : ""}"></i>`).join("")}</div><h1 class="g-title">Dogs</h1><p class="g-sub">Dog Royal \xB7 Backdog \xB7 Agent Dog</p>`
  });

  // js/games/wizard.js
  var PAL6 = [
    { c: "#D7263D" },
    { c: "#2F7DE1" },
    { c: "#22A05A" },
    { c: "#E8B008" },
    { c: "#9B5DE5" },
    { c: "#F28C28" },
    { c: "#17B3B3" },
    { c: "#E05BA8" },
    { c: "#7A4A2A" },
    { c: "#4B5563" },
    { c: "#84CC16" },
    { c: "#1E3A8A" },
    { c: "#B91C1C" },
    { c: "#F472B6" },
    { c: "#0EA5E9" },
    { c: "#FACC15" }
  ];
  var hat = (c, cls = "") => `<svg class="wz-hat ${cls}" viewBox="0 0 40 40" aria-hidden="true"><path d="M20 3 C 24 12, 28 22, 31 30 L 9 30 C 13 22, 15 12, 20 3 Z" fill="${c}"/><path d="M20 3 C 22 9 25 12 30 13" stroke="${c}" stroke-width="3" fill="none" stroke-linecap="round"/><ellipse cx="20" cy="31" rx="16" ry="4.5" fill="${c}"/><ellipse cx="20" cy="30" rx="16" ry="4" fill="rgba(0,0,0,.18)"/><path d="M18 16l1.2 2.6 2.8.3-2.1 1.9.6 2.8L18 22.2l-2.5 1.4.6-2.8-2.1-1.9 2.8-.3z" fill="#FFE9A8"/><circle cx="24" cy="24" r="1.2" fill="#FFE9A8"/><circle cx="14" cy="11" r=".9" fill="#FFE9A8"/></svg>`;
  var card2 = (c, sym, cls = "") => `<span class="wz-card ${cls}" style="--c:${c}"><b>${sym}</b></span>`;
  var wizard_default = makeRoundsGame({
    id: "wizard",
    name: "Wizard",
    theme: "theme-wizard",
    themeColor: "#1E2140",
    dot: "#E8C46A",
    lowWins: false,
    target: null,
    extra: "wizard",
    min: 3,
    max: 6,
    maxRounds: (n) => Math.floor(60 / n),
    labels: { startHint: "Gespielt wird mit 60 Karten: bei 3 Spielern 20 Runden, bei 4 Spielern 15, bei 5 Spielern 12, bei 6 Spielern 10. Pro Runde Ansage und Stiche eintragen \u2013 die Punkte rechnet die App.", roundHint: "Richtig angesagt: 20 Punkte + 10 je Stich. Daneben: \u221210 je Stich Abweichung." },
    avatar: (p, size = "dot") => `<span class="av av-${size}" aria-hidden="true">${hat(pickFor("wizard", PAL6, p.id).c)}</span>`,
    icons: { pal: PAL6, current: (p) => pickFor("wizard", PAL6, p.id), render: (x) => hat(x.c) },
    colorOf: (id) => pickFor("wizard", PAL6, id).c,
    logo: () => `<div class="lg-wizard"><span class="moon"></span>${card2("#D7263D", "\u2605", "c1")}${card2("#2F7DE1", "Z", "c2")}${card2("#22A05A", "\u2605", "c3")}<span class="nm">Wizard</span></div>`,
    header: () => `<div class="wz-sky" aria-hidden="true"></div><div class="wz-fan" aria-hidden="true">${card2("#D7263D", "\u2605", "f1")}${card2("#2F7DE1", "Z", "f2")}${card2("#E8B008", "N", "f3")}${card2("#22A05A", "\u2605", "f4")}</div><h1 class="g-title">Wizard</h1><p class="g-sub">Sag an, wie viele Stiche du machst</p>`,
    winIcon: () => hat("#E8C46A", "toast-ic"),
    extraTiles: (st, T) => [T("Beste Trefferquote", "hitRate", fmtPct, { filter: (s) => s.rounds >= 10, note: "richtige Ansagen, ab 10 Runden" }), T("L\xE4ngste Trefferserie", "hitBest", (v) => `${v} Runden`, { filter: (s) => s.hitBest > 0 })],
    extraCols: [{ key: "hitRate", label: "Treffer", fmt: fmtPct }],
    moreStats: (st) => `<h3 class="sub-h">Trefferquote (richtige Ansagen)</h3>${barChart(qual(st).filter((s) => s.hitRate != null).sort((a, b) => b.hitRate - a.hitRate).map((s) => ({ label: s.name, value: s.hitRate * 100, note: `${s.hits} von ${s.rounds} Runden`, color: pickFor("wizard", PAL6, s.id).c })), { unit: " %", digits: 0, max: 100 })}
    <h3 class="sub-h">\xD8 Ansage pro Runde</h3>${barChart(qual(st).filter((s) => s.avgBid != null).sort((a, b) => b.avgBid - a.avgBid).map((s) => ({ label: s.name, value: s.avgBid, note: "wer mutig ansagt", color: pickFor("wizard", PAL6, s.id).c })))}`
  });

  // js/games/scores.js
  function makeScoreGame(def) {
    const g2 = { ...def };
    const view3 = { variant: "all" };
    const vName = (k) => (def.variants || []).find(([v]) => v === k)?.[1] || "";
    const awardsOf = (v) => def.awards?.[v] || [];
    const vOf = (m) => def.variantOf ? def.variantOf(m) : m?.variant;
    const CN = def.counters || null;
    const cnOn = (v) => !!CN && CN.variants.includes(v);
    const SH = def.sheet || null;
    const shOn = (v) => !!SH && SH.variants.includes(v);
    view3.src = "all";
    view3.mode = def.modes ? def.modes[0][0] : null;
    const soloMode = () => !!def.modes && view3.mode === "solo";
    const modeBar = () => def.modes ? `<div class="filters ct-modes">${seg("mode", def.modes, view3.mode, "seg-big")}</div>` : "";
    const filterBar3 = () => {
      const parts = [!soloMode() && def.variants ? seg("variant", [["all", "Alle"], ...def.variants], view3.variant) : "", !soloMode() && def.sources ? seg("src", def.sources, view3.src) : ""].filter(Boolean);
      return modeBar() + (parts.length ? `<div class="filters">${parts.join("")}</div>` : "");
    };
    const bind = (el, redraw) => $$('[data-seg="variant"], [data-seg="src"], [data-seg="mode"]', el).forEach((s) => s.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (b) {
        view3[s.dataset.seg] = b.dataset.v;
        redraw();
      }
    }));
    const soloApi = (el, again) => ({ bar: filterBar3(), modeBar: modeBar(), bind: (e2, r) => bind(e2, r), again });
    const list2 = () => matchesOf(def.id, (m) => (!def.isSolo || !def.isSolo(m)) && (view3.variant === "all" || vOf(m) === view3.variant) && (!def.sourceOf || view3.src === "all" || def.sourceOf(m) === view3.src));
    const unit = def.unit || "Punkte";
    const theme = (v) => {
      if (def.variantTheme) {
        if (v && v !== "all") document.body.dataset.variant = v;
        else delete document.body.dataset.variant;
      }
    };
    function stats2(ms) {
      const st = perPlayer(ms);
      for (const s of st) {
        s.awards = {};
        for (const { m } of s.results) for (const [k, who2] of Object.entries(m.awards || {})) if (who2 === s.id) s.awards[k] = (s.awards[k] || 0) + 1;
        s.awardTotal = Object.values(s.awards).reduce((a, b) => a + b, 0);
        const gaps = s.results.filter((r) => r.total != null).map((r) => Math.max(...Object.values(r.m.totals)) - r.total);
        s.gap = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null;
      }
      def.statsExtra?.(st, ms);
      return st;
    }
    function dashboard3(el, ctx) {
      if (soloMode()) return def.solo.dashboard(el, ctx, soloApi(el, () => dashboard3(el, ctx)));
      theme(view3.variant);
      const ms = list2(), st = stats2(ms);
      if (!ms.length) {
        el.innerHTML = `${filterBar3()}${rulesPanel(g2, view3.variant)}<div class="empty-state panel"><p>Noch keine Partie${view3.variant !== "all" ? ` in ${esc(vName(view3.variant))}` : ""}${view3.src !== "all" && def.sources ? ` (${esc(def.sources.find(([k]) => k === view3.src)?.[1] || "")})` : ""}.</p><button class="btn btn-primary" type="button" data-new>Partie eintragen</button></div>${def.emptyExtra ? def.emptyExtra() : ""}`;
        $("[data-new]", el).onclick = () => ctx.go("neu");
        bind(el, () => dashboard3(el, ctx));
        return;
      }
      const T = (title, key, fmt, opts = {}) => {
        const r = top(st, key, opts);
        return statTile(title, r ? fmt(r.value) : "\u2013", r ? whoList(g2, r.who) : '<span class="muted">noch niemand</span>', tileNote(st, key, opts.note));
      };
      const tiles = [
        T("Meiste Siege", "wins", (v) => v),
        T("Beste Siegquote", "rate", fmtPct, { min: 3, note: "ab 3 Partien" }),
        T(`Bester \xD8`, "avg", (v) => fmtNum(v), { note: unit }),
        T("Rekord", "best", (v) => fmtNum(v, 0), { note: unit }),
        T("Meiste Partien", "games", (v) => v),
        T("L\xE4ngste Siegesserie", "streak", (v) => plural(v, "Sieg", "Siege"), { filter: (s) => s.streak > 0 }),
        ...def.extraTiles ? def.extraTiles(st, T, ms) : []
      ];
      const recent = [...ms].reverse().slice(0, 3);
      el.innerHTML = `${filterBar3()}${rulesPanel(g2, view3.variant)}<div class="stats-grid">${tiles.join("")}</div>${def.dashExtra ? def.dashExtra(ms, st) : ""}
      <section class="panel"><h2 class="panel-title">Zuletzt gespielt</h2>${def.recentNote ? def.recentNote(ms) : ""}${recent.map((m) => `<div class="mini-hist"><span class="hist-date">${fmtDate(m.date)}${vOf(m) ? ` \xB7 ${esc(vName(vOf(m)))}` : ""}</span>${rankedLine(g2, m)}${def.lineExtra ? def.lineExtra(m) : ""}</div>`).join("")}
      <button class="btn btn-ghost wide" type="button" data-all>Alle Partien</button></section>`;
      $("[data-all]", el).onclick = () => ctx.go("verlauf");
      bind(el, () => dashboard3(el, ctx));
    }
    let editing3 = null;
    function neu2(el, ctx) {
      const e = editing3;
      editing3 = null;
      const S = {
        id: e?.id,
        created: e?.created,
        date: e?.date || today(),
        variant: vOf(e) || (def.variants ? view3.variant !== "all" ? view3.variant : def.variants[0][0] : null),
        sel: new Set(e?.players || []),
        pts: { ...e?.totals || {} },
        awards: { ...e?.awards || {} },
        tie: e?.winners?.length > 1 ? "shared" : e?.winners?.[0] || null,
        cnt: CN ? JSON.parse(JSON.stringify(CN.get(e) || {})) : {},
        end: CN && e ? CN.endOf(e) : "sp",
        sh: SH ? SH.get(e) : null,
        shMode: SH && e && shOn(vOf(e)) && !SH.has(e) ? "sum" : "detail"
      };
      const byTiles = () => shOn(S.variant) && S.shMode === "detail";
      theme(S.variant);
      el.innerHTML = `${rulesPanel(g2, S.variant)}${def.neuNote ? def.neuNote(e) : ""}<section class="panel"><div class="setup-grid">
        <label class="field"><span>Gespielt am</span><input type="date" id="sDate" value="${S.date}"></label>
        ${def.variants ? `<div><span class="field-label">Variante</span>${seg("sv", def.variants, S.variant)}</div>` : ""}
      </div></section>
      <section class="panel" id="sPick"></section>
      <section class="panel" id="sPts"></section>
      <div class="save-wrap"><button class="btn btn-primary big" type="button" id="sSave">${S.id ? "\xC4nderungen speichern" : "Partie speichern"}</button></div>`;
      playerPicker($("#sPick", el), { game: g2, selected: S.sel, min: def.min, max: def.max, onChange: () => draw() });
      $('[data-seg="sv"]', el)?.addEventListener("click", (ev) => {
        const b = ev.target.closest("button");
        if (!b) return;
        S.variant = b.dataset.v;
        theme(S.variant);
        updateRules(el, g2, S.variant);
        $$('[data-seg="sv"] button', el).forEach((x) => x.setAttribute("aria-pressed", x === b));
        draw();
      });
      const ids = () => playersByCreated().filter((p) => S.sel.has(p.id)).map((p) => p.id).concat([...S.sel].filter((id) => !playersByCreated().some((p) => p.id === id)));
      const byBag = () => cnOn(S.variant) && S.end === "beutel";
      const score = (p) => byBag() ? CN.bal(S.cnt[p]) * 1e3 + (+S.pts[p] || 0) : +S.pts[p] || 0;
      function leaders() {
        if (byBag() && Math.max(...ids().map((p) => CN.bal(S.cnt[p]))) <= 0) return [];
        const v = ids().map(score);
        const mx = Math.max(...v);
        return ids().filter((p) => score(p) === mx);
      }
      function draw() {
        const box = $("#sPts", el), P = ids();
        if (P.length < def.min) {
          box.innerHTML = `<span class="field-label">${esc(unit)}</span><p class="hint">W\xE4hle mindestens ${def.min} Spieler.</p>`;
          return;
        }
        const shBar = shOn(S.variant) ? `<div class="am-mode">${seg("shMode", SH.modes, S.shMode)}</div>` : "";
        const bindMode = () => $('[data-seg="shMode"]', box)?.addEventListener("click", (ev) => {
          const b = ev.target.closest("button");
          if (!b) return;
          S.shMode = b.dataset.v;
          draw();
        });
        if (byTiles()) {
          S.pts = SH.points(S.sh, P);
          S.awards = SH.awards(S.sh, P);
          box.innerHTML = `<h2 class="panel-title">${esc(unit)}</h2>${shBar}<div data-sheet></div><div id="sTie"></div>`;
          bindMode();
          SH.render($("[data-sheet]", box), { D: S.sh, P, name: (p) => playerName(p, e), avatar: (p, size) => g2.avatar({ id: p, name: playerName(p, e) }, size), change: draw });
          tie();
          return;
        }
        const aw = awardsOf(S.variant);
        box.innerHTML = `<h2 class="panel-title">${esc(unit)}</h2>${shBar}<div class="rinputs">${P.map((p) => `<div class="rin" data-p="${p}">
          <span class="rin-name">${g2.avatar({ id: p, name: playerName(p, e) }, "dot")}${esc(playerName(p, e))}</span>
          <span class="rin-num">${def.negative ? `<button type="button" class="pm" data-pm="${p}" aria-label="Vorzeichen umdrehen">\xB1</button>` : ""}<input type="${def.negative ? "text" : "number"}" inputmode="numeric" pattern="-?[0-9]*" data-pts="${p}" value="${S.pts[p] ?? ""}" placeholder="0" aria-label="${esc(unit)} ${esc(playerName(p, e))}"></span>
        </div>`).join("")}</div>
        ${def.hint ? `<p class="hint">${def.hint(S.variant)}</p>` : ""}
        ${cnOn(S.variant) ? `<div class="cn-box"><h3 class="sub-h">${esc(CN.title)}</h3><div class="cn-rows">${P.map((p) => `<div class="cn-row"><span class="rin-name">${g2.avatar({ id: p, name: playerName(p, e) }, "dot")}${esc(playerName(p, e))}</span>${CN.keys.map(([k, lab, cls]) => `<label class="cn-in ${cls}"><i aria-hidden="true"></i><span>${esc(lab)}</span><input type="number" inputmode="numeric" min="0" max="${CN.max || 99}" data-cn="${p}" data-k="${k}" value="${S.cnt[p]?.[k] ?? ""}" placeholder="0" aria-label="${esc(lab)} ${esc(playerName(p, e))}"></label>`).join("")}</div>`).join("")}</div>
          <p class="hint">${CN.hint}</p>
          <div class="cn-end"><span class="field-label">Spielende</span>${seg("cnEnd", CN.ends, S.end)}</div><p class="hint" id="cnEndHint">${CN.endHint(S.end)}</p></div>` : ""}
        ${aw.map((a) => `<div class="award"><span class="field-label">${esc(a)}</span><div class="chips" data-award="${esc(a)}">${P.map((p) => `<button type="button" class="chip" data-id="${p}" aria-pressed="${S.awards[a] === p}">${g2.avatar({ id: p, name: playerName(p, e) }, "mini")}<span>${esc(playerName(p, e))}</span></button>`).join("")}</div></div>`).join("")}
        <div id="sTie"></div>`;
        bindMode();
        $$("[data-pts]", box).forEach((i) => i.addEventListener("input", () => {
          S.pts[i.dataset.pts] = parseInt(i.value, 10);
          tie();
        }));
        $$("[data-cn]", box).forEach((i) => i.addEventListener("input", () => {
          const o = S.cnt[i.dataset.cn] || (S.cnt[i.dataset.cn] = {}), v = parseInt(i.value, 10);
          if (Number.isFinite(v) && v >= 0) o[i.dataset.k] = v;
          else delete o[i.dataset.k];
          tie();
        }));
        $('[data-seg="cnEnd"]', box)?.addEventListener("click", (ev) => {
          const b = ev.target.closest("button");
          if (!b) return;
          S.end = b.dataset.v;
          $$('[data-seg="cnEnd"] button', box).forEach((x) => x.setAttribute("aria-pressed", x === b));
          $("#cnEndHint", box).innerHTML = CN.endHint(S.end);
          tie();
        });
        $$("[data-pm]", box).forEach((b) => b.addEventListener("click", () => {
          const i = $(`[data-pts="${b.dataset.pm}"]`, box);
          const v = parseInt(i.value || "0", 10) || 0;
          i.value = v === 0 ? i.value.startsWith("-") ? "" : "-" : -v;
          S.pts[b.dataset.pm] = parseInt(i.value, 10);
          tie();
          i.focus();
        }));
        $$("[data-award]", box).forEach((c) => c.addEventListener("click", (ev) => {
          const b = ev.target.closest(".chip");
          if (!b) return;
          const a = c.dataset.award;
          S.awards[a] = S.awards[a] === b.dataset.id ? null : b.dataset.id;
          $$(".chip", c).forEach((x) => x.setAttribute("aria-pressed", S.awards[a] === x.dataset.id));
        }));
        tie();
      }
      function tie() {
        const box = $("#sTie", el);
        if (!box) return;
        const L = leaders(), any = ids().some((p) => S.pts[p]);
        if (byBag() && !L.length && any) {
          box.innerHTML = `<p class="notice cn-none">${CN.noWinner}</p>`;
          S.tie = null;
          return;
        }
        if (L.length < 2 || !any) {
          box.innerHTML = "";
          S.tie = null;
          return;
        }
        box.innerHTML = `<div class="tie"><span class="field-label">Gleichstand an der Spitze \u2013 wer hat gewonnen?</span><div class="chips">${L.map((p) => `<button type="button" class="chip" data-tie="${p}" aria-pressed="${S.tie === p}">${g2.avatar({ id: p, name: playerName(p, e) }, "mini")}<span>${esc(playerName(p, e))}</span></button>`).join("")}<button type="button" class="chip" data-tie="shared" aria-pressed="${S.tie === "shared"}"><span>Geteilter Sieg</span></button></div>${shOn(S.variant) ? `<p class="hint">${SH.tieHint}</p>` : def.tieHint ? `<p class="hint">${def.tieHint}</p>` : ""}</div>`;
        $$("[data-tie]", box).forEach((b) => b.addEventListener("click", () => {
          S.tie = b.dataset.tie;
          tie();
        }));
      }
      draw();
      $("#sSave", el).onclick = async () => {
        const P = ids();
        if (P.length < def.min) return toast(`W\xE4hle mindestens ${def.min} Spieler.`);
        if (shOn(S.variant) && P.length > SH.max) return toast(SH.maxNote);
        const shErr = byTiles() ? SH.check(S.sh, P) : "";
        if (shErr) return toast(shErr);
        const totals = Object.fromEntries(P.map((p) => [p, Number.isFinite(S.pts[p]) ? S.pts[p] : 0]));
        if (Object.values(totals).every((v) => v === 0)) return toast(`Es sind noch keine ${esc(unit)} eingetragen.`);
        const L = leaders();
        if (L.length > 1 && !S.tie) return toast("Gleichstand: W\xE4hle, wer gewonnen hat.");
        const winners = L.length > 1 ? S.tie === "shared" ? L : [S.tie] : L;
        const pl = places(byBag() ? Object.fromEntries(P.map((p) => [p, score(p)])) : totals);
        const cnt = cnOn(S.variant) ? Object.fromEntries(P.filter((p) => CN.keys.some(([k]) => Number.isFinite(S.cnt[p]?.[k]))).map((p) => [p, Object.fromEntries(CN.keys.map(([k]) => [k, S.cnt[p]?.[k] || 0]))])) : {};
        if (winners.length === 1 && L.length > 1) L.forEach((p) => {
          if (p !== winners[0]) pl[p] = 2;
        });
        const awards = Object.fromEntries(Object.entries(S.awards).filter(([k, v]) => v && P.includes(v) && awardsOf(S.variant).includes(k)));
        const m = {
          id: S.id,
          created: S.created,
          game: def.id,
          date: $("#sDate", el).value || today(),
          players: P,
          totals,
          places: pl,
          winners,
          ...def.variants ? { variant: S.variant } : {},
          ...Object.keys(awards).length ? { awards } : {},
          ...def.keep ? def.keep(e) : {},
          ...Object.keys(cnt).length ? { [CN.field]: cnt } : {},
          ...byTiles() ? SH.pack(S.sh, P) : {},
          ...byBag() ? { ende: "beutel" } : {},
          tags: [...def.variants ? [vName(S.variant)] : [], plural(P.length, "Spieler", "Spieler"), ...byBag() ? ["Beutel leer"] : [], ...def.keepTags ? def.keepTags(e).filter((t) => t !== "Beutel leer") : []]
        };
        try {
          await saveMatch(m);
          toast(!winners.length ? "<b>Gespeichert.</b> Diesmal hat niemand gewonnen." : byBag() ? `<b>Gespeichert.</b> ${esc(winners.map((p) => playerName(p)).join(" & "))} ${winners.length > 1 ? "gewinnen" : "gewinnt"} mit der besten Kraftwerks-Bilanz.` : `<b>Gespeichert.</b> ${esc(winners.map((p) => playerName(p)).join(" & "))} ${winners.length > 1 ? "gewinnen" : "gewinnt"} mit ${fmtNum(totals[winners[0]], 0)} ${esc(unit)}.`, { icon: def.winIcon?.() || "" });
          view3.variant = def.variants ? S.variant : "all";
          ctx.go("dashboard");
        } catch (err) {
          toast(esc(err.message));
        }
      };
    }
    function statistik3(el, ctx) {
      if (soloMode()) return def.solo.statistik(el, ctx, soloApi(el, () => statistik3(el, ctx)));
      theme(view3.variant);
      const ms = list2(), st = stats2(ms);
      if (!ms.length) {
        el.innerHTML = `${filterBar3()}<div class="empty-state panel"><p>Noch keine Partien in dieser Auswahl.</p></div>`;
        bind(el, () => statistik3(el, ctx));
        return;
      }
      const cols = [{ key: "games", label: "Partien" }, { key: "wins", label: "Siege" }, { key: "rate", label: "Quote", fmt: fmtPct }, { key: "avg", label: "\xD8", fmt: (v) => fmtNum(v) }, { key: "best", label: "Rekord" }];
      const groups = {};
      ms.forEach((m) => {
        var _a;
        (groups[_a = m.players.length] || (groups[_a] = [])).push(...Object.values(m.totals || {}));
      });
      const allAwards = [...new Set((def.variants && view3.variant !== "all" ? [[view3.variant]] : def.variants || [[null]]).flatMap(([v]) => awardsOf(v)))];
      const more = `
      <h3 class="sub-h">${esc(unit)} im Verlauf</h3>${trendChart(g2, ms, (m, id) => m.totals?.[id], { colors: (id) => def.colorOf(id), label: unit })}
      <h3 class="sub-h">\xD8 Abstand zum Sieger</h3>${barChart([...qual(st)].filter((s) => s.gap != null).sort((a, b) => a.gap - b.gap).map((s) => ({ label: s.name, value: s.gap, icon: g2.avatar(s, "mini"), color: def.colorOf(s.id), note: "kleiner ist besser" })))}
      <h3 class="sub-h">\xD8 ${esc(unit)} nach Spielerzahl</h3>${barChart(Object.entries(groups).sort().map(([n, v]) => ({ label: `${n} Spieler`, value: v.reduce((a, b) => a + b, 0) / v.length })))}
      <h3 class="sub-h">L\xE4ngste Siegesserie</h3>${barChart([...st].filter((s) => s.streak).sort((a, b) => b.streak - a.streak).map((s) => ({ label: s.name, value: s.streak, icon: g2.avatar(s, "mini"), color: def.colorOf(s.id), note: s.current ? `aktuell ${s.current}` : "" })), { digits: 0 })}
      ${allAwards.map((a) => `<h3 class="sub-h">${esc(a)}</h3>${barChart(st.filter((s) => s.awards[a]).sort((x, y) => y.awards[a] - x.awards[a]).map((s) => ({ label: s.name, value: s.awards[a], icon: g2.avatar(s, "mini"), color: def.colorOf(s.id) })), { digits: 0 })}`).join("")}
      ${def.variants && view3.variant === "all" ? `<h3 class="sub-h">Siege je Variante</h3>${variantTable(ms, st)}` : ""}
      ${def.moreExtra ? def.moreExtra(ms, st) : ""}
      <h3 class="sub-h">Kopf an Kopf</h3><div id="h2h"></div>`;
      el.innerHTML = `${filterBar3()}
      <section class="panel"><h2 class="panel-title">Rangliste</h2>${leaderboard(g2, st, cols)}</section>
      <section class="panel"><h2 class="panel-title">\xD8 ${esc(unit)}</h2>${barChart([...qual(st)].sort((a, b) => b.avg - a.avg).map((s) => ({ label: s.name, value: s.avg, icon: g2.avatar(s, "mini"), color: def.colorOf(s.id), note: `Rekord ${s.best}` })))}</section>
      <section class="panel">${details("Mehr Statistiken", more)}</section>`;
      bind(el, () => statistik3(el, ctx));
      h2hBlock($("#h2h", el), g2, ms);
    }
    function variantTable(ms, st) {
      return `<div class="table-wrap"><table class="lb"><thead><tr><th class="l">Spieler</th>${def.variants.map(([, n]) => `<th>${esc(n)}</th>`).join("")}</tr></thead><tbody>
      ${st.map((s) => `<tr><td class="l">${g2.avatar(s, "mini")}<span class="nm">${esc(s.name)}</span></td>${def.variants.map(([v]) => {
        const mm = ms.filter((m) => vOf(m) === v && m.players.includes(s.id));
        return `<td>${mm.length ? `${mm.filter((m) => m.winners.includes(s.id)).length}<small> / ${mm.length}</small>` : "\u2013"}</td>`;
      }).join("")}</tr>`).join("")}</tbody></table></div>`;
    }
    function verlauf3(el, ctx) {
      if (soloMode()) return def.solo.verlauf(el, ctx, soloApi(el, () => verlauf3(el, ctx)));
      theme(view3.variant);
      if (def.modes) {
        const outer = el;
        outer.innerHTML = `${modeBar()}<div data-h></div>`;
        bind(outer, () => verlauf3(outer, ctx));
        el = $("[data-h]", outer);
      }
      historyList(el, ctx, { matches: matchesOf(def.id, (m) => !def.isSolo || !def.isSolo(m)), line: (m) => rankedLine(g2, m) + (def.lineExtra ? def.lineExtra(m) : "") + (m.awards ? `<p class="others">${Object.entries(m.awards).map(([a, p]) => `${esc(a)}: <b>${esc(playerName(p, m))}</b>`).join(" \xB7 ")}</p>` : ""), onEdit: (m) => {
        editing3 = m;
        ctx.go("neu");
      } });
    }
    g2.tabs = { dashboard: dashboard3, neu: neu2, statistik: statistik3, verlauf: verlauf3 };
    return g2;
  }

  // js/games/dominion.js
  var PAL7 = [
    { c: "#B8733C", n: "Kupfer" },
    { c: "#8E9399", n: "Silber" },
    { c: "#C9A227", n: "Gold" },
    { c: "#5E8F32", n: "Anwesen" },
    { c: "#2F5D2B", n: "Provinz" },
    { c: "#6B3A8C", n: "Fluch" },
    { c: "#3A6BA8", n: "Trank" },
    { c: "#A23B3B", n: "Herzogtum" },
    { c: "#1F6F78", n: "Meer" },
    { c: "#D97706", n: "Bernstein" },
    { c: "#4B5563", n: "Eisen" },
    { c: "#BE185D", n: "Rubin" },
    { c: "#2563EB", n: "Saphir" },
    { c: "#65A30D", n: "Smaragd" }
  ];
  var shield = (c, cls = "") => `<svg class="dm-shield ${cls}" viewBox="0 0 40 44" aria-hidden="true"><path d="M20 2 L36 8 V20 C36 31 28 38 20 42 C12 38 4 31 4 20 V8 Z" fill="${c}" stroke="#F3E6C8" stroke-width="2.5"/><path d="M12 25 L14 15 L18 20 L20 13 L22 20 L26 15 L28 25 Z" fill="#F3E6C8"/><rect x="12" y="26" width="16" height="3" rx="1" fill="#F3E6C8"/></svg>`;
  var coin = (c, v, cls = "") => `<span class="dm-coin ${cls}" style="--c:${c}"><b>${v}</b></span>`;
  var dominion_default = makeScoreGame({
    id: "dominion",
    name: "Dominion",
    theme: "theme-dominion",
    themeColor: "#EFE6D2",
    dot: "#C9A227",
    min: 2,
    max: 6,
    negative: true,
    unit: "Siegpunkte",
    hint: () => "Siegpunkte am Ende zusammenz\xE4hlen \u2013 Fl\xFCche als Minuspunkte (\xB1 dr\xFCcken).",
    tieHint: "Laut Regel gewinnt bei Gleichstand, wer weniger Z\xFCge hatte \u2013 sonst ist es ein geteilter Sieg.",
    avatar: (p, size = "dot") => `<span class="av av-${size}" aria-hidden="true">${shield(pickFor("dominion", PAL7, p.id).c)}</span>`,
    icons: { pal: PAL7, current: (p) => pickFor("dominion", PAL7, p.id), render: (x) => shield(x.c) },
    colorOf: (id) => pickFor("dominion", PAL7, id).c,
    winIcon: () => shield("#C9A227", "toast-ic"),
    logo: () => `<div class="lg-dominion">${coin("#B8733C", 1, "c1")}${coin("#8E9399", 2, "c2")}${coin("#C9A227", 3, "c3")}<span class="nm">Dominion</span></div>`,
    header: () => `<div class="dm-coins" aria-hidden="true">${coin("#B8733C", 1, "k1")}${coin("#8E9399", 2, "k2")}${coin("#C9A227", 3, "k3")}${shield("#2F5D2B", "k4")}</div><h1 class="g-title">Dominion</h1><p class="g-sub">Wer baut das gr\xF6\xDFte K\xF6nigreich?</p>`
  });

  // js/games/catan.js
  var PAL8 = [
    { c: "#C0392B", n: "Rot" },
    { c: "#2C64B5", n: "Blau" },
    { c: "#E67E22", n: "Orange" },
    { c: "#F4F1EA", n: "Wei\xDF" },
    { c: "#2E8B57", n: "Gr\xFCn" },
    { c: "#7B4A2A", n: "Braun" },
    { c: "#8E44AD", n: "Lila" },
    { c: "#16A085", n: "T\xFCrkis" },
    { c: "#F1C40F", n: "Gelb" },
    { c: "#E84393", n: "Rosa" },
    { c: "#7F8C8D", n: "Grau" },
    { c: "#2D3436", n: "Schwarz" },
    { c: "#74B9FF", n: "Hellblau" },
    { c: "#1E6B3A", n: "Dunkelgr\xFCn" }
  ];
  var house = (c, cls = "") => `<svg class="ct-house ${cls}" viewBox="0 0 40 40" aria-hidden="true"><path d="M8 20 L20 8 L32 20 V34 H8 Z" fill="${c}" stroke="#3B2A1A" stroke-width="2.4" stroke-linejoin="round"/><rect x="17" y="24" width="6" height="10" fill="rgba(0,0,0,.25)"/></svg>`;
  var HEX = { wood: "#2F7D32", brick: "#C1440E", wheat: "#E9B824", sheep: "#8BC34A", ore: "#78909C", desert: "#E6CF97" };
  var EICON = { "wind": '<svg viewBox="0 0 40 40"><path d="M20 21 L19 38 H21 Z" fill="#fff"/><circle cx="20" cy="18" r="2.4" fill="#fff"/><path d="M20 18 L20 4 Q23 10 20.8 18Z M20 18 L32 25 Q26 25 19.6 18.8Z M20 18 L8 25 Q12 20 19.6 17.4Z" fill="#fff"/></svg>', "sun": '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="7" fill="#fff"/><g stroke="#fff" stroke-width="2.6" stroke-linecap="round"><path d="M20 5v5M20 30v5M5 20h5M30 20h5M9.5 9.5l3.5 3.5M27 27l3.5 3.5M9.5 30.5l3.5-3.5M27 13l3.5-3.5"/></g></svg>', "bolt": '<svg viewBox="0 0 40 40"><path d="M23 4 L10 23 H19 L16 36 L30 16 H21 Z" fill="#fff"/></svg>', "leaf": '<svg viewBox="0 0 40 40"><path d="M32 8 C14 8 8 18 9 31 C22 32 32 24 32 8Z" fill="#fff"/><path d="M10 30 L24 16" stroke="rgba(0,0,0,.25)" stroke-width="2"/></svg>' };
  var ehex = (c, cls, ic) => `<span class="ct-hex ${cls}" style="--c:${c}"><i class="eic">${EICON[ic]}</i></span>`;
  var ROCKET = '<svg class="rocket" viewBox="0 0 60 60"><path d="M30 4 C40 12 42 26 38 40 H22 C18 26 20 12 30 4Z" fill="#E8EEFF"/><circle cx="30" cy="22" r="5" fill="#2C64B5" stroke="#9AA7CF" stroke-width="2"/><path d="M22 34 L13 44 L22 42Z M38 34 L47 44 L38 42Z" fill="#FF6B3D"/><path d="M25 40 Q30 56 35 40Z" fill="#FFB13D"/></svg>';
  var hex = (c, cls = "", n = "") => `<span class="ct-hex ${cls}" style="--c:${c}">${n ? `<b>${n}</b>` : ""}</span>`;
  var CATAN_URL = "https://liviuweb.github.io/kahlo-catan/";
  var ctIco = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
  var ctLink = (label = "Online spielen", cls = "") => `<a class="ct-online ${cls}" href="${CATAN_URL}" target="_blank" rel="noopener">${label}${ctIco}</a>`;
  var KC_MAPS = { klassisch: "Klassisch", nebel: "Nebelinsel", inseln: "Vier Inseln", weltall: "Weltall", tiefraum: "Tiefraum", europa: "Europa", afrika: "Afrika", asien: "Asien", nordamerika: "Nordamerika", suedamerika: "S\xFCdamerika", australien: "Australien", kontinent: "Zuf\xE4lliger Kontinent" };
  var KC_DRACHE = { glut: "Glutzone", flug: "Drachenflug", gier: "Gier" };
  var isKC = (m) => !!(m?.kahlo || m?.tags?.includes("Kahlo-Catan"));
  var kcMap = (m) => KC_MAPS[m.kahlo?.karte] || m.kahlo?.karte || "";
  var kcAvg = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  var kcNum = (v) => Number.isFinite(+v) && v !== null && v !== "" ? +v : null;
  function kcDice(ms) {
    const d = Array(13).fill(0);
    for (const m of ms) for (const [k, c] of Object.entries(m.kahlo?.wuerfel || {})) if (+k >= 2 && +k <= 12) d[+k] += +c || 0;
    return d;
  }
  function diceHist(d) {
    const total = d.reduce((a, b) => a + b, 0);
    if (!total) return "";
    tip();
    const ks = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], exp = (k) => (6 - Math.abs(7 - k)) / 36;
    const max = Math.max(...ks.map((k) => d[k] / total), exp(7)) * 1.08;
    const seven = d[7] / total;
    return `<h3 class="sub-h">W\xFCrfelverteilung <small class="muted">\xB7 ${plural(total, "Wurf", "W\xFCrfe")}</small></h3>
    <div class="dice-hist">${ks.map((k) => `<div class="dh-col" data-tip="<b>${k}</b><br>${d[k]}\xD7 (${fmtPct(d[k] / total)})<br>erwartet ${fmtPct(exp(k))}"><span class="dh-track"><span class="dh-bar ${k === 7 ? "s7" : ""}" style="height:${d[k] / total / max * 100}%"></span><i class="dh-exp" style="bottom:${exp(k) / max * 100}%"></i></span><b>${k}</b></div>`).join("")}</div>
    <p class="hint">Balken: so oft fiel die Zahl. Strich: so oft f\xE4llt sie im Schnitt. Die 7 kam ${fmtPct(seven)} statt ${fmtPct(1 / 6)}.</p>`;
  }
  var KC_LEVEL = { leicht: "Leicht", mittel: "Mittel", schwer: "Schwer" };
  var KC_ED = { seefahrer: "Seefahrer", staedte: "St\xE4dte & Ritter", haendler: "H\xE4ndler & Barbaren", piraten: "Piraten & Entdecker", raumfahrer: "Raumfahrer", tiefraum: "Raumfahrer: Tiefraum", energien: "Energien" };
  var kcLV_KEYS = [["leicht", "Leicht"], ["mittel", "Mittel"], ["schwer", "Schwer"], ["gemischt", "Gemischt"]];
  var kcIsSoloCat = (m) => m?.mode === "solo";
  var kcSoloMe = (m) => m.players?.[0];
  var kcSoloWon = (m) => m.result ? m.result === "win" : (m.winners || []).includes(kcSoloMe(m));
  var kcLvList = (m) => String(m.level || "").split("/").filter(Boolean);
  var kcLvKey = (m) => {
    const l = kcLvList(m);
    return l.length === 1 ? l[0] : l.length ? "gemischt" : "mittel";
  };
  var kcLvTxt = (m) => kcLvList(m).map((k) => KC_LEVEL[k] || k).join(" & ") || "–";
  var kcSoloSeats = (m) => m.kahlo?.mitspieler?.length || (+m.computer || 0) + 1;
  var kcSoloList = () => matchesOf("catan", kcIsSoloCat);
  function kcSoloStats(ms) {
    const st = perPlayer(ms);
    for (const s of st) {
      const lv = Object.fromEntries(kcLV_KEYS.map(([k]) => [k, { g: 0, w: 0 }]));
      let fast = null, hard = 0, pl = [], opp = 0;
      for (const { m } of s.results) {
        const w = kcSoloWon(m), k = kcLvKey(m), r = kcNum(m.kahlo?.runden);
        (lv[k] || lv.gemischt).g++;
        if (w) (lv[k] || lv.gemischt).w++;
        if (w && r != null) fast = fast == null ? r : Math.min(fast, r);
        if (w && kcLvList(m).includes("schwer")) hard++;
        if (m.places?.[s.id] != null) pl.push(+m.places[s.id]);
        opp += kcSoloSeats(m) - 1;
      }
      Object.assign(s, { player: { id: s.id, name: s.name }, lv, fastWin: fast, hardWins: hard, avgPlace: pl.length ? kcAvg(pl) : null, avgOpp: s.games ? opp / s.games : null });
    }
    kxAgg(st);
    return st;
  }
  function kcSoloLine(m) {
    const me = kcSoloMe(m), w = kcSoloWon(m), n = kcSoloSeats(m);
    return `<div class="ct-solo-line"><span class="who">${catan_default.avatar({ id: me, name: playerName(me, m) }, "mini")}${esc(playerName(me, m))}</span><span class="ct-res ${w ? "win" : "loss"}">${w ? "Sieg" : "Niederlage"}</span><span class="ct-solo-pl">Platz ${m.places?.[me] ?? "–"} von ${n} \xB7 <b>${m.totals?.[me] ?? "–"}</b> SP</span></div>
    <p class="others">gegen ${plural(n - 1, "Computer", "Computer")} \xB7 ${esc(kcLvTxt(m))}</p>${CATAN_HOOKS.lineExtra(m)}`;
  }
  var kcSoloEmpty = (msg) => `<div class="empty-state panel"><p>${msg}</p><p class="hint">In Kahlo-Catan „Gegen den Computer“ spielen – die Ergebnisse landen automatisch hier.</p>${ctLink("Zum Online-Spiel")}</div>`;
  function kcSoloDash(el, ctx, api) {
    document.body.dataset.variant && delete document.body.dataset.variant;
    const ms = kcSoloList();
    if (!ms.length) {
      el.innerHTML = `${api.bar}${rulesPanel(catan_default, "normal")}${kcSoloEmpty("Noch keine Einzelspieler-Partie gegen den Computer.")}`;
      return api.bind(el, api.again);
    }
    const st = kcSoloStats(ms);
    const T = (title, key, fmt, opts = {}) => {
      const r = top(st, key, opts);
      return statTile(title, r ? fmt(r.value) : "–", r ? whoList(catan_default, r.who) : '<span class="muted">noch niemand</span>', tileNote(st, key, opts.note));
    };
    const tiles = [
      T("Meiste Siege", "wins", (v) => v, { note: "gegen den Computer" }),
      T("Beste Siegquote", "rate", fmtPct, { min: 3, note: "ab 3 Partien" }),
      T("Siege auf Schwer", "hardWins", (v) => `${v}\xD7`, { filter: (s) => s.hardWins > 0, note: "gegen schwere Computer" }),
      T("Schnellster Sieg", "fastWin", (v) => plural(v, "Runde", "Runden"), { low: true, filter: (s) => s.fastWin != null }),
      T("Bester \xD8-Platz", "avgPlace", (v) => fmtNum(v), { low: true, min: 3, note: "ab 3 Partien" }),
      T("Meiste Partien", "games", (v) => v),
      ...kxTiles(st, T, ms)
    ];
    const wins = ms.filter(kcSoloWon).length;
    const recent = [...ms].reverse().slice(0, 4);
    el.innerHTML = `${api.bar}${rulesPanel(catan_default, "normal")}<div class="stats-grid">${tiles.join("")}${kwTiles(ms, { solo: true }).join("")}</div>
      <section class="panel"><div class="ct-kc-head"><h2 class="panel-title">Mensch gegen Maschine</h2>${ctLink("Online spielen", "sm")}</div>
      <p class="big-q"><b>${fmtPct(wins / ms.length)}</b> der ${plural(ms.length, "Partie", "Partien")} gegen den Computer gewonnen</p>
      ${kcLevelTable(st, ms)}</section>${kxPanel(ms, st, { title: "Nach Variante" })}
      <section class="panel"><h2 class="panel-title">Zuletzt gespielt</h2>${recent.map((m) => `<div class="mini-hist"><span class="hist-date">${fmtDate(m.date)}</span>${kcSoloLine(m)}</div>`).join("")}
      <button class="btn btn-ghost wide" type="button" data-all>Alle Partien</button></section>`;
    $("[data-all]", el).onclick = () => ctx.go("verlauf");
    api.bind(el, api.again);
  }
  function kcLevelTable(st, ms) {
    const used = kcLV_KEYS.filter(([k]) => ms.some((m) => kcLvKey(m) === k));
    return `<h3 class="sub-h">Siege je Computer-Stufe</h3><div class="table-wrap"><table class="lb"><thead><tr><th class="l">Spieler</th>${used.map(([, n]) => `<th>${n}</th>`).join("")}</tr></thead><tbody>
      ${st.map((s) => `<tr><td class="l">${catan_default.avatar(s, "mini")}<span class="nm">${esc(s.name)}</span></td>${used.map(([k]) => `<td>${s.lv[k].g ? `${s.lv[k].w}<small> / ${s.lv[k].g}</small>` : "–"}</td>`).join("")}</tr>`).join("")}</tbody></table></div><p class="hint">Siege / Partien. „Gemischt“ hei\xDFt: Computer verschiedener Stufen in einer Partie.</p>`;
  }
  function kcSoloStat(el, ctx, api) {
    document.body.dataset.variant && delete document.body.dataset.variant;
    const ms = kcSoloList();
    if (!ms.length) {
      el.innerHTML = `${api.bar}${kcSoloEmpty("Noch keine Einzelspieler-Partien.")}`;
      return api.bind(el, api.again);
    }
    const st = kcSoloStats(ms);
    const num = (v) => v == null ? "–" : fmtNum(v);
    const cols = [{ key: "games", label: "Partien" }, { key: "wins", label: "Siege" }, { key: "rate", label: "Quote", fmt: fmtPct }, { key: "avgPlace", label: "\xD8 Platz", fmt: num }, { key: "avg", label: "\xD8 SP", fmt: num }, { key: "best", label: "Rekord", fmt: num }];
    const bars = (list2, val, o = {}) => barChart(list2.map((s) => ({ label: s.name, value: val(s), icon: catan_default.avatar(s, "mini"), color: catan_default.colorOf(s.id), note: o.note ? o.note(s) : "" })), { digits: o.digits ?? 1, unit: o.unit || "", max: o.max });
    const lvAll = kcLV_KEYS.map(([k, n]) => {
      const mm = ms.filter((m) => kcLvKey(m) === k);
      return { label: n, g: mm.length, w: mm.filter(kcSoloWon).length };
    }).filter((x) => x.g);
    const more = `
      <h3 class="sub-h">Siegquote je Stufe (alle Spieler)</h3>${barChart(lvAll.map((x) => ({ label: x.label, value: x.w / x.g * 100, note: `${x.w} von ${x.g}`, color: "#B5371F" })), { unit: " %", digits: 0, max: 100 })}
      ${kcLevelTable(st, ms)}
      <h3 class="sub-h">Siegpunkte im Verlauf</h3>${trendChart(catan_default, ms, (m, id) => m.totals?.[id], { colors: (id) => catan_default.colorOf(id), label: "Siegpunkte" })}
      ${st.some((s) => s.fastWin != null) ? `<h3 class="sub-h">Schnellster Sieg (Runden)</h3>${bars(st.filter((s) => s.fastWin != null).sort((a, b) => a.fastWin - b.fastWin), (s) => s.fastWin, { digits: 0, note: () => "weniger ist besser" })}` : ""}
      <h3 class="sub-h">\xD8 Platz</h3>${bars(qual(st).filter((s) => s.avgPlace != null).sort((a, b) => a.avgPlace - b.avgPlace), (s) => s.avgPlace, { note: (s) => `\xD8 ${fmtNum(s.avgOpp)} Computer` })}
      <h3 class="sub-h">L\xE4ngste Siegesserie</h3>${bars(st.filter((s) => s.streak).sort((a, b) => b.streak - a.streak), (s) => s.streak, { digits: 0, note: (s) => s.current ? `aktuell ${s.current}` : "" })}
      ${kwMore(ms, { solo: true })}
      ${kxMore(ms, st)}
      ${diceHist(kcDice(ms))}`;
    el.innerHTML = `${api.bar}<section class="panel"><h2 class="panel-title">Rangliste gegen den Computer</h2>${leaderboard(catan_default, st, cols)}<p class="hint">Platz = Platz unter allen Spielern der Partie, Computer eingerechnet.</p></section>
      <section class="panel">${details("Mehr Statistiken", more)}</section>`;
    api.bind(el, api.again);
  }
  function kcSoloHist(el, ctx, api) {
    el.innerHTML = `${api.modeBar}<div data-h></div>`;
    api.bind(el, api.again);
    const box = $("[data-h]", el);
    const ms = kcSoloList();
    if (!ms.length) {
      box.innerHTML = kcSoloEmpty("Noch keine Einzelspieler-Partien.");
      return;
    }
    historyList(box, ctx, { matches: ms, line: kcSoloLine });
  }
  // ---------- Catan Energie: braune (fossile) und grüne (erneuerbare) Kraftwerke ----------
  var KW_B = "#7B4A2A", KW_G = "#2E8B57";
  var isEnKC = (m) => !!(m?.kahlo?.energien || (m?.kahlo?.editionen || []).includes("energien"));
  // Ältere Partien aus Kahlo-Catan kamen als „Normal“ an, obwohl Energien gespielt wurde
  var ctVariant = (m) => m && isEnKC(m) ? "energie" : m && (m.kahlo?.editionen || []).some((e) => e === "raumfahrer" || e === "tiefraum") ? "raumfahrer" : m?.variant;
  var kwBal = (x) => (+x?.g || 0) - (+x?.f || 0);
  // Kraftwerke je Spieler: von Hand eingetragen (kraftwerke) oder aus Kahlo-Catan (kahlo.energien.kraftwerke)
  function ctKW(m) {
    const src = m?.kraftwerke || m?.kahlo?.energien?.kraftwerke;
    if (!src) return null;
    const out = {};
    for (const [id, x] of Object.entries(src)) {
      const f = kcNum(x?.f), g = kcNum(x?.g);
      if (f != null || g != null) out[id] = { f: f || 0, g: g || 0 };
    }
    return Object.keys(out).length ? out : null;
  }
  var kwEnd = (m) => m?.ende === "beutel" || m?.kahlo?.energien?.ende === "beutel" ? "beutel" : "sp";
  var CT_COUNTERS = {
    field: "kraftwerke",
    variants: ["energie"],
    title: "Kraftwerke am Spielende",
    keys: [["f", "Braun (fossil)", "kw-b"], ["g", "Gr\xFCn (erneuerbar)", "kw-g"]],
    max: 15,
    hint: "Optional. Gez\xE4hlt wird, was am Ende auf dem Brett steht. Abgerissene braune Kraftwerke z\xE4hlen nicht mit.",
    get: (e) => ctKW(e) || {},
    endOf: kwEnd,
    bal: kwBal,
    ends: [["sp", "10 Siegpunkte"], ["beutel", "Beutel leer"]],
    endHint: (v) => v === "beutel" ? "Beutel leer: Es gewinnt, wer die beste Kraftwerks-Bilanz hat (gr\xFCn minus braun), egal wie viele Siegpunkte. Bei Gleichstand entscheiden die Siegpunkte. Hat niemand mehr gr\xFCne als braune, gewinnt keiner." : "Normales Ende: Wer zuerst 10 Siegpunkte hat, gewinnt.",
    noWinner: "Niemand hat mehr gr\xFCne als braune Kraftwerke. Die Partie wird ohne Sieger gespeichert."
  };
  function kwStats(ms) {
    const map = new Map(), win = { f: [], g: [] }, oth = { f: [], g: [] };
    let games = 0, bag = 0;
    for (const m of ms) {
      const kw = ctKW(m);
      if (!kw) continue;
      games++;
      if (kwEnd(m) === "beutel") bag++;
      for (const [id, x] of Object.entries(kw)) {
        if (!map.has(id)) map.set(id, { id, name: playerName(id, m), games: 0, f: 0, g: 0, maxG: 0, wins: 0 });
        const s = map.get(id), w = (m.winners || []).includes(id);
        s.games++;
        s.f += x.f;
        s.g += x.g;
        s.maxG = Math.max(s.maxG, x.g);
        if (w) s.wins++;
        const t = w ? win : oth;
        t.f.push(x.f);
        t.g.push(x.g);
      }
    }
    const list2 = [...map.values()].map((s) => Object.assign(s, { player: { id: s.id, name: s.name }, avgF: s.f / s.games, avgG: s.g / s.games, share: s.f + s.g ? s.g / (s.f + s.g) : null, bal: (s.g - s.f) / s.games, sum: s.f + s.g }));
    const F = list2.reduce((a, s) => a + s.f, 0), G = list2.reduce((a, s) => a + s.g, 0), n = list2.reduce((a, s) => a + s.games, 0);
    return { list: list2, games, bag, F, G, n, win: { f: kcAvg(win.f), g: kcAvg(win.g) }, oth: { f: kcAvg(oth.f), g: kcAvg(oth.g) } };
  }
  var kwChip = (cls, v) => `<span class="kw ${cls}"><i aria-hidden="true"></i>${v}</span>`;
  function kwTiles(ms, o = {}) {
    const K = kwStats(ms);
    if (!K.games) return [];
    const T = (title, key, fmt, opts = {}) => {
      const r = top(K.list, key, opts);
      return statTile(title, r ? fmt(r.value) : "–", r ? whoList(catan_default, r.who) : '<span class="muted">noch niemand</span>', tileNote(K.list, key, opts.note), opts.cls || "");
    };
    return [
      T("Meiste gr\xFCne Kraftwerke", "g", (v) => kwChip("kw-g", v), { filter: (s) => s.g > 0, note: o.solo ? "insgesamt, gegen den Computer" : "insgesamt gebaut", cls: "kw-tile g" }),
      T("Beste Bilanz", "bal", (v) => `${v > 0 ? "+" : ""}${fmtNum(v)}`, { min: o.solo ? 1 : 2, note: `\xD8 gr\xFCn minus braun je Partie${o.solo ? "" : ", ab 2 Partien"}`, cls: "kw-tile g" }),
      T("Gr\xF6\xDFter Klimas\xFCnder", "f", (v) => kwChip("kw-b", v), { filter: (s) => s.f > 0, note: "braune Kraftwerke insgesamt", cls: "kw-tile b" })
    ];
  }
  // Doppelbalken je Spieler: braun links, grün rechts (Ø je Partie)
  function kwBars(list2) {
    tip();
    if (!list2.length) return '<p class="empty">Noch keine Daten.</p>';
    const mx = Math.max(...list2.map((s) => s.avgF + s.avgG), 1e-4);
    return `<div class="kw-bars">${[...list2].sort((a, b) => b.bal - a.bal || b.avgG - a.avgG).map((s) => `<div class="kw-row" data-tip="<b>${esc(s.name)}</b><br>\xD8 ${fmtNum(s.avgF)} braun \xB7 \xD8 ${fmtNum(s.avgG)} gr\xFCn<br>${plural(s.games, "Partie", "Partien")}">
      <span class="bar-label">${catan_default.avatar(s, "mini")}${esc(s.name)}</span>
      <span class="kw-track"><span class="kw-seg b" style="width:${s.avgF / mx * 100}%"></span><span class="kw-seg g" style="width:${s.avgG / mx * 100}%"></span></span>
      <span class="kw-val">${kwChip("kw-b", fmtNum(s.avgF))}${kwChip("kw-g", fmtNum(s.avgG))}</span></div>`).join("")}</div>
      <div class="legend"><span><i style="background:${KW_B}"></i>braun (fossil)</span><span><i style="background:${KW_G}"></i>gr\xFCn (erneuerbar)</span><span class="muted">\xD8 je Partie, sortiert nach Bilanz</span></div>`;
  }
  function kwWinnerNote(K) {
    if (K.win.g == null || K.oth.g == null) return "";
    return `<p class="hint kw-note">Sieger hatten im Schnitt ${kwChip("kw-b", fmtNum(K.win.f))} ${kwChip("kw-g", fmtNum(K.win.g))}, alle anderen ${kwChip("kw-b", fmtNum(K.oth.f))} ${kwChip("kw-g", fmtNum(K.oth.g))}.</p>`;
  }
  function kwDash(ms) {
    const K = kwStats(ms);
    if (!K.games) return "";
    const fact = (l, v) => `<div class="ct-fact"><small>${l}</small><b>${v}</b></div>`;
    return `<section class="panel kw-panel"><h2 class="panel-title">Kraftwerke <small class="muted">\xB7 Catan Energie</small></h2>
      <div class="ct-facts">${fact("Partien", K.games)}${fact("\xD8 braun", kwChip("kw-b", fmtNum(K.F / K.n)))}${fact("\xD8 gr\xFCn", kwChip("kw-g", fmtNum(K.G / K.n)))}${fact("Gr\xFCn-Anteil", K.F + K.G ? fmtPct(K.G / (K.F + K.G)) : "–")}</div>
      ${stackBar([{ label: "Braune Kraftwerke", value: K.F, color: KW_B }, { label: "Gr\xFCne Kraftwerke", value: K.G, color: KW_G }], { label: "Alle Kraftwerke" })}
      <h3 class="sub-h">Je Spieler</h3>${kwBars(K.list)}${kwWinnerNote(K)}</section>`;
  }
  function kwMore(ms, o = {}) {
    const K = kwStats(ms);
    if (!K.games) return "";
    const kwm = ms.filter((m) => ctKW(m));
    const bars = (list2, val, opt = {}) => barChart(list2.map((s) => ({ label: s.name, value: val(s), icon: catan_default.avatar(s, "mini"), color: opt.color || catan_default.colorOf(s.id), note: opt.note ? opt.note(s) : "" })), { digits: opt.digits ?? 1, unit: opt.unit || "", max: opt.max });
    const sg = (v) => v == null ? "–" : `${v > 0 ? "+" : ""}${fmtNum(v)}`;
    const withShare = K.list.filter((s) => s.share != null);
    return `<h3 class="sub-h">Kraftwerke${o.solo ? "" : " (Catan Energie)"} <small class="muted">\xB7 ${plural(K.games, "Partie", "Partien")}${K.bag ? `, ${K.bag}\xD7 Beutel leer` : ""}</small></h3>
      <div class="table-wrap"><table class="lb kw-tab"><thead><tr><th class="l">Spieler</th><th>Partien</th><th class="kwh b">Braun</th><th class="kwh g">Gr\xFCn</th><th>\xD8 braun</th><th>\xD8 gr\xFCn</th><th>Gr\xFCn-Anteil</th><th>\xD8 Bilanz</th><th>Max. gr\xFCn</th></tr></thead><tbody>
      ${[...K.list].sort((a, b) => b.bal - a.bal).map((s) => `<tr><td class="l">${catan_default.avatar(s, "mini")}<span class="nm">${esc(s.name)}</span></td><td>${s.games}</td><td>${s.f}</td><td>${s.g}</td><td>${fmtNum(s.avgF)}</td><td>${fmtNum(s.avgG)}</td><td>${s.share == null ? "–" : fmtPct(s.share)}</td><td>${sg(s.bal)}</td><td>${s.maxG}</td></tr>`).join("")}</tbody></table></div>
      <p class="hint">Gez\xE4hlt wird, was am Spielende auf dem Brett steht. Bilanz = gr\xFCn minus braun.</p>
      <h3 class="sub-h">\xD8 Kraftwerke je Partie</h3>${kwBars(K.list)}
      ${withShare.length ? `<h3 class="sub-h">Gr\xFCn-Anteil</h3>${bars(withShare.sort((a, b) => b.share - a.share), (s) => s.share * 100, { unit: " %", digits: 0, max: 100, color: KW_G, note: (s) => `${s.g} von ${s.sum}` })}` : ""}
      ${kwWinnerNote(K)}
      ${kwm.length > 1 ? `<h3 class="sub-h">Gr\xFCne Kraftwerke im Verlauf</h3>${trendChart(catan_default, kwm, (m, id) => ctKW(m)?.[id]?.g ?? null, { colors: (id) => catan_default.colorOf(id), label: "Gr\xFCne Kraftwerke" })}<h3 class="sub-h">Braune Kraftwerke im Verlauf</h3>${trendChart(catan_default, kwm, (m, id) => ctKW(m)?.[id]?.f ?? null, { colors: (id) => catan_default.colorOf(id), label: "Braune Kraftwerke" })}` : ""}`;
  }
  // Zeile im Verlauf: je Spieler braun/grün, bei Kahlo-Catan auch die Computer
  function kwLine(m) {
    const kw = ctKW(m), bots = (m.kahlo?.mitspieler || []).filter((x) => x.computer && x.kw);
    if (!kw && !bots.length) return "";
    const ids = [...m.players].filter((id) => kw?.[id]).sort((a, b) => (m.places?.[a] ?? 9) - (m.places?.[b] ?? 9));
    const one = (nm, x) => `<span class="kw-p"><b>${esc(nm)}</b>${kwChip("kw-b", x.f || 0)}${kwChip("kw-g", x.g || 0)}</span>`;
    return `<p class="others kw-line"><span class="kw-lab">Kraftwerke</span>${ids.map((id) => one(playerName(id, m), kw[id])).join("")}${bots.map((x) => one(`\u{1F916} ${x.name}`, x.kw)).join("")}${kwEnd(m) === "beutel" ? '<span class="kw-end">Beutel leer</span>' : ""}</p>`;
  }
  // ---------- Statistik je Variante: Werte, die Kahlo-Catan je Platz mitschickt (kahlo.mitspieler[].x) ----------
  var kxEd = (m) => m?.kahlo?.editionen || [];
  // ---------- Aufbruch der Menschheit: Siegpunkte aus den Plättchen und Markern vor den Spielern ----------
  // Gespeichert in m.mensch = { lager: { id: { eu, as, au, am } }, jagd: { id: n }, fort: { kleidung: id, … } }, dazu awards
  var AM_J = "Erfolgreichster Jäger", AM_S = "Schnellster Sammler";
  var AM_R = [["eu", "Europa", 8, "#3E7CB1"], ["as", "Asien", 8, "#C8862B"], ["au", "Australien", 8, "#B5452C"], ["am", "Amerika", 9, "#5E8C3A"]];
  var AM_F = [["kleidung", "Kleidung"], ["konstruktion", "Konstruktion"], ["nahrung", "Nahrung"], ["jagd", "Jagd"]];
  var AM_Q = [["lager", "Lagerplätze", "#B5651D"], ["sammler", "Sammler", "#D9A520"], ["jagd", "Jagd-Marker", "#7A2E1D"], ["fort", "Fortschritt", "#4F7F6B"], ["jaeger", AM_J, "#5B5F73"]];
  var amSum = (o) => AM_R.reduce((a, [k]) => a + (+o?.[k] || 0), 0);
  var amAll4 = (D, id) => AM_R.every(([k]) => (+D.lager?.[id]?.[k] || 0) > 0);
  // Schnellster Sammler: gibt es nur einen mit allen vier Farben, ist er es automatisch
  function amFast(D, P) {
    const c = P.filter((p) => amAll4(D, p));
    return c.length === 1 ? c[0] : c.includes(D.schnell) ? D.schnell : null;
  }
  function amParts(D, P, id) {
    const fast = amFast(D, P);
    const x = { lager: amSum(D.lager?.[id]), sammler: amAll4(D, id) ? fast === id ? 2 : 1 : 0, jagd: +D.jagd?.[id] || 0, fort: AM_F.filter(([k]) => D.fort?.[k] === id).length, jaeger: D.jaeger === id ? 1 : 0 };
    x.sum = x.lager + x.sammler + x.jagd + x.fort + x.jaeger;
    return x;
  }
  var amData = (m) => m?.mensch ? { lager: m.mensch.lager || {}, jagd: m.mensch.jagd || {}, fort: m.mensch.fort || {}, jaeger: m.awards?.[AM_J] || null, schnell: m.awards?.[AM_S] || null } : null;
  var AM_SHEET = {
    variants: ["mensch"],
    max: 4,
    maxNote: "Aufbruch der Menschheit geht nur mit höchstens 4 Spielern.",
    modes: [["detail", "Plättchen zählen"], ["sum", "Nur Gesamtpunkte"]],
    tieHint: "Das Spiel endet sofort im eigenen Zug: Es gewinnt, wer zuerst 10 Siegpunkte hatte.",
    has: (e) => !!e?.mensch,
    get: (e) => JSON.parse(JSON.stringify(amData(e) || { lager: {}, jagd: {}, fort: {}, jaeger: null, schnell: null })),
    points: (D, P) => Object.fromEntries(P.map((p) => [p, amParts(D, P, p).sum])),
    awards: (D, P) => ({ [AM_J]: D.jaeger, [AM_S]: amFast(D, P) }),
    check: (D, P) => P.filter((p) => amAll4(D, p)).length > 1 && !amFast(D, P) ? "Wähle noch den Schnellsten Sammler." : "",
    pack(D, P) {
      const pick = (o) => Object.fromEntries(P.filter((p) => o[p]).map((p) => [p, o[p]]));
      return { mensch: { lager: pick(D.lager), jagd: pick(D.jagd), fort: Object.fromEntries(Object.entries(D.fort).filter(([, p]) => P.includes(p))) } };
    },
    render(box, { D, P, name, avatar, change }) {
      const tot = (k) => P.reduce((a, p) => a + (+D.lager[p]?.[k] || 0), 0), jt = P.reduce((a, p) => a + (+D.jagd[p] || 0), 0);
      const step = (p, k, lab, v, full, c, cls = "") => `<div class="am-st ${cls}"><i style="background:${c}" aria-hidden="true"></i><span>${lab}</span><div class="step"><button type="button" data-am="${p}|${k}|-1" aria-label="${lab} weniger, ${esc(name(p))}" ${v ? "" : "disabled"}>−</button><b>${v}</b><button type="button" data-am="${p}|${k}|1" aria-label="${lab} mehr, ${esc(name(p))}" ${full ? "disabled" : ""}>+</button></div></div>`;
      const pick = (key, cur, list2, label, note) => `<div class="award"><span class="field-label">${label}${note ? ` <small class="muted">${note}</small>` : ""}</span><div class="chips" data-amp="${key}">${list2.map((p) => `<button type="button" class="chip" data-id="${p}" aria-pressed="${cur === p}">${avatar(p, "mini")}<span>${esc(name(p))}</span></button>`).join("")}</div></div>`;
      const cand = P.filter((p) => amAll4(D, p)), fast = amFast(D, P), best = P.filter((p) => amParts(D, P, p).sum >= 10).length;
      box.innerHTML = `<div class="am-ps">${P.map((p) => {
        const x = amParts(D, P, p);
        return `<article class="am-p"><header><span class="rin-name">${avatar(p, "dot")}${esc(name(p))}</span><b class="am-tot">${x.sum}<small> SP</small></b></header>
          <p class="am-h">Lagerplatz-Plättchen <small>je 1 SP</small></p>
          <div class="am-grid">${AM_R.map(([k, l, mx, c]) => step(p, k, l, +D.lager[p]?.[k] || 0, tot(k) >= mx, c)).join("")}</div>
          ${step(p, "jagd", "Jagd-Marker <small>je 1 SP</small>", +D.jagd[p] || 0, jt >= 5, "#7A2E1D", "wide")}
          ${x.sammler ? `<p class="am-got">Alle vier Farben: <b>${x.sammler === 2 ? "Schnellster Sammler, 2 SP" : "Sammler, 1 SP"}</b></p>` : ""}</article>`;
      }).join("")}</div>
      <p class="hint">Es zählt nur, was vor euch liegt. Lager auf dem Spielplan geben keine Punkte. Nord- und Südamerika haben dieselbe Farbe.</p>
      ${cand.length > 1 ? pick("schnell", fast, cand, "Schnellster Sammler", "2 SP · wer hatte zuerst alle vier Farben?") : ""}
      ${pick("jaeger", D.jaeger, P, "Erfolgreichster Jäger", "1 SP · ab 2 Entdeckungs-Plättchen, wer am meisten hat")}
      <h3 class="sub-h">Fortschritts-Marker <small class="muted">· je 1 SP, wer zuerst Stufe 4 erreicht hat</small></h3>
      ${AM_F.map(([k, l]) => pick("fort." + k, D.fort[k], P, l)).join("")}
      ${best ? "" : '<p class="notice am-note">Noch hat niemand 10 Siegpunkte. Regulär endet das Spiel erst dann.</p>'}
      ${best > 1 ? '<p class="notice am-note">Mehr als ein Spieler hat 10 Siegpunkte. Prüft die Eingaben: Das Spiel endet beim ersten.</p>' : ""}`;
      const redo = (sel) => {
        change();
        const b = $(sel, box);
        if (b && !b.disabled) b.focus({ preventScroll: true });
      };
      $$("[data-am]", box).forEach((b) => b.addEventListener("click", () => {
        const [p, k, d] = b.dataset.am.split("|"), o = k === "jagd" ? D.jagd : D.lager[p] || (D.lager[p] = {}), f = k === "jagd" ? p : k;
        o[f] = Math.max(0, (+o[f] || 0) + +d);
        redo(`[data-am="${b.dataset.am}"]`);
      }));
      $$("[data-amp]", box).forEach((c) => c.addEventListener("click", (ev) => {
        const b = ev.target.closest(".chip");
        if (!b) return;
        const key = c.dataset.amp, o = key.startsWith("fort.") ? D.fort : D, f = key.replace("fort.", "");
        o[f] = o[f] === b.dataset.id ? null : b.dataset.id;
        redo(`[data-amp="${key}"] [data-id="${b.dataset.id}"]`);
      }));
    }
  };
  function amStats(ms) {
    const map = new Map();
    let games = 0;
    for (const m of ms) {
      const D = amData(m);
      if (!D) continue;
      games++;
      for (const id of m.players) {
        if (!map.has(id)) map.set(id, { id, name: playerName(id, m), games: 0, wins: 0, q: {}, r: {}, f: {}, all4: 0, fast: 0 });
        const s = map.get(id), x = amParts(D, m.players, id);
        s.games++;
        if ((m.winners || []).includes(id)) s.wins++;
        for (const [k] of AM_Q) s.q[k] = (s.q[k] || 0) + x[k];
        for (const [k] of AM_R) s.r[k] = (s.r[k] || 0) + (+D.lager[id]?.[k] || 0);
        for (const [k] of AM_F) if (D.fort[k] === id) s.f[k] = (s.f[k] || 0) + 1;
        if (x.sammler) s.all4++;
        if (x.sammler === 2) s.fast++;
      }
    }
    const list2 = [...map.values()].map((s) => Object.assign(s, { player: { id: s.id, name: s.name }, lager: s.q.lager, jagd: s.q.jagd, fort: s.q.fort, sum: AM_Q.reduce((a, [k]) => a + s.q[k], 0) }));
    return { list: list2, games };
  }
  function amTiles(ms) {
    const K = amStats(ms);
    if (!K.games) return [];
    const T = (title, key, note) => {
      const r = top(K.list, key, { filter: (s) => s[key] > 0 });
      return statTile(title, r ? r.value : "–", r ? whoList(catan_default, r.who) : '<span class="muted">noch niemand</span>', note);
    };
    return [T("Weltenbummler", "lager", "Lagerplatz-Plättchen insgesamt"), T("Pionier", "fort", "Fortschritts-Marker insgesamt"), T("Großwildjäger", "jagd", "Jagd-Marker insgesamt")];
  }
  function amBars(list2) {
    tip();
    const mx = Math.max(...list2.map((s) => s.sum / s.games), 1e-4);
    return `<div class="kw-bars">${[...list2].sort((a, b) => b.sum / b.games - a.sum / a.games).map((s) => `<div class="kw-row"><span class="bar-label">${catan_default.avatar(s, "mini")}${esc(s.name)}</span><span class="kw-track">${AM_Q.map(([k, l, c]) => s.q[k] ? `<span style="width:${s.q[k] / s.games / mx * 100}%;background:${c}" data-tip="<b>${esc(s.name)}</b><br>${l}: Ø ${fmtNum(s.q[k] / s.games)} SP"></span>` : "").join("")}</span><span class="kw-val">Ø ${fmtNum(s.sum / s.games)}</span></div>`).join("")}</div>
      <div class="legend">${AM_Q.map(([, l, c]) => `<span><i style="background:${c}"></i>${l}</span>`).join("")}</div>`;
  }
  function amDash(ms) {
    const K = amStats(ms);
    if (!K.games) return "";
    return `<section class="panel"><h2 class="panel-title">Woher kommen die Punkte? <small class="muted">· Aufbruch der Menschheit</small></h2>${qualOnly(K.list, amBars(qual(K.list)))}</section>`;
  }
  function amMore(ms) {
    const K = amStats(ms);
    if (!K.games) return "";
    const rows = [...K.list].sort((a, b) => b.lager - a.lager);
    const tab = (cols, val) => `<div class="table-wrap"><table class="lb"><thead><tr><th class="l">Spieler</th><th>Partien</th>${cols.map(([, l]) => `<th>${l}</th>`).join("")}</tr></thead><tbody>${rows.map((s) => `<tr><td class="l">${catan_default.avatar(s, "mini")}<span class="nm">${esc(s.name)}</span></td><td>${s.games}</td>${cols.map(([k]) => `<td>${val(s, k)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    return `<h3 class="sub-h">Punkte nach Herkunft <small class="muted">· Aufbruch der Menschheit, insgesamt</small></h3>${tab(AM_Q, (s, k) => s.q[k])}
      <h3 class="sub-h">Lagerplatz-Plättchen je Erdteil</h3>${tab(AM_R, (s, k) => s.r[k])}
      <h3 class="sub-h">Fortschritts-Marker</h3>${tab(AM_F, (s, k) => s.f[k] || 0)}
      <h3 class="sub-h">Alle vier Farben gesammelt</h3>${tab([["all4", "Geschafft"], ["fast", "Als Erster"]], (s, k) => s[k])}
      <p class="hint">Nur Partien, bei denen die Plättchen einzeln eingetragen sind.</p>`;
  }
  function amLine(m) {
    const D = amData(m);
    if (!D) return "";
    const ids = [...m.players].sort((a, b) => (m.places?.[a] ?? 9) - (m.places?.[b] ?? 9));
    return ids.map((id) => {
      const x = amParts(D, m.players, id), bits = AM_Q.filter(([k]) => x[k] && k !== "sammler" && k !== "jaeger").map(([k, l]) => `${l} ${x[k]}`);
      if (x.sammler === 1) bits.push("Sammler 1");
      return `<p class="others"><b>${esc(playerName(id, m))}</b> ${bits.join(" · ") || "–"}</p>`;
    }).join("");
  }
  var KX = [
    { k: "seefahrer", n: "Seefahrer", test: (m) => kxEd(m).includes("seefahrer"), f: [["inseln", "Neue Inseln", "Inselentdecker"], ["schiffe", "Schiffe gebaut", "Reeder"]] },
    { k: "staedte", n: "St\xE4dte & Ritter", test: (m) => kxEd(m).includes("staedte"), f: [["verteidiger", "Verteidiger von Catan", "Bester Verteidiger"], ["metropolen", "Metropolen", "Metropolen-Baumeister"], ["ritter", "Ritter aufgestellt", "Gr\xF6\xDFter Ritterorden"], ["ritterStufe", "Ritterst\xE4rke am Ende"], ["ausbau", "Stadtausbau-Stufen"], ["fortschritt", "Fortschrittskarten gespielt"]] },
    { k: "piraten", n: "Piraten & Entdecker", test: (m) => kxEd(m).includes("piraten"), f: [["fisch", "Fisch abgeliefert", "Fischk\xF6nig"], ["gewuerz", "Gew\xFCrz", "Gew\xFCrzh\xE4ndler"], ["nester", "Piratennester"], ["gold", "Gold am Ende"]] },
    { k: "haendler", n: "H\xE4ndler & Barbaren", test: (m) => kxEd(m).includes("haendler"), f: [["lieferungen", "Lieferungen", "Fuhrunternehmer"], ["gefangen", "Gefangene Barbaren", "Barbarenj\xE4ger"], ["gold", "Gold am Ende"], ["fische", "Fische"], ["bruecken", "Br\xFCcken"]] },
    { k: "raumfahrer", n: "Raumfahrer", test: (m) => kxEd(m).includes("raumfahrer") || kxEd(m).includes("tiefraum"), f: [["medaillen", "Medaillen", "Ordensbrust"], ["stationen", "Handelsstationen", "Diplomat der Sterne"], ["aufsteller", "Freundschafts-Aufsteller"], ["halbe", "Halbe Medaillen"], ["begegnungen", "Begegnungen"], ["piratenbasen", "Piratenbasen erobert"], ["eisplaneten", "Eisplaneten"], ["antrieb", "Antriebe"], ["kanone", "Bordkanonen"], ["fracht", "Frachtmodule"]] },
    { k: "tiefraum", n: "Tiefraum", test: (m) => kxEd(m).includes("tiefraum"), f: [["entdecker", "Entdeckerpunkte", "Sternenkartograf"], ["ufos", "UFOs vertrieben", "UFO-J\xE4ger"], ["groessterEntdecker", "Gr\xF6\xDFter Entdecker"], ["ruinen", "Ruinen erforscht"], ["wurmloecher", "Wurml\xF6cher"]] },
    { k: "energien", n: "Catan Energie", test: (m) => kxEd(m).includes("energien") || !!m?.kahlo?.energien, f: [["entgiftet", "Umweltsch\xE4den entfernt", "Umweltputzer"], ["verschmutzung", "Verschmutzung am Ende"], ["abgerissen", "Kraftwerke abgerissen"], ["umweltschutz", "Aktivster Umweltsch\xFCtzer"]] },
    { k: "drache", n: "Vulkan & Drache", test: (m) => !!m?.kahlo?.drache, f: [["drachenJagd", "Drachen gejagt", "Drachenj\xE4ger"], ["reparaturen", "Reparaturen"]] },
    { k: "alle", n: "Handel & Gl\xFCck", test: (m) => isKC(m) && (m.kahlo?.mitspieler || []).some((x) => x.x), f: [["handel", "Handel mit Spielern", "Handelsprofi"], ["bank", "Tausch mit der Bank"], ["geklaut", "Karten geklaut", "Langfinger"], ["verloren", "Karten verloren"], ["ertrag", "Rohstoffe bekommen"]] }
  ];
  var kxOf = (m, id) => (m?.kahlo?.mitspieler || []).find((x) => x.kg === id)?.x || null;
  // Summen je Spieler in die Statistik schreiben: x_<feld> (Summe), xa_<feld> (Schnitt), xg_<gruppe> (Partien)
  function kxAgg(st) {
    for (const s of st) {
      for (const G of KX) {
        let g = 0;
        const sum = {};
        for (const { m } of s.results) {
          if (!G.test(m)) continue;
          const x = kxOf(m, s.id);
          if (!x) continue;
          g++;
          for (const [f] of G.f) sum[f] = (sum[f] || 0) + (+x[f] || 0);
        }
        s["xg_" + G.k] = g;
        for (const [f] of G.f) if (g) {
          s["x_" + G.k + "_" + f] = sum[f] || 0;
          s["xa_" + G.k + "_" + f] = (sum[f] || 0) / g;
        }
      }
    }
  }
  var kxGroups = (ms) => KX.filter((G) => ms.some((m) => G.test(m) && (m.kahlo?.mitspieler || []).some((x) => x.x)));
  function kxTiles(st, T, ms) {
    const out = [];
    for (const G of kxGroups(ms)) for (const [f, l, title] of G.f) {
      if (!title) continue;
      const key = "x_" + G.k + "_" + f;
      if (!st.some((s) => s[key] > 0)) continue;
      out.push(T(title, key, (v) => fmtNum(v, 0), { filter: (s) => s[key] > 0, note: `${l} insgesamt \xB7 ${G.n}` }));
    }
    return out.slice(0, 9);
  }
  function kxTable(G, st, avg) {
    const rows = st.filter((s) => s["xg_" + G.k]);
    if (!rows.length) return "";
    const cols = G.f.filter(([f]) => rows.some((s) => s["x_" + G.k + "_" + f]));
    if (!cols.length) return "";
    const v = (s, f) => avg ? fmtNum(s["xa_" + G.k + "_" + f]) : fmtNum(s["x_" + G.k + "_" + f], 0);
    return `<h3 class="sub-h">${esc(G.n)} <small class="muted">\xB7 ${avg ? "\xD8 je Partie" : "insgesamt"}</small></h3><div class="table-wrap"><table class="lb kx-tab"><thead><tr><th class="l">Spieler</th><th>Partien</th>${cols.map(([, l]) => `<th>${esc(l)}</th>`).join("")}</tr></thead><tbody>
      ${rows.sort((a, b) => (b["xa_" + G.k + "_" + cols[0][0]] || 0) - (a["xa_" + G.k + "_" + cols[0][0]] || 0)).map((s) => `<tr><td class="l">${catan_default.avatar(s, "mini")}<span class="nm">${esc(s.name)}</span></td><td>${s["xg_" + G.k]}</td>${cols.map(([f]) => `<td>${v(s, f)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  }
  function kxPanel(ms, st, o = {}) {
    const gs = kxGroups(ms).filter((G) => G.k !== "alle");
    if (!gs.length) return "";
    return `<section class="panel kx-panel"><h2 class="panel-title">${o.title || "Aus der gespielten Variante"}</h2>${gs.map((G) => kxTable(G, st, true)).join("")}<p class="hint">Nur Partien aus Kahlo-Catan, gez\xE4hlt je Spieler. Computer werden nicht gewertet.</p></section>`;
  }
  function kxMore(ms, st) {
    const gs = kxGroups(ms);
    if (!gs.length) return "";
    const bars = (G, f, l) => {
      const key = "x_" + G.k + "_" + f, rows = st.filter((s) => s[key] > 0).sort((a, b) => b[key] - a[key]);
      return rows.length ? `<h3 class="sub-h">${esc(l)} <small class="muted">\xB7 ${esc(G.n)}</small></h3>${barChart(rows.map((s) => ({ label: s.name, value: s["xa_" + G.k + "_" + f], icon: catan_default.avatar(s, "mini"), color: catan_default.colorOf(s.id), note: `${fmtNum(s[key], 0)} in ${plural(s["xg_" + G.k], "Partie", "Partien")}` })))}` : "";
    };
    return gs.map((G) => kxTable(G, st, false) + G.f.filter(([, , t]) => t).map(([f, l]) => bars(G, f, `\xD8 ${l} je Partie`)).join("")).join("") + (ms.some((m) => m.kahlo?.barbaren != null) ? `<p class="hint">Barbarenangriffe: \xD8 ${fmtNum(kcAvg(ms.filter((m) => m.kahlo?.barbaren != null).map((m) => +m.kahlo.barbaren)))} je Partie (St\xE4dte & Ritter).</p>` : "") + (ms.some((m) => m.kahlo?.raum) ? `<p class="hint">Xorr-Angriffe: \xD8 ${fmtNum(kcAvg(ms.filter((m) => m.kahlo?.raum?.tief).map((m) => +m.kahlo.raum.angriffe || 0)))} je Tiefraum-Partie.</p>` : "");
  }
  var AM_ART = '<svg viewBox="0 0 180 130"><circle cx="126" cy="50" r="30" fill="#F2A33A"/><path d="M0 104 L40 58 L66 84 L92 46 L134 96 L152 78 L180 104 V130 H0Z" fill="#C98A55"/><path d="M0 112 Q60 96 110 108 T180 106 V130 H0Z" fill="#8A4B2A"/><path d="M34 114 L60 66 L86 114Z" fill="#E9CFA3" stroke="#4A2A18" stroke-width="3" stroke-linejoin="round"/><path d="M54 114 L60 88 L68 114Z" fill="#4A2A18"/><path d="M55 60 L62 72 M65 60 L58 72" stroke="#4A2A18" stroke-width="3" stroke-linecap="round"/><path d="M112 114 C102 102 114 96 113 84 C124 92 130 104 120 114Z" fill="#E4572E"/><path d="M115 114 C111 107 117 103 117 97 C122 103 123 109 119 114Z" fill="#FFD166"/><path d="M102 118 L130 112 M102 112 L130 118" stroke="#4A2A18" stroke-width="4" stroke-linecap="round"/></svg>';
  var CATAN_HOOKS = {
    variantOf: ctVariant,
    counters: CT_COUNTERS,
    sheet: AM_SHEET,
    modes: [["multi", "Mehrspieler"], ["solo", "Einzelspieler"]],
    isSolo: kcIsSoloCat,
    solo: { dashboard: kcSoloDash, statistik: kcSoloStat, verlauf: kcSoloHist },
    sources: [["all", "Alle Partien"], ["app", "Kahlo-Catan"], ["brett", "Am Brett"]],
    sourceOf: (m) => isKC(m) ? "app" : "brett",
    statsExtra(st) {
      for (const s of st) {
        let fast = null, ritter = 0, rg = 0, hort = 0, kc = 0;
        for (const { m, won } of s.results) {
          if (!isKC(m)) continue;
          kc++;
          const k = m.kahlo || {}, r = kcNum(k.runden);
          if (won && r != null) fast = fast == null ? r : Math.min(fast, r);
          if (k.ritter && k.ritter[s.id] != null) {
            ritter += +k.ritter[s.id] || 0;
            rg++;
          }
          if (k.drache?.hort && k.drache.hort === s.id) hort++;
        }
        Object.assign(s, { kcGames: kc, fastWin: fast, ritter, ritterAvg: rg ? ritter / rg : null, hort, player: s.player || { id: s.id, name: s.name } });
      }
      kxAgg(st);
    },
    extraTiles: (st, T, ms) => [...kwTiles(ms), ...amTiles(ms), ...ms.some(isKC) ? [
      T("Schnellster Sieg", "fastWin", (v) => plural(v, "Runde", "Runden"), { low: true, filter: (s) => s.fastWin != null, note: "in Kahlo-Catan" }),
      ...st.some((s) => s.ritter > 0) ? [T("Meiste Ritter", "ritter", (v) => v, { filter: (s) => s.ritter > 0, note: ms.some((m) => kxEd(m).includes("staedte")) ? "Ritterkarten bzw. Ritter auf dem Brett (St\xE4dte & Ritter)" : "ausgespielt in Kahlo-Catan" })] : []
    ] : [], ...kxTiles(st, T, ms)],
    emptyExtra: () => `<section class="panel ct-onl"><div><h2 class="panel-title">Kahlo-Catan</h2><p>Partien aus dem Online-Spiel landen automatisch hier.</p></div>${ctLink("Zum Online-Spiel")}</section>`,
    dashExtra(ms, st = []) {
      const kc = ms.filter(isKC);
      if (!kc.length) return kwDash(ms) + amDash(ms) + `<section class="panel ct-onl"><div><h2 class="panel-title">Kahlo-Catan</h2><p>Partien aus dem Online-Spiel landen automatisch hier, mit Karte, Runden, Dauer und W\xFCrfelverteilung.</p></div>${ctLink("Zum Online-Spiel")}</section>`;
      const rounds = kc.map((m) => kcNum(m.kahlo?.runden)).filter((v) => v != null), mins = kc.map((m) => kcNum(m.kahlo?.minuten)).filter((v) => v != null);
      const maps = {};
      kc.forEach((m) => {
        const n = kcMap(m);
        if (n) maps[n] = (maps[n] || 0) + 1;
      });
      const fav = Object.entries(maps).sort((a, b) => b[1] - a[1])[0];
      const fact = (l, v) => `<div class="ct-fact"><small>${l}</small><b>${v}</b></div>`;
      return kwDash(ms) + amDash(ms) + kxPanel(ms, st) + `<section class="panel ct-kc"><div class="ct-kc-head"><h2 class="panel-title">Kahlo-Catan</h2>${ctLink("Online spielen", "sm")}</div>
      <div class="ct-facts">${fact("Partien", kc.length)}${fact("\xD8 Runden", rounds.length ? fmtNum(kcAvg(rounds), 0) : "–")}${fact("\xD8 Dauer", mins.length ? `${fmtNum(kcAvg(mins), 0)} Min` : "–")}${fact("Lieblingskarte", fav ? esc(fav[0]) : "–")}</div>
      ${diceHist(kcDice(kc))}</section>`;
    },
    recentNote(ms) {
      const kc = ms.filter(isKC).length;
      return kc ? `<p class="hint ct-split">${kc} aus Kahlo-Catan \xB7 ${ms.length - kc} am Brett</p>` : "";
    },
    lineExtra(m) {
      if (!isKC(m)) return kwLine(m) + amLine(m);
      const k = m.kahlo || {}, bits = [];
      (k.editionen || []).forEach((e) => bits.push(esc(KC_ED[e] || e)));
      if (kcMap(m)) bits.push(esc(kcMap(m)));
      if (kcNum(k.runden) != null) bits.push(plural(+k.runden, "Runde", "Runden"));
      if (kcNum(k.minuten) != null) bits.push(`${k.minuten} Min`);
      if (k.ziel && +k.ziel !== 10) bits.push(`Ziel ${k.ziel}`);
      if (m.tags?.includes("Team")) bits.push("Team");
      if (k.drache) bits.push(`\u{1F409} ${KC_DRACHE[k.drache.art] || "Drache"}`);
      bits.push(m.online ? "online" : "ein Ger\xE4t");
      const bots = (k.mitspieler || []).filter((x) => x.computer);
      if (k.energien?.verschmutzung != null) bits.push(`Verschmutzung ${k.energien.verschmutzung}`);
      return `${kwLine(m)}<p class="others ct-meta"><span class="ct-tag">Kahlo-Catan</span>${bits.join(" \xB7 ")}</p>${bots.length ? `<p class="others ct-bots">\u{1F916} ${bots.map((x) => `${esc(x.name)} <small>(${esc(KC_LEVEL[x.computer] || x.computer)})</small> ${x.sp ?? "\u2013"}`).join(" \xB7 ")}</p>` : ""}${k.drache?.hort ? `<p class="others">Drachenhort: <b>${k.drache.hort === "computer" ? "ein Computer" : esc(playerName(k.drache.hort, m))}</b></p>` : ""}`;
    },
    neuNote: (e) => e && isKC(e) ? '<p class="notice ct-note">Diese Partie kommt aus Kahlo-Catan. \xC4nderungen hier \xFCberschreiben das Ergebnis aus der App.</p>' : e ? "" : `<section class="panel ct-onl sm"><p>Partien aus <b>Kahlo-Catan</b> tr\xE4gt die App selbst ein. Hier nur Partien am echten Spielbrett eintragen.</p>${ctLink("Online spielen")}</section>`,
    keep: (e) => e && isKC(e) ? { ...e.online != null ? { online: e.online } : {}, ...e.kahlo ? { kahlo: e.kahlo } : {} } : {},
    keepTags: (e) => e && isKC(e) ? (e.tags || []).filter((t) => !/^\d+ Spieler$/.test(t) && !["Normal", "Catan Energie", "Raumfahrer", "Aufbruch der Menschheit", "Energien"].includes(t)) : [],
    moreExtra(ms, st) {
      const kc = ms.filter(isKC);
      if (!kc.length) return kwMore(ms) + amMore(ms);
      const byMap = {};
      kc.forEach((m) => {
        const n = kcMap(m) || "–", o = byMap[n] || (byMap[n] = { n: 0, r: [], t: [] });
        o.n++;
        if (kcNum(m.kahlo?.runden) != null) o.r.push(+m.kahlo.runden);
        if (kcNum(m.kahlo?.minuten) != null) o.t.push(+m.kahlo.minuten);
      });
      const col = (id) => catan_default.colorOf(id);
      const bars = (list2, val, o = {}) => barChart(list2.map((s) => ({ label: s.name, value: val(s), icon: catan_default.avatar(s, "mini"), color: col(s.id), note: o.note ? o.note(s) : "" })), { digits: o.digits ?? 1 });
      const kcSt = st.filter((s) => s.kcGames);
      const brett = ms.length - kc.length, onl = kc.filter((m) => m.online).length;
      return `${kwMore(ms)}${amMore(ms)}${kxMore(ms, st)}<h3 class="sub-h">Wo gespielt?</h3>${stackBar([{ label: "Kahlo-Catan online", value: onl, color: "#B5371F" }, { label: "Kahlo-Catan auf einem Ger\xE4t", value: kc.length - onl, color: "#E9B824" }, { label: "Am Brett", value: brett, color: "#2C64B5" }], { label: "Herkunft" })}
      <div class="legend"><span><i style="background:#B5371F"></i>online (${onl})</span><span><i style="background:#E9B824"></i>ein Ger\xE4t (${kc.length - onl})</span><span><i style="background:#2C64B5"></i>am Brett (${brett})</span></div>
      ${diceHist(kcDice(kc))}
      <h3 class="sub-h">Karten in Kahlo-Catan</h3><div class="table-wrap"><table class="lb"><thead><tr><th class="l">Karte</th><th>Partien</th><th>\xD8 Runden</th><th>\xD8 Dauer</th></tr></thead><tbody>${Object.entries(byMap).sort((a, b) => b[1].n - a[1].n).map(([n, o]) => `<tr><td class="l">${esc(n)}</td><td>${o.n}</td><td>${o.r.length ? fmtNum(kcAvg(o.r), 0) : "–"}</td><td>${o.t.length ? `${fmtNum(kcAvg(o.t), 0)} Min` : "–"}</td></tr>`).join("")}</tbody></table></div>
      ${kcSt.some((s) => s.fastWin != null) ? `<h3 class="sub-h">Schnellster Sieg (Runden)</h3>${bars(kcSt.filter((s) => s.fastWin != null).sort((a, b) => a.fastWin - b.fastWin), (s) => s.fastWin, { digits: 0, note: () => "weniger ist besser" })}` : ""}
      ${kcSt.some((s) => s.ritterAvg != null) ? `<h3 class="sub-h">\xD8 Ritter pro Partie</h3>${bars(qual(kcSt).filter((s) => s.ritterAvg != null).sort((a, b) => b.ritterAvg - a.ritterAvg), (s) => s.ritterAvg, { note: (s) => `${s.ritter} insgesamt` })}` : ""}
      ${kcSt.some((s) => s.hort) ? `<h3 class="sub-h">\u{1F409} Drachenhort</h3>${bars(kcSt.filter((s) => s.hort).sort((a, b) => b.hort - a.hort), (s) => s.hort, { digits: 0 })}` : ""}`;
    }
  };
  var catan_default = makeScoreGame({
    id: "catan",
    name: "Catan",
    theme: "theme-catan",
    themeColor: "#BFDDEA",
    dot: "#C0392B",
    min: 2,
    max: 6,
    unit: "Siegpunkte",
    variants: [["normal", "Normal"], ["energie", "Catan Energie"], ["raumfahrer", "Raumfahrer"], ["mensch", "Aufbruch der Menschheit"]],
    awards: { normal: ["L\xE4ngste Handelsstra\xDFe", "Gr\xF6\xDFte Rittermacht"], energie: ["L\xE4ngste Handelsstra\xDFe", "Aktivster Umweltsch\xFCtzer"], mensch: [AM_J, AM_S] },
    ...CATAN_HOOKS,
    hint: (v) => v === "normal" ? "Siegpunkte am Ende inkl. Siegpunktkarten. Unten optional: wer die Handelsstra\xDFe und die Rittermacht hatte." : v === "energie" ? "Siegpunkte am Spielende eintragen. Darunter die Kraftwerke, die am Ende auf dem Brett stehen." : v === "mensch" ? "Siegpunkte am Spielende eintragen. Wer zuerst 10 hat, gewinnt." : "Siegpunkte am Spielende eintragen.",
    avatar: (p, size = "dot") => `<span class="av av-${size}" aria-hidden="true">${house(pickFor("catan", PAL8, p.id).c)}</span>`,
    icons: { pal: PAL8, current: (p) => pickFor("catan", PAL8, p.id), render: (x) => house(x.c) },
    colorOf: (id) => {
      const c = pickFor("catan", PAL8, id).c;
      return c === "#F4F1EA" ? "#A8A29E" : c;
    },
    winIcon: () => house("#C0392B", "toast-ic"),
    logo: () => `<div class="lg-catan">${hex(HEX.wood, "h1")}${hex(HEX.wheat, "h2", 8)}${hex(HEX.brick, "h3")}${hex(HEX.sheep, "h4", 6)}${hex(HEX.ore, "h5")}<span class="nm">Catan</span></div>`,
    variantTheme: true,
    header: () => `<div class="ct-board v-normal" aria-hidden="true">${hex(HEX.wood, "b1")}${hex(HEX.wheat, "b2", 9)}${hex(HEX.brick, "b3", 5)}${hex(HEX.sheep, "b4")}${hex(HEX.desert, "b5")}${hex(HEX.ore, "b6", 8)}${hex(HEX.wood, "b7", 4)}${house("#C0392B", "s1")}${house("#2C64B5", "s2")}</div>
    <div class="ct-board ct-energy v-energie" aria-hidden="true">${ehex("#0E8F6E", "b1", "wind")}${ehex("#F2B705", "b2", "sun")}${ehex("#2E7D32", "b3", "leaf")}${ehex("#1E88C8", "b4", "bolt")}${ehex("#7CB342", "b5", "wind")}${ehex("#F2B705", "b6", "sun")}${ehex("#0E8F6E", "b7", "bolt")}</div>
    <div class="ct-space v-raumfahrer" aria-hidden="true"><span class="planet p1"></span><span class="planet p2"></span><span class="planet p3"></span>${ROCKET}</div>
    <div class="ct-stone v-mensch" aria-hidden="true">${AM_ART}</div>
    <h1 class="g-title">Catan</h1><p class="g-sub"><span class="v-normal">Normal \xB7 Catan Energie \xB7 Raumfahrer \xB7 Aufbruch der Menschheit</span><span class="v-energie">Catan Energie \u2013 Wind, Sonne, Strom</span><span class="v-raumfahrer">Raumfahrer \u2013 auf zu neuen Sternen</span><span class="v-mensch">Aufbruch der Menschheit – von Afrika in die Welt</span></p>${ctLink("Online spielen", "ct-online-head")}`
  });

  // js/games/schiffe.js
  var SHIPS = [
    { k: "traeger", n: "Flugzeugtr\xE4ger", len: 5 },
    { k: "schlacht", n: "Schlachtschiff", len: 4 },
    { k: "zerstoerer3", n: "Zerst\xF6rer", len: 3 },
    { k: "patrouille", n: "Patrouillenboot", len: 2 }
  ];
  var DEFAULT = { w: 10, h: 10, fleet: { traeger: 1, schlacht: 1, zerstoerer3: 2, patrouille: 1 } };
  var OLD = { kreuzer: "zerstoerer3", uboot: "zerstoerer3", zerstoerer: "patrouille" };
  var normSunk = (o = {}) => {
    const r = {};
    for (const [k, c] of Object.entries(o)) {
      const nk = OLD[k] || k;
      r[nk] = (r[nk] || 0) + c;
    }
    return r;
  };
  var fleetOf = (m) => m?.fleet || DEFAULT.fleet;
  var boardOf = (m) => m?.board || { w: DEFAULT.w, h: DEFAULT.h };
  var fleetCount = (f) => SHIPS.reduce((a, s) => a + (+f[s.k] || 0), 0);
  var fleetCells = (f) => SHIPS.reduce((a, s) => a + (+f[s.k] || 0) * s.len, 0);
  var shipLen = (k) => SHIPS.find((s) => s.k === k)?.len || 0;
  var shipName = (k) => SHIPS.find((s) => s.k === k)?.n || k;
  var boardTxt = (b) => `${b.w}\xD7${b.h}`;
  var fleetTxt = (f) => SHIPS.filter((s) => f[s.k]).map((s) => `${f[s.k] > 1 ? `${f[s.k]}\xD7 ` : ""}${s.n}`).join(" \xB7 ");
  var SETUP_KEY = "kg.schiffe.setup";
  var lastSetup = () => {
    try {
      const v = JSON.parse(localStorage.getItem(SETUP_KEY));
      if (v?.fleet && v.w) return v;
    } catch {
    }
    return JSON.parse(JSON.stringify(DEFAULT));
  };
  var saveSetup = (v) => {
    try {
      localStorage.setItem(SETUP_KEY, JSON.stringify(v));
    } catch {
    }
  };
  function shipSvg(k, len, { sunk = false, cls = "" } = {}) {
    const W = len * 20, H = 16, hull = sunk ? "#5E6B78" : "#A9B6C2", deck = sunk ? "#4A5562" : "#7E8C99", line2 = "#2B3947";
    let body;
    if (k === "patrouille") body = `<path d="M3 5 H${W - 10} Q${W - 1} 8 ${W - 10} 11 H3 Q1 8 3 5Z" fill="${hull}" stroke="${line2}" stroke-width="1.2"/><rect x="10" y="6" width="9" height="4" rx="1.5" fill="${deck}"/><circle cx="27" cy="8" r="1.6" fill="${deck}"/>`;
    else if (k === "uboot") body = `<rect x="2" y="3" width="${W - 4}" height="10" rx="5" fill="${hull}" stroke="${line2}" stroke-width="1.2"/><rect x="${W / 2 - 6}" y="5" width="12" height="6" rx="2" fill="${deck}"/>`;
    else {
      body = `<path d="M3 4 H${W - 12} Q${W - 1} 8 ${W - 12} 12 H3 Q1 8 3 4Z" fill="${hull}" stroke="${line2}" stroke-width="1.2"/>`;
      if (k === "traeger") body += `<rect x="6" y="5.6" width="${W - 22}" height="4.8" fill="${deck}"/><path d="M10 8 H${W - 20}" stroke="#E8EEF3" stroke-width=".8" stroke-dasharray="4 3"/><rect x="${W - 34}" y="2.5" width="6" height="4" fill="${deck}" stroke="${line2}" stroke-width=".8"/>`;
      else for (let i = 0; i < len - 1; i++) body += `<rect x="${10 + i * 20}" y="6" width="${i === 1 ? 10 : 7}" height="4" rx="1" fill="${deck}"/>`;
    }
    const pegs = sunk ? Array.from({ length: len }, (_, i) => `<circle cx="${10 + i * 20}" cy="8" r="3.4" fill="#E63946" stroke="#7A1018" stroke-width=".8"/>`).join("") : "";
    return `<svg class="ship ${sunk ? "sunk" : ""} ${cls}" viewBox="0 0 ${W} ${H}" style="width:${len * 22}px" aria-hidden="true">${body}${pegs}</svg>`;
  }
  var FLAGS = [
    { n: "Flagge L", d: '<rect width="30" height="20" fill="#F6C90E"/><rect width="15" height="10" fill="#1B1B1B"/><rect x="15" y="10" width="15" height="10" fill="#1B1B1B"/>' },
    { n: "Flagge O", d: '<rect width="30" height="20" fill="#F6C90E"/><path d="M0 0 H30 V20Z" fill="#D7263D"/>' },
    { n: "Flagge U", d: '<rect width="30" height="20" fill="#fff"/><rect width="15" height="10" fill="#D7263D"/><rect x="15" y="10" width="15" height="10" fill="#D7263D"/>' },
    { n: "Flagge N", d: '<rect width="30" height="20" fill="#fff"/>' + [0, 1, 2, 3].flatMap((r) => [0, 1, 2, 3].map((c) => (r + c) % 2 ? "" : `<rect x="${c * 7.5}" y="${r * 5}" width="7.5" height="5" fill="#1D4E9E"/>`)).join("") },
    { n: "Flagge F", d: '<rect width="30" height="20" fill="#fff"/><path d="M15 2 L27 10 L15 18 L3 10Z" fill="#D7263D"/>' },
    { n: "Flagge K", d: '<rect width="15" height="20" fill="#F6C90E"/><rect x="15" width="15" height="20" fill="#1D4E9E"/>' },
    { n: "Flagge T", d: '<rect width="10" height="20" fill="#D7263D"/><rect x="10" width="10" height="20" fill="#fff"/><rect x="20" width="10" height="20" fill="#1D4E9E"/>' },
    { n: "Flagge P", d: '<rect width="30" height="20" fill="#1D4E9E"/><rect x="9" y="6" width="12" height="8" fill="#fff"/>' },
    { n: "Flagge I", d: '<rect width="30" height="20" fill="#F6C90E"/><circle cx="15" cy="10" r="5.5" fill="#1B1B1B"/>' },
    { n: "Flagge X", d: '<rect width="30" height="20" fill="#fff"/><rect x="12" width="6" height="20" fill="#1D4E9E"/><rect y="7" width="30" height="6" fill="#1D4E9E"/>' },
    { n: "Flagge H", d: '<rect width="15" height="20" fill="#fff"/><rect x="15" width="15" height="20" fill="#D7263D"/>' },
    { n: "Flagge J", d: '<rect width="30" height="20" fill="#1D4E9E"/><rect y="7" width="30" height="6" fill="#fff"/>' },
    { n: "Flagge A", d: '<path d="M0 0 H15 V20 H0Z" fill="#fff"/><path d="M15 0 H30 L22 10 L30 20 H15Z" fill="#1D4E9E"/>' },
    { n: "Flagge B", d: '<path d="M0 0 H30 L22 10 L30 20 H0Z" fill="#D7263D"/>' },
    { n: "Flagge C", d: '<rect width="30" height="20" fill="#1D4E9E"/><rect y="4" width="30" height="12" fill="#fff"/><rect y="8" width="30" height="4" fill="#D7263D"/>' },
    { n: "Flagge D", d: '<rect width="30" height="20" fill="#F6C90E"/><rect y="5" width="30" height="10" fill="#1D4E9E"/>' },
    { n: "Flagge E", d: '<rect width="30" height="10" fill="#1D4E9E"/><rect y="10" width="30" height="10" fill="#D7263D"/>' },
    { n: "Flagge G", d: '<rect width="30" height="20" fill="#F6C90E"/><rect x="5" width="5" height="20" fill="#1D4E9E"/><rect x="15" width="5" height="20" fill="#1D4E9E"/><rect x="25" width="5" height="20" fill="#1D4E9E"/>' },
    { n: "Flagge M", d: '<rect width="30" height="20" fill="#1D4E9E"/><path d="M0 0 L30 20 M30 0 L0 20" stroke="#fff" stroke-width="4"/>' },
    { n: "Flagge R", d: '<rect width="30" height="20" fill="#D7263D"/><rect x="12.5" width="5" height="20" fill="#F6C90E"/><rect y="7.5" width="30" height="5" fill="#F6C90E"/>' },
    { n: "Flagge S", d: '<rect width="30" height="20" fill="#fff"/><rect x="10" y="6" width="10" height="8" fill="#1D4E9E"/>' },
    { n: "Flagge V", d: '<rect width="30" height="20" fill="#fff"/><path d="M0 0 L30 20 M30 0 L0 20" stroke="#D7263D" stroke-width="4"/>' },
    { n: "Flagge W", d: '<rect width="30" height="20" fill="#1D4E9E"/><rect x="5" y="4" width="20" height="12" fill="#fff"/><rect x="10" y="7" width="10" height="6" fill="#D7263D"/>' },
    { n: "Flagge Y", d: '<rect width="30" height="20" fill="#F6C90E"/>' + [0, 1, 2, 3, 4, 5, 6].map((k) => `<path d="M${k * 8 - 20} 20 L${k * 8 - 16} 20 L${k * 8 + 4} 0 L${k * 8} 0Z" fill="#D7263D"/>`).join("") },
    { n: "Flagge Z", d: '<path d="M0 0 H30 L15 10Z" fill="#1B1B1B"/><path d="M30 0 V20 L15 10Z" fill="#D7263D"/><path d="M0 20 H30 L15 10Z" fill="#1D4E9E"/><path d="M0 0 V20 L15 10Z" fill="#F6C90E"/>' }
  ];
  var FLAG_COLOR = ["#C9A40B", "#D7263D", "#B8323F", "#1D4E9E", "#E0525F", "#2F6FC4", "#7D3C98", "#3A6EA5", "#8C7A0A", "#4F7CC2", "#C2185B", "#14708C", "#5B8DD9", "#E5484D", "#2B7A9E", "#B89B0B", "#9B2C5E", "#C9A40B", "#3F5FAE", "#E06C1A", "#6E7FBF", "#C43D52", "#2F4F9E", "#D9822B", "#475569"];
  var flag = (x) => `<svg class="sflag" viewBox="0 0 34 24" aria-hidden="true"><defs><clipPath id="fc"><rect width="30" height="20"/></clipPath></defs><g transform="translate(2 2)"><g clip-path="url(#fc)">${x.d}</g><rect width="30" height="20" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="1" rx="1.5"/></g></svg>`;
  var sunkOf = (m, pid) => normSunk(m.sunk?.[pid]);
  var countSunk = (m, pid) => Object.values(sunkOf(m, pid)).reduce((a, b) => a + (+b || 0), 0);
  var hitsOf = (m, pid) => Object.entries(sunkOf(m, pid)).reduce((a, [k, c]) => a + shipLen(k) * c, 0);
  var lostOf = (m, pid) => m.players.length === 2 ? countSunk(m, m.players.find((p) => p !== pid)) : null;
  function stats(ms) {
    const st = perPlayer(ms, { total: (m, pid) => countSunk(m, pid) });
    for (const s of st) {
      let sunk = 0, lost = 0, duels = 0, perfect = 0, close = 0, shots = 0, shotHits = 0, startG = 0, startW = 0, surv = [], winShots = [];
      const byType = {}, availType = {};
      let fewest = null;
      for (const { m, won } of s.results) {
        const f = fleetOf(m), opp = m.players.length - 1;
        const c = countSunk(m, s.id);
        sunk += c;
        for (const [k, n] of Object.entries(sunkOf(m, s.id))) byType[k] = (byType[k] || 0) + n;
        for (const sh2 of SHIPS) availType[sh2.k] = (availType[sh2.k] || 0) + (+f[sh2.k] || 0) * opp;
        const l = lostOf(m, s.id);
        if (l != null) {
          duels++;
          lost += l;
          if (won) {
            const left = fleetCount(f) - l;
            surv.push(left);
            if (l === 0) perfect++;
            if (left === 1) close++;
          }
        }
        const sh = +m.shots?.[s.id];
        if (sh > 0) {
          shots += sh;
          shotHits += hitsOf(m, s.id);
          if (won) {
            winShots.push(sh);
            if (fewest == null || sh < fewest.n) fewest = { n: sh, board: boardTxt(boardOf(m)) };
          }
        }
        if (m.starter === s.id) {
          startG++;
          if (won) startW++;
        }
      }
      const fav = Object.entries(byType).filter(([k]) => availType[k]).sort((a, b) => b[1] / availType[b[0]] - a[1] / availType[a[0]])[0];
      Object.assign(s, {
        sunk,
        lost: duels ? lost : null,
        balance: duels ? sunk - lost : null,
        avgSunk: s.games ? sunk / s.games : 0,
        perfect,
        close,
        survAvg: surv.length ? surv.reduce((a, b) => a + b, 0) / surv.length : null,
        accuracy: shots ? shotHits / shots : null,
        shots,
        fewestShots: fewest?.n ?? null,
        fewestBoard: fewest?.board,
        startRate: startG ? startW / startG : null,
        startG,
        fav: fav ? fav[0] : null,
        favN: fav ? fav[1] : 0,
        player: { id: s.id, name: s.name }
      });
    }
    return st;
  }
  function shipSurvival(ms) {
    const out = SHIPS.map((sh) => ({ ...sh, avail: 0, sunk: 0 }));
    for (const m of ms) {
      const f = fleetOf(m);
      for (const o of out) {
        o.avail += (+f[o.k] || 0) * m.players.length;
        for (const pid of m.players) o.sunk += +(sunkOf(m, pid)[o.k] || 0);
      }
    }
    for (const o of out) o.rate = o.avail ? Math.min(1, o.sunk / o.avail) : null;
    return out.filter((o) => o.avail);
  }
  function boardTable(ms) {
    const map = /* @__PURE__ */ new Map();
    for (const m of ms) {
      const key = boardTxt(boardOf(m)), r = map.get(key) || { key, cells: boardOf(m).w * boardOf(m).h, games: 0, winShots: [], shots: 0, hits: 0, fleetCells: 0 };
      r.games++;
      r.fleetCells += fleetCells(fleetOf(m));
      for (const p of m.players) {
        const sh = +m.shots?.[p];
        if (sh > 0) {
          r.shots += sh;
          r.hits += hitsOf(m, p);
          if (m.winners?.includes(p)) r.winShots.push(sh);
        }
      }
      map.set(key, r);
    }
    const rows = [...map.values()].sort((a, b) => a.cells - b.cells);
    return `<div class="table-wrap"><table class="lb"><thead><tr><th class="l">Spielfeld</th><th>Partien</th><th>\xD8 Schiffsfelder</th><th>\xD8 Sch\xFCsse bis Sieg</th><th>Trefferquote</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td class="l">${r.key}</td><td>${r.games}</td><td>${fmtNum(r.fleetCells / r.games)} <small>(${fmtPct(r.fleetCells / r.games / r.cells)})</small></td><td>${r.winShots.length ? fmtNum(r.winShots.reduce((a, b) => a + b, 0) / r.winShots.length, 0) : "\u2013"}</td><td>${r.shots ? fmtPct(r.hits / r.shots) : "\u2013"}</td></tr>`).join("")}</tbody></table></div>
    <p class="hint">\xD8 Schiffsfelder: wie viele Felder von Schiffen belegt waren (Anteil am Spielfeld). Je voller das Feld, desto schneller wird getroffen.</p>`;
  }
  var g = {
    id: "schiffe",
    name: "Schiffe versenken",
    theme: "theme-schiffe",
    themeColor: "#0F2A44",
    dot: "#E63946",
    avatar: (p, size = "dot") => `<span class="av av-${size}" aria-hidden="true">${flag(pickFor("schiffe", FLAGS, p.id))}</span>`,
    icons: { pal: FLAGS, current: (p) => pickFor("schiffe", FLAGS, p.id), render: (x) => flag(x) },
    colorOf: (id) => FLAG_COLOR[FLAGS.indexOf(pickFor("schiffe", FLAGS, id))] || "#4F7CC2",
    winIcon: () => shipSvg("traeger", 5, { cls: "toast-ship" }),
    logo: () => `<div class="lg-schiffe"><div class="sv-grid"></div>${shipSvg("schlacht", 4, { cls: "s1" })}${shipSvg("patrouille", 2, { sunk: true, cls: "s2" })}<i class="peg w p1"></i><i class="peg w p2"></i><i class="peg r p3"></i><span class="nm">Schiffe versenken</span></div>`,
    header: () => `<div class="sv-radar" aria-hidden="true"><i class="sweep"></i><i class="blip b1"></i><i class="blip b2"></i><i class="blip b3"></i></div><h1 class="g-title">Schiffe<br>versenken</h1><p class="g-sub">Treffer. Versenkt.</p>${onlineLink("Online spielen", "sv-online-head")}`
  };
  var ONLINE_URL = "https://liviuweb.github.io/schiffe-versenken/";
  var VARIANTS = [["all", "Alle"], ["klassisch", "Klassisch"], ["faehigkeiten", "Mit F\xE4higkeiten"]];
  var VARIANT_NAME = { klassisch: "Klassisch", faehigkeiten: "Mit F\xE4higkeiten" };
  var LEVELS = [["leicht", "Leicht"], ["mittel", "Mittel"], ["schwer", "Schwer"]];
  var levelName = (k) => (LEVELS.find(([id]) => id === k) || LEVELS[1])[1];
  var isSolo = (m) => m.mode === "solo";
  var variantOf = (m) => m.variant || "klassisch";
  var view2 = { mode: "duell", variant: "all" };
  var all = () => matchesOf("schiffe");
  var inVariant = (m) => view2.variant === "all" || m.solo === "wellen" || variantOf(m) === view2.variant;
  var list = () => all().filter((m) => !isSolo(m) && (m.players || []).length >= 2 && inVariant(m));
  var soloList = (kind) => all().filter((m) => isSolo(m) && m.players?.[0] && (!kind || m.solo === kind) && inVariant(m));
  var linkIco = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
  function onlineLink(label = "Online spielen", cls = "") {
    return `<a class="sv-online ${cls}" href="${ONLINE_URL}" target="_blank" rel="noopener">${label}${linkIco}</a>`;
  }
  var onlinePanel = (text) => `<section class="panel sv-onl"><div><h2 class="panel-title">Online spielen</h2><p>${text}</p></div>${onlineLink("Zum Online-Spiel")}</section>`;
  function filterBar2() {
    return `<div class="filters">${seg("mode", [["duell", "Duelle"], ["solo", "Einzelspieler"]], view2.mode, "seg-big")}${seg("variant", VARIANTS, view2.variant)}</div>`;
  }
  function withFilters(el, ctx, views, rules = false) {
    el.innerHTML = `${filterBar2()}${rules ? rulesPanel(g) : ""}<div data-body></div>`;
    $$("[data-seg]", el).forEach((s) => s.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      view2[s.dataset.seg] = b.dataset.v;
      withFilters(el, ctx, views, rules);
    }));
    views[view2.mode]($("[data-body]", el), ctx);
  }
  function dailyTable(ms) {
    const by = /* @__PURE__ */ new Map();
    for (const m of ms) {
      if (m.solo !== "jagd" || !m.daily) continue;
      const pid = m.players[0], rows = by.get(m.daily) || [];
      const r = { pid, name: playerName(pid, m), moves: +m.moves || 0, score: +m.score || 0 };
      const ex = rows.find((x) => x.pid === pid);
      if (!ex) rows.push(r);
      else if (r.score > ex.score) Object.assign(ex, r);
      by.set(m.daily, rows);
    }
    return [...by.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([date, rows]) => {
      rows.sort((a, b) => b.score - a.score || a.moves - b.moves);
      rows.forEach((r) => {
        r.best = rows.length > 1 && r.score === rows[0].score;
      });
      return { date, rows };
    });
  }
  function soloStats(ms) {
    const map = /* @__PURE__ */ new Map();
    for (const m of ms) {
      const pid = m.players[0];
      if (!map.has(pid)) map.set(pid, {
        id: pid,
        name: playerName(pid, m),
        games: 0,
        cpuG: 0,
        cpuW: 0,
        lv: Object.fromEntries(LEVELS.map(([k]) => [k, { g: 0, w: 0 }])),
        cpuFewest: null,
        cpuStartG: 0,
        cpuStartW: 0,
        jagdG: 0,
        jagdBest: null,
        jagdScores: [],
        jagdMoves: null,
        dailyG: 0,
        dailyWins: 0,
        wellenG: 0,
        wellenShips: null,
        wellenWave: null,
        wellenAll: [],
        shots: 0,
        hits: 0
      });
      const s = map.get(pid);
      s.games++;
      const sh = +m.shots?.[pid] || 0, h = +m.hits;
      if (sh > 0 && Number.isFinite(h)) {
        s.shots += sh;
        s.hits += h;
      }
      if (m.solo === "cpu") {
        const w = m.result === "win", l = s.lv[m.level] || s.lv.mittel;
        s.cpuG++;
        l.g++;
        if (w) {
          s.cpuW++;
          l.w++;
          if (sh && (s.cpuFewest == null || sh < s.cpuFewest)) s.cpuFewest = sh;
        }
        if (m.starter === pid) {
          s.cpuStartG++;
          if (w) s.cpuStartW++;
        }
      } else if (m.solo === "jagd") {
        const sc = +m.score || 0;
        s.jagdG++;
        s.jagdScores.push(sc);
        if (m.daily) s.dailyG++;
        if (s.jagdBest == null || sc > s.jagdBest) {
          s.jagdBest = sc;
          s.jagdBestMoves = +m.moves || 0;
          s.jagdBestBoard = boardTxt(boardOf(m));
        }
        if (s.jagdMoves == null || +m.moves < s.jagdMoves) s.jagdMoves = +m.moves;
      } else if (m.solo === "wellen") {
        const n = +m.ships || 0, wv = (+m.waves || 0) + 1;
        s.wellenG++;
        s.wellenAll.push(n);
        if (s.wellenShips == null || n > s.wellenShips || n === s.wellenShips && wv > s.wellenWave) {
          s.wellenShips = n;
          s.wellenWave = wv;
        }
      }
    }
    for (const d of dailyTable(ms)) for (const r of d.rows) if (r.best && map.has(r.pid)) map.get(r.pid).dailyWins++;
    const avg = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    for (const s of map.values()) {
      Object.assign(s, {
        player: { id: s.id, name: s.name },
        cpuRate: s.cpuG ? s.cpuW / s.cpuG : null,
        schwerW: s.lv.schwer.w,
        soloAcc: s.shots ? s.hits / s.shots : null,
        jagdAvg: avg(s.jagdScores),
        wellenAvg: avg(s.wellenAll)
      });
      for (const [k] of LEVELS) s[`lv_${k}`] = s.lv[k].g ? s.lv[k].w / s.lv[k].g : null;
    }
    return [...map.values()];
  }
  var wl = (o) => o.g ? `${o.w}<small class="muted">/${o.g}</small>` : '<span class="muted">\u2013</span>';
  function levelTable(st) {
    const rows = st.filter((s) => s.cpuG).sort((a, b) => b.cpuW - a.cpuW || b.cpuRate - a.cpuRate), okQ = new Set(qual(rows, "cpuRate"));
    if (!rows.length) return '<p class="empty">Noch keine Partie gegen den Computer.</p>';
    return `<div class="table-wrap"><table class="lb"><thead><tr><th class="l">Spieler</th>${LEVELS.map(([, n]) => `<th>${n}</th>`).join("")}<th>Quote</th></tr></thead><tbody>
    ${rows.map((s) => `<tr><td class="l">${g.avatar(s.player, "mini")}<span class="nm">${esc(s.name)}</span></td>${LEVELS.map(([k]) => `<td>${wl(s.lv[k])}</td>`).join("")}<td>${okQ.has(s) ? fmtPct(s.cpuRate) : '<span class="muted">\u2013</span>'}</td></tr>`).join("")}</tbody></table></div>
    <p class="hint">Siege / Partien je Stufe. Quote ab ${minGames(rows, "cpuRate")} Partien.</p>`;
  }
  function dailyBlock(ms, max = 5) {
    const days = dailyTable(ms).slice(0, max);
    if (!days.length) return '<p class="empty">Noch keine Tagesmission gespielt.</p>';
    return `<ul class="sv-days">${days.map((d) => `<li><span class="sv-day">${fmtDate(d.date)}</span><span class="sv-dayrows">${d.rows.map((r) => `<span class="sv-dr ${r.best ? "best" : ""}">${g.avatar({ id: r.pid, name: r.name }, "mini")}<span class="nm">${esc(r.name)}</span><b>${r.score}</b><small>${plural(r.moves, "Zug", "Z\xFCge")}</small></span>`).join("")}</span></li>`).join("")}</ul>
    <p class="hint">Alle spielen am selben Tag dasselbe R\xE4tsel. Punkte: 100 = so gut wie blind geschossen, mehr ist besser.</p>`;
  }
  function soloLine(m) {
    const pid = m.players[0], nm = playerName(pid, m), sh = +m.shots?.[pid] || 0;
    const who2 = `<span class="who">${g.avatar({ id: pid, name: nm }, "mini")}${esc(nm)}</span>`;
    const acc = sh && m.hits != null ? `<small class="muted">${fmtPct(m.hits / sh)} Treffer</small>` : "";
    let head, res;
    if (m.solo === "cpu") {
      const win = m.result === "win";
      head = `Gegen den Computer \xB7 ${levelName(m.level)}`;
      res = `<b class="${win ? "sv-ok" : "sv-bad"}">${win ? "Sieg" : "Niederlage"}${m.resigned ? " (aufgegeben)" : ""}</b><small class="muted">${countSunk(m, pid)}:${m.lost ?? "\u2013"} Schiffe</small>`;
    } else if (m.solo === "jagd") {
      head = m.daily ? m.daily === m.date ? "Tagesmission" : `Tagesmission vom ${fmtDate(m.daily)}` : `Flottenjagd \xB7 ${boardTxt(boardOf(m))}`;
      res = `<b>${m.score} Punkte</b><small class="muted">${plural(+m.moves || 0, "Zug", "Z\xFCge")}${m.penalties ? ` (+${m.penalties} Strafe)` : ""}</small>`;
    } else {
      head = "Letzte Granate";
      res = `<b>${plural(+m.ships || 0, "Schiff", "Schiffe")}</b><small class="muted">bis Welle ${(+m.waves || 0) + 1}${m.crates ? ` \xB7 ${plural(m.crates, "Kiste", "Kisten")}` : ""}</small>`;
    }
    const v = m.solo !== "wellen" && !m.daily && m.variant ? ` \xB7 ${VARIANT_NAME[m.variant] || m.variant}` : "";
    return `<div class="mini-hist sv-solo"><span class="hist-date">${fmtDate(m.date)} \xB7 ${head}${v}</span><div class="sv-srow">${who2}<span class="sv-res">${res}${acc}</span></div></div>`;
  }
  var tileOf = (st) => (title, key, fmt, opts = {}) => {
    const r = top(st, key, opts);
    return statTile(title, r ? fmt(r.value) : "\u2013", r ? whoList(g, r.who) : '<span class="muted">noch niemand</span>', typeof opts.note === "function" ? r ? opts.note(r) : "" : tileNote(st, key, opts.note));
  };
  var ONLINE_TXT = "Zwei Handys, zwei Flotten \u2013 auch aus verschiedenen St\xE4dten. Oder allein gegen den Computer, Flottenjagd, Tagesmission und Letzte Granate. Die Ergebnisse landen automatisch hier.";
  function dashboard2(el, ctx) {
    if (!all().length) {
      el.innerHTML = `${rulesPanel(g)}<div class="empty-state panel"><p>Noch keine Seeschlacht eingetragen.</p><button class="btn btn-primary" type="button" data-new>Partie eintragen</button></div>${onlinePanel(ONLINE_TXT)}`;
      $("[data-new]", el).onclick = () => ctx.go("neu");
      return;
    }
    withFilters(el, ctx, { duell: duelDashboard, solo: soloDashboard }, true);
  }
  function duelDashboard(el, ctx) {
    const ms = list(), st = stats(ms);
    if (!ms.length) {
      el.innerHTML = `<div class="empty-state panel"><p>Keine Duelle${view2.variant !== "all" ? " in dieser Auswahl" : ""}.</p><button class="btn btn-primary" type="button" data-new>Partie eintragen</button> ${onlineLink()}</div>`;
      $("[data-new]", el).onclick = () => ctx.go("neu");
      return;
    }
    const T = tileOf(st);
    const tiles = [
      T("Meiste Siege", "wins", (v) => v),
      T("Beste Siegquote", "rate", fmtPct, { min: 3, note: "ab 3 Partien" }),
      T("Meiste Schiffe versenkt", "sunk", (v) => v),
      T("Beste Flottenbilanz", "balance", (v) => v > 0 ? `+${v}` : v, { note: "versenkt minus verloren" }),
      T("Treffsicherste Hand", "accuracy", fmtPct, { filter: (s) => s.shots >= 30, note: "Treffer pro Schuss" }),
      T("Schnellster Sieg", "fewestShots", (v) => `${v} Sch\xFCsse`, { low: true, note: (r) => r.who.length === 1 ? `auf ${r.who[0].fewestBoard} Feldern` : "" }),
      T("Perfekte Siege", "perfect", (v) => `${v}\xD7`, { filter: (s) => s.perfect > 0, note: "ohne ein eigenes Schiff zu verlieren" }),
      T("L\xE4ngste Siegesserie", "streak", (v) => plural(v, "Sieg", "Siege"), { filter: (s) => s.streak > 0 })
    ];
    const starts = ms.filter((m) => m.starter && m.winners?.length);
    const startRate = starts.length ? starts.filter((m) => m.winners.includes(m.starter)).length / starts.length : null;
    const online = ms.filter((m) => m.online).length;
    const recent = [...ms].reverse().slice(0, 3);
    el.innerHTML = `<div class="stats-grid">${tiles.join("")}</div>
    ${startRate != null ? `<section class="panel first"><h2 class="panel-title">Lohnt sich der erste Schuss?</h2><p class="big-q"><b>${fmtPct(startRate)}</b> der Partien gewinnt, wer anf\xE4ngt <span class="muted">(${plural(starts.length, "Partie", "Partien")})</span></p></section>` : ""}
    <section class="panel"><h2 class="panel-title">Zuletzt</h2><p class="hint sv-split">${plural(ms.length, "Duell", "Duelle")} \xB7 ${online} online \xB7 ${ms.length - online} am Brett</p>${recent.map(line).join("")}<button class="btn btn-ghost wide" type="button" data-all>Alle Partien</button></section>`;
    $("[data-all]", el).onclick = () => ctx.go("verlauf");
  }
  function soloDashboard(el, ctx) {
    const ms = soloList();
    if (!ms.length) {
      el.innerHTML = `<div class="empty-state panel"><p>Noch keine Einzelspieler-Ergebnisse${view2.variant !== "all" ? " in dieser Auswahl" : ""}.</p><p class="hint">Gegen den Computer, Flottenjagd, Tagesmission und Letzte Granate spielt man im Online-Spiel \u2013 die Ergebnisse landen automatisch hier.</p>${onlineLink()}</div>`;
      return;
    }
    const st = soloStats(ms), T = tileOf(st);
    const tiles = [
      T("Siege gegen den Computer", "cpuW", (v) => v, { filter: (s) => s.cpuG > 0 }),
      T("Beste Quote gegen den Computer", "cpuRate", fmtPct, { filter: (s) => s.cpuG >= 3, note: "ab 3 Partien" }),
      T("Bezwinger von \u201ESchwer\u201C", "schwerW", (v) => `${v}\xD7`, { filter: (s) => s.schwerW > 0, note: "Siege auf der schwersten Stufe" }),
      T("Beste Flottenjagd", "jagdBest", (v) => `${v} Punkte`, { filter: (s) => s.jagdG > 0, note: (r) => r.who.length === 1 ? `${plural(r.who[0].jagdBestMoves, "Zug", "Z\xFCge")} auf ${r.who[0].jagdBestBoard}` : "" }),
      T("Tagessiege", "dailyWins", (v) => `${v}\xD7`, { filter: (s) => s.dailyWins > 0, note: "beste Tagesmission des Tages" }),
      T("Rekord Letzte Granate", "wellenShips", (v) => plural(v, "Schiff", "Schiffe"), { filter: (s) => s.wellenG > 0, note: (r) => r.who.length === 1 ? `bis Welle ${r.who[0].wellenWave}` : "" }),
      T("Treffsicherste Hand", "soloAcc", fmtPct, { filter: (s) => s.shots >= 30, note: "Treffer pro Schuss, alle Einzelspiele" }),
      T("Flei\xDFigster Kapit\xE4n", "games", (v) => plural(v, "Spiel", "Spiele"), { note: "Einzelspiele insgesamt" })
    ];
    const recent = [...ms].reverse().slice(0, 4);
    el.innerHTML = `<div class="stats-grid">${tiles.join("")}</div>
    <section class="panel"><h2 class="panel-title">Tagesmission</h2>${dailyBlock(ms, 3)}</section>
    <section class="panel"><h2 class="panel-title">Gegen den Computer</h2>${levelTable(st)}</section>
    <section class="panel"><h2 class="panel-title">Zuletzt</h2>${recent.map(soloLine).join("")}<button class="btn btn-ghost wide" type="button" data-all>Alle Ergebnisse</button></section>`;
    $("[data-all]", el).onclick = () => ctx.go("verlauf");
  }
  function line(m) {
    const f = fleetOf(m), opp = m.players.length - 1, total = fleetCount(f) * opp;
    return `<div class="mini-hist sv-line"><span class="hist-date">${fmtDate(m.date)} \xB7 ${boardTxt(boardOf(m))} \xB7 ${plural(fleetCount(f), "Schiff", "Schiffe")}${m.online ? ` \xB7 <span class="sv-tag">Online${m.variant === "faehigkeiten" ? " \xB7 F\xE4higkeiten" : ""}</span>` : ""}</span>
    ${[...m.players].sort((a, b) => countSunk(m, b) - countSunk(m, a)).map((p) => `<div class="sv-row ${m.winners?.includes(p) ? "win" : ""}">
      <span class="who">${g.avatar({ id: p, name: playerName(p, m) }, "mini")}${esc(playerName(p, m))}</span>
      <span class="sv-mini">${SHIPS.flatMap((sh) => Array.from({ length: (+f[sh.k] || 0) * opp }, (_, i) => `<i class="${i < (sunkOf(m, p)[sh.k] || 0) ? "hit" : ""}" style="--l:${sh.len}" title="${esc(sh.n)}"></i>`)).join("")}</span>
      <b>${countSunk(m, p)}/${total}</b></div>`).join("")}
  </div>`;
  }
  var editing2 = null;
  function neu(el, ctx) {
    const e = editing2;
    editing2 = null;
    const base = e ? { ...boardOf(e), fleet: { ...fleetOf(e) } } : lastSetup();
    const S = {
      id: e?.id,
      created: e?.created,
      date: e?.date || today(),
      w: base.w,
      h: base.h,
      fleet: { ...DEFAULT.fleet, ...base.fleet },
      sel: new Set(e?.players || []),
      sunk: Object.fromEntries(Object.entries(e?.sunk || {}).map(([p, o]) => [p, normSunk(o)])),
      shots: { ...e?.shots || {} },
      starter: e?.starter || null,
      winner: e ? e.winners?.length ? e.winners[0] : "none" : null,
      winnerTouched: !!e
    };
    SHIPS.forEach((sh) => {
      S.fleet[sh.k] = +normSunk(base.fleet)[sh.k] || 0;
    });
    el.innerHTML = `${rulesPanel(g)}${e?.online ? `<p class="notice sv-note">Diese Partie wurde online gespielt. \xC4nderungen hier \xFCberschreiben das Ergebnis aus dem Online-Spiel.</p>` : e ? "" : `<section class="panel sv-onl sm"><p>Online-Duelle und Einzelspiele tr\xE4gt das <b>Online-Spiel</b> automatisch ein. Hier nur Partien am echten Spielbrett eintragen.</p></section>`}
    <section class="panel"><div class="setup-grid">
      <label class="field"><span>Gespielt am</span><input type="date" id="vDate" value="${S.date}"></label>
      <div><span class="field-label">Spielfeld</span>
        <div class="sv-size"><input type="number" inputmode="numeric" min="4" max="30" id="vW" value="${S.w}" aria-label="Breite"><span>\xD7</span><input type="number" inputmode="numeric" min="4" max="30" id="vH" value="${S.h}" aria-label="H\xF6he"></div>
        <div class="chips sv-presets">${[[8, 8], [10, 10], [12, 12]].map(([w, h]) => `<button type="button" class="chip" data-size="${w}x${h}">${w}\xD7${h}</button>`).join("")}</div>
      </div>
    </div>
    <span class="field-label sv-fl">Flotte \u2013 wie viele Schiffe hatte jeder?</span>
    <div class="sv-fleet">${SHIPS.map((sh) => `<div class="sv-ft" data-k="${sh.k}">${shipSvg(sh.k, sh.len)}<span class="sv-ft-n">${esc(sh.n)}<small>${sh.len} Felder</small></span>
      <span class="step"><button type="button" data-fd="-1" aria-label="${esc(sh.n)} weniger">\u2212</button><b data-fc>${S.fleet[sh.k]}</b><button type="button" data-fd="1" aria-label="${esc(sh.n)} mehr">+</button></span></div>`).join("")}</div>
    <p class="hint" id="fleetNote"></p>
    </section>
    <section class="panel" id="vPick"></section>
    <div id="vBoards"></div>
    <section class="panel" id="vWin"></section>
    <div class="save-wrap"><button class="btn btn-primary big" type="button" id="vSave">${S.id ? "\xC4nderungen speichern" : "Seeschlacht speichern"}</button></div>`;
    playerPicker($("#vPick", el), { game: g, selected: S.sel, min: 2, max: 4, onChange: () => draw() });
    const ids = () => {
      const ps = playersByCreated().map((p) => p.id);
      return [...S.sel].sort((a, b) => ps.indexOf(a) - ps.indexOf(b));
    };
    const nm = (p) => playerName(p, e);
    const opp = () => Math.max(1, ids().length - 1);
    const maxOf = (k) => (+S.fleet[k] || 0) * opp();
    const total = () => fleetCount(S.fleet) * opp();
    function note() {
      const cells = fleetCells(S.fleet), area = S.w * S.h;
      $("#fleetNote", el).innerHTML = `${plural(fleetCount(S.fleet), "Schiff", "Schiffe")} \xB7 ${cells} von ${area} Feldern belegt (${fmtPct(cells / area)})${cells > area ? " \u2013 <b>passt so nicht aufs Spielfeld</b>" : ""}`;
      $$(".sv-presets .chip", el).forEach((c) => c.setAttribute("aria-pressed", c.dataset.size === `${S.w}x${S.h}`));
    }
    function clampSunk() {
      for (const p of Object.keys(S.sunk)) for (const k of Object.keys(S.sunk[p])) S.sunk[p][k] = Math.min(S.sunk[p][k], maxOf(k));
    }
    const setSize = () => {
      S.w = Math.max(4, Math.min(30, parseInt($("#vW", el).value, 10) || 10));
      S.h = Math.max(4, Math.min(30, parseInt($("#vH", el).value, 10) || 10));
      note();
    };
    $("#vW", el).addEventListener("input", setSize);
    $("#vH", el).addEventListener("input", setSize);
    $$(".sv-presets .chip", el).forEach((c) => c.addEventListener("click", () => {
      const [w, h] = c.dataset.size.split("x");
      $("#vW", el).value = w;
      $("#vH", el).value = h;
      setSize();
    }));
    $$(".sv-ft", el).forEach((row) => row.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-fd]");
      if (!b) return;
      const k = row.dataset.k;
      S.fleet[k] = Math.max(0, Math.min(9, (+S.fleet[k] || 0) + +b.dataset.fd));
      $("[data-fc]", row).textContent = S.fleet[k];
      row.classList.toggle("off", !S.fleet[k]);
      clampSunk();
      note();
      draw();
    }));
    $$(".sv-ft", el).forEach((row) => row.classList.toggle("off", !S.fleet[row.dataset.k]));
    function autoWinner() {
      if (S.winnerTouched) return;
      const done = fleetCount(S.fleet) ? ids().filter((p) => SHIPS.every((sh) => (S.sunk[p]?.[sh.k] || 0) >= maxOf(sh.k))) : [];
      S.winner = done.length === 1 ? done[0] : null;
    }
    function draw() {
      note();
      const P = ids(), box = $("#vBoards", el);
      if (P.length < 2) {
        box.innerHTML = "";
        $("#vWin", el).innerHTML = '<span class="field-label">Wer hat gewonnen?</span><p class="hint">W\xE4hle mindestens zwei Spieler.</p>';
        return;
      }
      box.innerHTML = P.map((p) => {
        const o = P.filter((x) => x !== p);
        return `<section class="panel sv-board" data-p="${p}">
        <div class="sv-head"><span class="who">${g.avatar({ id: p, name: nm(p) }, "dot")}<b>${esc(nm(p))}</b></span><span class="sv-count"><b data-cnt>0</b> / ${total()} versenkt</span></div>
        <p class="hint">Welche Schiffe ${P.length === 2 ? `von <b>${esc(nm(o[0]))}</b>` : "der Gegner"} hat ${esc(nm(p))} versenkt? Antippen zum Versenken.</p>
        <div class="sv-ships">${SHIPS.flatMap((sh) => Array.from({ length: maxOf(sh.k) }, (_, i) => `<button type="button" class="sv-ship" data-k="${sh.k}" data-i="${i}" aria-pressed="false" aria-label="${esc(sh.n)} ${i + 1}">${shipSvg(sh.k, sh.len)}${shipSvg(sh.k, sh.len, { sunk: true })}<small>${esc(sh.n)}</small></button>`)).join("") || '<p class="empty">Oben zuerst die Flotte festlegen.</p>'}</div>
        <div class="sv-extra">
          <label class="sv-shots"><span>Sch\xFCsse <small>(optional)</small></span><input type="number" inputmode="numeric" min="0" data-shots="${p}" value="${S.shots[p] ?? ""}" placeholder="\u2013"></label>
          <label class="tick"><input type="radio" name="starter" value="${p}" ${S.starter === p ? "checked" : ""}><span>hat angefangen</span></label>
        </div>
      </section>`;
      }).join("");
      P.forEach(paint);
      $$(".sv-ship", box).forEach((b) => b.addEventListener("click", () => {
        var _a;
        const p = b.closest(".sv-board").dataset.p, k = b.dataset.k, i = +b.dataset.i;
        const cur = S.sunk[p]?.[k] || 0;
        ((_a = S.sunk)[p] || (_a[p] = {}))[k] = i < cur ? i : i + 1;
        paint(p);
        autoWinner();
        drawWin();
      }));
      $$("[data-shots]", box).forEach((i) => i.addEventListener("input", () => {
        S.shots[i.dataset.shots] = i.value === "" ? null : +i.value;
      }));
      $$('input[name="starter"]', box).forEach((r) => r.addEventListener("change", () => {
        S.starter = r.value;
      }));
      autoWinner();
      drawWin();
    }
    function paint(p) {
      const card3 = $(`.sv-board[data-p="${p}"]`, el);
      if (!card3) return;
      $$(".sv-ship", card3).forEach((b) => b.setAttribute("aria-pressed", +b.dataset.i < (S.sunk[p]?.[b.dataset.k] || 0)));
      $("[data-cnt]", card3).textContent = Object.values(S.sunk[p] || {}).reduce((a, b) => a + b, 0);
    }
    function drawWin() {
      const P = ids(), box = $("#vWin", el);
      if (P.length < 2) return;
      box.innerHTML = `<span class="field-label">Wer hat gewonnen?</span><div class="chips">${P.map((p) => `<button type="button" class="chip" data-w="${p}" aria-pressed="${S.winner === p}">${g.avatar({ id: p, name: nm(p) }, "dot")}<span>${esc(nm(p))}</span></button>`).join("")}
      <button type="button" class="chip" data-w="none" aria-pressed="${S.winner === "none"}"><span>Abgebrochen</span></button></div>
      <p class="hint">${S.winnerTouched ? "" : "Wer die ganze gegnerische Flotte versenkt, wird automatisch ausgew\xE4hlt."}</p>`;
      $$("[data-w]", box).forEach((b) => b.addEventListener("click", () => {
        S.winner = b.dataset.w;
        S.winnerTouched = true;
        drawWin();
      }));
    }
    draw();
    $("#vSave", el).onclick = async () => {
      const P = ids();
      if (!fleetCount(S.fleet)) return toast("Lege zuerst fest, welche Schiffe es gab.");
      if (P.length < 2) return toast("W\xE4hle mindestens zwei Spieler.");
      if (!S.winner) return toast("W\xE4hle, wer gewonnen hat \u2013 oder \u201EAbgebrochen\u201C.");
      clampSunk();
      const fleet = Object.fromEntries(SHIPS.filter((sh) => S.fleet[sh.k]).map((sh) => [sh.k, S.fleet[sh.k]]));
      const sunk = Object.fromEntries(P.map((p) => [p, Object.fromEntries(Object.entries(S.sunk[p] || {}).filter(([, c]) => c > 0))]));
      const totals = Object.fromEntries(P.map((p) => [p, Object.values(sunk[p]).reduce((a, b) => a + b, 0)]));
      const winners = S.winner === "none" ? [] : [S.winner];
      const pl = places(totals);
      if (winners.length) {
        P.forEach((p) => {
          if (p !== winners[0] && pl[p] === 1) pl[p] = 2;
        });
        pl[winners[0]] = 1;
      }
      const shots = Object.fromEntries(P.filter((p) => S.shots[p] > 0).map((p) => [p, S.shots[p]]));
      const m = {
        id: S.id,
        created: S.created,
        game: "schiffe",
        date: $("#vDate", el).value || today(),
        board: { w: S.w, h: S.h },
        fleet,
        players: P,
        sunk,
        totals,
        places: pl,
        winners,
        ...Object.keys(shots).length ? { shots } : {},
        ...S.starter && P.includes(S.starter) ? { starter: S.starter } : {},
        ...e?.online ? { online: true } : {},
        ...e?.variant ? { variant: e.variant } : {},
        tags: [`${S.w}\xD7${S.h}`, plural(fleetCount(fleet), "Schiff", "Schiffe"), ...e?.variant ? [VARIANT_NAME[e.variant] || e.variant] : [], ...e?.online ? ["Online"] : [], ...e?.tags?.includes("aufgegeben") ? ["aufgegeben"] : [], ...winners.length ? [] : ["abgebrochen"]]
      };
      try {
        await saveMatch(m);
        saveSetup({ w: S.w, h: S.h, fleet: S.fleet });
        toast(winners.length ? `<b>Versenkt!</b> ${esc(nm(winners[0]))} gewinnt die Seeschlacht.` : "<b>Gespeichert.</b> Partie ohne Sieger.", { icon: g.winIcon() });
        ctx.go("dashboard");
      } catch (err) {
        toast(esc(err.message));
      }
    };
  }
  function statistik2(el, ctx) {
    if (!all().length) {
      el.innerHTML = '<div class="empty-state panel"><p>Noch keine Partien.</p></div>';
      return;
    }
    withFilters(el, ctx, { duell: duelStatistik, solo: soloStatistik });
  }
  function duelStatistik(el, ctx) {
    const ms = list(), st = stats(ms);
    if (!ms.length) {
      el.innerHTML = '<div class="empty-state panel"><p>Keine Duelle in dieser Auswahl.</p></div>';
      return;
    }
    const cols = [
      { key: "games", label: "Partien" },
      { key: "wins", label: "Siege" },
      { key: "rate", label: "Quote", fmt: fmtPct },
      { key: "sunk", label: "Versenkt" },
      { key: "balance", label: "Bilanz", fmt: (v) => v == null ? "\u2013" : v > 0 ? `+${v}` : v },
      { key: "accuracy", label: "Treffer", fmt: (v) => v == null ? "\u2013" : fmtPct(v) }
    ];
    const rows = shipSurvival(ms);
    const best = [...rows].sort((a, b) => a.rate - b.rate)[0];
    const survival = rows.length ? `<h3 class="sub-h">Wie oft geht welches Schiff unter?</h3>
    <ul class="surv-list">${rows.map((o) => `<li>${shipSvg(o.k, o.len)}<span class="sn">${esc(o.n)}</span><span class="bar-track"><span class="bar-fill" style="width:${Math.max(2, o.rate * 100)}%"></span></span><b>${fmtPct(o.rate)}</b></li>`).join("")}</ul>
    <p class="hint">Am besten versteckt: <b>${esc(best.n)}</b> \u2013 \xFCberlebt in ${fmtPct(1 - best.rate)} der F\xE4lle.</p>` : "";
    const startRows = st.filter((s) => s.startG >= 3).map((s) => ({ label: s.name, value: s.startRate * 100, icon: g.avatar(s.player, "mini"), color: g.colorOf(s.id), note: `${s.startG}\xD7 angefangen` }));
    const more = `
    <h3 class="sub-h">Spielfelder</h3>${boardTable(ms)}
    <h3 class="sub-h">\xD8 versenkte Schiffe pro Partie</h3>${barChart([...qual(st)].sort((a, b) => b.avgSunk - a.avgSunk).map((s) => ({ label: s.name, value: s.avgSunk, icon: g.avatar(s.player, "mini"), color: g.colorOf(s.id) })))}
    <h3 class="sub-h">Treffsicherheit (Treffer pro Schuss)</h3>${st.some((s) => s.accuracy != null) ? barChart(qual(st).filter((s) => s.accuracy != null).sort((a, b) => b.accuracy - a.accuracy).map((s) => ({ label: s.name, value: s.accuracy * 100, icon: g.avatar(s.player, "mini"), color: g.colorOf(s.id), note: `${s.shots} Sch\xFCsse` })), { unit: " %", digits: 0, max: 100 }) : '<p class="empty">Wird angezeigt, sobald Sch\xFCsse eingetragen werden.</p>'}
    <h3 class="sub-h">Wenigste Sch\xFCsse bis zum Sieg</h3>${st.some((s) => s.fewestShots) ? barChart(st.filter((s) => s.fewestShots).sort((a, b) => a.fewestShots - b.fewestShots).map((s) => ({ label: s.name, value: s.fewestShots, icon: g.avatar(s.player, "mini"), color: g.colorOf(s.id), note: `auf ${s.fewestBoard}` })), { digits: 0 }) : '<p class="empty">Noch keine Siege mit eingetragenen Sch\xFCssen.</p>'}
    <h3 class="sub-h">\xDCberlebende Schiffe beim Sieg (\xD8)</h3>${barChart(qual(st).filter((s) => s.survAvg != null).sort((a, b) => b.survAvg - a.survAvg).map((s) => ({ label: s.name, value: s.survAvg, icon: g.avatar(s.player, "mini"), color: g.colorOf(s.id), note: `${s.close}\xD7 knapp mit nur einem Schiff` })))}
    <h3 class="sub-h">Siegquote, wenn man anf\xE4ngt</h3>${startRows.length ? barChart(startRows.sort((a, b) => b.value - a.value), { unit: " %", digits: 0, max: 100 }) : '<p class="empty">Wird angezeigt, sobald \u201Ehat angefangen\u201C eingetragen wird.</p>'}
    <h3 class="sub-h">Lieblingsziel</h3><ul class="kings">${st.filter((s) => s.fav).map((s) => `<li><span class="who">${g.avatar(s.player, "mini")}${esc(s.name)}</span><span class="k-cat">versenkt am h\xE4ufigsten</span><b>${esc(shipName(s.fav))} (${s.favN}\xD7)</b></li>`).join("")}</ul>
    <h3 class="sub-h">L\xE4ngste Siegesserie</h3>${barChart([...st].filter((s) => s.streak).sort((a, b) => b.streak - a.streak).map((s) => ({ label: s.name, value: s.streak, icon: g.avatar(s.player, "mini"), color: g.colorOf(s.id), note: s.current ? `aktuell ${s.current}` : "" })), { digits: 0 })}
    <h3 class="sub-h">Kopf an Kopf</h3><div id="h2h"></div>`;
    el.innerHTML = `
    <section class="panel"><h2 class="panel-title">Rangliste</h2>${leaderboard(g, st, cols)}<p class="hint">Bilanz = versenkte minus verlorene Schiffe (nur Duelle zu zweit). Treffer = Felder versenkter Schiffe pro Schuss.</p></section>
    <section class="panel"><h2 class="panel-title">Schiffe</h2>${survival}</section>
    <section class="panel">${details("Mehr Statistiken", more)}</section>`;
    h2hBlock($("#h2h", el), g, ms);
  }
  function soloStatistik(el, ctx) {
    const ms = soloList(), st = soloStats(ms);
    if (!ms.length) {
      el.innerHTML = `<div class="empty-state panel"><p>Noch keine Einzelspieler-Ergebnisse.</p>${onlineLink()}</div>`;
      return;
    }
    const bar = (rows, key, opts = {}, note) => barChart(rows.filter((s) => s[key] != null).sort((a, b) => opts.low ? a[key] - b[key] : b[key] - a[key]).map((s) => ({ label: s.name, value: opts.pct ? s[key] * 100 : s[key], icon: g.avatar(s.player, "mini"), color: g.colorOf(s.id), note: note ? note(s) : "" })), opts.pct ? { unit: " %", digits: 0, max: 100 } : { digits: opts.digits ?? 0 });
    const cpu = st.filter((s) => s.cpuG), jagd = st.filter((s) => s.jagdG), wel = st.filter((s) => s.wellenG);
    const cpuMs = ms.filter((m) => m.solo === "cpu");
    const lvRows = LEVELS.map(([k, n]) => {
      const x = cpuMs.filter((m) => (m.level || "mittel") === k);
      return { k, n, g: x.length, w: x.filter((m) => m.result === "win").length };
    }).filter((r) => r.g);
    const meStart = cpuMs.filter((m) => m.starter && m.starter !== "cpu"), cpuStart = cpuMs.filter((m) => m.starter === "cpu");
    const rate = (a) => a.length ? fmtPct(a.filter((m) => m.result === "win").length / a.length) : "\u2013";
    const more = `
    <h3 class="sub-h">Siegquote je Stufe (alle zusammen)</h3>${lvRows.length ? barChart(lvRows.map((r) => ({ label: r.n, value: r.w / r.g * 100, note: `${r.w} von ${r.g}` })), { unit: " %", digits: 0, max: 100 }) : '<p class="empty">Noch keine Partie gegen den Computer.</p>'}
    ${cpuMs.length ? `<h3 class="sub-h">Lohnt sich der erste Schuss gegen den Computer?</h3><p class="big-q">Selbst angefangen: <b>${rate(meStart)}</b> Siege <span class="muted">(${meStart.length})</span> \xB7 Computer f\xE4ngt an: <b>${rate(cpuStart)}</b> <span class="muted">(${cpuStart.length})</span></p>` : ""}
    <h3 class="sub-h">Wenigste Sch\xFCsse bis zum Sieg gegen den Computer</h3>${bar(cpu, "cpuFewest", { low: true })}
    <h3 class="sub-h">Treffsicherheit (alle Einzelspiele)</h3>${bar(st.filter((s) => s.shots), "soloAcc", { pct: true }, (s) => `${s.shots} Sch\xFCsse`)}
    <h3 class="sub-h">Tagesmission \u2013 letzte 14 Tage</h3>${dailyBlock(ms, 14)}`;
    el.innerHTML = `
    <section class="panel"><h2 class="panel-title">Gegen den Computer</h2>${levelTable(st)}</section>
    <section class="panel"><h2 class="panel-title">Flottenjagd</h2>${jagd.length ? leaderboard(g, jagd, [{ key: "jagdG", label: "Spiele" }, { key: "jagdBest", label: "Best" }, { key: "jagdAvg", label: "\xD8", fmt: (v) => fmtNum(v, 0) }, { key: "jagdMoves", label: "Min. Z\xFCge" }, { key: "dailyWins", label: "Tages\xADsiege" }], { sort: "jagdBest" }) : '<p class="empty">Noch keine Flottenjagd.</p>'}<p class="hint">Flottenjagd: die versteckte Flotte mit m\xF6glichst wenigen Z\xFCgen finden. Punkte: 100 = so gut wie blind geschossen, mehr ist besser \u2013 so lassen sich verschiedene Spielfelder vergleichen. Best = bester Wert, \xD8 = Durchschnitt.</p></section>
    <section class="panel"><h2 class="panel-title">Letzte Granate</h2>${wel.length ? leaderboard(g, wel, [{ key: "wellenG", label: "Spiele" }, { key: "wellenShips", label: "Rekord" }, { key: "wellenWave", label: "Welle" }, { key: "wellenAvg", label: "\xD8", fmt: (v) => fmtNum(v, 1) }], { sort: "wellenShips" }) : '<p class="empty">Noch keine Partie Letzte Granate.</p>'}<p class="hint">Rekord = meiste versenkte Schiffe in einer Partie, Welle = bis zu welcher Welle es dabei ging.</p></section>
    <section class="panel">${details("Mehr Statistiken", more)}</section>`;
  }
  function verlauf2(el, ctx) {
    if (!all().length) return historyList(el, ctx, { matches: [], line });
    withFilters(el, ctx, {
      duell: (b) => historyList(b, ctx, { matches: list(), line: (m) => line(m) + `<p class="others">Flotte: ${esc(fleetTxt(fleetOf(m)))}</p>` + (m.shots ? `<p class="others">Sch\xFCsse: ${Object.entries(m.shots).map(([p, n]) => `${esc(playerName(p, m))} ${n}`).join(" \xB7 ")}</p>` : ""), onEdit: (m) => {
        editing2 = m;
        ctx.go("neu");
      } }),
      solo: (b) => historyList(b, ctx, { matches: soloList(), line: soloLine, empty: `<div class="empty-state panel"><p>Noch keine Einzelspieler-Ergebnisse.</p>${onlineLink()}</div>` })
    });
  }
  g.tabs = { dashboard: dashboard2, neu, statistik: statistik2, verlauf: verlauf2 };
  var schiffe_default = g;


  // js/games/karten.js
  var SUIT = { s: ["♠", "#1D1D22"], h: ["♥", "#C8102E"], d: ["♦", "#C8102E"], c: ["♣", "#1D1D22"] };
  var pcard = (r, s, cls = "", c = "") => `<span class="pc ${cls}" style="--s:${SUIT[s][1]}${c ? `;--c:${c}` : ""}"><b>${r}</b><i>${SUIT[s][0]}</i></span>`;
  var KPAL = [
    { r: "A", s: "s", c: "#1F6F4A", n: "Pik-Ass" },
    { r: "K", s: "h", c: "#C8102E", n: "Herz-K\xF6nig" },
    { r: "D", s: "d", c: "#2B4C9B", n: "Karo-Dame" },
    { r: "B", s: "c", c: "#D98E04", n: "Kreuz-Bube" },
    { r: "10", s: "h", c: "#6B3FA0", n: "Herz-Zehn" },
    { r: "9", s: "s", c: "#0E7C86", n: "Pik-Neun" },
    { r: "8", s: "d", c: "#B5476B", n: "Karo-Acht" },
    { r: "7", s: "c", c: "#5B6B2E", n: "Kreuz-Sieben" },
    { r: "A", s: "h", c: "#8C2F1C", n: "Herz-Ass" },
    { r: "K", s: "c", c: "#3A3A44", n: "Kreuz-K\xF6nig" },
    { r: "D", s: "s", c: "#E0632A", n: "Pik-Dame" },
    { r: "B", s: "d", c: "#2F8F5B", n: "Karo-Bube" }
  ];
  var KV = [
    { k: "maumau", n: "Mau Mau", kind: "order", min: 2, max: 8, r: "7", s: "h", sub: "Farbe auf Farbe, Zahl auf Zahl" },
    { k: "bluff", n: "Bluff", kind: "order", min: 3, max: 8, r: "?", s: "s", sub: "Wer l\xFCgt, nimmt den Stapel" },
    { k: "shithead", n: "Shit Head", kind: "shithead", min: 2, max: 6, r: "10", s: "d", sub: "Blo\xDF nicht Letzter werden" },
    { k: "arschloch", n: "Arschloch", kind: "arschloch", min: 3, max: 8, r: "K", s: "c", sub: "Vom Pr\xE4sidenten zum Arschloch" },
    { k: "elfer", n: "11er raus", kind: "order", min: 2, max: 6, r: "11", s: "h", sub: "Alles beginnt bei der 11" },
    { k: "canasta", n: "Canasta", kind: "canasta", min: 2, max: 6, r: "3", s: "d", sub: "Wer zuerst 5000 hat" },
    { k: "skat", n: "Skat", kind: "skat", min: 3, max: 4, r: "B", s: "c", sub: "Reizen, dr\xFCcken, Stiche z\xE4hlen" },
    { k: "schwimmen", n: "Schwimmen", kind: "schwimmen", min: 2, max: 9, r: "31", s: "s", sub: "Drei Leben, dann schwimmst du" }
  ];
  var kvOf = (k) => KV.find((v) => v.k === k);
  var kName = (k) => kvOf(k)?.n || k;
  var KV_KEY = "kg.karten.v";
  var kview = { v: (() => {
    try {
      const v = localStorage.getItem(KV_KEY);
      return KV.some((x) => x.k === v) ? v : "all";
    } catch {
      return "all";
    }
  })() };
  var setKV = (v) => {
    kview.v = v;
    try {
      localStorage.setItem(KV_KEY, v);
    } catch {
    }
  };
  var kdk = (k) => `karten-${k}`;
  var kms = (v = kview.v) => matchesOf("karten", (m) => v === "all" || m.variant === v);
  var knm = (p, m) => playerName(p, m);
  var kSort = (ids) => {
    const ps = playersByCreated().map((p) => p.id);
    return [...ids].sort((a, b) => ps.indexOf(a) - ps.indexOf(b));
  };
  var kg = {
    id: "karten",
    name: "Kartenspiele",
    theme: "theme-karten",
    themeColor: "#17432E",
    dot: "#2E8B57",
    avatar: (p, size = "dot") => {
      const x = pickFor("karten", KPAL, p.id);
      return `<span class="av av-${size}" aria-hidden="true">${pcard(x.r, x.s, "pav", x.c)}</span>`;
    },
    icons: { pal: KPAL, current: (p) => pickFor("karten", KPAL, p.id), render: (x) => pcard(x.r, x.s, "pav", x.c) },
    colorOf: (id) => pickFor("karten", KPAL, id).c,
    winIcon: () => pcard("A", "h", "toast-pc"),
    logo: () => `<div class="lg-karten">${pcard("A", "s", "k1")}${pcard("K", "h", "k2")}${pcard("D", "d", "k3")}${pcard("B", "c", "k4")}<span class="nm">Kartenspiele</span></div>`,
    header: () => `<div class="kt-fan" aria-hidden="true">${pcard("7", "h", "f1")}${pcard("B", "c", "f2")}${pcard("A", "s", "f3")}${pcard("K", "d", "f4")}${pcard("10", "h", "f5")}</div><h1 class="g-title">Karten&shy;spiele</h1><p class="g-sub">Mau Mau, Skat, Canasta &amp; Co.</p>`
  };
  var kav = (p, m, size = "dot") => kg.avatar({ id: p, name: knm(p, m) }, size);
  function kvBar(cur, all = true) {
    return `<div class="kv-bar" role="group" aria-label="Kartenspiel w\xE4hlen">${all ? `<button type="button" data-kv="all" aria-pressed="${cur === "all"}">${pcard("★", "h", "mini")}<span>Alle</span></button>` : ""}${KV.map((v) => `<button type="button" data-kv="${v.k}" aria-pressed="${cur === v.k}">${pcard(v.r, v.s, "mini")}<span>${esc(v.n)}</span>${draft.get(kdk(v.k)) ? '<i class="live-dot" title="Spiel l\xE4uft"></i>' : ""}</button>`).join("")}</div>`;
  }
  function bindKV(el, cb) {
    $$("[data-kv]", el).forEach((b) => b.addEventListener("click", () => {
      setKV(b.dataset.kv);
      cb();
    }));
    const bar = $(".kv-bar", el), on = bar && $("[aria-pressed=true]", bar);
    if (on) requestAnimationFrame(() => bar.scrollLeft = on.offsetLeft - bar.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2);
  }
  function titlesFor(n) {
    if (n <= 2) return ["Pr\xE4sident", "Arschloch"].slice(0, n);
    if (n === 3) return ["Pr\xE4sident", "Volk", "Arschloch"];
    const t = ["Pr\xE4sident", "Vize-Pr\xE4sident"];
    for (let i = 0; i < n - 4; i++) t.push("Volk");
    return t.concat(["Vize-Arschloch", "Arschloch"]);
  }
  var TSHORT = { "Pr\xE4sident": "P", "Vize-Pr\xE4sident": "VP", "Volk": "V", "Vize-Arschloch": "VA", "Arschloch": "A" };
  var ttl = (t) => `<span class="ttl t-${TSHORT[t]}" title="${esc(t)}">${TSHORT[t]}</span>`;
  function orderBox(box, { P, order, label, hint = "", onChange = () => {
  }, autoLast = true, badge }) {
    const draw = () => {
      box.innerHTML = `<span class="field-label">${esc(label)}</span><div class="chips ord">${P.map((p) => {
        const i = order.indexOf(p);
        return `<button type="button" class="chip ord-chip" data-o="${p}" aria-pressed="${i >= 0}"><span class="ord-n">${i >= 0 ? badge ? badge(i) : i + 1 : ""}</span>${kav(p)}<span>${esc(knm(p))}</span></button>`;
      }).join("")}</div>
      ${order.length ? '<button type="button" class="linkbtn" data-oreset>Reihenfolge zur\xFCcksetzen</button>' : ""}${hint ? `<p class="hint">${hint}</p>` : ""}`;
      $$("[data-o]", box).forEach((b) => b.addEventListener("click", () => {
        const p = b.dataset.o, i = order.indexOf(p);
        if (i >= 0) order.splice(i, 1);
        else {
          order.push(p);
          if (autoLast && P.length > 1 && order.length === P.length - 1) order.push(P.find((x) => !order.includes(x)));
        }
        draw();
        onChange();
      }));
      $("[data-oreset]", box)?.addEventListener("click", () => {
        order.length = 0;
        draw();
        onChange();
      });
    };
    draw();
    return { redraw: draw };
  }
  var kStep = (f, v, label, note = "") => `<div class="kstep" data-f="${f}"><span class="kstep-l">${label}${note ? `<small>${note}</small>` : ""}</span><span class="step"><button type="button" data-st="-1" aria-label="${esc(label)} weniger">−</button><b>${v}</b><button type="button" data-st="1" aria-label="${esc(label)} mehr">+</button></span></div>`;
  var liveActions = (n, what = "Runde") => `<div class="live-actions">${n ? `<button class="btn btn-ghost" type="button" data-undo>Letzte ${what} l\xF6schen</button>` : ""}<button class="btn btn-ghost" type="button" data-cancel>Abbrechen</button><button class="btn btn-primary" type="button" data-finish ${n ? "" : "disabled"}>Spiel beenden & speichern</button></div>`;
  function bindLive(el, ctx, K, { undo, finish }) {
    $("[data-undo]", el)?.addEventListener("click", undo);
    $("[data-cancel]", el).onclick = async () => {
      if (await confirmBox("Laufendes Spiel verwerfen? Die Eintr\xE4ge gehen verloren.", { ok: "Verwerfen", danger: true })) {
        draft.clear(K);
        ctx.rerender();
      }
    };
    $("[data-finish]", el).onclick = finish;
  }
  async function kSave(m, ctx, K, msg) {
    try {
      await saveMatch(m);
      if (K) draft.clear(K);
      toast(msg, { icon: kg.winIcon() });
      ctx.go(K ? "verlauf" : "dashboard");
    } catch (err) {
      toast(esc(err.message));
    }
  }
  function setupLive(el, ctx, V, { extra = "", hint = "", mount, valid, start }) {
    const sel = /* @__PURE__ */ new Set();
    el.innerHTML = `${rulesPanel(kg, V.k)}<section class="panel">
      <div class="setup-grid"><label class="field"><span>Gespielt am</span><input type="date" id="kDate" value="${today()}"></label></div>
      <div id="kPick" class="kpick"></div>
      <div id="kExtra">${extra}</div>
      <button class="btn btn-primary wide" type="button" id="kStart" disabled>Spiel starten</button>
      ${hint ? `<p class="hint">${hint}</p>` : ""}
    </section>`;
    const btn = $("#kStart", el);
    const check = () => btn.disabled = sel.size < V.min;
    const api = { sel, box: $("#kExtra", el) };
    playerPicker($("#kPick", el), { game: kg, selected: sel, min: V.min, max: V.max, onChange: () => {
      check();
      mount?.(api);
    } });
    mount?.(api);
    btn.onclick = () => {
      const err = valid?.(api);
      if (err) return toast(err);
      const d = start({ date: $("#kDate", el).value || today(), players: kSort(sel) }, api);
      draft.set(kdk(V.k), d);
      ctx.rerender();
    };
  }
  function standings(P, totals, pl, { right = (p) => `<b>${fmtNum(totals[p], 0)}</b>`, extra = () => "", lead = true, sub = () => "" } = {}) {
    const order = [...P].sort((a, b) => pl[a] - pl[b]);
    return `<ol class="standings">${order.map((p) => `<li class="${pl[p] === 1 && lead ? "lead" : ""}"><span class="st-place">${pl[p]}.</span>${kav(p)}<span class="nm">${esc(knm(p))}${sub(p)}</span>${right(p)}${extra(p)}</li>`).join("")}</ol>`;
  }
  var kEditing = null;
  function kNeu(el, ctx) {
    const e = kEditing;
    kEditing = null;
    if (e) setKV(e.variant);
    const v = kview.v;
    if (v === "all") {
      el.innerHTML = `<section class="panel"><h2 class="panel-title">Was spielt ihr?</h2><div class="kv-grid">${KV.map((x) => `<button type="button" class="kv-card" data-kv="${x.k}">${pcard(x.r, x.s, "kv-pc")}<span class="kv-t"><b>${esc(x.n)}</b><small>${esc(x.sub)}</small></span>${draft.get(kdk(x.k)) ? '<span class="kv-live">l\xE4uft</span>' : ""}</button>`).join("")}</div></section>`;
      bindKV(el, () => kNeu(el, ctx));
      return;
    }
    const V = kvOf(v);
    el.innerHTML = `${kvBar(v, false)}<div id="kBody"></div>`;
    bindKV(el, () => kNeu(el, ctx));
    const body = $("#kBody", el);
    ({ order: neuOrder, shithead: neuShit, arschloch: liveArsch, canasta: liveCanasta, skat: liveSkat, schwimmen: liveSchwimmen })[V.kind](body, ctx, V, e);
  }
  function neuOrder(el, ctx, V, e) {
    const S = { id: e?.id, created: e?.created, sel: new Set(e?.players || []), order: [...e?.order || []] };
    el.innerHTML = `${rulesPanel(kg, V.k)}<section class="panel"><div class="setup-grid"><label class="field"><span>Gespielt am</span><input type="date" id="kDate" value="${e?.date || today()}"></label></div></section>
      <section class="panel" id="kPick"></section><section class="panel" id="kOrd"></section>
      <div class="save-wrap"><button class="btn btn-primary big" type="button" id="kSave">${S.id ? "\xC4nderungen speichern" : "Partie speichern"}</button></div>`;
    const ids = () => kSort(S.sel);
    let ob;
    const drawOrd = () => {
      const P = ids();
      for (let i = S.order.length - 1; i >= 0; i--) if (!P.includes(S.order[i])) S.order.splice(i, 1);
      if (P.length < V.min) {
        $("#kOrd", el).innerHTML = `<span class="field-label">Wer war zuerst raus?</span><p class="hint">W\xE4hle mindestens ${V.min} Spieler.</p>`;
        return;
      }
      ob = orderBox($("#kOrd", el), { P, order: S.order, label: "Wer war zuerst raus? Tippe in der Reihenfolge.", hint: "Mindestens den Sieger antippen. Wer keinen Platz bekommt, teilt sich den letzten Platz." });
    };
    playerPicker($("#kPick", el), { game: kg, selected: S.sel, min: V.min, max: V.max, onChange: drawOrd });
    drawOrd();
    $("#kSave", el).onclick = () => {
      const P = ids();
      if (P.length < V.min) return toast(`W\xE4hle mindestens ${V.min} Spieler.`);
      const order = S.order.filter((p) => P.includes(p));
      if (!order.length) return toast("Tippe an, wer zuerst raus war.");
      const pl = Object.fromEntries(P.map((p) => [p, order.includes(p) ? order.indexOf(p) + 1 : order.length + 1]));
      const m = { id: S.id, created: S.created, game: "karten", variant: V.k, date: $("#kDate", el).value || today(), players: P, order, places: pl, winners: [order[0]], tags: [V.n, plural(P.length, "Spieler", "Spieler")] };
      kSave(m, ctx, null, `<b>Gespeichert.</b> Gl\xFCckwunsch, ${esc(knm(order[0]))}!`);
    };
  }
  function neuShit(el, ctx, V, e) {
    const S = { id: e?.id, created: e?.created, sel: new Set(e?.players || []), loser: e?.loser || null, first: e?.first || null };
    el.innerHTML = `${rulesPanel(kg, V.k)}<section class="panel"><div class="setup-grid"><label class="field"><span>Gespielt am</span><input type="date" id="kDate" value="${e?.date || today()}"></label></div></section>
      <section class="panel" id="kPick"></section><section class="panel" id="kRes"></section>
      <div class="save-wrap"><button class="btn btn-primary big" type="button" id="kSave">${S.id ? "\xC4nderungen speichern" : "Partie speichern"}</button></div>`;
    const ids = () => kSort(S.sel);
    const draw = () => {
      const P = ids(), box = $("#kRes", el);
      if (!P.includes(S.loser)) S.loser = null;
      if (!P.includes(S.first) || S.first === S.loser) S.first = null;
      if (P.length < V.min) {
        box.innerHTML = `<span class="field-label">Wer ist der Shit Head?</span><p class="hint">W\xE4hle mindestens ${V.min} Spieler.</p>`;
        return;
      }
      box.innerHTML = `<span class="field-label">Wer ist der Shit Head?</span><div class="chips">${P.map((p) => `<button type="button" class="chip shit" data-l="${p}" aria-pressed="${S.loser === p}">${kav(p)}<span>${esc(knm(p))}</span></button>`).join("")}</div>
        <div class="award"><span class="field-label">Wer war zuerst raus? <small class="muted">(optional)</small></span><div class="chips">${P.filter((p) => p !== S.loser).map((p) => `<button type="button" class="chip" data-f="${p}" aria-pressed="${S.first === p}">${kav(p)}<span>${esc(knm(p))}</span></button>`).join("")}</div></div>`;
      $$("[data-l]", box).forEach((b) => b.addEventListener("click", () => {
        S.loser = b.dataset.l;
        draw();
      }));
      $$("[data-f]", box).forEach((b) => b.addEventListener("click", () => {
        S.first = S.first === b.dataset.f ? null : b.dataset.f;
        draw();
      }));
    };
    playerPicker($("#kPick", el), { game: kg, selected: S.sel, min: V.min, max: V.max, onChange: draw });
    draw();
    $("#kSave", el).onclick = () => {
      const P = ids();
      if (P.length < V.min) return toast(`W\xE4hle mindestens ${V.min} Spieler.`);
      if (!S.loser) return toast("W\xE4hle, wer der Shit Head ist.");
      const pl = Object.fromEntries(P.map((p) => [p, p === S.loser ? P.length : p === S.first ? 1 : S.first ? 2 : 1]));
      const m = { id: S.id, created: S.created, game: "karten", variant: V.k, date: $("#kDate", el).value || today(), players: P, loser: S.loser, ...S.first ? { first: S.first } : {}, places: pl, winners: S.first ? [S.first] : [], tags: [V.n, plural(P.length, "Spieler", "Spieler")] };
      kSave(m, ctx, null, `<b>Gespeichert.</b> \u{1F4A9} ${esc(knm(S.loser))} ist der Shit Head.`);
    };
  }
  function arschTotals(d) {
    const n = d.players.length, t = Object.fromEntries(d.players.map((p) => [p, 0]));
    for (const r of d.rounds) r.order.forEach((p, i) => t[p] += n - 1 - i);
    return t;
  }
  function liveArsch(el, ctx, V) {
    const K = kdk(V.k);
    let d = draft.get(K);
    if (!d) return setupLive(el, ctx, V, { hint: "Pro Runde tippt ihr an, in welcher Reihenfolge ihr rausgegangen seid. Die App verteilt Titel und Rangpunkte (Pr\xE4sident = Spielerzahl − 1, Arschloch = 0).", start: (b) => ({ ...b, rounds: [] }) });
    const P = d.players, n = P.length, T = titlesFor(n);
    const totals = arschTotals(d), pl = places(totals);
    const lastR = d.rounds[d.rounds.length - 1];
    const tOf = (p) => lastR ? T[lastR.order.indexOf(p)] : null;
    const order = [];
    const seat = lastR ? [...lastR.order] : P;
    el.innerHTML = `${rulesPanel(kg, V.k)}
      <section class="panel score-head"><div class="sh-top"><span>${fmtDate(d.date)}</span><span>${plural(d.rounds.length, "Runde", "Runden")}</span></div>
      ${standings(P, totals, pl, { lead: d.rounds.length > 0, sub: (p) => tOf(p) ? ` ${ttl(tOf(p))}` : "" })}</section>
      <section class="panel round-form"><h2 class="panel-title">Runde ${d.rounds.length + 1}</h2><div id="aOrd"></div>
      <button class="btn btn-primary wide" type="button" data-add disabled>Runde ${d.rounds.length + 1} eintragen</button></section>
      ${d.rounds.length ? `<section class="panel"><h2 class="panel-title">Runden</h2><div class="table-wrap"><table class="rt"><thead><tr><th>#</th>${P.map((p) => `<th>${esc(knm(p))}</th>`).join("")}</tr></thead>
      <tbody>${d.rounds.map((r, i) => `<tr><td>${i + 1}</td>${P.map((p) => {
      const j = r.order.indexOf(p);
      return `<td>${ttl(T[j])} ${n - 1 - j}</td>`;
    }).join("")}</tr>`).join("")}</tbody>
      <tfoot><tr><td>Σ</td>${P.map((p) => `<td><b>${totals[p]}</b></td>`).join("")}</tr></tfoot></table></div></section>` : ""}
      ${liveActions(d.rounds.length)}`;
    orderBox($("#aOrd", el), { P: seat, order, label: "Wer ist in welcher Reihenfolge rausgegangen?", badge: (i) => TSHORT[T[i]], hint: `Der Erste wird ${T[0]}, der Letzte ${T[n - 1]}. Den Letzten setzt die App automatisch.`, onChange: () => {
      $("[data-add]", el).disabled = order.length < n;
    } });
    $("[data-add]", el).onclick = () => {
      d.rounds.push({ order: [...order] });
      draft.set(K, d);
      const r = d.rounds[d.rounds.length - 1];
      toast(`<b>Pr\xE4sident: ${esc(knm(r.order[0]))}</b>Arschloch: ${esc(knm(r.order[n - 1]))}`);
      liveArsch(el, ctx, V);
    };
    bindLive(el, ctx, K, {
      undo: () => {
        d.rounds.pop();
        draft.set(K, d);
        liveArsch(el, ctx, V);
      },
      finish: () => {
        const top2 = Math.max(...Object.values(totals));
        let L = P.filter((p) => totals[p] === top2);
        if (L.length > 1) {
          const pres = (p) => d.rounds.filter((r) => r.order[0] === p).length;
          const mp = Math.max(...L.map(pres));
          L = L.filter((p) => pres(p) === mp);
        }
        const pl2 = { ...pl };
        if (L.length === 1) P.forEach((p) => {
          if (p !== L[0] && pl2[p] === 1) pl2[p] = 2;
        });
        const m = { game: "karten", variant: V.k, date: d.date, players: P, rounds: d.rounds, totals, places: pl2, winners: L, tags: [V.n, plural(d.rounds.length, "Runde", "Runden")] };
        kSave(m, ctx, K, `<b>Gespeichert.</b> ${esc(L.map((p) => knm(p)).join(" & "))} ${L.length > 1 ? "gewinnen" : "gewinnt"} mit ${totals[L[0]]} Rangpunkten.`);
      }
    });
  }
  var cnMin = (t) => t < 0 ? 15 : t < 1500 ? 50 : t < 3e3 ? 90 : 120;
  var CN_TARGET = 5e3;
  function cnScore(r, key, out, hidden) {
    const red = (+r.drei || 0) >= 4 ? 800 : (+r.drei || 0) * 100;
    if (r.none) return -red - (+r.hand || 0);
    return (+r.rein || 0) * 500 + (+r.gem || 0) * 300 + red + (+r.laid || 0) - (+r.hand || 0) + (out === key ? hidden ? 200 : 100 : 0);
  }
  var cnTotals = (d) => {
    const t = Object.fromEntries(d.sides.map((s) => [s.key, 0]));
    for (const r of d.rounds) for (const s of d.sides) t[s.key] += r.pts[s.key] || 0;
    return t;
  };
  var sideName = (s, m) => s.members.length > 1 ? s.members.map((p) => knm(p, m)).join(" & ") : knm(s.members[0], m);
  var sideAv = (s, m, size = "mini") => s.members.map((p) => kav(p, m, size)).join("");
  function liveCanasta(el, ctx, V) {
    const K = kdk(V.k);
    let d = draft.get(K);
    if (!d) {
      const team = {};
      return setupLive(el, ctx, V, {
        hint: "Zu zweit oder zu dritt spielt jeder f\xFCr sich, zu viert oder zu sechst in zwei Teams. Pro Runde tragt ihr Canastas, rote Dreien und Kartenpunkte ein. Die App rechnet.",
        mount: ({ sel, box }) => {
          const ids = kSort(sel), n = ids.length;
          Object.keys(team).forEach((p) => {
            if (!sel.has(p)) delete team[p];
          });
          if (n < 2) {
            box.innerHTML = "";
            return;
          }
          if (n === 5) {
            box.innerHTML = '<p class="hint warn">Canasta geht zu zweit, dritt, viert oder sechst.</p>';
            return;
          }
          if (n < 4) {
            box.innerHTML = '<p class="hint">Jeder spielt f\xFCr sich.</p>';
            return;
          }
          const half = n / 2, cnt = [0, 0];
          ids.forEach((p) => {
            if (team[p] != null && cnt[team[p]] < half) cnt[team[p]]++;
            else team[p] = null;
          });
          ids.forEach((p) => {
            if (team[p] == null) {
              team[p] = cnt[0] < half ? 0 : 1;
              cnt[team[p]]++;
            }
          });
          const draw = () => {
            box.innerHTML = `<span class="field-label">Teams</span><div class="team-grid">${ids.map((p) => `<div class="team-row"><span class="who">${kav(p)}${esc(knm(p))}</span><span class="team-btns">${[0, 1].map((t) => `<button type="button" class="tbtn t${t}" data-p="${p}" data-t="${t}" aria-pressed="${team[p] === t}">${"AB"[t]}</button>`).join("")}</span></div>`).join("")}</div><p class="hint">Partner sitzen sich gegen\xFCber. Jedes Team braucht ${half} Spieler.</p>`;
            $$(".tbtn", box).forEach((b) => b.addEventListener("click", () => {
              team[b.dataset.p] = +b.dataset.t;
              draw();
            }));
          };
          draw();
        },
        valid: ({ sel }) => {
          const n = sel.size;
          if (n === 5) return "Canasta geht zu zweit, dritt, viert oder sechst.";
          if (n >= 4) {
            const a = [...sel].filter((p) => team[p] === 0).length;
            if (a !== n / 2) return `Jedes Team braucht ${n / 2} Spieler.`;
          }
          return null;
        },
        start: (b) => {
          const P = b.players;
          const sides = P.length >= 4 ? [0, 1].map((t) => ({ key: "AB"[t], members: P.filter((p) => team[p] === t) })) : P.map((p) => ({ key: p, members: [p] }));
          return { ...b, mode: P.length >= 4 ? "teams" : "solo", sides, rounds: [] };
        }
      });
    }
    const S = d.sides, totals = cnTotals(d), plS = places(totals);
    const isEnd = Object.values(totals).some((v) => v >= CN_TARGET);
    const R = Object.fromEntries(S.map((s) => [s.key, { rein: 0, gem: 0, drei: 0, laid: "", hand: "", none: false }]));
    let out = null, hidden = false;
    const sOrder = [...S].sort((a, b) => plS[a.key] - plS[b.key]);
    el.innerHTML = `${rulesPanel(kg, V.k)}
      <section class="panel score-head"><div class="sh-top"><span>${fmtDate(d.date)}</span><span>${plural(d.rounds.length, "Runde", "Runden")} \xB7 Ziel ${fmtNum(CN_TARGET, 0)}</span></div>
      <ol class="standings">${sOrder.map((s) => `<li class="${plS[s.key] === 1 && d.rounds.length ? "lead" : ""}"><span class="st-place">${plS[s.key]}.</span><span class="avs">${sideAv(s, null, "dot")}</span><span class="nm">${esc(sideName(s))}<small class="cn-min">Erstmeldung ab ${cnMin(totals[s.key])}</small></span><b>${fmtNum(totals[s.key], 0)}</b><span class="prog"><i style="width:${Math.min(100, Math.max(0, totals[s.key] / CN_TARGET * 100))}%"></i></span></li>`).join("")}</ol></section>
      ${isEnd ? `<section class="panel end-note"><p><b>${esc(sOrder.filter((s) => plS[s.key] === 1).map((s) => sideName(s)).join(" & "))}</b> hat ${fmtNum(CN_TARGET, 0)} Punkte geknackt. Jetzt speichern!</p></section>` : `<section class="panel round-form"><h2 class="panel-title">Runde ${d.rounds.length + 1}</h2>
      <div class="cn-sides">${S.map((s) => `<div class="cn-side" data-k="${s.key}"><div class="cn-h"><span class="who">${sideAv(s)}<b>${esc(sideName(s))}</b></span><b class="cn-sum" data-sum>0</b></div>
        ${kStep("rein", 0, "Reine Canastas", "je 500")}${kStep("gem", 0, "Gemischte Canastas", "je 300")}${kStep("drei", 0, "Rote Dreien", "je 100, alle 4 = 800")}
        <div class="cn-nums"><label><small>Kartenpunkte ausgelegt</small><input type="number" inputmode="numeric" min="0" data-n="laid" placeholder="0"></label><label><small>Kartenpunkte auf der Hand</small><input type="number" inputmode="numeric" min="0" data-n="hand" placeholder="0"></label></div>
        <label class="tick"><input type="checkbox" data-none><span>Noch nichts ausgelegt (rote Dreien z\xE4hlen minus)</span></label></div>`).join("")}</div>
      <div class="award"><span class="field-label">Wer hat ausgemacht?</span><div class="chips" data-outs>${S.map((s) => `<button type="button" class="chip" data-out="${s.key}" aria-pressed="false">${sideAv(s)}<span>${esc(sideName(s))}</span></button>`).join("")}<button type="button" class="chip" data-out="" aria-pressed="true"><span>Niemand</span></button></div>
      <label class="tick"><input type="checkbox" data-hidden><span>Verdeckt ausgemacht (200 statt 100)</span></label></div>
      <button class="btn btn-primary wide" type="button" data-add>Runde ${d.rounds.length + 1} eintragen</button></section>`}
      ${d.rounds.length ? `<section class="panel"><h2 class="panel-title">Runden</h2><div class="table-wrap"><table class="rt"><thead><tr><th>#</th>${S.map((s) => `<th>${esc(sideName(s))}</th>`).join("")}</tr></thead>
      <tbody>${d.rounds.map((r, i) => `<tr><td>${i + 1}</td>${S.map((s) => `<td>${fmtNum(r.pts[s.key], 0)}${r.out === s.key ? ` <span class="mk" title="${r.hidden ? "verdeckt ausgemacht" : "ausgemacht"}">${r.hidden ? "★★" : "★"}</span>` : ""}</td>`).join("")}</tr>`).join("")}</tbody>
      <tfoot><tr><td>Σ</td>${S.map((s) => `<td><b>${fmtNum(totals[s.key], 0)}</b></td>`).join("")}</tr></tfoot></table></div></section>` : ""}
      ${liveActions(d.rounds.length)}`;
    const recalc = () => S.forEach((s) => {
      const b = $(`.cn-side[data-k="${s.key}"] [data-sum]`, el);
      if (b) b.textContent = fmtNum(cnScore(R[s.key], s.key, out, hidden), 0);
    });
    $$(".cn-side", el).forEach((box) => {
      const k = box.dataset.k, r = R[k];
      $$(".kstep", box).forEach((row) => row.addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-st]");
        if (!b) return;
        const f = row.dataset.f, mx = f === "drei" ? 4 : 20;
        r[f] = Math.max(0, Math.min(mx, r[f] + +b.dataset.st));
        $("b", row).textContent = r[f];
        recalc();
      }));
      $$("[data-n]", box).forEach((i) => i.addEventListener("input", () => {
        r[i.dataset.n] = Math.max(0, parseInt(i.value, 10) || 0);
        recalc();
      }));
      $("[data-none]", box).addEventListener("change", (ev) => {
        r.none = ev.target.checked;
        box.classList.toggle("is-none", r.none);
        recalc();
      });
    });
    $$("[data-out]", el).forEach((b) => b.addEventListener("click", () => {
      out = b.dataset.out || null;
      $$("[data-out]", el).forEach((x) => x.setAttribute("aria-pressed", x === b));
      recalc();
    }));
    $("[data-hidden]", el)?.addEventListener("change", (ev) => {
      hidden = ev.target.checked;
      recalc();
    });
    $("[data-add]", el)?.addEventListener("click", () => {
      if (out && R[out].none) return toast("Wer ausmacht, muss etwas ausgelegt haben.");
      if (out && R[out].rein + R[out].gem === 0) return toast("Ausmachen geht erst mit mindestens einem Canasta.");
      if (S.every((s) => !R[s.key].rein && !R[s.key].gem && !R[s.key].drei && !R[s.key].laid && !R[s.key].hand)) return toast("Es ist noch nichts eingetragen.");
      const pts = Object.fromEntries(S.map((s) => [s.key, cnScore(R[s.key], s.key, out, hidden)]));
      const res = Object.fromEntries(S.map((s) => [s.key, { rein: R[s.key].rein, gem: R[s.key].gem, drei: R[s.key].drei, laid: +R[s.key].laid || 0, hand: +R[s.key].hand || 0, ...R[s.key].none ? { none: true } : {} }]));
      d.rounds.push({ res, out, ...out && hidden ? { hidden: true } : {}, pts });
      draft.set(K, d);
      liveCanasta(el, ctx, V);
      if (Object.values(cnTotals(d)).some((v) => v >= CN_TARGET)) toast("Spiel vorbei – jetzt beenden & speichern.");
    });
    bindLive(el, ctx, K, {
      undo: () => {
        d.rounds.pop();
        draft.set(K, d);
        liveCanasta(el, ctx, V);
      },
      finish: () => {
        const P = d.players;
        const pt = Object.fromEntries(P.map((p) => [p, totals[S.find((s) => s.members.includes(p)).key]]));
        const top2 = Math.max(...Object.values(totals));
        const winS = S.filter((s) => totals[s.key] === top2);
        const winners = winS.flatMap((s) => s.members);
        const m = { game: "karten", variant: V.k, date: d.date, players: P, mode: d.mode, sides: S, ...d.mode === "teams" ? { teams: S.map((s) => s.members) } : {}, rounds: d.rounds, totals: pt, places: places(pt), winners, tags: [V.n, d.mode === "teams" ? "Teams" : "Jeder f\xFCr sich", plural(d.rounds.length, "Runde", "Runden")] };
        kSave(m, ctx, K, `<b>Gespeichert.</b> ${esc(winS.map((s) => sideName(s)).join(" & "))} ${winners.length > 1 ? "gewinnen" : "gewinnt"} mit ${fmtNum(top2, 0)} Punkten.`);
      }
    });
  }
  var SKT = { karo: { n: "Karo", b: 9, i: "♦", s: "d" }, herz: { n: "Herz", b: 10, i: "♥", s: "h" }, pik: { n: "Pik", b: 11, i: "♠", s: "s" }, kreuz: { n: "Kreuz", b: 12, i: "♣", s: "c" }, grand: { n: "Grand", b: 24, i: "G" }, null: { n: "Null", b: 23, i: "0" } };
  var NULLV = [23, 35, 46, 59];
  function skatCalc(G, n, sf) {
    const nul = G.type === "null";
    let base, mult, value;
    if (nul) {
      value = G.ouvert ? G.hand ? 59 : 46 : G.hand ? 35 : 23;
      base = value;
      mult = 1;
    } else {
      base = SKT[G.type].b;
      mult = G.spitzen + 1 + (G.hand ? 1 : 0) + (G.schneider ? 1 : 0) + (G.sa ? 1 : 0) + (G.schwarz ? 1 : 0) + (G.swa ? 1 : 0) + (G.ouvert ? 1 : 0);
      value = base * mult;
    }
    let won = G.won, over = false, missed = false;
    if (!nul && won && (G.sa && !G.schneider || G.swa && !G.schwarz)) {
      won = false;
      missed = true;
    }
    const reiz = parseInt(G.reiz, 10) || 0;
    if (reiz && value < reiz) {
      won = false;
      over = true;
      value = nul ? NULLV.find((x) => x >= reiz) || reiz : Math.ceil(reiz / base) * base;
      if (!nul) mult = value / base;
      else base = value;
    }
    const pts = won ? value : -2 * value;
    const delta = {};
    return { nul, base, mult, value, won, over, missed, pts, sfBonus: sf ? won ? 50 : -50 : 0, opp: sf && !won ? n === 4 ? 30 : 40 : 0, delta };
  }
  function skatLabel(gm) {
    if (gm.pass) return "Eingepasst";
    const t = SKT[gm.type];
    const bits = [t.n];
    if (gm.type !== "null") bits.push(`${gm.ohne ? "ohne" : "mit"} ${gm.spitzen}`);
    if (gm.hand) bits.push("Hand");
    if (gm.ouvert) bits.push("ouvert");
    if (gm.type !== "null") {
      if (gm.schwarz) bits.push(gm.swa ? "Schwarz angesagt" : "Schwarz");
      else if (gm.schneider) bits.push(gm.sa ? "Schneider angesagt" : "Schneider");
      else if (gm.sa) bits.push("Schneider angesagt");
    }
    return bits.join(" \xB7 ");
  }
  var SKAT_SF_KEY = "kg.skat.sf";
  function liveSkat(el, ctx, V) {
    const K = kdk(V.k);
    let d = draft.get(K);
    if (!d) {
      let sf = false;
      try {
        sf = localStorage.getItem(SKAT_SF_KEY) === "1";
      } catch {
      }
      return setupLive(el, ctx, V, {
        hint: "Zu viert setzt der Geber aus. Pro Spiel tragt ihr Alleinspieler, Spiel und Ergebnis ein. Die App rechnet den Spielwert.",
        mount: ({ box }) => {
          if (box.dataset.ok) return;
          box.dataset.ok = "1";
          box.innerHTML = `<span class="field-label">Abrechnung</span>${seg("sf", [["0", "Einfach"], ["1", "Seeger-Fabian"]], sf ? "1" : "0")}<p class="hint">Einfach: Spielwert gewonnen plus, verloren doppelt minus. Seeger-Fabian: zus\xE4tzlich \xB150 je Spiel und 40 (zu viert 30) f\xFCr jeden Gegner, wenn der Alleinspieler verliert.</p>`;
          $('[data-seg="sf"]', box).addEventListener("click", (ev) => {
            const b = ev.target.closest("button");
            if (!b) return;
            sf = b.dataset.v === "1";
            $$('[data-seg="sf"] button', box).forEach((x) => x.setAttribute("aria-pressed", x === b));
          });
        },
        start: (b) => {
          try {
            localStorage.setItem(SKAT_SF_KEY, sf ? "1" : "0");
          } catch {
          }
          return { ...b, sf, games: [] };
        }
      });
    }
    const P = d.players, n = P.length;
    const totals = Object.fromEntries(P.map((p) => [p, 0]));
    d.games.forEach((gm) => P.forEach((p) => totals[p] += gm.delta?.[p] || 0));
    const pl = places(totals);
    const G = { decl: null, type: "kreuz", spitzen: 1, ohne: false, hand: false, ouvert: false, sa: false, swa: false, won: true, schneider: false, schwarz: false, reiz: "" };
    el.innerHTML = `${rulesPanel(kg, V.k)}
      <section class="panel score-head"><div class="sh-top"><span>${fmtDate(d.date)} \xB7 ${d.sf ? "Seeger-Fabian" : "Einfach"}</span><span>${plural(d.games.length, "Spiel", "Spiele")}</span></div>
      ${standings(P, totals, pl, { lead: d.games.length > 0 })}</section>
      <section class="panel round-form sk-form"><h2 class="panel-title">Spiel ${d.games.length + 1}</h2><div id="skForm"></div></section>
      ${d.games.length ? `<section class="panel"><h2 class="panel-title">Skatliste</h2><div class="table-wrap"><table class="rt sk-list"><thead><tr><th>#</th><th class="l">Spiel</th>${P.map((p) => `<th>${esc(knm(p))}</th>`).join("")}</tr></thead>
      <tbody>${d.games.map((gm, i) => `<tr class="${gm.pass ? "pass" : gm.won ? "" : "lost"}"><td>${i + 1}</td><td class="l">${gm.pass ? "Eingepasst" : `${esc(knm(gm.decl))}: ${esc(skatLabel(gm))}${gm.over ? " (\xFCberreizt)" : ""}`}</td>${P.map((p) => `<td>${gm.delta?.[p] ? (gm.delta[p] > 0 ? "+" : "") + gm.delta[p] : ""}</td>`).join("")}</tr>`).join("")}</tbody>
      <tfoot><tr><td>Σ</td><td></td>${P.map((p) => `<td><b>${fmtNum(totals[p], 0)}</b></td>`).join("")}</tr></tfoot></table></div></section>` : ""}
      ${liveActions(d.games.length, "Eintragung")}`;
    const box = $("#skForm", el);
    function drawForm() {
      const nul = G.type === "null", maxSp = G.type === "grand" ? 4 : 11;
      G.spitzen = Math.max(1, Math.min(maxSp, G.spitzen));
      const c = skatCalc(G, n, d.sf);
      const tog = (k, l, dis = false) => `<button type="button" class="chip tg" data-tg="${k}" aria-pressed="${!!G[k]}" ${dis ? "disabled" : ""}><span>${l}</span></button>`;
      const playing = P;
      box.innerHTML = `<span class="field-label">Alleinspieler</span><div class="chips">${playing.map((p) => `<button type="button" class="chip" data-decl="${p}" aria-pressed="${G.decl === p}">${kav(p)}<span>${esc(knm(p))}</span></button>`).join("")}<button type="button" class="chip" data-decl="pass" aria-pressed="${G.decl === "pass"}"><span>Eingepasst</span></button></div>
      ${G.decl && G.decl !== "pass" ? `
      <span class="field-label sk-l">Spiel</span><div class="sk-types">${Object.entries(SKT).map(([k, t]) => `<button type="button" class="sk-type ${t.s ? `s-${t.s}` : ""}" data-type="${k}" aria-pressed="${G.type === k}"><i>${t.i}</i><span>${t.n}</span><small>${t.b}</small></button>`).join("")}</div>
      ${nul ? "" : `<div class="kstep sk-sp" data-f="spitzen"><span class="kstep-l">Spitzen ${seg("ohne", [["0", "mit"], ["1", "ohne"]], G.ohne ? "1" : "0", "sk-ohne")}<small>bei Grand h\xF6chstens 4</small></span><span class="step"><button type="button" data-st="-1" aria-label="weniger">−</button><b>${G.spitzen}</b><button type="button" data-st="1" aria-label="mehr">+</button></span></div>`}
      <span class="field-label sk-l">Ansagen</span><div class="chips">${tog("hand", "Hand")}${tog("ouvert", "Ouvert")}${nul ? "" : tog("sa", "Schneider angesagt", !G.hand) + tog("swa", "Schwarz angesagt", !G.hand)}</div>
      <span class="field-label sk-l">Ergebnis</span>${seg("won", [["1", "Gewonnen"], ["0", "Verloren"]], G.won ? "1" : "0", "sk-won")}
      ${nul ? "" : `<div class="chips sk-res">${tog("schneider", "Schneider")}${tog("schwarz", "Schwarz")}</div><p class="hint">Schneider: eine Seite hat 90 Augen oder mehr. Schwarz: eine Seite hat keinen Stich.</p>`}
      <label class="field sk-reiz"><span>Gereizt bis <small class="muted">(optional, f\xFCr \xDCberreizt)</small></span><input type="number" inputmode="numeric" min="18" id="skReiz" value="${esc(G.reiz)}" placeholder="z. B. 23"></label>
      <div class="sk-calc ${c.won ? "won" : "lost"}"><span>${nul ? `${SKT.null.n}${G.hand ? " Hand" : ""}${G.ouvert ? " ouvert" : ""} = ${c.value}` : `${c.mult} \xD7 ${c.base} = ${c.value}`}${c.over ? " \xB7 \xFCberreizt" : ""}${c.missed ? " \xB7 Ansage nicht erf\xFCllt" : ""}</span><b>${c.pts > 0 ? "+" : ""}${c.pts + c.sfBonus}</b></div>
      ${d.sf && c.opp ? `<p class="hint">Seeger-Fabian: Jeder Gegner bekommt +${c.opp}.</p>` : ""}` : ""}
      <button class="btn btn-primary wide" type="button" data-add ${G.decl ? "" : "disabled"}>${G.decl === "pass" ? "Eingepasst eintragen" : `Spiel ${d.games.length + 1} eintragen`}</button>`;
      $$("[data-decl]", box).forEach((b) => b.addEventListener("click", () => {
        G.decl = b.dataset.decl;
        drawForm();
      }));
      $$("[data-type]", box).forEach((b) => b.addEventListener("click", () => {
        G.type = b.dataset.type;
        if (G.type === "null") {
          G.sa = G.swa = G.schneider = G.schwarz = false;
        } else if (G.ouvert) {
          G.hand = G.sa = G.swa = true;
        }
        drawForm();
      }));
      $('[data-seg="ohne"]', box)?.addEventListener("click", (ev) => {
        const b = ev.target.closest("button");
        if (!b) return;
        ev.stopPropagation();
        G.ohne = b.dataset.v === "1";
        drawForm();
      });
      $(".sk-sp", box)?.addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-st]");
        if (!b) return;
        G.spitzen += +b.dataset.st;
        drawForm();
      });
      $$("[data-tg]", box).forEach((b) => b.addEventListener("click", () => {
        const k = b.dataset.tg;
        G[k] = !G[k];
        if (G.type !== "null") {
          if (k === "ouvert" && G.ouvert) G.hand = G.sa = G.swa = true;
          if (k === "hand" && !G.hand) G.sa = G.swa = G.ouvert = false;
          if (k === "swa" && G.swa) G.sa = true;
          if (k === "sa" && !G.sa) G.swa = G.ouvert = false;
          if (k === "swa" && !G.swa) G.ouvert = false;
          if (k === "schwarz" && G.schwarz) G.schneider = true;
          if (k === "schneider" && !G.schneider) G.schwarz = false;
        }
        drawForm();
      }));
      $('[data-seg="won"]', box)?.addEventListener("click", (ev) => {
        const b = ev.target.closest("button");
        if (!b) return;
        G.won = b.dataset.v === "1";
        drawForm();
      });
      $("#skReiz", box)?.addEventListener("change", (ev) => {
        G.reiz = ev.target.value;
        drawForm();
      });
      $("[data-add]", box).onclick = () => {
        let gm;
        if (G.decl === "pass") gm = { pass: true, delta: {} };
        else {
          const c = skatCalc(G, n, d.sf);
          const delta = Object.fromEntries(P.map((p) => [p, 0]));
          delta[G.decl] = c.pts + c.sfBonus;
          if (c.opp) P.filter((p) => p !== G.decl).forEach((p) => delta[p] += c.opp);
          gm = { decl: G.decl, type: G.type, spitzen: G.type === "null" ? 0 : G.spitzen, ...G.ohne && G.type !== "null" ? { ohne: true } : {}, hand: G.hand, ouvert: G.ouvert, sa: G.sa, swa: G.swa, schneider: G.schneider, schwarz: G.schwarz, ...parseInt(G.reiz, 10) ? { reiz: parseInt(G.reiz, 10) } : {}, won: c.won, over: c.over, value: c.value, pts: c.pts, delta };
          toast(`<b>${esc(knm(G.decl))} ${c.won ? "gewinnt" : "verliert"}: ${delta[G.decl] > 0 ? "+" : ""}${delta[G.decl]}</b>${esc(skatLabel(gm))}`);
        }
        d.games.push(gm);
        draft.set(K, d);
        liveSkat(el, ctx, V);
      };
    }
    drawForm();
    bindLive(el, ctx, K, {
      undo: () => {
        d.games.pop();
        draft.set(K, d);
        liveSkat(el, ctx, V);
      },
      finish: () => {
        const top2 = Math.max(...Object.values(totals));
        const winners = P.filter((p) => totals[p] === top2);
        const m = { game: "karten", variant: V.k, date: d.date, players: P, sf: d.sf, games: d.games, totals, places: pl, winners, tags: [V.n, d.sf ? "Seeger-Fabian" : "Einfach", plural(d.games.length, "Spiel", "Spiele")] };
        kSave(m, ctx, K, `<b>Gespeichert.</b> ${esc(winners.map((p) => knm(p)).join(" & "))} ${winners.length > 1 ? "gewinnen" : "gewinnt"} die Liste mit ${fmtNum(top2, 0)} Punkten.`);
      }
    });
  }
  var SW_KEY = "kg.schwimmen.lives";
  function swState(d) {
    const L = Object.fromEntries(d.players.map((p) => [p, d.lives])), outAt = {};
    d.rounds.forEach((r, i) => {
      for (const p of r.hit) {
        if (L[p] > 0) L[p]--;
        else outAt[p] = i + 1;
      }
    });
    return { L, outAt, alive: d.players.filter((p) => outAt[p] == null) };
  }
  function swPlaces(d, st) {
    const key = (p) => st.outAt[p] == null ? 1e3 + st.L[p] : st.outAt[p];
    const pl = {};
    const sorted = [...d.players].sort((a, b) => key(b) - key(a));
    sorted.forEach((p, i) => pl[p] = i > 0 && key(p) === key(sorted[i - 1]) ? pl[sorted[i - 1]] : i + 1);
    return pl;
  }
  var lifeDots = (n, max) => `<span class="lives" aria-label="${n} Leben">${Array.from({ length: max }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("")}</span>`;
  function liveSchwimmen(el, ctx, V) {
    const K = kdk(V.k);
    let d = draft.get(K);
    if (!d) {
      let lives = 3;
      try {
        lives = +localStorage.getItem(SW_KEY) || 3;
      } catch {
      }
      return setupLive(el, ctx, V, {
        hint: "Pro Runde tippt ihr an, wer ein Leben verliert. Bei Feuer (drei Asse) verlieren alle anderen eins. Mit 0 Leben schwimmt man, beim n\xE4chsten Verlust ist man raus.",
        mount: ({ box }) => {
          if (box.dataset.ok) return;
          box.dataset.ok = "1";
          box.innerHTML = kStep("lives", lives, "Leben pro Spieler", "danach schwimmt man noch eine Runde");
          $(".kstep", box).addEventListener("click", (ev) => {
            const b = ev.target.closest("[data-st]");
            if (!b) return;
            lives = Math.max(1, Math.min(6, lives + +b.dataset.st));
            $(".kstep b", box).textContent = lives;
          });
        },
        start: (b) => {
          try {
            localStorage.setItem(SW_KEY, lives);
          } catch {
          }
          return { ...b, lives, rounds: [] };
        }
      });
    }
    const P = d.players, st = swState(d), pl = swPlaces(d, st);
    const isEnd = st.alive.length <= 1;
    const lost = /* @__PURE__ */ new Set();
    let fire = null;
    const status = (p) => st.outAt[p] != null ? `<span class="sw-tag out">raus</span>` : st.L[p] === 0 ? `<span class="sw-tag swim">schwimmt</span>` : "";
    el.innerHTML = `${rulesPanel(kg, V.k)}
      <section class="panel score-head"><div class="sh-top"><span>${fmtDate(d.date)}</span><span>${plural(d.rounds.length, "Runde", "Runden")} \xB7 noch ${st.alive.length} im Spiel</span></div>
      ${standings(P, {}, pl, { lead: isEnd, right: (p) => `<span class="sw-r">${status(p)}${lifeDots(st.outAt[p] != null ? 0 : st.L[p], d.lives)}</span>` })}</section>
      ${isEnd ? `<section class="panel end-note"><p>${st.alive.length ? `<b>${esc(knm(st.alive[0]))}</b> ist als Letzter \xFCbrig und gewinnt.` : "Niemand ist mehr \xFCbrig."} Jetzt speichern!</p></section>` : `<section class="panel round-form"><h2 class="panel-title">Runde ${d.rounds.length + 1}</h2>
      <span class="field-label">Wer verliert ein Leben?</span><div class="chips" data-lost>${st.alive.map((p) => `<button type="button" class="chip" data-p="${p}" aria-pressed="false">${kav(p)}<span>${esc(knm(p))}</span></button>`).join("")}</div>
      <p class="hint">Bei Gleichstand mehrere antippen.</p>
      <div class="award"><span class="field-label">\u{1F525} Feuer! Wer hatte drei Asse?</span><div class="chips" data-fire>${st.alive.map((p) => `<button type="button" class="chip" data-p="${p}" aria-pressed="false">${kav(p)}<span>${esc(knm(p))}</span></button>`).join("")}</div></div>
      <button class="btn btn-primary wide" type="button" data-add disabled>Runde ${d.rounds.length + 1} eintragen</button></section>`}
      ${d.rounds.length ? `<section class="panel"><h2 class="panel-title">Runden</h2><ol class="sw-log">${d.rounds.map((r, i) => `<li><span class="muted">${i + 1}.</span> ${r.fire ? `\u{1F525} <b>${esc(knm(r.fire))}</b> hat Feuer – alle anderen verlieren ein Leben` : `${r.hit.map((p) => `<b>${esc(knm(p))}</b>`).join(", ")} ${r.hit.length > 1 ? "verlieren" : "verliert"} ein Leben`}</li>`).join("")}</ol></section>` : ""}
      ${liveActions(d.rounds.length)}`;
    const upd = () => {
      const b = $("[data-add]", el);
      if (b) b.disabled = !lost.size && !fire;
    };
    $$("[data-lost] [data-p]", el).forEach((b) => b.addEventListener("click", () => {
      const p = b.dataset.p;
      lost.has(p) ? lost.delete(p) : lost.add(p);
      fire = null;
      $$("[data-fire] [data-p]", el).forEach((x) => x.setAttribute("aria-pressed", "false"));
      b.setAttribute("aria-pressed", lost.has(p));
      upd();
    }));
    $$("[data-fire] [data-p]", el).forEach((b) => b.addEventListener("click", () => {
      fire = fire === b.dataset.p ? null : b.dataset.p;
      lost.clear();
      $$("[data-lost] [data-p]", el).forEach((x) => x.setAttribute("aria-pressed", "false"));
      $$("[data-fire] [data-p]", el).forEach((x) => x.setAttribute("aria-pressed", x.dataset.p === fire));
      upd();
    }));
    $("[data-add]", el)?.addEventListener("click", () => {
      const hit = fire ? st.alive.filter((p) => p !== fire) : st.alive.filter((p) => lost.has(p));
      const wouldOut = hit.filter((p) => st.L[p] === 0);
      if (wouldOut.length && wouldOut.length === st.alive.length) return toast("Dann w\xE4re niemand mehr \xFCbrig – spielt die Runde nochmal.");
      d.rounds.push({ hit, ...fire ? { fire } : { lost: [...lost] } });
      draft.set(K, d);
      const st2 = swState(d);
      const outs = hit.filter((p) => st2.outAt[p] != null), swim = hit.filter((p) => st2.L[p] === 0 && st2.outAt[p] == null);
      if (outs.length) toast(`<b>${esc(outs.map((p) => knm(p)).join(", "))} ${outs.length > 1 ? "sind" : "ist"} raus.</b>`);
      else if (swim.length) toast(`<b>${esc(swim.map((p) => knm(p)).join(", "))} ${swim.length > 1 ? "schwimmen" : "schwimmt"}!</b>`);
      liveSchwimmen(el, ctx, V);
    });
    bindLive(el, ctx, K, {
      undo: () => {
        d.rounds.pop();
        draft.set(K, d);
        liveSchwimmen(el, ctx, V);
      },
      finish: () => {
        const winners = st.alive.length === 1 ? st.alive : st.alive.filter((p) => st.L[p] === Math.max(...st.alive.map((x) => st.L[x])));
        const m = { game: "karten", variant: V.k, date: d.date, players: P, lives: d.lives, rounds: d.rounds, places: pl, winners, tags: [V.n, plural(d.rounds.length, "Runde", "Runden")] };
        kSave(m, ctx, K, `<b>Gespeichert.</b> ${esc(winners.map((p) => knm(p)).join(" & "))} ${winners.length > 1 ? "gewinnen" : "gewinnt"}.`);
      }
    });
  }
  function kStats(ms) {
    const st = perPlayer(ms);
    for (const s of st) {
      Object.assign(s, { player: { id: s.id, name: s.name }, placeSum: 0, placeN: 0, lasts: 0, shits: 0, shitG: 0, firsts: 0, clean: 0, cleanBest: 0, pres: 0, vp: 0, volk: 0, va: 0, ass: 0, arRounds: 0, presRun: 0, falls: 0, rises: 0, bestRound: null, rein: 0, gem: 0, outs: 0, sDecl: 0, sWon: 0, sBest: null, grands: 0, nulls: 0, sTypes: {}, swLost: 0, swRounds: 0, fires: 0, comebacks: 0, swG: 0, byV: {} });
      for (const { m, won } of s.results) {
        const n = m.players.length, bv = s.byV[m.variant] || (s.byV[m.variant] = { g: 0, w: 0 });
        bv.g++;
        if (won) bv.w++;
        if (m.places?.[s.id] != null) {
          s.placeSum += m.places[s.id];
          s.placeN++;
        }
        if (m.variant === "maumau" || m.variant === "bluff" || m.variant === "elfer") {
          if (m.order?.length === n && m.order[n - 1] === s.id) s.lasts++;
        } else if (m.variant === "shithead") {
          s.shitG++;
          if (m.loser === s.id) {
            s.shits++;
            s.clean = 0;
          } else {
            s.clean++;
            s.cleanBest = Math.max(s.cleanBest, s.clean);
          }
          if (m.first === s.id) s.firsts++;
        } else if (m.variant === "arschloch") {
          const T = titlesFor(n);
          let run = 0, prev = null;
          for (const r of m.rounds || []) {
            const i = r.order.indexOf(s.id);
            if (i < 0) continue;
            s.arRounds++;
            const t = TSHORT[T[i]];
            if (t === "P") {
              s.pres++;
              run++;
              s.presRun = Math.max(s.presRun, run);
            } else run = 0;
            if (t === "VP") s.vp++;
            if (t === "V") s.volk++;
            if (t === "VA") s.va++;
            if (t === "A") s.ass++;
            if (prev === 0 && i === n - 1) s.falls++;
            if (prev === n - 1 && i === 0) s.rises++;
            prev = i;
          }
        } else if (m.variant === "canasta") {
          const side = (m.sides || []).find((x) => x.members.includes(s.id));
          if (side) for (const r of m.rounds || []) {
            const v = r.pts?.[side.key];
            if (v != null) s.bestRound = s.bestRound == null ? v : Math.max(s.bestRound, v);
            s.rein += +(r.res?.[side.key]?.rein || 0);
            s.gem += +(r.res?.[side.key]?.gem || 0);
            if (r.out === side.key) s.outs++;
          }
        } else if (m.variant === "skat") {
          for (const gm of m.games || []) {
            if (gm.pass || gm.decl !== s.id) continue;
            s.sDecl++;
            s.sTypes[gm.type] = (s.sTypes[gm.type] || 0) + 1;
            if (gm.type === "grand") s.grands++;
            if (gm.type === "null") s.nulls++;
            if (gm.won) {
              s.sWon++;
              s.sBest = Math.max(s.sBest ?? 0, gm.value);
            }
          }
        } else if (m.variant === "schwimmen") {
          s.swG++;
          let L = m.lives ?? 3, swam = false;
          for (const r of m.rounds || []) {
            if (r.fire === s.id) s.fires++;
            if (r.hit.includes(s.id)) {
              s.swLost++;
              if (L > 0) {
                L--;
                if (L === 0) swam = true;
              }
            }
          }
          if (won && swam) s.comebacks++;
        }
      }
      s.avgPlace = s.placeN ? s.placeSum / s.placeN : null;
      s.shitRate = s.shitG ? s.shits / s.shitG : null;
      s.sRate = s.sDecl ? s.sWon / s.sDecl : null;
      s.presRate = s.arRounds ? s.pres / s.arRounds : null;
      s.lostAvg = s.swG ? s.swLost / s.swG : null;
      const ft = Object.entries(s.sTypes).sort((a, b) => b[1] - a[1])[0];
      s.favType = ft ? ft[0] : null;
      s.favTypeN = ft ? ft[1] : 0;
      const fv = Object.entries(s.byV).sort((a, b) => b[1].g - a[1].g)[0];
      s.favV = fv ? fv[0] : null;
    }
    return st;
  }
  function kLine(m) {
    const V = kvOf(m.variant);
    if (!V) return rankedLine(kg, m);
    if (V.kind === "shithead") return `<p class="winline">\u{1F4A9} <b>${esc(knm(m.loser, m))}</b> ist der Shit Head</p>${m.first ? `<p class="others">Zuerst raus: ${kav(m.first, m, "mini")}${esc(knm(m.first, m))}</p>` : ""}<p class="others">Dabei: ${m.players.filter((p) => p !== m.loser && p !== m.first).map((p) => `${kav(p, m, "mini")}${esc(knm(p, m))}`).join(" \xB7 ") || "–"}</p>`;
    if (V.kind === "canasta" && m.sides && m.mode === "teams") {
      return `<ol class="res">${[...m.sides].sort((a, b) => (m.totals[b.members[0]] ?? 0) - (m.totals[a.members[0]] ?? 0)).map((s) => `<li class="${(m.winners || []).includes(s.members[0]) ? "win" : ""}"><span class="avs">${sideAv(s, m)}</span><span class="nm">${esc(sideName(s, m))}</span><b>${fmtNum(m.totals[s.members[0]], 0)}</b></li>`).join("")}</ol>`;
    }
    let extra = "";
    if (V.kind === "arschloch" && m.rounds?.length) {
      const n = m.players.length, cnt = (p, i) => m.rounds.filter((r) => r.order[i] === p).length;
      extra = `<p class="others">Pr\xE4sident: ${m.players.filter((p) => cnt(p, 0)).sort((a, b) => cnt(b, 0) - cnt(a, 0)).map((p) => `${esc(knm(p, m))} ${cnt(p, 0)}\xD7`).join(" \xB7 ")} — Arschloch: ${m.players.filter((p) => cnt(p, n - 1)).sort((a, b) => cnt(b, n - 1) - cnt(a, n - 1)).map((p) => `${esc(knm(p, m))} ${cnt(p, n - 1)}\xD7`).join(" \xB7 ")}</p>`;
    }
    if (V.kind === "skat" && m.games?.length) {
      const best = m.games.filter((g2) => g2.won && !g2.pass).sort((a, b) => b.value - a.value)[0];
      if (best) extra = `<p class="others">H\xF6chstes Spiel: ${esc(knm(best.decl, m))} – ${esc(skatLabel(best))} (${best.value})</p>`;
    }
    if (V.kind === "schwimmen" && m.rounds) {
      const fires = m.rounds.filter((r) => r.fire);
      if (fires.length) extra = `<p class="others">\u{1F525} Feuer: ${fires.map((r) => esc(knm(r.fire, m))).join(", ")}</p>`;
    }
    return rankedLine(kg, m) + extra;
  }
  function kDash(el, ctx) {
    const v = kview.v, ms = kms(v);
    const running = KV.filter((x) => draft.get(kdk(x.k)) && (v === "all" || v === x.k));
    const runBox = running.length ? `<section class="panel kv-running"><h2 class="panel-title">L\xE4uft gerade</h2><div class="chips">${running.map((x) => `<button type="button" class="chip" data-resume="${x.k}">${pcard(x.r, x.s, "mini")}<span>${esc(x.n)} fortsetzen</span></button>`).join("")}</div></section>` : "";
    const head = `${kvBar(v, true)}${rulesPanel(kg, v)}${runBox}`;
    const bindAll = () => {
      bindKV(el, () => kDash(el, ctx));
      $$("[data-resume]", el).forEach((b) => b.addEventListener("click", () => {
        setKV(b.dataset.resume);
        ctx.go("neu");
      }));
      $("[data-new]", el)?.addEventListener("click", () => ctx.go("neu"));
      $("[data-all]", el)?.addEventListener("click", () => ctx.go("verlauf"));
    };
    if (!ms.length) {
      el.innerHTML = `${head}<div class="empty-state panel"><p>Noch keine Partie${v !== "all" ? ` ${esc(kName(v))}` : ""}.</p><button class="btn btn-primary" type="button" data-new>Partie eintragen</button></div>`;
      return bindAll();
    }
    const st = kStats(ms);
    const T = (title, key, fmt, opts = {}) => {
      const r = top(st, key, opts);
      return statTile(title, r ? fmt(r.value) : "–", r ? whoList(kg, r.who) : '<span class="muted">noch niemand</span>', tileNote(st, key, opts.note));
    };
    const kind = v === "all" ? "all" : kvOf(v).kind;
    let tiles;
    if (kind === "all") {
      const byV = KV.map((x) => ({ x, n: ms.filter((m) => m.variant === x.k).length })).filter((o) => o.n).sort((a, b) => b.n - a.n);
      tiles = [
        T("Kartenk\xF6nig", "wins", (v2) => plural(v2, "Sieg", "Siege"), { note: "\xFCber alle Kartenspiele" }),
        T("Beste Siegquote", "rate", fmtPct, { min: 5, note: "ab 5 Partien" }),
        statTile("Lieblingsspiel", esc(byV[0].x.n), `<span class="muted">${plural(byV[0].n, "Partie", "Partien")}</span>`),
        T("Meiste Partien", "games", (v2) => v2),
        T("L\xE4ngste Siegesserie", "streak", (v2) => plural(v2, "Sieg", "Siege"), { filter: (s) => s.streak > 0 }),
        T("Meiste Shit Heads", "shits", (v2) => `${v2}\xD7`, { filter: (s) => s.shits > 0, note: "die Schande-Wertung" })
      ];
    } else if (kind === "order") tiles = [
      T("Meiste Siege", "wins", (v2) => v2),
      T("Beste Siegquote", "rate", fmtPct, { min: 3, note: "ab 3 Partien" }),
      T("Bester \xD8-Platz", "avgPlace", (v2) => fmtNum(v2), { low: true, min: 3, note: "ab 3 Partien" }),
      T("L\xE4ngste Siegesserie", "streak", (v2) => plural(v2, "Sieg", "Siege"), { filter: (s) => s.streak > 0 }),
      T("Rote Laterne", "lasts", (v2) => `${v2}\xD7 Letzter`, { filter: (s) => s.lasts > 0, note: "nur Partien mit voller Reihenfolge" }),
      T("Meiste Partien", "games", (v2) => v2)
    ];
    else if (kind === "shithead") tiles = [
      T("Meiste Shit Heads", "shits", (v2) => `${v2}\xD7`, { filter: (s) => s.shits > 0 }),
      T("Seltenster Shit Head", "shitRate", fmtPct, { low: true, min: 3, note: "ab 3 Partien" }),
      T("Am \xF6ftesten zuerst raus", "firsts", (v2) => `${v2}\xD7`, { filter: (s) => s.firsts > 0 }),
      T("L\xE4ngste weiße Weste", "cleanBest", (v2) => plural(v2, "Partie", "Partien"), { filter: (s) => s.cleanBest > 0, note: "in Folge kein Shit Head" }),
      T("Meiste Partien", "games", (v2) => v2)
    ];
    else if (kind === "arschloch") tiles = [
      T("Meiste Siege", "wins", (v2) => v2),
      T("Meiste Pr\xE4sidentschaften", "pres", (v2) => `${v2}\xD7`, { filter: (s) => s.pres > 0 }),
      T("L\xE4ngste Amtszeit", "presRun", (v2) => plural(v2, "Runde", "Runden"), { filter: (s) => s.presRun > 0, note: "in Folge Pr\xE4sident" }),
      T("Meiste Arschloch-Runden", "ass", (v2) => `${v2}\xD7`, { filter: (s) => s.ass > 0 }),
      T("Tiefster Fall", "falls", (v2) => `${v2}\xD7`, { filter: (s) => s.falls > 0, note: "vom Pr\xE4sidenten direkt zum Arschloch" }),
      T("Vom Tellerw\xE4scher …", "rises", (v2) => `${v2}\xD7`, { filter: (s) => s.rises > 0, note: "vom Arschloch direkt zum Pr\xE4sidenten" })
    ];
    else if (kind === "canasta") tiles = [
      T("Meiste Siege", "wins", (v2) => v2),
      T("Beste Siegquote", "rate", fmtPct, { min: 3, note: "ab 3 Partien" }),
      T("H\xF6chster Endstand", "best", (v2) => fmtNum(v2, 0)),
      T("Beste Runde", "bestRound", (v2) => fmtNum(v2, 0)),
      T("Meiste reine Canastas", "rein", (v2) => `${v2}\xD7`, { filter: (s) => s.rein > 0 }),
      T("Meiste Partien", "games", (v2) => v2)
    ];
    else if (kind === "skat") tiles = [
      T("Meiste Listen gewonnen", "wins", (v2) => v2),
      T("H\xF6chster Endstand", "best", (v2) => fmtNum(v2, 0)),
      T("Meiste Spiele gewonnen", "sWon", (v2) => v2, { filter: (s) => s.sWon > 0, note: "als Alleinspieler" }),
      T("Beste Quote als Alleinspieler", "sRate", fmtPct, { filter: (s) => s.sDecl >= 5, note: "ab 5 Spielen" }),
      T("H\xF6chstes Spiel", "sBest", (v2) => v2, { filter: (s) => s.sBest > 0, note: "gewonnen" }),
      T("Grand-K\xF6nig", "grands", (v2) => `${v2}\xD7 Grand`, { filter: (s) => s.grands > 0 })
    ];
    else tiles = [
      T("Meiste Siege", "wins", (v2) => v2),
      T("Beste Siegquote", "rate", fmtPct, { min: 3, note: "ab 3 Partien" }),
      T("Vom Schwimmen zum Sieg", "comebacks", (v2) => `${v2}\xD7`, { filter: (s) => s.comebacks > 0, note: "gewonnen, obwohl schon geschwommen" }),
      T("Meiste Feuer", "fires", (v2) => `${v2}\xD7`, { filter: (s) => s.fires > 0, note: "drei Asse" }),
      T("Wenigste Leben verloren", "lostAvg", (v2) => `\xD8 ${fmtNum(v2)}`, { low: true, min: 3, note: "pro Partie, ab 3 Partien" }),
      T("Meiste Partien", "games", (v2) => v2)
    ];
    const recent = [...ms].reverse().slice(0, 4);
    el.innerHTML = `${head}<div class="stats-grid">${tiles.join("")}</div>
      <section class="panel"><h2 class="panel-title">Zuletzt gespielt</h2>${recent.map((m) => `<div class="mini-hist"><span class="hist-date">${fmtDate(m.date)} \xB7 ${esc(kName(m.variant))}</span>${kLine(m)}</div>`).join("")}
      <button class="btn btn-ghost wide" type="button" data-all>Alle Partien</button></section>`;
    bindAll();
  }
  function kStat(el, ctx) {
    const v = kview.v, ms = kms(v);
    const head = kvBar(v, true);
    if (!ms.length) {
      el.innerHTML = `${head}<div class="empty-state panel"><p>Noch keine Partien in dieser Auswahl.</p></div>`;
      bindKV(el, () => kStat(el, ctx));
      return;
    }
    const st = kStats(ms);
    const kind = v === "all" ? "all" : kvOf(v).kind;
    const C = (key, label, fmt) => ({ key, label, fmt });
    const pct = (x) => x == null ? "–" : fmtPct(x);
    const num = (x) => x == null ? "–" : fmtNum(x);
    const cols = {
      all: [C("games", "Partien"), C("wins", "Siege"), C("rate", "Quote", fmtPct), C("streak", "Serie")],
      order: [C("games", "Partien"), C("wins", "Siege"), C("rate", "Quote", fmtPct), C("avgPlace", "\xD8 Platz", num), C("lasts", "Letzter")],
      shithead: [C("games", "Partien"), C("shits", "Shit Head"), C("shitRate", "Quote", pct), C("firsts", "Zuerst raus"), C("cleanBest", "Weste")],
      arschloch: [C("games", "Partien"), C("wins", "Siege"), C("pres", "Pr\xE4s."), C("ass", "Arschl."), C("presRate", "Pr\xE4s.-Quote", pct)],
      canasta: [C("games", "Partien"), C("wins", "Siege"), C("rate", "Quote", fmtPct), C("avg", "\xD8 Endstand", num), C("bestRound", "Beste Runde", num)],
      skat: [C("games", "Listen"), C("wins", "Siege"), C("avg", "\xD8 Punkte", num), C("sDecl", "Spiele"), C("sRate", "Gewonnen", pct), C("sBest", "H\xF6chstes", num)],
      schwimmen: [C("games", "Partien"), C("wins", "Siege"), C("rate", "Quote", fmtPct), C("lostAvg", "\xD8 Leben weg", num), C("fires", "Feuer")]
    }[kind];
    const sortKey = kind === "shithead" ? "shits" : "wins";
    const bar = (list2, key, o = {}) => barChart(list2.map((s) => ({ label: s.name, value: o.val ? o.val(s) : s[key], icon: kg.avatar(s, "mini"), color: kg.colorOf(s.id), note: o.note ? o.note(s) : "" })), { unit: o.unit || "", digits: o.digits ?? 1, max: o.max });
    let more = "";
    if (kind === "all") {
      const ids = [...new Set(ms.flatMap((m) => m.players))];
      const series = ids.map((id) => {
        let c = 0;
        const pts = [];
        ms.forEach((m, i) => {
          if (m.players.includes(id)) {
            if (m.winners?.includes(id)) c++;
            pts.push({ i, y: c, label: fmtDate(m.date, { day: "2-digit", month: "2-digit" }) + " \xB7 Siege:" });
          }
        });
        return { name: knm(id, ms.find((m) => m.players.includes(id))), color: kg.colorOf(id), points: pts };
      });
      const used = KV.filter((x) => ms.some((m) => m.variant === x.k));
      more = `<h3 class="sub-h">Siege je Kartenspiel</h3><div class="table-wrap"><table class="lb"><thead><tr><th class="l">Spieler</th>${used.map((x) => `<th>${esc(x.n)}</th>`).join("")}</tr></thead><tbody>
        ${st.map((s) => `<tr><td class="l">${kg.avatar(s, "mini")}<span class="nm">${esc(s.name)}</span></td>${used.map((x) => {
        const o = s.byV[x.k];
        return `<td>${o ? `${x.kind === "shithead" ? s.shits : o.w}<small> / ${o.g}</small>` : "–"}</td>`;
      }).join("")}</tr>`).join("")}</tbody></table></div><p class="hint">Bei Shit Head steht hier, wie oft jemand der Shit Head war.</p>
        <h3 class="sub-h">Was wird am meisten gespielt?</h3>${barChart(used.map((x) => ({ label: x.n, value: ms.filter((m) => m.variant === x.k).length, icon: pcard(x.r, x.s, "mini") })).sort((a, b) => b.value - a.value), { digits: 0 })}
        <h3 class="sub-h">Siege im Zeitverlauf</h3>${lineChart(series, { yLabel: "Siege gesamt", xLabels: ms.map((m) => fmtDate(m.date, { day: "2-digit", month: "2-digit" })) })}
        <h3 class="sub-h">Lieblingsspiel je Spieler</h3><ul class="kings">${st.filter((s) => s.favV).map((s) => `<li><span class="who">${kg.avatar(s, "mini")}${esc(s.name)}</span><span class="k-cat">spielt am liebsten</span><b>${esc(kName(s.favV))} (${s.byV[s.favV].g}\xD7)</b></li>`).join("")}</ul>`;
    } else if (kind === "order") {
      more = `<h3 class="sub-h">\xD8 Platz (kleiner ist besser)</h3>${bar([...qual(st)].filter((s) => s.avgPlace != null).sort((a, b) => a.avgPlace - b.avgPlace), "avgPlace", { note: (s) => plural(s.placeN, "Partie", "Partien") })}
        <h3 class="sub-h">L\xE4ngste Siegesserie</h3>${bar([...st].filter((s) => s.streak).sort((a, b) => b.streak - a.streak), "streak", { digits: 0, note: (s) => s.current ? `aktuell ${s.current}` : "" })}`;
    } else if (kind === "shithead") {
      more = `<h3 class="sub-h">Shit-Head-Quote</h3>${bar([...qual(st)].sort((a, b) => b.shitRate - a.shitRate), "", { val: (s) => (s.shitRate || 0) * 100, unit: " %", digits: 0, max: 100, note: (s) => `${s.shits} von ${s.shitG}` })}
        <h3 class="sub-h">Zuerst raus</h3>${st.some((s) => s.firsts) ? bar([...st].filter((s) => s.firsts).sort((a, b) => b.firsts - a.firsts), "firsts", { digits: 0 }) : '<p class="empty">Wird angezeigt, sobald ihr „zuerst raus“ eintragt.</p>'}`;
    } else if (kind === "arschloch") {
      const COL = { P: "#D4A017", VP: "#9DB36B", V: "#8E9AAF", VA: "#C9785D", A: "#7A3B2E" };
      more = `<h3 class="sub-h">Titel je Spieler</h3><div class="titles">${st.filter((s) => s.arRounds).map((s) => `<div class="t-row"><span class="who">${kg.avatar(s, "mini")}${esc(s.name)}</span>${stackBar([["P", "Pr\xE4sident", s.pres], ["VP", "Vize-Pr\xE4sident", s.vp], ["V", "Volk", s.volk], ["VA", "Vize-Arschloch", s.va], ["A", "Arschloch", s.ass]].map(([k, l, val]) => ({ label: l, value: val, color: COL[k] })), { label: s.name })}</div>`).join("")}</div>
        <div class="legend">${[["P", "Pr\xE4sident"], ["VP", "Vize-Pr\xE4sident"], ["V", "Volk"], ["VA", "Vize-Arschloch"], ["A", "Arschloch"]].map(([k, l]) => `<span><i style="background:${COL[k]}"></i>${l}</span>`).join("")}</div>
        <h3 class="sub-h">Pr\xE4sidenten-Quote</h3>${bar([...qual(st)].filter((s) => s.arRounds).sort((a, b) => b.presRate - a.presRate), "", { val: (s) => s.presRate * 100, unit: " %", digits: 0, max: 100, note: (s) => `${s.pres} von ${s.arRounds} Runden` })}
        <h3 class="sub-h">Rangpunkte im Verlauf</h3>${trendChart(kg, ms, (m, id) => m.totals?.[id], { colors: (id) => kg.colorOf(id), label: "Rangpunkte" })}`;
    } else if (kind === "canasta") {
      more = `<h3 class="sub-h">Endst\xE4nde im Verlauf</h3>${trendChart(kg, ms, (m, id) => m.totals?.[id], { colors: (id) => kg.colorOf(id), label: "Punkte" })}
        <h3 class="sub-h">Canastas (rein / gemischt)</h3>${bar([...st].filter((s) => s.rein + s.gem).sort((a, b) => b.rein + b.gem - (a.rein + a.gem)), "", { val: (s) => s.rein + s.gem, digits: 0, note: (s) => `${s.rein} rein, ${s.gem} gemischt` })}
        <h3 class="sub-h">Wie oft ausgemacht</h3>${bar([...st].filter((s) => s.outs).sort((a, b) => b.outs - a.outs), "outs", { digits: 0 })}`;
    } else if (kind === "skat") {
      const all = {};
      st.forEach((s) => Object.entries(s.sTypes).forEach(([k, n]) => all[k] = (all[k] || 0) + n));
      const TC = { karo: "#E0632A", herz: "#C8102E", pik: "#2F7D5B", kreuz: "#1D1D22", grand: "#D4A017", null: "#8E9AAF" };
      more = `<h3 class="sub-h">Gespielte Spiele</h3>${stackBar(Object.entries(all).map(([k, n]) => ({ label: SKT[k].n, value: n, color: TC[k] })), { label: "Spielarten" })}<div class="legend">${Object.keys(all).map((k) => `<span><i style="background:${TC[k]}"></i>${SKT[k].n}</span>`).join("")}</div>
        <h3 class="sub-h">Gewonnen als Alleinspieler</h3>${bar(qual(st, "sRate").sort((a, b) => b.sRate - a.sRate), "", { val: (s) => s.sRate * 100, unit: " %", digits: 0, max: 100, note: (s) => `${s.sWon} von ${s.sDecl} Spielen` })}
        <h3 class="sub-h">Lieblingsspiel</h3><ul class="kings">${st.filter((s) => s.favType).map((s) => `<li><span class="who">${kg.avatar(s, "mini")}${esc(s.name)}</span><span class="k-cat">spielt am liebsten</span><b>${SKT[s.favType].n} (${s.favTypeN}\xD7)</b></li>`).join("")}</ul>
        <h3 class="sub-h">Endst\xE4nde im Verlauf</h3>${trendChart(kg, ms, (m, id) => m.totals?.[id], { colors: (id) => kg.colorOf(id), label: "Punkte" })}`;
    } else {
      more = `<h3 class="sub-h">\xD8 verlorene Leben pro Partie</h3>${bar([...qual(st)].filter((s) => s.lostAvg != null).sort((a, b) => a.lostAvg - b.lostAvg), "lostAvg", { note: () => "weniger ist besser" })}
        <h3 class="sub-h">Feuer (drei Asse)</h3>${st.some((s) => s.fires) ? bar([...st].filter((s) => s.fires).sort((a, b) => b.fires - a.fires), "fires", { digits: 0 }) : '<p class="empty">Noch kein Feuer.</p>'}
        <h3 class="sub-h">\xD8 Platz</h3>${bar([...qual(st)].filter((s) => s.avgPlace != null).sort((a, b) => a.avgPlace - b.avgPlace), "avgPlace", { note: () => "kleiner ist besser" })}`;
    }
    el.innerHTML = `${head}
      <section class="panel"><h2 class="panel-title">${kind === "shithead" ? "Schande-Tabelle" : "Rangliste"}</h2>${leaderboard(kg, st, cols, { sort: sortKey })}${kind === "shithead" ? '<p class="hint">Sortiert nach Shit Heads – oben steht, wer am h\xE4ufigsten verloren hat.</p>' : ""}</section>
      <section class="panel">${details("Mehr Statistiken", `${more}<h3 class="sub-h">Kopf an Kopf</h3><div id="h2h"></div>`)}</section>`;
    bindKV(el, () => kStat(el, ctx));
    h2hBlock($("#h2h", el), kg, ms);
  }
  function kHist(el, ctx) {
    const v = kview.v;
    el.innerHTML = `${kvBar(v, true)}<div id="kHist"></div>`;
    bindKV(el, () => kHist(el, ctx));
    const box = $("#kHist", el), ms = kms(v);
    historyList(box, ctx, { matches: ms, line: kLine, onEdit: (m) => {
      kEditing = m;
      ctx.go("neu");
    } });
    $$(".hist-item", box).forEach((li) => {
      const m = ms.find((x) => x.id === li.dataset.id);
      const kind = kvOf(m?.variant)?.kind;
      if (kind !== "order" && kind !== "shithead") li.querySelector("[data-edit]")?.remove();
    });
  }
  kg.tabs = { dashboard: kDash, neu: kNeu, statistik: kStat, verlauf: kHist };
  var karten_default = kg;

  // js/games/ligretto.js
  var LCOL = { r: "#E3262E", g: "#1FA64A", b: "#1C6FD8", y: "#F5B800" };
  var lcard = (n, c, cls = "") => `<span class="lc ${cls}" style="--c:${LCOL[c] || c}"><b>${n}</b></span>`;
  var LPAL = [
    { n: 1, c: "r" }, { n: 5, c: "b" }, { n: 7, c: "g" }, { n: 10, c: "y" }, { n: 3, c: "g" }, { n: 8, c: "r" },
    { n: 2, c: "y" }, { n: 9, c: "b" }, { n: 4, c: "r" }, { n: 6, c: "y" }, { n: 10, c: "g" }, { n: 1, c: "b" }
  ];
  var LCHART = ["#E3262E", "#1C6FD8", "#1FA64A", "#D99A00", "#0F8A7E", "#B3123F", "#6C4BD8", "#2E9BD6", "#F06A2A", "#7A9A0F", "#C2389B", "#3D4A5C"];
  var LEND_KEY = "kg.ligretto.end";
  var lEnd = () => {
    try {
      const v = JSON.parse(localStorage.getItem(LEND_KEY));
      if (v?.mode) return v;
    } catch {
    }
    return { mode: "open", rounds: 5, points: 100 };
  };
  var lEndTxt = (e) => e.mode === "rounds" ? `${e.rounds} Runden` : e.mode === "points" ? `bis ${e.points} Punkte` : "offen";
  var lgg = {
    id: "ligretto",
    name: "Ligretto",
    theme: "theme-ligretto",
    themeColor: "#FFF4E0",
    dot: "#E3262E",
    avatar: (p, size = "dot") => {
      const x = pickFor("ligretto", LPAL, p.id);
      return `<span class="av av-${size}" aria-hidden="true">${lcard(x.n, x.c)}</span>`;
    },
    icons: { pal: LPAL, current: (p) => pickFor("ligretto", LPAL, p.id), render: (x) => lcard(x.n, x.c) },
    colorOf: (id) => LCHART[LPAL.indexOf(pickFor("ligretto", LPAL, id))] || "#E3262E",
    winIcon: () => lcard("\u2605", "g", "toast-lc"),
    logo: () => `<div class="lg-ligretto">${lcard(1, "r", "c1")}${lcard(2, "b", "c2")}${lcard(3, "g", "c3")}${lcard(4, "y", "c4")}<span class="nm">Ligretto</span></div>`,
    header: () => `<div class="lt-burst" aria-hidden="true">${[[10, "r"], [7, "b"], [4, "y"], [1, "g"], [9, "r"], [2, "b"]].map(([n, c], i) => lcard(n, c, `b${i}`)).join("")}</div><h1 class="g-title">Ligretto</h1><p class="g-sub">Alle gleichzeitig – bis einer „Stop!“ ruft</p>`
  };
  var lnm = (p, m) => playerName(p, m);
  var lav = (p, m, size = "dot") => lgg.avatar({ id: p, name: lnm(p, m) }, size);
  var lTotals = (d) => {
    const t = Object.fromEntries(d.players.map((p) => [p, 0]));
    for (const r of d.rounds) for (const p of d.players) t[p] += r.pts[p] || 0;
    return t;
  };
  function lEnded(d, totals) {
    if (d.end.mode === "rounds") return d.rounds.length >= d.end.rounds;
    if (d.end.mode === "points") return Object.values(totals).some((v) => v >= d.end.points);
    return false;
  }
  function lNeu(el, ctx) {
    const K = "ligretto";
    let d = draft.get(K);
    if (!d) {
      const sel = /* @__PURE__ */ new Set(), E = lEnd();
      el.innerHTML = `${rulesPanel(lgg)}<section class="panel">
        <div class="setup-grid"><label class="field"><span>Gespielt am</span><input type="date" id="lDate" value="${today()}"></label></div>
        <div id="lPick" class="kpick"></div>
        <span class="field-label lt-l">Wann ist Schluss?</span>${seg("lend", [["rounds", "Runden"], ["points", "Punkte"], ["open", "Offen"]], E.mode)}
        <div id="lEndBox"></div>
        <button class="btn btn-primary wide" type="button" id="lStart" disabled>Spiel starten</button>
        <p class="hint">Pro Runde tragt ihr ein, wie viele Karten jeder in der Mitte hat und wie viele noch im Ligretto-Stapel liegen. Die App rechnet: +1 je Karte in der Mitte, −2 je Karte im Stapel.</p>
      </section>`;
      const btn = $("#lStart", el);
      playerPicker($("#lPick", el), { game: lgg, selected: sel, min: 2, max: 12, onChange: () => btn.disabled = sel.size < 2 });
      const drawEnd = () => {
        const box = $("#lEndBox", el);
        box.innerHTML = E.mode === "rounds" ? kStep("rounds", E.rounds, "Anzahl Runden") : E.mode === "points" ? kStep("points", E.points, "Zielpunkte", "in 10er-Schritten") : '<p class="hint">Ihr beendet das Spiel, wann ihr wollt.</p>';
        $(".kstep", box)?.addEventListener("click", (ev) => {
          const b = ev.target.closest("[data-st]");
          if (!b) return;
          if (E.mode === "rounds") E.rounds = Math.max(1, Math.min(30, E.rounds + +b.dataset.st));
          else E.points = Math.max(10, Math.min(500, E.points + 10 * b.dataset.st));
          $(".kstep b", box).textContent = E.mode === "rounds" ? E.rounds : E.points;
        });
      };
      drawEnd();
      $('[data-seg="lend"]', el).addEventListener("click", (ev) => {
        const b = ev.target.closest("button");
        if (!b) return;
        E.mode = b.dataset.v;
        $$('[data-seg="lend"] button', el).forEach((x) => x.setAttribute("aria-pressed", x === b));
        drawEnd();
      });
      btn.onclick = () => {
        try {
          localStorage.setItem(LEND_KEY, JSON.stringify(E));
        } catch {
        }
        draft.set(K, { date: $("#lDate", el).value || today(), players: kSort(sel), end: { ...E }, rounds: [] });
        ctx.rerender();
      };
      return;
    }
    const P = d.players, totals = lTotals(d), pl = places(totals), isEnd = lEnded(d, totals);
    const R = Object.fromEntries(P.map((p) => [p, { mid: "", rest: 10 }]));
    let caller = null;
    const sc = (p) => (parseInt(R[p].mid, 10) || 0) - 2 * (p === caller ? 0 : R[p].rest);
    const order = [...P].sort((a, b) => pl[a] - pl[b]);
    const prog = (p) => d.end.mode === "points" ? `<span class="prog"><i style="width:${Math.min(100, Math.max(0, totals[p] / d.end.points * 100))}%"></i></span>` : "";
    el.innerHTML = `${rulesPanel(lgg)}
      <section class="panel score-head"><div class="sh-top"><span>${fmtDate(d.date)}</span><span>${d.end.mode === "rounds" ? `Runde ${Math.min(d.rounds.length, d.end.rounds)} von ${d.end.rounds}` : plural(d.rounds.length, "Runde", "Runden")}${d.end.mode === "points" ? ` \xB7 Ziel ${d.end.points}` : ""}</span></div>
      <ol class="standings">${order.map((p) => `<li class="${pl[p] === 1 && d.rounds.length ? "lead" : ""}"><span class="st-place">${pl[p]}.</span>${lav(p)}<span class="nm">${esc(lnm(p))}</span><b>${fmtNum(totals[p], 0)}</b>${prog(p)}</li>`).join("")}</ol></section>
      ${isEnd ? `<section class="panel end-note"><p><b>${esc(order.filter((p) => pl[p] === 1).map((p) => lnm(p)).join(" & "))}</b> ${d.end.mode === "points" ? `hat ${d.end.points} Punkte geknackt` : "liegt vorne – alle Runden sind gespielt"}. Jetzt speichern!</p></section>` : `<section class="panel round-form"><h2 class="panel-title">Runde ${d.rounds.length + 1}</h2>
      <div class="lt-rows">${P.map((p) => `<div class="lt-row" data-p="${p}">
        <span class="rin-name">${lav(p)}${esc(lnm(p))}</span>
        <label class="lt-mid"><small>Mitte</small><input type="number" inputmode="numeric" min="0" max="40" data-mid="${p}" placeholder="0" aria-label="Karten in der Mitte ${esc(lnm(p))}"></label>
        <span class="lt-rest"><small>Ligretto-Stapel</small><span class="step"><button type="button" data-st="-1" aria-label="eine weniger">−</button><b data-rest>10</b><button type="button" data-st="1" aria-label="eine mehr">+</button></span></span>
        <label class="lt-stop"><input type="radio" name="lstop" value="${p}"><span>Stop!</span></label>
        <b class="lt-sum" data-sum>0</b>
      </div>`).join("")}</div>
      <p class="hint">„Stop!“ antippen bei dem, der zuerst seinen Ligretto-Stapel leer hatte – dessen Stapel z\xE4hlt dann 0.</p>
      <button class="btn btn-primary wide" type="button" data-add>Runde ${d.rounds.length + 1} eintragen</button></section>`}
      ${d.rounds.length ? `<section class="panel"><h2 class="panel-title">Runden</h2><div class="table-wrap"><table class="rt"><thead><tr><th>#</th>${P.map((p) => `<th>${esc(lnm(p))}</th>`).join("")}</tr></thead>
      <tbody>${d.rounds.map((r, i) => `<tr><td>${i + 1}</td>${P.map((p) => `<td>${fmtNum(r.pts[p], 0)}${r.caller === p ? ' <span class="mk" title="Ligretto Stop!">★</span>' : ""}<small class="lt-det">${r.mid[p]} / ${r.rest[p]}</small></td>`).join("")}</tr>`).join("")}</tbody>
      <tfoot><tr><td>Σ</td>${P.map((p) => `<td><b>${fmtNum(totals[p], 0)}</b></td>`).join("")}</tr></tfoot></table></div><p class="hint">Kleine Zahlen: Karten in der Mitte / Rest im Stapel. ★ = hat „Stop!“ gerufen.</p></section>` : ""}
      ${liveActions(d.rounds.length)}`;
    const paint = (p) => {
      const row = $(`.lt-row[data-p="${p}"]`, el);
      if (!row) return;
      $("[data-rest]", row).textContent = p === caller ? 0 : R[p].rest;
      row.classList.toggle("is-stop", p === caller);
      const v = sc(p);
      $("[data-sum]", row).textContent = (v > 0 ? "+" : "") + v;
      $("[data-sum]", row).classList.toggle("neg", v < 0);
    };
    P.forEach(paint);
    $$(".lt-row", el).forEach((row) => {
      const p = row.dataset.p;
      $("[data-mid]", row).addEventListener("input", (ev) => {
        R[p].mid = ev.target.value;
        paint(p);
      });
      $(".lt-rest", row).addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-st]");
        if (!b || p === caller) return;
        R[p].rest = Math.max(0, Math.min(10, R[p].rest + +b.dataset.st));
        paint(p);
      });
      $('input[name="lstop"]', row).addEventListener("click", (ev) => {
        const prev = caller;
        if (prev === p) {
          ev.target.checked = false;
          caller = null;
        } else caller = p;
        if (prev && prev !== p) paint(prev);
        paint(p);
      });
    });
    $("[data-add]", el)?.addEventListener("click", () => {
      const mid = {}, rest = {}, pts = {};
      for (const p of P) {
        mid[p] = Math.max(0, Math.min(40, parseInt(R[p].mid, 10) || 0));
        rest[p] = p === caller ? 0 : R[p].rest;
        pts[p] = mid[p] - 2 * rest[p];
      }
      if (P.every((p) => !mid[p]) && !caller) return toast("Es ist noch nichts eingetragen.");
      d.rounds.push({ mid, rest, caller, pts });
      draft.set(K, d);
      lNeu(el, ctx);
      if (lEnded(d, lTotals(d))) toast("Spiel vorbei – jetzt beenden & speichern.");
    });
    bindLive(el, ctx, K, {
      undo: () => {
        d.rounds.pop();
        draft.set(K, d);
        lNeu(el, ctx);
      },
      finish: async () => {
        const winners = P.filter((p) => pl[p] === 1);
        const m = { game: "ligretto", date: d.date, players: P, end: d.end, rounds: d.rounds, totals, places: pl, winners, tags: [plural(d.rounds.length, "Runde", "Runden"), lEndTxt(d.end)] };
        try {
          await saveMatch(m);
          draft.clear(K);
          toast(`<b>Ligretto!</b> ${esc(winners.map((p) => lnm(p)).join(" & "))} ${winners.length > 1 ? "gewinnen" : "gewinnt"} mit ${fmtNum(totals[winners[0]], 0)} Punkten.`, { icon: lgg.winIcon() });
          ctx.go("verlauf");
        } catch (err) {
          toast(esc(err.message));
        }
      }
    });
  }
  function lStats(ms) {
    const st = perPlayer(ms);
    for (const s of st) {
      const rs = [];
      let calls = 0, mid = 0, rest = 0;
      for (const { m } of s.results) for (const r of m.rounds || []) {
        if (r.pts?.[s.id] == null) continue;
        rs.push(r.pts[s.id]);
        mid += r.mid[s.id] || 0;
        rest += r.rest[s.id] || 0;
        if (r.caller === s.id) calls++;
      }
      Object.assign(s, {
        player: { id: s.id, name: s.name },
        rounds: rs.length,
        avgRound: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
        bestRound: rs.length ? Math.max(...rs) : null,
        worstRound: rs.length ? Math.min(...rs) : null,
        calls,
        callRate: rs.length ? calls / rs.length : null,
        avgMid: rs.length ? mid / rs.length : null,
        avgRest: rs.length ? rest / rs.length : null
      });
    }
    return st;
  }
  function lDash(el, ctx) {
    const ms = matchesOf("ligretto"), running = !!draft.get("ligretto");
    const head = `${rulesPanel(lgg)}${running ? '<section class="panel kv-running"><h2 class="panel-title">L\xE4uft gerade</h2><button class="btn btn-primary" type="button" data-new>Spiel fortsetzen</button></section>' : ""}`;
    if (!ms.length) {
      el.innerHTML = `${head}<div class="empty-state panel"><p>Noch keine Partie gespielt.</p>${running ? "" : '<button class="btn btn-primary" type="button" data-new>Spiel starten</button>'}</div>`;
      $$("[data-new]", el).forEach((b) => b.onclick = () => ctx.go("neu"));
      return;
    }
    const st = lStats(ms);
    const T = (title, key, fmt, opts = {}) => {
      const r = top(st, key, opts);
      return statTile(title, r ? fmt(r.value) : "–", r ? whoList(lgg, r.who) : '<span class="muted">noch niemand</span>', tileNote(st, key, opts.note));
    };
    const tiles = [
      T("Meiste Siege", "wins", (v) => v),
      T("Beste Siegquote", "rate", fmtPct, { min: 3, note: "ab 3 Partien" }),
      T("Schnellste H\xE4nde", "calls", (v) => `${v}\xD7 Stop!`, { filter: (s) => s.calls > 0, note: "am h\xE4ufigsten zuerst fertig" }),
      T("Beste Runde", "bestRound", (v) => (v > 0 ? "+" : "") + fmtNum(v, 0)),
      T("Meiste Karten in der Mitte", "avgMid", (v) => `\xD8 ${fmtNum(v)}`, { filter: (s) => s.rounds >= 3, note: "pro Runde, ab 3 Runden" }),
      T("Meiste Partien", "games", (v) => v)
    ];
    const recent = [...ms].reverse().slice(0, 3);
    el.innerHTML = `${head}<div class="stats-grid">${tiles.join("")}</div>
      <section class="panel"><h2 class="panel-title">Zuletzt gespielt</h2>${recent.map((m) => `<div class="mini-hist"><span class="hist-date">${fmtDate(m.date)}</span>${rankedLine(lgg, m)}</div>`).join("")}
      <button class="btn btn-ghost wide" type="button" data-all>Alle Partien</button></section>`;
    $$("[data-new]", el).forEach((b) => b.onclick = () => ctx.go("neu"));
    $("[data-all]", el).onclick = () => ctx.go("verlauf");
  }
  function lStat(el, ctx) {
    const ms = matchesOf("ligretto");
    if (!ms.length) {
      el.innerHTML = '<div class="empty-state panel"><p>Noch keine Partien – hier erscheinen bald Ranglisten.</p></div>';
      return;
    }
    const st = lStats(ms);
    const num = (v) => v == null ? "–" : fmtNum(v);
    const cols = [{ key: "games", label: "Partien" }, { key: "wins", label: "Siege" }, { key: "rate", label: "Quote", fmt: fmtPct }, { key: "avg", label: "\xD8 Endstand", fmt: num }, { key: "avgRound", label: "\xD8 / Runde", fmt: num }, { key: "calls", label: "Stop!" }];
    const bar = (list2, val, o = {}) => barChart(list2.map((s) => ({ label: s.name, value: val(s), icon: lgg.avatar(s, "mini"), color: lgg.colorOf(s.id), note: o.note ? o.note(s) : "" })), { unit: o.unit || "", digits: o.digits ?? 1, max: o.max });
    const R = st.filter((s) => s.rounds);
    const more = `
      <h3 class="sub-h">Endst\xE4nde im Verlauf</h3>${trendChart(lgg, ms, (m, id) => m.totals?.[id], { colors: (id) => lgg.colorOf(id), label: "Endstand" })}
      <h3 class="sub-h">„Stop!“ gerufen</h3>${bar([...qual(R)].sort((a, b) => b.callRate - a.callRate), (s) => s.callRate * 100, { unit: " %", digits: 0, max: 100, note: (s) => `${s.calls} von ${s.rounds} Runden` })}
      <h3 class="sub-h">\xD8 Karten in der Mitte pro Runde</h3>${bar([...qual(R)].sort((a, b) => b.avgMid - a.avgMid), (s) => s.avgMid)}
      <h3 class="sub-h">\xD8 Rest im Ligretto-Stapel</h3>${bar([...qual(R)].sort((a, b) => a.avgRest - b.avgRest), (s) => s.avgRest, { note: () => "weniger ist besser" })}
      <h3 class="sub-h">Schlechteste Runde</h3>${bar([...R].sort((a, b) => a.worstRound - b.worstRound), (s) => Math.abs(Math.min(0, s.worstRound)), { digits: 0, note: (s) => `${s.worstRound} Punkte` })}
      <h3 class="sub-h">L\xE4ngste Siegesserie</h3>${bar([...st].filter((s) => s.streak).sort((a, b) => b.streak - a.streak), (s) => s.streak, { digits: 0, note: (s) => s.current ? `aktuell ${s.current}` : "" })}
      <h3 class="sub-h">Kopf an Kopf</h3><div id="h2h"></div>`;
    el.innerHTML = `<section class="panel"><h2 class="panel-title">Rangliste</h2>${leaderboard(lgg, st, cols)}<p class="hint">Sortiert nach Siegen. Mehr Punkte sind besser.</p></section>
      <section class="panel">${details("Mehr Statistiken", more)}</section>`;
    h2hBlock($("#h2h", el), lgg, ms);
  }
  function lHist(el, ctx) {
    historyList(el, ctx, { matches: matchesOf("ligretto"), line: (m) => {
      const calls = {};
      (m.rounds || []).forEach((r) => {
        if (r.caller) calls[r.caller] = (calls[r.caller] || 0) + 1;
      });
      return rankedLine(lgg, m) + (Object.keys(calls).length ? `<p class="others">Stop! gerufen: ${Object.entries(calls).sort((a, b) => b[1] - a[1]).map(([p, n]) => `${esc(lnm(p, m))} ${n}\xD7`).join(" \xB7 ")}</p>` : "");
    } });
  }
  lgg.tabs = { dashboard: lDash, neu: lNeu, statistik: lStat, verlauf: lHist };
  var ligretto_default = lgg;

  // js/games/carcassonne.js
  // Meeple in Spielerfarben
  var MEEPLE_PATH = "M20 2.5c3.6 0 6.3 2.7 6.3 6.1 0 1.5-.5 2.8-1.3 3.9 5 .9 10.6 2.8 11.6 5.4.7 1.9-.6 3.6-2.6 3.6-2 0-4.2-.3-6.2-.6.8 4.3 3.1 8.6 5.2 11.6 1 1.5.2 3.2-1.7 3.2h-6.4c-1.2 0-1.9-.5-2.4-1.6L20 29.2l-2.5 4.8c-.5 1.1-1.2 1.6-2.4 1.6H8.7c-1.9 0-2.7-1.7-1.7-3.2 2.1-3 4.4-7.3 5.2-11.6-2 .3-4.2.6-6.2.6-2 0-3.3-1.7-2.6-3.6 1-2.6 6.6-4.5 11.6-5.4-.8-1.1-1.3-2.4-1.3-3.9 0-3.4 2.7-6.1 6.3-6.1z";
  var meeple = (c, cls = "") => `<svg class="cc-meeple ${cls}" viewBox="0 0 40 40" aria-hidden="true"><path d="${MEEPLE_PATH}" fill="${c}" stroke="rgba(0,0,0,.45)" stroke-width="1.6" stroke-linejoin="round"/><path d="M16.2 6.4c.9-1.3 2.2-1.9 3.6-1.9" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="1.6" stroke-linecap="round"/></svg>`;
  var CCPAL = [
    { c: "#F2C200", n: "Gelb" },
    { c: "#D7262E", n: "Rot" },
    { c: "#2E8B3A", n: "Gr\xFCn" },
    { c: "#1F5FAF", n: "Blau" },
    { c: "#2B2B2B", n: "Schwarz" },
    { c: "#9A9A9A", n: "Grau" },
    { c: "#E77FB3", n: "Rosa" },
    { c: "#7E4FA8", n: "Lila" },
    { c: "#E8792B", n: "Orange" },
    { c: "#17A2A0", n: "T\xFCrkis" },
    { c: "#F3EFE3", n: "Wei\xDF" },
    { c: "#7B4A2A", n: "Braun" }
  ];
  // Plättchen-Grafik: Wiese, Straße, Stadt (eigene Zeichnung)
  var ccTile = (kind, cls = "") => {
    const base = `<rect width="40" height="40" fill="#7FAF4E"/><path d="M0 0h40v40H0z" fill="none" stroke="#5E8A36" stroke-width="1.4"/>`;
    const road = '<path d="M0 22 H40" stroke="#E9DDB6" stroke-width="5"/><path d="M0 22 H40" stroke="#C9B98A" stroke-width="1" stroke-dasharray="3 3"/>';
    const roadV = '<path d="M20 40 V22" stroke="#E9DDB6" stroke-width="5"/>';
    const city = '<path d="M0 0 H40 Q20 18 0 0Z" fill="#C88B4A"/><path d="M0 0 H40 Q20 18 0 0Z" fill="none" stroke="#8A5A2B" stroke-width="1.6"/><path d="M14 3h4v3h-4zM22 3h4v3h-4z" fill="#B5432A"/>';
    const cityL = '<path d="M0 0 V40 Q18 20 0 0Z" fill="#C88B4A" stroke="#8A5A2B" stroke-width="1.6"/><path d="M3 15h3v4H3zM3 22h3v4H3z" fill="#B5432A"/><path d="M5 18l2.6 2.2L5 22.4z" fill="#1F5FAF"/>';
    const kloster = '<path d="M14 26 V17 L20 12 L26 17 V26Z" fill="#E8DCC0" stroke="#7A5A33" stroke-width="1.4"/><path d="M12.5 18 L20 11 L27.5 18" fill="none" stroke="#B5432A" stroke-width="2.4"/><path d="M18.5 26v-5h3v5" fill="#7A5A33"/>';
    const body = kind === "road" ? road : kind === "cross" ? road + roadV + '<circle cx="20" cy="22" r="3.6" fill="#8A6B3F"/>' : kind === "city" ? city + roadV : kind === "cityL" ? cityL + road.replace(/M0 22/g, "M9 22") : kind === "kloster" ? '<path d="M20 40 V26" stroke="#E9DDB6" stroke-width="5"/>' + kloster : "";
    return `<svg class="cc-tile ${cls}" viewBox="0 0 40 40" aria-hidden="true">${base}${body}</svg>`;
  };
  var ccChip = (laps, cls = "") => laps ? `<span class="cc-chip ${cls}" title="${laps * 50} Punkte aus der Wertungstafel"><b>${laps * 50}</b></span>` : "";
  var CC_EXP = [
    ["fluss", "Der Fluss"],
    ["abt", "Der Abt"],
    ["wk", "Wirtsh\xE4user & Kathedralen"],
    ["hb", "H\xE4ndler & Baumeister"],
    ["bd", "Burgfr\xE4ulein & Drache"],
    ["turm", "Der Turm"],
    ["ab", "Abtei & B\xFCrgermeister"],
    ["andere", "Andere"]
  ];
  var ccExpName = (k) => CC_EXP.find(([x]) => x === k)?.[1] || k;
  var CC_EXP_KEY = "kg.carcassonne.exp";
  var ccLastExp = () => {
    try {
      const v = JSON.parse(localStorage.getItem(CC_EXP_KEY));
      if (Array.isArray(v)) return v;
    } catch {
    }
    return [];
  };
  var ccg = {
    id: "carcassonne",
    name: "Carcassonne",
    theme: "theme-carcassonne",
    themeColor: "#DCE6C2",
    dot: "#2E8B3A",
    avatar: (p, size = "dot") => `<span class="av av-${size}" aria-hidden="true">${meeple(pickFor("carcassonne", CCPAL, p.id).c)}</span>`,
    icons: { pal: CCPAL, current: (p) => pickFor("carcassonne", CCPAL, p.id), render: (x) => meeple(x.c) },
    colorOf: (id) => {
      const c = pickFor("carcassonne", CCPAL, id).c;
      return c === "#F3EFE3" ? "#A8A29E" : c === "#F2C200" ? "#D9A800" : c;
    },
    winIcon: () => meeple("#F2C200", "toast-ic"),
    logo: () => `<div class="lg-carcassonne"><span class="t t1">${ccTile("city")}</span><span class="t t2">${ccTile("cross")}</span><span class="t t3">${ccTile("kloster")}</span><span class="m">${meeple("#D7262E")}</span><span class="nm">Carcassonne</span></div>`,
    header: () => `<div class="cc-map" aria-hidden="true">${[["cityL", 0, 0], ["city", 1, 0], ["road", 2, 0], ["road", 0, 1], ["cross", 1, 1], ["kloster", 2, 1]].map(([k, x, y]) => `<span class="t" style="left:${x * 33.3}%;top:${y * 50}%">${ccTile(k)}</span>`).join("")}<span class="m m1">${meeple("#1F5FAF")}</span><span class="m m2">${meeple("#D7262E")}</span><span class="m m3">${meeple("#F2C200")}</span></div><h1 class="g-title">Carcassonne</h1><p class="g-sub">Pl\xE4ttchen legen, Meeple setzen, punkten</p>`
  };
  var ccnm = (p, m) => playerName(p, m);
  var ccav = (p, m, size = "dot") => ccg.avatar({ id: p, name: ccnm(p, m) }, size);
  var ccPos = (v) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) && n >= 0 && n <= 49 ? n : null;
  };
  var ccTotal = (d, p) => (d.laps[p] || 0) * 50 + (ccPos(d.pos[p]) ?? 0);
  // Wer ist als Erster über 50 gezogen? (erster +50-Druck in der Partie)
  var ccFirst = (m) => (m.log || [])[0] || null;
  function ccNeu(el, ctx) {
    const K = "carcassonne";
    let d = draft.get(K);
    if (!d) {
      const sel = /* @__PURE__ */ new Set(), exp = new Set(ccLastExp());
      el.innerHTML = `${rulesPanel(ccg)}<section class="panel">
        <div class="setup-grid"><label class="field"><span>Gespielt am</span><input type="date" id="cDate" value="${today()}"></label></div>
        <div id="cPick" class="kpick"></div>
        <span class="field-label cc-l">Mit Erweiterungen?</span>
        <div class="chips cc-exp" data-exp>${CC_EXP.map(([k, n]) => `<button type="button" class="chip" data-x="${k}" aria-pressed="${exp.has(k)}"><span>${esc(n)}</span></button>`).join("")}</div>
        <p class="hint">Nichts angetippt = Grundspiel.</p>
        <button class="btn btn-primary wide" type="button" id="cStart" disabled>Spiel starten</button>
        <p class="hint">W\xE4hrend des Spiels z\xE4hlt ihr wie gewohnt auf der Wertungstafel. Zieht jemand \xFCber die 49 hinaus, dr\xFCckt ihr bei ihm <b>+50</b>, so wie man sonst das 50/100-Pl\xE4ttchen nimmt. Am Ende tragt ihr das Feld ein, auf dem jeder steht, und die App rechnet den Endstand.</p>
      </section>`;
      const btn = $("#cStart", el);
      playerPicker($("#cPick", el), { game: ccg, selected: sel, min: 2, max: 6, onChange: () => btn.disabled = sel.size < 2 });
      $("[data-exp]", el).addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-x]");
        if (!b) return;
        const k = b.dataset.x;
        exp.has(k) ? exp.delete(k) : exp.add(k);
        b.setAttribute("aria-pressed", exp.has(k));
      });
      btn.onclick = () => {
        const ex = CC_EXP.map(([k]) => k).filter((k) => exp.has(k));
        try {
          localStorage.setItem(CC_EXP_KEY, JSON.stringify(ex));
        } catch {
        }
        draft.set(K, { date: $("#cDate", el).value || today(), players: kSort(sel), exp: ex, laps: {}, pos: {}, farm: {}, log: [] });
        ctx.rerender();
      };
      return;
    }
    const P = d.players;
    d.laps ||= {};
    d.pos ||= {};
    d.farm ||= {};
    d.log ||= [];
    const all = () => P.every((p) => ccPos(d.pos[p]) != null);
    const standings = () => {
      const t = Object.fromEntries(P.map((p) => [p, ccTotal(d, p)])), pl = places(t), order = [...P].sort((a, b) => pl[a] - pl[b]);
      const any = P.some((p) => t[p] > 0);
      return `<ol class="standings cc-stand">${order.map((p) => `<li class="${any && pl[p] === 1 ? "lead" : ""}"><span class="st-place">${pl[p]}.</span>${ccav(p)}<span class="nm">${esc(ccnm(p))}${ccChip(d.laps[p], "sm")}</span><b>${fmtNum(t[p], 0)}${ccPos(d.pos[p]) == null ? '<small class="cc-q">+?</small>' : ""}</b></li>`).join("")}</ol>`;
    };
    const first = d.log[0];
    el.innerHTML = `${rulesPanel(ccg)}
      <section class="panel score-head"><div class="sh-top"><span>${fmtDate(d.date)}${d.id ? " \xB7 wird bearbeitet" : ""}</span><span>${d.exp.length ? d.exp.map(ccExpName).map(esc).join(", ") : "Grundspiel"}</span></div>
      <div data-stand>${standings()}</div>
      ${first ? `<p class="hint cc-first">Als Erste:r \xFCber 50: <b>${esc(ccnm(first))}</b></p>` : ""}</section>
      <section class="panel cc-live"><h2 class="panel-title">Wertungstafel</h2>
      <div class="cc-rows">${P.map((p) => `<div class="cc-row" data-p="${p}">
        <span class="rin-name">${ccav(p)}${esc(ccnm(p))}</span>
        <span class="cc-laps"><button type="button" class="cc-minus" data-m50="${p}" aria-label="50 abziehen bei ${esc(ccnm(p))}" ${d.laps[p] ? "" : "disabled"}>−</button>${d.laps[p] ? ccChip(d.laps[p]) : '<span class="cc-chip none"><b>0</b></span>'}<button type="button" class="cc-plus" data-p50="${p}">+50</button></span>
        <label class="cc-pos"><small>Feld (0–49)</small><input type="number" inputmode="numeric" min="0" max="49" data-pos="${p}" value="${d.pos[p] ?? ""}" placeholder="–" aria-label="Feld auf der Wertungstafel ${esc(ccnm(p))}"></label>
        <b class="cc-sum" data-sum="${p}">${fmtNum(ccTotal(d, p), 0)}</b>
      </div>`).join("")}</div>
      <p class="hint"><b>+50</b> dr\xFCcken, sobald jemand \xFCber die 49 hinaus zieht. Am Ende das Feld eintragen, auf dem sein Meeple steht. Endstand = 50er + Feld.</p>
      ${details("Schlusswertung im Detail (optional)", `<p class="hint">Wie viele Punkte gab es in der Schlusswertung f\xFCr die Wiesen (Bauern, 3 je fertiger Stadt)? Das flie\xDFt nur in die Statistik ein, der Endstand bleibt das Feld auf der Tafel.</p>
        <div class="cc-farm">${P.map((p) => `<label class="cc-farm-in"><span class="rin-name">${ccav(p)}${esc(ccnm(p))}</span><input type="number" inputmode="numeric" min="0" max="200" data-farm="${p}" value="${d.farm[p] ?? ""}" placeholder="0" aria-label="Wiesenpunkte ${esc(ccnm(p))}"></label>`).join("")}</div>`, P.some((p) => d.farm[p] != null && d.farm[p] !== ""))}
      </section>
      <div class="live-actions">${d.log.length ? '<button class="btn btn-ghost" type="button" data-undo>Letztes +50 zur\xFCcknehmen</button>' : ""}<button class="btn btn-ghost" type="button" data-cancel>${d.id ? "Bearbeiten abbrechen" : "Abbrechen"}</button><button class="btn btn-primary" type="button" data-finish>${d.id ? "\xC4nderungen speichern" : "Spiel beenden & speichern"}</button></div>`;
    const save = () => draft.set(K, d);
    const refresh = () => {
      $("[data-stand]", el).innerHTML = standings();
      P.forEach((p) => $(`[data-sum="${p}"]`, el).textContent = fmtNum(ccTotal(d, p), 0));
    };
    $$("[data-p50]", el).forEach((b) => b.addEventListener("click", () => {
      const p = b.dataset.p50, before = d.log.length;
      d.laps[p] = (d.laps[p] || 0) + 1;
      d.log.push(p);
      save();
      ccNeu(el, ctx);
      if (!before) toast(`<b>${esc(ccnm(p))}</b> ist als Erste:r \xFCber 50!`, { icon: ccav(p) });
      else if (d.laps[p] >= 2) toast(`<b>${esc(ccnm(p))}</b> hat jetzt ${d.laps[p] * 50} auf dem Konto.`, { icon: ccav(p) });
    }));
    $$("[data-m50]", el).forEach((b) => b.addEventListener("click", () => {
      const p = b.dataset.m50;
      if (!d.laps[p]) return;
      d.laps[p]--;
      const i = d.log.lastIndexOf(p);
      if (i >= 0) d.log.splice(i, 1);
      save();
      ccNeu(el, ctx);
    }));
    $$("[data-pos]", el).forEach((i) => i.addEventListener("input", () => {
      const v = i.value.trim();
      if (v !== "" && ccPos(v) == null) {
        i.classList.add("bad");
        return;
      }
      i.classList.remove("bad");
      if (v === "") delete d.pos[i.dataset.pos];
      else d.pos[i.dataset.pos] = ccPos(v);
      save();
      refresh();
    }));
    $$("[data-farm]", el).forEach((i) => i.addEventListener("input", () => {
      const v = parseInt(i.value, 10);
      if (Number.isFinite(v) && v >= 0) d.farm[i.dataset.farm] = v;
      else delete d.farm[i.dataset.farm];
      save();
    }));
    $("[data-undo]", el)?.addEventListener("click", () => {
      const p = d.log.pop();
      if (p && d.laps[p]) d.laps[p]--;
      save();
      ccNeu(el, ctx);
    });
    $("[data-cancel]", el).onclick = async () => {
      if (await confirmBox(d.id ? "Bearbeiten abbrechen? Die gespeicherte Partie bleibt, wie sie war." : "Laufendes Spiel verwerfen? Die Eintr\xE4ge gehen verloren.", { ok: d.id ? "Abbrechen" : "Verwerfen", danger: !d.id })) {
        draft.clear(K);
        ctx.rerender();
      }
    };
    $("[data-finish]", el).onclick = async () => {
      const miss = P.filter((p) => ccPos(d.pos[p]) == null);
      if (miss.length) {
        toast(`Trag noch das Feld auf der Wertungstafel ein: ${esc(miss.map((p) => ccnm(p)).join(", "))}.`);
        $(`[data-pos="${miss[0]}"]`, el)?.focus();
        return;
      }
      const totals = Object.fromEntries(P.map((p) => [p, ccTotal(d, p)]));
      const pl = places(totals), winners = P.filter((p) => pl[p] === 1);
      const farm = Object.fromEntries(P.filter((p) => Number.isFinite(d.farm[p])).map((p) => [p, d.farm[p]]));
      const m = {
        ...d.id ? { id: d.id, created: d.created } : {},
        game: "carcassonne",
        date: d.date,
        players: P,
        totals,
        places: pl,
        winners,
        laps: Object.fromEntries(P.map((p) => [p, d.laps[p] || 0])),
        pos: Object.fromEntries(P.map((p) => [p, ccPos(d.pos[p])])),
        log: d.log,
        exp: d.exp,
        ...Object.keys(farm).length ? { farm } : {},
        tags: [...d.exp.length ? d.exp.map(ccExpName) : ["Grundspiel"], plural(P.length, "Spieler", "Spieler")]
      };
      try {
        await saveMatch(m);
        draft.clear(K);
        toast(`<b>${d.id ? "Gespeichert." : "Carcassonne!"}</b> ${esc(winners.map((p) => ccnm(p)).join(" & "))} ${winners.length > 1 ? "gewinnen" : "gewinnt"} mit ${fmtNum(totals[winners[0]], 0)} Punkten.`, { icon: ccg.winIcon() });
        ctx.go("verlauf");
      } catch (err) {
        toast(esc(err.message));
      }
    };
  }
  function ccStats(ms) {
    const st = perPlayer(ms);
    for (const s of st) {
      let laps = 0, first = 0, firstWin = 0, farmSum = 0, farmN = 0, farmTot = 0, c100 = 0, lead = [];
      for (const { m, won, total } of s.results) {
        laps += m.laps?.[s.id] || 0;
        if (ccFirst(m) === s.id) {
          first++;
          if (won) firstWin++;
        }
        if (m.farm?.[s.id] != null) {
          farmSum += +m.farm[s.id];
          farmN++;
          farmTot += total || 0;
        }
        if ((total || 0) >= 100) c100++;
        if (won) {
          const others = m.players.filter((q) => q !== s.id).map((q) => m.totals?.[q] ?? 0);
          if (others.length) lead.push(total - Math.max(...others));
        }
      }
      const gaps = s.results.filter((r) => r.total != null).map((r) => Math.max(...Object.values(r.m.totals)) - r.total);
      Object.assign(s, {
        player: { id: s.id, name: s.name },
        laps,
        first,
        firstWin,
        farmAvg: farmN ? farmSum / farmN : null,
        farmShare: farmTot ? farmSum / farmTot : null,
        farmN,
        c100,
        bigWin: lead.length ? Math.max(...lead) : null,
        gap: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null
      });
    }
    return st;
  }
  function ccDash(el, ctx) {
    const ms = matchesOf("carcassonne"), d = draft.get("carcassonne");
    const head = `${rulesPanel(ccg)}${d ? `<section class="panel kv-running"><h2 class="panel-title">${d.id ? "Wird gerade bearbeitet" : "L\xE4uft gerade"}</h2><p class="hint">${esc(d.players.map((p) => ccnm(p)).join(", "))}</p><button class="btn btn-primary" type="button" data-new>${d.id ? "Weiter bearbeiten" : "Spiel fortsetzen"}</button></section>` : ""}`;
    if (!ms.length) {
      el.innerHTML = `${head}<div class="empty-state panel"><p>Noch keine Partie gespielt.</p>${d ? "" : '<button class="btn btn-primary" type="button" data-new>Spiel starten</button>'}</div>`;
      $$("[data-new]", el).forEach((b) => b.onclick = () => ctx.go("neu"));
      return;
    }
    const st = ccStats(ms);
    const T = (title, key, fmt, opts = {}) => {
      const r = top(st, key, opts);
      return statTile(title, r ? fmt(r.value) : "–", r ? whoList(ccg, r.who) : '<span class="muted">noch niemand</span>', tileNote(st, key, opts.note));
    };
    const tiles = [
      T("Meiste Siege", "wins", (v) => v),
      T("Beste Siegquote", "rate", fmtPct, { min: 3, note: "ab 3 Partien" }),
      T("Rekord", "best", (v) => fmtNum(v, 0), { note: "Punkte in einer Partie" }),
      T("Bester \xD8", "avg", (v) => fmtNum(v), { min: 2, note: "Punkte, ab 2 Partien" }),
      T("Schnellster Start", "first", (v) => `${v}\xD7`, { filter: (s) => s.first > 0, note: "als Erste:r \xFCber 50" }),
      T("100er-Club", "c100", (v) => `${v}\xD7`, { filter: (s) => s.c100 > 0, note: "Partien mit 100+ Punkten" }),
      ...st.some((s) => s.farmAvg != null) ? [T("Bester Bauer", "farmAvg", (v) => `\xD8 ${fmtNum(v)}`, { filter: (s) => s.farmAvg != null, note: "Wiesenpunkte je Partie" })] : [],
      T("H\xF6chster Sieg", "bigWin", (v) => `+${fmtNum(v, 0)}`, { filter: (s) => s.bigWin != null, note: "Vorsprung auf Platz 2" })
    ];
    const recent = [...ms].reverse().slice(0, 3);
    const fm = ms.filter((m) => ccFirst(m)), fw = fm.filter((m) => m.winners.includes(ccFirst(m))).length;
    el.innerHTML = `${head}<div class="stats-grid">${tiles.join("")}</div>
      ${fm.length >= 2 ? `<section class="panel"><p class="big-q"><b>${fmtPct(fw / fm.length)}</b> – so oft hat gewonnen, wer als Erste:r \xFCber 50 war <small class="muted">(${fw} von ${fm.length})</small></p></section>` : ""}
      <section class="panel"><h2 class="panel-title">Zuletzt gespielt</h2>${recent.map((m) => `<div class="mini-hist"><span class="hist-date">${fmtDate(m.date)}${m.exp?.length ? ` \xB7 ${esc(m.exp.map(ccExpName).join(", "))}` : ""}</span>${ccLine(m)}</div>`).join("")}
      <button class="btn btn-ghost wide" type="button" data-all>Alle Partien</button></section>`;
    $$("[data-new]", el).forEach((b) => b.onclick = () => ctx.go("neu"));
    $("[data-all]", el).onclick = () => ctx.go("verlauf");
  }
  function ccStat(el, ctx) {
    const ms = matchesOf("carcassonne");
    if (!ms.length) {
      el.innerHTML = '<div class="empty-state panel"><p>Noch keine Partien – hier erscheinen bald Ranglisten.</p></div>';
      return;
    }
    const st = ccStats(ms);
    const num = (v) => v == null ? "–" : fmtNum(v);
    const cols = [{ key: "games", label: "Partien" }, { key: "wins", label: "Siege" }, { key: "rate", label: "Quote", fmt: fmtPct }, { key: "avg", label: "\xD8 Punkte", fmt: num }, { key: "best", label: "Rekord", fmt: num }, { key: "first", label: "Erste:r \xFCber 50" }];
    const bar = (list2, val, o = {}) => barChart(list2.map((s) => ({ label: s.name, value: val(s), icon: ccg.avatar(s, "mini"), color: o.color || ccg.colorOf(s.id), note: o.note ? o.note(s) : "" })), { unit: o.unit || "", digits: o.digits ?? 1, max: o.max });
    const groups = {};
    ms.forEach((m) => (groups[m.players.length] ||= []).push(...Object.values(m.totals || {})));
    const expRows = [["", "Grundspiel"], ...CC_EXP].map(([k, n]) => {
      const mm = ms.filter((m) => k ? (m.exp || []).includes(k) : !(m.exp || []).length);
      if (!mm.length) return "";
      const wins = {};
      mm.forEach((m) => m.winners.forEach((p) => wins[p] = (wins[p] || 0) + 1));
      const best = Object.entries(wins).sort((a, b) => b[1] - a[1]);
      const topW = best.length ? best.filter(([, v]) => v === best[0][1]).map(([p]) => ccnm(p)).join(", ") : "–";
      const wp = mm.map((m) => m.totals[m.winners[0]] ?? 0);
      return `<tr><td class="l">${esc(n)}</td><td>${mm.length}</td><td>${fmtNum(kcAvg(wp), 0)}</td><td class="l">${esc(topW)}</td></tr>`;
    }).join("");
    const firsts = st.filter((s) => s.first);
    const farmers = qual(st, "farmAvg").filter((s) => s.farmAvg != null);
    const more = `
      <h3 class="sub-h">Punkte im Verlauf</h3>${trendChart(ccg, ms, (m, id) => m.totals?.[id], { colors: (id) => ccg.colorOf(id), label: "Punkte" })}
      ${firsts.length ? `<h3 class="sub-h">Als Erste:r \xFCber 50</h3>${bar([...firsts].sort((a, b) => b.first - a.first), (s) => s.first, { digits: 0, note: (s) => `${s.firstWin} davon gewonnen` })}` : ""}
      <h3 class="sub-h">50er-Pl\xE4ttchen je Partie</h3>${bar([...qual(st)].sort((a, b) => b.laps / b.games - a.laps / a.games), (s) => s.laps / s.games, { note: (s) => `${s.laps} insgesamt` })}
      ${farmers.length ? `<h3 class="sub-h">\xD8 Wiesenpunkte (Bauern)</h3>${bar([...farmers].sort((a, b) => b.farmAvg - a.farmAvg), (s) => s.farmAvg, { color: "#5E8A36", note: (s) => `${plural(s.farmN, "Partie", "Partien")} \xB7 ${fmtPct(s.farmShare || 0)} der Punkte` })}` : ""}
      <h3 class="sub-h">\xD8 Abstand zum Sieger</h3>${bar([...qual(st)].filter((s) => s.gap != null).sort((a, b) => a.gap - b.gap), (s) => s.gap, { note: () => "kleiner ist besser" })}
      <h3 class="sub-h">\xD8 Punkte nach Spielerzahl</h3>${barChart(Object.entries(groups).sort((a, b) => a[0] - b[0]).map(([n, v]) => ({ label: `${n} Spieler`, value: v.reduce((a, b) => a + b, 0) / v.length, color: "#2E8B3A" })))}
      ${expRows ? `<h3 class="sub-h">Mit welchen Erweiterungen?</h3><div class="table-wrap"><table class="lb"><thead><tr><th class="l">Erweiterung</th><th>Partien</th><th>\xD8 Siegerpunkte</th><th class="l">Meiste Siege</th></tr></thead><tbody>${expRows}</tbody></table></div><p class="hint">Eine Partie mit mehreren Erweiterungen z\xE4hlt bei jeder mit.</p>` : ""}
      <h3 class="sub-h">L\xE4ngste Siegesserie</h3>${bar([...st].filter((s) => s.streak).sort((a, b) => b.streak - a.streak), (s) => s.streak, { digits: 0, note: (s) => s.current ? `aktuell ${s.current}` : "" })}
      <h3 class="sub-h">Kopf an Kopf</h3><div id="h2h"></div>`;
    el.innerHTML = `<section class="panel"><h2 class="panel-title">Rangliste</h2>${leaderboard(ccg, st, cols)}<p class="hint">Sortiert nach Siegen. Bei Gleichstand gewinnen alle mit den meisten Punkten.</p></section>
      <section class="panel"><h2 class="panel-title">\xD8 Punkte</h2>${bar([...qual(st)].sort((a, b) => b.avg - a.avg), (s) => s.avg, { note: (s) => `Rekord ${s.best}` })}</section>
      <section class="panel">${details("Mehr Statistiken", more)}</section>`;
    h2hBlock($("#h2h", el), ccg, ms);
  }
  function ccLine(m) {
    const f = ccFirst(m), withLaps = m.players.filter((p) => m.laps?.[p]);
    const bits = [];
    if (withLaps.length) bits.push(`<span class="cc-lapline">${withLaps.sort((a, b) => (m.places?.[a] ?? 9) - (m.places?.[b] ?? 9)).map((p) => `${esc(ccnm(p, m))} ${ccChip(m.laps[p], "sm")}<small>+ Feld ${m.pos?.[p] ?? "?"}</small>`).join(" \xB7 ")}</span>`);
    return rankedLine(ccg, m) + (bits.length ? `<p class="others">${bits.join("")}</p>` : "") + (f ? `<p class="others">Als Erste:r \xFCber 50: <b>${esc(ccnm(f, m))}</b></p>` : "") + (m.farm ? `<p class="others">Wiesen: ${Object.entries(m.farm).sort((a, b) => b[1] - a[1]).map(([p, v]) => `${esc(ccnm(p, m))} ${v}`).join(" \xB7 ")}</p>` : "");
  }
  function ccHist(el, ctx) {
    historyList(el, ctx, { matches: matchesOf("carcassonne"), line: ccLine, onEdit: async (m) => {
      const cur = draft.get("carcassonne");
      if (cur && !await confirmBox(cur.id ? "Es wird schon eine andere Partie bearbeitet. Verwerfen und diese bearbeiten?" : "Es l\xE4uft gerade ein Spiel. Verwerfen und diese Partie bearbeiten?", { ok: "Verwerfen", danger: true })) return;
      // Ältere oder von Hand gespeicherte Partien ohne Feld: Feld aus dem Endstand ableiten
      const laps = {}, pos = {};
      m.players.forEach((p) => {
        const t = +m.totals?.[p] || 0;
        laps[p] = m.laps?.[p] ?? Math.floor(t / 50);
        pos[p] = m.pos?.[p] ?? t - laps[p] * 50;
      });
      draft.set("carcassonne", { id: m.id, created: m.created, date: m.date, players: m.players, exp: m.exp || [], laps, pos, farm: { ...m.farm || {} }, log: [...m.log || []] });
      ctx.go("neu");
    } });
  }
  ccg.tabs = { dashboard: ccDash, neu: ccNeu, statistik: ccStat, verlauf: ccHist };
  var carcassonne_default = ccg;

  // js/games/sudoku.js
  // Sudoku läuft in einer eigenen App (auch offline). Ergebnisse kommen von dort, hier wird nur ausgewertet.
  var SD_URL = "https://liviuweb.github.io/sudoku/";
  var SD_LV = [["leicht", "Leicht"], ["mittel", "Mittel"], ["schwer", "Schwer"], ["experte", "Experte"]];
  var sdLvName = (k) => (SD_LV.find(([x]) => x === k) || [k, k])[1];
  var SD_PAL = [
    { n: 1, c: "#C8553D", t: "Terrakotta" }, { n: 2, c: "#2F6F73", t: "Petrol" }, { n: 3, c: "#E3A33B", t: "Senf" }, { n: 4, c: "#1E2533", t: "Tinte" },
    { n: 5, c: "#7A5BA6", t: "Lila" }, { n: 6, c: "#3E8E5A", t: "Gr\xFCn" }, { n: 7, c: "#D9628A", t: "Rosa" }, { n: 8, c: "#2C64B5", t: "Blau" },
    { n: 9, c: "#8C5A3C", t: "Braun" }, { n: 3, c: "#5D6D7E", t: "Grau" }, { n: 7, c: "#B8860B", t: "Gold" }, { n: 5, c: "#14708C", t: "T\xFCrkis" }
  ];
  var sdTile = (n, c, cls = "") => `<span class="sd-t ${cls}" style="--c:${c}"><b>${n}</b></span>`;
  var sdIco = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
  var sdLink = (label = "Sudoku spielen", cls = "") => `<a class="sd-online ${cls}" href="${SD_URL}" target="_blank" rel="noopener">${label}${sdIco}</a>`;
  var sdTime = (s) => {
    s = Math.max(0, Math.round(+s || 0));
    const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`;
  };
  var sdGrid = (cls = "") => `<div class="sd-mini ${cls}" aria-hidden="true">${[5, 0, 3, 0, 9, 0, 1, 0, 7].map((n, i) => `<i class="${i % 2 ? "" : "f"}">${n || ""}</i>`).join("")}</div>`;
  var sdg = {
    id: "sudoku",
    name: "Sudoku",
    theme: "theme-sudoku",
    themeColor: "#F4EFE6",
    dot: "#C8553D",
    avatar: (p, size = "dot") => {
      const x = pickFor("sudoku", SD_PAL, p.id);
      return `<span class="av av-${size}" aria-hidden="true">${sdTile(x.n, x.c)}</span>`;
    },
    icons: { pal: SD_PAL, current: (p) => pickFor("sudoku", SD_PAL, p.id), render: (x) => sdTile(x.n, x.c) },
    colorOf: (id) => pickFor("sudoku", SD_PAL, id).c,
    winIcon: () => sdTile(9, "#C8553D", "toast-sd"),
    logo: () => `<div class="lg-sudoku">${sdGrid()}<span class="nm">Sudoku</span></div>`,
    header: () => `${sdGrid("hd")}<h1 class="g-title">Sudoku</h1><p class="g-sub">Neun mal neun. Auch im Funkloch.</p>${sdLink("Sudoku spielen")}`
  };
  var sdAll = () => matchesOf("sudoku");
  var sdOk = (m) => m.solved !== false && (m.winners || []).length > 0;
  var sdSec = (m) => +m.seconds || +m.totals?.[m.players?.[0]] || 0;
  var sdLevel = (m) => m.level || m.variant || "mittel";
  var sdPerfect = (m) => sdOk(m) && !+m.mistakes && !+m.hints;
  var sdView = { f: "all" };
  var SD_FILTERS = [["all", "Alle"], ["daily", "Tagesr\xE4tsel"], ...SD_LV];
  var sdList = () => sdAll().filter((m) => sdView.f === "all" || (sdView.f === "daily" ? !!m.daily : !m.daily && sdLevel(m) === sdView.f));
  // Tagesrätsel: je Tag der Schnellste unter allen, die es gelöst haben
  function sdDays(ms) {
    const by = /* @__PURE__ */ new Map();
    for (const m of ms) {
      if (!m.daily) continue;
      const pid = m.players?.[0], rows = by.get(m.daily) || [];
      const r = { pid, name: playerName(pid, m), sec: sdSec(m), ok: sdOk(m), perfect: sdPerfect(m), m };
      const ex = rows.find((x) => x.pid === pid);
      if (!ex) rows.push(r);
      else if (r.ok && (!ex.ok || r.sec < ex.sec)) Object.assign(ex, r);
      by.set(m.daily, rows);
    }
    return [...by.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([date, rows]) => {
      rows.sort((a, b) => (b.ok - a.ok) || a.sec - b.sec);
      rows.forEach((r, i) => { r.win = r.ok && i === 0 && rows.length > 1; });
      return { date, rows };
    });
  }
  function sdStats(ms) {
    const map = /* @__PURE__ */ new Map();
    for (const m of ms) {
      const pid = m.players?.[0];
      if (!pid) continue;
      if (!map.has(pid)) map.set(pid, { id: pid, name: playerName(pid, m), games: 0, wins: 0, solved: 0, perfect: 0, hints: 0, mistakes: 0, offline: 0, dailyG: 0, dailyWins: 0, lv: Object.fromEntries(SD_LV.map(([k]) => [k, { g: 0, s: 0, best: null, times: [] }])), dates: /* @__PURE__ */ new Set(), all: [] });
      const s = map.get(pid), ok = sdOk(m), sec = sdSec(m);
      s.games++;
      s.dates.add(String(m.date).slice(0, 10));
      s.hints += +m.hints || 0;
      s.mistakes += +m.mistakes || 0;
      if (m.offline) s.offline++;
      if (ok) { s.solved++; s.wins++; s.all.push(sec); }
      if (sdPerfect(m)) s.perfect++;
      if (m.daily) s.dailyG++;
      else {
        const l = s.lv[sdLevel(m)] || s.lv.mittel;
        l.g++;
        if (ok) { l.s++; l.times.push(sec); l.best = l.best == null ? sec : Math.min(l.best, sec); }
      }
    }
    for (const d of sdDays(ms)) for (const r of d.rows) if (r.win && map.has(r.pid)) map.get(r.pid).dailyWins++;
    for (const s of map.values()) {
      Object.assign(s, { player: { id: s.id, name: s.name }, rate: s.games ? s.solved / s.games : null, perfRate: s.solved ? s.perfect / s.solved : null, avgMist: s.games ? s.mistakes / s.games : null, days: s.dates.size, fastest: s.all.length ? Math.min(...s.all) : null });
      for (const [k] of SD_LV) {
        const l = s.lv[k];
        s["best_" + k] = l.best;
        s["avg_" + k] = l.times.length ? l.times.reduce((a, b) => a + b, 0) / l.times.length : null;
      }
      // Längste Serie: an wie vielen Tagen am Stück gespielt
      const ds = [...s.dates].sort();
      let run = 0, bestRun = 0, prev = null;
      for (const d of ds) {
        const t = day(d).getTime();
        run = prev != null && Math.round((t - prev) / 864e5) === 1 ? run + 1 : 1;
        bestRun = Math.max(bestRun, run);
        prev = t;
      }
      s.streak = bestRun;
    }
    return [...map.values()];
  }
  var sdBar = () => `<div class="filters">${seg("sdf", SD_FILTERS, sdView.f)}</div>`;
  function sdFiltered(el, ctx, body) {
    el.innerHTML = `${sdBar()}<div data-body></div>`;
    $$('[data-seg="sdf"]', el).forEach((s) => s.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      sdView.f = b.dataset.v;
      sdFiltered(el, ctx, body);
    }));
    body($("[data-body]", el), ctx);
  }
  var sdEmpty = (msg) => `<div class="empty-state panel"><p>${msg}</p><p class="hint">Sudoku spielt man in der eigenen App. Sie l\xE4uft auch offline, die Ergebnisse kommen von selbst hierher, sobald das Handy wieder Internet hat.</p>${sdLink("Zur Sudoku-App")}</div>`;
  function sdLine(m) {
    const pid = m.players?.[0], nm = playerName(pid, m), ok = sdOk(m);
    const head = m.daily ? (m.daily === m.date ? "Tagesr\xE4tsel" : `Tagesr\xE4tsel vom ${fmtDate(m.daily)}`) : sdLvName(sdLevel(m));
    const bits = [ok ? (sdPerfect(m) ? "★ perfekt" : [m.mistakes ? plural(+m.mistakes, "Fehler", "Fehler") : "", m.hints ? plural(+m.hints, "Hinweis", "Hinweise") : ""].filter(Boolean).join(" \xB7 ")) : "", m.offline ? "offline gespielt" : ""].filter(Boolean).join(" \xB7 ");
    return `<div class="sd-line"><span class="who">${sdg.avatar({ id: pid, name: nm }, "mini")}${esc(nm)}</span><span class="sd-head">${esc(head)}</span><b class="${ok ? "" : "sd-x"}">${ok ? sdTime(sdSec(m)) : "aufgegeben"}</b></div>${bits ? `<p class="others">${esc(bits)}</p>` : ""}`;
  }
  var sdT = (st) => (title, key, fmt, opts = {}) => {
    const r = top(st, key, opts);
    return statTile(title, r ? fmt(r.value) : "–", r ? whoList(sdg, r.who) : '<span class="muted">noch niemand</span>', tileNote(st, key, opts.note));
  };
  function sdDaily(ms, max = 7) {
    const days = sdDays(ms).slice(0, max);
    if (!days.length) return '<p class="empty">Noch kein Tagesr\xE4tsel gespielt.</p>';
    return `<ul class="sd-days">${days.map((d) => `<li><span class="sd-day">${fmtDate(d.date)}</span><span class="sd-dayrows">${d.rows.map((r) => `<span class="sd-dr ${r.win ? "best" : ""}">${sdg.avatar({ id: r.pid, name: r.name }, "mini")}<span class="nm">${esc(r.name)}</span><b>${r.ok ? sdTime(r.sec) : "–"}</b>${r.perfect ? '<i title="ohne Fehler und Hinweise">★</i>' : ""}</span>`).join("")}</span></li>`).join("")}</ul>
    <p class="hint">Alle spielen am selben Tag dasselbe R\xE4tsel (Stufe Mittel). Schnellste gel\xF6ste Zeit gewinnt den Tag.</p>`;
  }
  function sdLevelTable(st) {
    const rows = st.filter((s) => SD_LV.some(([k]) => s.lv[k].g));
    if (!rows.length) return '<p class="empty">Noch keine R\xE4tsel au\xDFer Tagesr\xE4tseln.</p>';
    return `<div class="table-wrap"><table class="lb"><thead><tr><th class="l">Spieler</th>${SD_LV.map(([, n]) => `<th>${n}</th>`).join("")}</tr></thead><tbody>
      ${rows.map((s) => `<tr><td class="l">${sdg.avatar(s.player, "mini")}<span class="nm">${esc(s.name)}</span></td>${SD_LV.map(([k]) => `<td>${s.lv[k].best != null ? `${sdTime(s.lv[k].best)}<small class="muted"> \xB7 ${s.lv[k].s}/${s.lv[k].g}</small>` : s.lv[k].g ? `<small class="muted">0/${s.lv[k].g}</small>` : "–"}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
    <p class="hint">Bestzeit \xB7 gel\xF6st / gespielt, ohne Tagesr\xE4tsel.</p>`;
  }
  function sdDashboard(el, ctx) {
    if (!sdAll().length) {
      el.innerHTML = `${rulesPanel(sdg)}${sdEmpty("Noch kein Sudoku gel\xF6st.")}`;
      return;
    }
    sdFiltered(el, ctx, (b) => {
      const ms = sdList(), st = sdStats(ms);
      if (!ms.length) { b.innerHTML = sdEmpty("Keine R\xE4tsel in dieser Auswahl."); return; }
      const T = sdT(st);
      const lvKey = SD_LV.find(([k]) => k === sdView.f)?.[0];
      const tiles = [
        T("Meiste gel\xF6st", "solved", (v) => v),
        T("Schnellste Zeit", lvKey ? "best_" + lvKey : "fastest", sdTime, { low: true, filter: (s) => s[lvKey ? "best_" + lvKey : "fastest"] != null, note: lvKey ? sdLvName(lvKey) : sdView.f === "daily" ? "Tagesr\xE4tsel" : "egal welche Stufe" }),
        T("Tagesr\xE4tsel gewonnen", "dailyWins", (v) => `${v}\xD7`, { filter: (s) => s.dailyWins > 0, note: "schnellster am Tag" }),
        T("Perfekt gel\xF6st", "perfect", (v) => v, { filter: (s) => s.perfect > 0, note: "ohne Fehler und Hinweise" }),
        T("L\xE4ngste Serie", "streak", (v) => plural(v, "Tag", "Tage"), { filter: (s) => s.streak > 1, note: "an Tagen am St\xFCck gespielt" }),
        T("Experte geknackt", "best_experte", sdTime, { low: true, filter: (s) => s.best_experte != null, note: "Bestzeit auf Experte" })
      ];
      const recent = [...ms].reverse().slice(0, 5);
      b.innerHTML = `${rulesPanel(sdg)}<div class="stats-grid">${tiles.join("")}</div>
        <section class="panel"><div class="sd-head-row"><h2 class="panel-title">Tagesr\xE4tsel</h2>${sdLink("Heute spielen", "sm")}</div>${sdDaily(sdAll(), 5)}</section>
        <section class="panel"><h2 class="panel-title">Bestzeiten je Stufe</h2>${sdLevelTable(sdStats(sdAll()))}</section>
        <section class="panel"><h2 class="panel-title">Zuletzt gespielt</h2>${recent.map((m) => `<div class="mini-hist"><span class="hist-date">${fmtDate(m.date)}</span>${sdLine(m)}</div>`).join("")}
        <button class="btn btn-ghost wide" type="button" data-all>Alle R\xE4tsel</button></section>`;
      $("[data-all]", b).onclick = () => ctx.go("verlauf");
    });
  }
  function sdNeu(el) {
    el.innerHTML = `<section class="panel sd-app">${sdGrid("big")}<div><h2 class="panel-title">Sudoku spielt man in der App</h2>
      <p>Die Sudoku-App l\xE4uft auch ohne Internet, zum Beispiel im Flugzeug oder in der U-Bahn. Gel\xF6ste R\xE4tsel warten auf dem Handy und landen von selbst hier, sobald wieder Internet da ist. Daf\xFCr reicht es, die App kurz zu \xF6ffnen.</p>
      <ul class="rules-list"><li>Einmal \xF6ffnen und mit dem KahloGames-Passwort entsperren.</li><li>Unter „Ich bin“ dich ausw\xE4hlen.</li><li>Zum Home-Bildschirm hinzuf\xFCgen: iPhone \xFCber „Teilen“, Android \xFCber „App installieren“.</li></ul>
      ${sdLink("Zur Sudoku-App")}</div></section>`;
  }
  function sdStatistik(el, ctx) {
    if (!sdAll().length) { el.innerHTML = sdEmpty("Noch keine R\xE4tsel."); return; }
    sdFiltered(el, ctx, (b) => {
      const ms = sdList(), st = sdStats(ms);
      if (!ms.length) { b.innerHTML = sdEmpty("Keine R\xE4tsel in dieser Auswahl."); return; }
      const num = (v) => v == null ? "–" : fmtNum(v);
      const cols = [{ key: "games", label: "Gespielt" }, { key: "solved", label: "Gel\xF6st" }, { key: "rate", label: "Quote", fmt: fmtPct }, { key: "perfect", label: "Perfekt" }, { key: "fastest", label: "Best", fmt: (v) => v == null ? "–" : sdTime(v) }, { key: "avgMist", label: "\xD8 Fehler", fmt: num }];
      const bars = (rows, val, o = {}) => barChart(rows.map((s) => ({ label: s.name, value: val(s), icon: sdg.avatar(s.player, "mini"), color: sdg.colorOf(s.id), note: o.note ? o.note(s) : "" })), { digits: o.digits ?? 1, unit: o.unit || "", max: o.max });
      const avgRows = SD_LV.map(([k, n]) => { const xs = qual(st).filter((s) => s["avg_" + k] != null); return xs.length ? `<h3 class="sub-h">\xD8 Zeit ${n} <small class="muted">\xB7 Minuten</small></h3>${bars(xs.sort((a, b) => a["avg_" + k] - b["avg_" + k]), (s) => s["avg_" + k] / 60, { note: (s) => `Best ${sdTime(s["best_" + k])} \xB7 ${s.lv[k].s} gel\xF6st` })}` : ""; }).join("");
      const timed = ms.filter((m) => sdOk(m) && !m.daily);
      const more = `
        <h3 class="sub-h">Tagesr\xE4tsel der letzten 14 Tage</h3>${sdDaily(sdAll(), 14)}
        ${avgRows}
        ${st.some((s) => s.perfRate != null) ? `<h3 class="sub-h">Anteil perfekt gel\xF6st</h3>${bars(qual(st).filter((s) => s.perfRate != null).sort((a, b) => b.perfRate - a.perfRate), (s) => s.perfRate * 100, { unit: " %", digits: 0, max: 100, note: (s) => `${s.perfect} von ${s.solved}` })}` : ""}
        <h3 class="sub-h">Hinweise insgesamt</h3>${bars([...st].sort((a, b) => a.hints - b.hints), (s) => s.hints, { digits: 0, note: () => "weniger ist besser" })}
        ${timed.length > 1 ? `<h3 class="sub-h">Zeiten im Verlauf <small class="muted">\xB7 Minuten</small></h3>${trendChart(sdg, timed, (m, id) => m.players?.[0] === id ? sdSec(m) / 60 : null, { colors: (id) => sdg.colorOf(id), label: "Minuten" })}` : ""}
        ${st.some((s) => s.offline) ? `<h3 class="sub-h">Offline gespielt</h3>${bars(st.filter((s) => s.offline).sort((a, b) => b.offline - a.offline), (s) => s.offline, { digits: 0, note: (s) => `von ${s.games}` })}` : ""}`;
      b.innerHTML = `<section class="panel"><h2 class="panel-title">Rangliste</h2>${leaderboard(sdg, st, cols, { sort: "solved" })}<p class="hint">Perfekt = ohne Fehler und ohne Hinweise.</p></section>
        <section class="panel"><h2 class="panel-title">Bestzeiten je Stufe</h2>${sdLevelTable(st)}</section>
        <section class="panel">${details("Mehr Statistiken", more)}</section>`;
    });
  }
  function sdVerlauf(el, ctx) {
    sdFiltered(el, ctx, (b) => historyList(b, ctx, { matches: sdList(), line: sdLine, empty: sdEmpty("Noch keine R\xE4tsel.") }));
  }
  sdg.tabs = { dashboard: sdDashboard, neu: sdNeu, statistik: sdStatistik, verlauf: sdVerlauf };
  var sudoku_default = sdg;

  // js/games/tagesquiz.js
  // Quiz des Tages und Wordle laufen in der eigenen App Kahlo-Quiz (auch offline). Hier wird nur ausgewertet.
  var TQ_URL = "https://liviuweb.github.io/kahlo-quiz/";
  var tqIco = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
  var tqLink = (label, cls = "") => `<a class="tq-online ${cls}" href="${TQ_URL}" target="_blank" rel="noopener">${label}${tqIco}</a>`;
  var TQ_PAL = [
    { c: "#2B5EA7", t: "Blau" }, { c: "#C8553D", t: "Terrakotta" }, { c: "#3E8E5A", t: "Gr\xFCn" }, { c: "#E3A33B", t: "Senf" },
    { c: "#7A5BA6", t: "Lila" }, { c: "#1D2433", t: "Tinte" }, { c: "#D9628A", t: "Rosa" }, { c: "#14708C", t: "T\xFCrkis" },
    { c: "#8C5A3C", t: "Braun" }, { c: "#5D6D7E", t: "Grau" }, { c: "#B8860B", t: "Gold" }, { c: "#2F6F73", t: "Petrol" }
  ];
  var tqTile = (ch, c, cls = "") => `<span class="tq-t ${cls}" style="--c:${c}"><b>${ch}</b></span>`;
  var tqSec = (m) => +m.seconds || 0;
  // Ein Quiz-/Wordle-Tag beginnt um 6 Uhr deutscher Zeit (wie in der App Kahlo-Quiz).
  var tqToday = () => { const t = new Date(Date.now() - 6 * 36e5); try { return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(t); } catch (e) { return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; } };
  // Quizart: Nachrichten oder Allgemeinwissen (ältere Ersatzquizze "vorrat" zählen als Allgemeinwissen)
  var tqKind = (m) => m.set === "news" ? "news" : "wissen";
  var TQ_KIND = { news: "Nachrichten", wissen: "Allgemeinwissen" };
  var tqDayOf = (m) => String(m.daily || m.date || "").slice(0, 10);
  // Tagessieger je Tag: rank(a,b) < 0 heißt a ist besser
  function tqDays(ms, rank, ok, kindOf) {
    const by = /* @__PURE__ */ new Map();
    for (const m of ms) {
      if (!m.daily) continue;
      const kind = kindOf ? kindOf(m) : "", key = m.daily + "|" + (kind === "news" ? "a" : kind === "wissen" ? "b" : ""), pid = m.players?.[0], rows = by.get(key) || [];
      if (!rows.some((x) => x.pid === pid)) rows.push({ pid, name: playerName(pid, m), m });
      by.set(key, rows);
    }
    return [...by.entries()].sort((a, b) => b[0].slice(0, 10).localeCompare(a[0].slice(0, 10)) || a[0].localeCompare(b[0])).map(([key, rows]) => {
      rows.sort((a, b) => rank(a.m, b.m));
      rows.forEach((r, i) => { r.win = ok(r.m) && rows.length > 1 && (i === 0 || rank(r.m, rows[0].m) === 0); });
      return { date: key.slice(0, 10), label: kindOf ? TQ_KIND[kindOf(rows[0].m)] : "", rows };
    });
  }
  function tqStreak(dates) {
    const ds = [...dates].sort();
    let run = 0, best = 0, prev = null;
    for (const d of ds) {
      const t = day(d).getTime();
      run = prev != null && Math.round((t - prev) / 864e5) === 1 ? run + 1 : 1;
      best = Math.max(best, run);
      prev = t;
    }
    return best;
  }
  function tqDaysHtml(g, days, val, hint) {
    if (!days.length) return '<p class="empty">Noch nichts gespielt.</p>';
    return `<ul class="sd-days">${days.map((d) => `<li><span class="sd-day">${fmtDate(d.date)}${d.label ? `<small class="muted" style="display:block">${d.label}</small>` : ""}</span><span class="sd-dayrows">${d.rows.map((r) => `<span class="sd-dr ${r.win ? "best" : ""}">${g.avatar({ id: r.pid, name: r.name }, "mini")}<span class="nm">${esc(r.name)}${r.m.late ? ' <small class="muted">nachgespielt</small>' : ""}</span><b>${val(r.m)}</b></span>`).join("")}</span></li>`).join("")}</ul><p class="hint">${hint}</p>`;
  }
  var tqEmpty = (msg, what) => `<div class="empty-state panel"><p>${msg}</p><p class="hint">${what} spielt man in der App Kahlo-Quiz. Sie l\xE4uft auch offline, die Ergebnisse kommen von selbst hierher.</p>${tqLink("Zur Quiz-App")}</div>`;
  function tqNeu(el, g) {
    el.innerHTML = `<section class="panel sd-app"><div class="tq-big">${g.logoMark()}</div><div><h2 class="panel-title">${g.name} spielt man in der App</h2>
      <p>In der App Kahlo-Quiz gibt es jeden Morgen um 6 Uhr zwei neue Quizze (Nachrichten und Allgemeinwissen) und ein neues Wordle. Alle spielen dasselbe, verpasste Tage lassen sich nachspielen. Die Ergebnisse landen von selbst hier, auch wenn offline gespielt wurde.</p>
      <ul class="rules-list"><li>Einmal \xF6ffnen und mit dem KahloGames-Passwort entsperren.</li><li>Unter „Ich bin“ dich ausw\xE4hlen.</li><li>Zum Home-Bildschirm hinzuf\xFCgen: iPhone \xFCber „Teilen“, Android \xFCber „App installieren“.</li></ul>
      ${tqLink("Zur Quiz-App")}</div></section>`;
  }

  /* ---- Quiz des Tages ---- */
  var qzg = {
    id: "quiz",
    name: "Quiz des Tages",
    theme: "theme-tq",
    themeColor: "#F2EEE6",
    dot: "#2B5EA7",
    avatar: (p, size = "dot") => {
      const x = pickFor("quiz", TQ_PAL, p.id);
      return `<span class="av av-${size}" aria-hidden="true">${tqTile("?", x.c)}</span>`;
    },
    icons: { pal: TQ_PAL, current: (p) => pickFor("quiz", TQ_PAL, p.id), render: (x) => tqTile("?", x.c) },
    colorOf: (id) => pickFor("quiz", TQ_PAL, id).c,
    winIcon: () => tqTile("?", "#2B5EA7", "toast-tq"),
    logoMark: () => '<span class="tq-bubble">?</span>',
    logo: () => `<div class="lg-tq"><span class="tq-bubble">?</span><span class="nm">Quiz des Tages</span></div>`,
    header: () => `<span class="tq-bubble hd">?</span><h1 class="g-title">Quiz des Tages</h1><p class="g-sub">Nachrichten und Allgemeinwissen. Jeden Tag ab 6 Uhr.</p>${tqLink("Quiz spielen")}`
  };
  var qzAll = () => matchesOf("quiz");
  var qzScore = (m) => +m.score || +m.totals?.[m.players?.[0]] || 0;
  var qzRank = (a, b) => qzScore(b) - qzScore(a) || tqSec(a) - tqSec(b);
  var qzDays = (ms) => tqDays(ms, qzRank, () => true, tqKind);
  function qzStats(ms) {
    const map = /* @__PURE__ */ new Map();
    for (const m of ms) {
      const pid = m.players?.[0];
      if (!pid) continue;
      if (!map.has(pid)) map.set(pid, { id: pid, name: playerName(pid, m), games: 0, wins: 0, pts: 0, best: 0, perfect: 0, fastPerfect: null, secs: 0, dates: /* @__PURE__ */ new Set(), q: Array(10).fill(0) });
      const s = map.get(pid), sc = qzScore(m);
      s.games++; s.pts += sc; s.best = Math.max(s.best, sc); s.secs += tqSec(m);
      s.dates.add(String(m.daily || m.date).slice(0, 10));
      if (sc >= (+m.of || 10)) { s.perfect++; s.fastPerfect = s.fastPerfect == null ? tqSec(m) : Math.min(s.fastPerfect, tqSec(m)); }
      (m.answers || []).forEach((a, i) => { if (a) s.q[i]++; });
    }
    for (const d of qzDays(ms)) for (const r of d.rows) if (r.win && map.has(r.pid)) map.get(r.pid).wins++;
    for (const s of map.values()) Object.assign(s, { player: { id: s.id, name: s.name }, avg: s.games ? s.pts / s.games : null, rate: s.games ? s.pts / (s.games * 10) : null, avgSec: s.games ? s.secs / s.games : null, streak: tqStreak(s.dates) });
    return [...map.values()];
  }
  var qzVal = (m) => `${qzScore(m)}/10 <small class="muted">${sdTime(tqSec(m))}</small>`;
  function qzLine(m) {
    const pid = m.players?.[0], nm = playerName(pid, m);
    return `<div class="sd-line"><span class="who">${qzg.avatar({ id: pid, name: nm }, "mini")}${esc(nm)}</span><span class="sd-head">${esc(m.titel || TQ_KIND[tqKind(m)])}</span><b>${qzScore(m)}/10</b></div><p class="others">${TQ_KIND[tqKind(m)]} \xB7 ${sdTime(tqSec(m))}${m.late ? " \xB7 nachgespielt" : ""}${m.offline ? " \xB7 offline gespielt" : ""}</p>`;
  }
  var tqT = (g, st) => (title, key, fmt, opts = {}) => {
    const r = top(st, key, opts);
    return statTile(title, r ? fmt(r.value) : "–", r ? whoList(g, r.who) : '<span class="muted">noch niemand</span>', tileNote(st, key, opts.note));
  };
  function qzDashboard(el, ctx) {
    const ms = qzAll();
    if (!ms.length) { el.innerHTML = `${rulesPanel(qzg)}${tqEmpty("Noch kein Quiz gespielt.", "Das Quiz")}`; return; }
    const st = qzStats(ms), T = tqT(qzg, st);
    const tiles = [
      T("Meiste Tagessiege", "wins", (v) => `${v}\xD7`, { filter: (s) => s.wins > 0, note: "meiste richtig, dann schnellste Zeit" }),
      T("Bester Schnitt", "avg", (v) => `${fmtNum(v)} / 10`, { min: 3, note: "ab 3 Quizzen" }),
      T("Alles richtig", "perfect", (v) => `${v}\xD7`, { filter: (s) => s.perfect > 0, note: "10 von 10" }),
      T("Schnellstes 10/10", "fastPerfect", sdTime, { low: true, filter: (s) => s.fastPerfect != null }),
      T("L\xE4ngste Serie", "streak", (v) => plural(v, "Tag", "Tage"), { filter: (s) => s.streak > 1, note: "an Tagen am St\xFCck gespielt" }),
      T("Meiste Quizze", "games", (v) => v)
    ];
    const recent = [...ms].reverse().slice(0, 5);
    el.innerHTML = `${rulesPanel(qzg)}<div class="stats-grid">${tiles.join("")}</div>
      <section class="panel"><div class="sd-head-row"><h2 class="panel-title">Tageswertung</h2>${tqLink("Heute spielen", "sm")}</div>${tqDaysHtml(qzg, qzDays(ms).slice(0, 6), qzVal, "Jeden Tag gibt es zwei Quizze, Nachrichten und Allgemeinwissen. Jedes wird f\xFCr sich gewertet: meiste richtige Antworten, bei Gleichstand die schnellere Zeit. Nachgespielte Quizze z\xE4hlen f\xFCr ihren Tag.")}</section>
      <section class="panel"><h2 class="panel-title">Zuletzt gespielt</h2>${recent.map((m) => `<div class="mini-hist"><span class="hist-date">${fmtDate(m.daily || m.date)}</span>${qzLine(m)}</div>`).join("")}
      <button class="btn btn-ghost wide" type="button" data-all>Alle Quizze</button></section>`;
    $("[data-all]", el).onclick = () => ctx.go("verlauf");
  }
  function qzStatistik(el) {
    const ms = qzAll();
    if (!ms.length) { el.innerHTML = tqEmpty("Noch keine Quizze.", "Das Quiz"); return; }
    const st = qzStats(ms);
    const cols = [{ key: "games", label: "Gespielt" }, { key: "wins", label: "Siege" }, { key: "avg", label: "\xD8 richtig", fmt: (v) => fmtNum(v) }, { key: "best", label: "Best" }, { key: "perfect", label: "10/10" }, { key: "avgSec", label: "\xD8 Zeit", fmt: (v) => v == null ? "–" : sdTime(v) }];
    const bars = (rows, val, o = {}) => barChart(rows.map((s) => ({ label: s.name, value: val(s), icon: qzg.avatar(s.player, "mini"), color: qzg.colorOf(s.id), note: o.note ? o.note(s) : "" })), { digits: o.digits ?? 1, unit: o.unit || "", max: o.max });
    const more = `<h3 class="sub-h">Tageswertung der letzten 14 Tage</h3>${tqDaysHtml(qzg, qzDays(ms).slice(0, 28), qzVal, "")}
      <h3 class="sub-h">Trefferquote</h3>${bars([...qual(st)].sort((a, b) => b.rate - a.rate), (s) => s.rate * 100, { unit: " %", digits: 0, max: 100, note: (s) => `${s.pts} von ${s.games * 10}` })}
      <h3 class="sub-h">\xD8 Zeit <small class="muted">\xB7 Minuten</small></h3>${bars([...qual(st)].sort((a, b) => a.avgSec - b.avgSec), (s) => s.avgSec / 60, { note: () => "weniger ist schneller" })}
      ${["news", "wissen"].map((k) => { const km = ms.filter((m) => tqKind(m) === k); return km.length > 1 ? `<h3 class="sub-h">Richtige im Verlauf <small class="muted">\xB7 ${TQ_KIND[k]}</small></h3>${trendChart(qzg, km, (m, id) => m.players?.[0] === id ? qzScore(m) : null, { colors: (id) => qzg.colorOf(id), label: "richtig", byDay: tqDayOf })}` : ""; }).join("")}`;
    el.innerHTML = `<section class="panel"><h2 class="panel-title">Rangliste</h2>${leaderboard(qzg, st, cols, { sort: "wins" })}<p class="hint">Sieg = Tagessieger unter allen, die an dem Tag gespielt haben.</p></section>
      <section class="panel">${details("Mehr Statistiken", more)}</section>`;
  }
  function qzVerlauf(el, ctx) { historyList(el, ctx, { matches: qzAll(), line: qzLine, empty: tqEmpty("Noch keine Quizze.", "Das Quiz") }); }
  qzg.tabs = { dashboard: qzDashboard, neu: (el) => tqNeu(el, qzg), statistik: qzStatistik, verlauf: qzVerlauf };
  var quiz_default = qzg;

  /* ---- Wordle ---- */
  var wdg = {
    id: "wordle",
    name: "Wordle",
    theme: "theme-tq theme-wordle",
    themeColor: "#F2EEE6",
    dot: "#4D9A5F",
    avatar: (p, size = "dot") => {
      const x = pickFor("wordle", TQ_PAL, p.id);
      return `<span class="av av-${size}" aria-hidden="true">${tqTile("W", x.c)}</span>`;
    },
    icons: { pal: TQ_PAL, current: (p) => pickFor("wordle", TQ_PAL, p.id), render: (x) => tqTile("W", x.c) },
    colorOf: (id) => pickFor("wordle", TQ_PAL, id).c,
    winIcon: () => tqTile("W", "#4D9A5F", "toast-tq"),
    logoMark: () => '<span class="wd-mini"><i class="g">W</i><i class="y">O</i><i>R</i><i class="g">T</i></span>',
    logo: () => `<div class="lg-tq"><span class="wd-mini"><i class="g">W</i><i class="y">O</i><i>R</i><i class="g">T</i></span><span class="nm">Wordle</span></div>`,
    header: () => `<span class="wd-mini hd"><i class="g">W</i><i class="y">O</i><i>R</i><i class="g">T</i></span><h1 class="g-title">Wordle</h1><p class="g-sub">F\xFCnf Buchstaben, sechs Versuche. Jeden Tag ein neues Wort.</p>${tqLink("Wordle spielen")}`
  };
  var wdAll = () => matchesOf("wordle");
  var wdOk = (m) => m.solved !== false && +m.guesses > 0;
  var wdRank = (a, b) => (wdOk(b) - wdOk(a)) || ((+a.guesses || 9) - (+b.guesses || 9)) || tqSec(a) - tqSec(b);
  var wdDays = (ms) => tqDays(ms, wdRank, wdOk);
  function wdStats(ms) {
    const map = /* @__PURE__ */ new Map();
    for (const m of ms) {
      const pid = m.players?.[0];
      if (!pid) continue;
      if (!map.has(pid)) map.set(pid, { id: pid, name: playerName(pid, m), games: 0, wins: 0, solved: 0, tries: 0, dist: [0, 0, 0, 0, 0, 0], fastest: null, dates: /* @__PURE__ */ new Set(), solvedDates: /* @__PURE__ */ new Set() });
      const s = map.get(pid), d = String(m.daily || m.date).slice(0, 10);
      s.games++; s.dates.add(d);
      if (wdOk(m)) { s.solved++; s.tries += +m.guesses; s.dist[Math.min(6, +m.guesses) - 1]++; s.solvedDates.add(d); s.fastest = s.fastest == null ? tqSec(m) : Math.min(s.fastest, tqSec(m)); }
    }
    for (const d of wdDays(ms)) for (const r of d.rows) if (r.win && map.has(r.pid)) map.get(r.pid).wins++;
    for (const s of map.values()) Object.assign(s, { player: { id: s.id, name: s.name }, rate: s.games ? s.solved / s.games : null, avg: s.solved ? s.tries / s.solved : null, quick: s.dist[0] + s.dist[1], streak: tqStreak(s.solvedDates) });
    return [...map.values()];
  }
  var wdVal = (m) => wdOk(m) ? `${m.guesses}/6 <small class="muted">${sdTime(tqSec(m))}</small>` : "–";
  var wdRows = (m) => (m.rows || []).length ? `<span class="wd-rows">${m.rows.map((r) => `<span>${[...r].map((c) => `<i class="${c}"></i>`).join("")}</span>`).join("")}</span>` : "";
  function wdLine(m) {
    const pid = m.players?.[0], nm = playerName(pid, m);
    return `<div class="sd-line"><span class="who">${wdg.avatar({ id: pid, name: nm }, "mini")}${esc(nm)}</span><b class="${wdOk(m) ? "" : "sd-x"}">${wdOk(m) ? `${m.guesses}/6` : "nicht gel\xF6st"}</b></div><p class="others">${wdRows(m)}${wdOk(m) ? sdTime(tqSec(m)) : ""}${m.late ? " \xB7 nachgespielt" : ""}${m.offline ? " \xB7 offline gespielt" : ""}</p>`;
  }
  function wdDashboard(el, ctx) {
    const ms = wdAll();
    if (!ms.length) { el.innerHTML = `${rulesPanel(wdg)}${tqEmpty("Noch kein Wordle gespielt.", "Wordle")}`; return; }
    const st = wdStats(ms), T = tqT(wdg, st);
    const tiles = [
      T("Meiste Tagessiege", "wins", (v) => `${v}\xD7`, { filter: (s) => s.wins > 0, note: "wenigste Versuche, dann schnellste Zeit" }),
      T("Wenigste Versuche", "avg", (v) => `\xD8 ${fmtNum(v)}`, { low: true, min: 3, note: "ab 3 Wordles, nur gel\xF6ste" }),
      T("Beste L\xF6sequote", "rate", fmtPct, { min: 3, note: "ab 3 Wordles" }),
      T("Volltreffer", "quick", (v) => `${v}\xD7`, { filter: (s) => s.quick > 0, note: "im 1. oder 2. Versuch" }),
      T("L\xE4ngste Serie", "streak", (v) => plural(v, "Tag", "Tage"), { filter: (s) => s.streak > 1, note: "an Tagen am St\xFCck gel\xF6st" }),
      T("Schnellste L\xF6sung", "fastest", sdTime, { low: true, filter: (s) => s.fastest != null })
    ];
    const recent = [...ms].reverse().slice(0, 5);
    el.innerHTML = `${rulesPanel(wdg)}<div class="stats-grid">${tiles.join("")}</div>
      <section class="panel"><div class="sd-head-row"><h2 class="panel-title">Tageswertung</h2>${tqLink("Heute spielen", "sm")}</div>${tqDaysHtml(wdg, wdDays(ms).slice(0, 5), wdVal, "Alle raten am selben Tag dasselbe Wort. Wenigste Versuche gewinnt, bei Gleichstand die schnellere Zeit.")}</section>
      <section class="panel"><h2 class="panel-title">Zuletzt gespielt</h2>${recent.map((m) => `<div class="mini-hist"><span class="hist-date">${fmtDate(m.daily || m.date)}</span>${wdLine(m)}</div>`).join("")}
      <button class="btn btn-ghost wide" type="button" data-all>Alle Wordles</button></section>`;
    $("[data-all]", el).onclick = () => ctx.go("verlauf");
  }
  function wdStatistik(el) {
    const ms = wdAll();
    if (!ms.length) { el.innerHTML = tqEmpty("Noch keine Wordles.", "Wordle"); return; }
    const st = wdStats(ms);
    const cols = [{ key: "games", label: "Gespielt" }, { key: "wins", label: "Siege" }, { key: "rate", label: "Gel\xF6st", fmt: fmtPct }, { key: "avg", label: "\xD8 Versuche", fmt: (v) => fmtNum(v) }, { key: "streak", label: "Serie" }];
    const dist = `<div class="table-wrap"><table class="lb"><thead><tr><th class="l">Spieler</th>${[1, 2, 3, 4, 5, 6].map((n) => `<th>${n}</th>`).join("")}<th>✕</th></tr></thead><tbody>
      ${st.map((s) => `<tr><td class="l">${wdg.avatar(s.player, "mini")}<span class="nm">${esc(s.name)}</span></td>${s.dist.map((n) => `<td>${n || '<span class="muted">\xB7</span>'}</td>`).join("")}<td>${s.games - s.solved || '<span class="muted">\xB7</span>'}</td></tr>`).join("")}</tbody></table></div>`;
    const more = `<h3 class="sub-h">Tageswertung der letzten 14 Tage</h3>${tqDaysHtml(wdg, wdDays(ms).slice(0, 14), wdVal, "")}
      ${ms.filter(wdOk).length > 1 ? `<h3 class="sub-h">Versuche im Verlauf</h3>${trendChart(wdg, ms, (m, id) => m.players?.[0] === id && wdOk(m) ? +m.guesses : null, { colors: (id) => wdg.colorOf(id), label: "Versuche", byDay: tqDayOf })}` : ""}`;
    el.innerHTML = `<section class="panel"><h2 class="panel-title">Rangliste</h2>${leaderboard(wdg, st, cols, { sort: "wins" })}</section>
      <section class="panel"><h2 class="panel-title">Gel\xF6st im wievielten Versuch</h2>${dist}</section>
      <section class="panel">${details("Mehr Statistiken", more)}</section>`;
  }
  function wdVerlauf(el, ctx) { historyList(el, ctx, { matches: wdAll(), line: wdLine, empty: tqEmpty("Noch keine Wordles.", "Wordle") }); }
  wdg.tabs = { dashboard: wdDashboard, neu: (el) => tqNeu(el, wdg), statistik: wdStatistik, verlauf: wdVerlauf };
  var wordle_default = wdg;

  // js/games/harmonies.js
  var HM_H = [1, 3, 7];
  var hmRiver = (n) => n <= 6 ? [0, 0, 2, 5, 8, 11, 15][Math.max(0, n)] : 15 + 4 * (n - 6);
  var HM_CATS = [
    { key: "baeume", name: "Bäume", c: "#4E9A57" },
    { key: "berge", name: "Berge", c: "#7C8798" },
    { key: "felder", name: "Felder", c: "#E2B033" },
    { key: "haeuser", name: "Gebäude", c: "#CF5A48" },
    { key: "wasser", name: "Wasser", c: "#3D8FC0" },
    { key: "tiere", name: "Tiere", c: "#E07F3A" },
    { key: "geist", name: "Naturgeist", c: "#8A6BB8" }
  ];
  // Naturgeister: art "gruppe" bringt solo 1 Sonne, "anzahl" keine. f = Punkte je Zähler, auto = aus den Bäumen ablesbar
  var HM_GEISTER = {
    loewe: { n: "Löwe", t: "Feldgruppen", art: "gruppe", f: [["Gruppen aus 1–2 gelben Steinen", 2], ["Gruppen ab 3 gelben Steinen", 10]] },
    falter: { n: "Schmetterling", t: "Feldgruppen", art: "gruppe", f: [["Gelbe Gruppen, auch einzelne Steine", 5]] },
    rabe: { n: "Rabe", t: "Gebäudegruppen", art: "gruppe", f: [["Gebäudegruppen, auch einzelne", 4]] },
    storch: { n: "Storch", t: "Gebäudegruppen", art: "gruppe", f: [["Gruppen ab 2 Gebäuden", 6]] },
    libelle: { n: "Libelle", t: "Wassergruppen", art: "gruppe", f: [["Gruppen ab 2 blauen Steinen", 7]] },
    schildkroete: { n: "Schildkröte", t: "Wasser", art: "anzahl", f: [["Blaue Steine", 2]] },
    widder: { n: "Widder", t: "Berge", art: "anzahl", f: [["Berge der Höhe 2 und 3, auch einzelne", 4]] },
    murmeltier: { n: "Murmeltier", t: "Berge", art: "anzahl", f: [["Berge der Höhe 1 und 2, auch einzelne", 3], ["Berge der Höhe 3", 1]] },
    hirsch: { n: "Hirsch", t: "Bäume", art: "anzahl", auto: (b) => 4 * (b[1] + b[2]), info: "4 je Baum der Höhe 2 und 3" },
    eule: { n: "Eule", t: "Bäume", art: "anzahl", auto: (b) => 3 * (b[0] + b[1]) + b[2], info: "3 je Baum der Höhe 1 und 2, 1 je Baum der Höhe 3" }
  };
  var hmBlank = () => ({ b: [0, 0, 0], g: [0, 0, 0], f: 0, h: 0, w: 0, i: 1, tiere: [], wuerfel: null, geist: "", gelegt: false, gz: [0, 0] });
  function hmPoints(s, side, spirits) {
    const h = (a) => a.reduce((x, n, i) => x + n * HM_H[i], 0), G = spirits && HM_GEISTER[s.geist];
    const p = {
      baeume: h(s.b),
      berge: h(s.g),
      felder: 5 * s.f,
      haeuser: 5 * s.h,
      wasser: side === "B" ? 5 * Math.max(1, s.i) : hmRiver(s.w),
      tiere: s.tiere.reduce((a, b) => a + (+b || 0), 0),
      geist: G && s.gelegt ? G.auto ? G.auto(s.b) : G.f.reduce((a, [, v], i) => a + v * (s.gz[i] || 0), 0) : 0
    };
    p.land = p.baeume + p.berge + p.felder + p.haeuser + p.wasser;
    p.summe = p.land + p.tiere + p.geist;
    return p;
  }
  // Solo: Sonnen aus Punkten, Planseite und Naturgeist
  var HM_SUN = [40, 70, 90, 110, 130, 140, 150, 160];
  function hmSuns(total, side, geist) {
    return HM_SUN.filter((x) => total >= x).length + (side === "A" ? 1 : 0) + (geist ? HM_GEISTER[geist]?.art === "gruppe" ? 1 : 0 : 2);
  }
  var hmSunIc = '<svg class="hm-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5.4" fill="#F0A52B"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M19.4 4.6l-2.1 2.1M6.7 17.3l-2.1 2.1" stroke="#F0A52B" stroke-width="2.2" stroke-linecap="round"/></svg>';
  // ---- Zeichnungen: kleine Landschaft aus Sechseckfeldern ----
  var hmTile = (x, y, r, top2, side2) => {
    const q = r * 0.5, h = r * 0.5, d = r * 0.3;
    return `<path d="M${x - r} ${y}L${x - q} ${y + h}H${x + q}L${x + r} ${y}V${y + d}L${x + q} ${y + h + d}H${x - q}L${x - r} ${y + d}Z" fill="${side2}"/><path d="M${x - r} ${y}L${x - q} ${y - h}H${x + q}L${x + r} ${y}L${x + q} ${y + h}H${x - q}Z" fill="${top2}"/>`;
  };
  function hmThing(k, x, y, r = 20) {
    const e = (cx, cy, rx, ry, f) => `<ellipse cx="${x + cx * r}" cy="${y + cy * r}" rx="${rx * r}" ry="${ry * r}" fill="${f}"/>`;
    const p = (pts, f) => `<path d="M${pts.map(([a, b]) => `${(x + a * r).toFixed(1)} ${(y + b * r).toFixed(1)}`).join("L")}Z" fill="${f}"/>`;
    const [t, n] = k.split("");
    if (t === "b") {
      if (n === "1") return hmTile(x, y, r, "#B9D79A", "#86AD6C") + e(-0.18, -0.2, 0.36, 0.34, "#4E9A57") + e(0.2, -0.14, 0.32, 0.28, "#6BB06A");
      const s = n === "3" ? 1 : 0;
      return hmTile(x, y, r, "#A9CD8C", "#7BA262") + p([[-0.08, 0.1], [0.08, 0.1], [0.06, -0.7 - s * 0.5], [-0.06, -0.7 - s * 0.5]], "#7A5238") + e(0, -0.75 - s * 0.1, 0.46, 0.44, "#3F8650") + e(0.12, -0.9 - s * 0.1, 0.26, 0.24, "#6BB06A") + (s ? e(0, -1.45, 0.36, 0.38, "#4E9A57") + e(0.1, -1.58, 0.19, 0.18, "#8CC67E") : "");
    }
    if (t === "g") {
      const h = [0, 0.6, 1.15, 1.8][+n];
      return hmTile(x, y, r, "#C3CAD3", "#8E98A8") + p([[-0.68, 0.12], [0, -h], [0.1, 0.36]], "#97A2B2") + p([[0, -h], [0.7, 0.12], [0.1, 0.36]], "#69758A") + (+n > 1 ? p([[-0.2, -h * 0.7 + 0.04], [0, -h], [0.2, -h * 0.68 + 0.04], [0.08, -h * 0.58], [-0.04, -h * 0.68]], "#FFFFFF") : "");
    }
    if (t === "f") return hmTile(x, y, r, "#F0C64E", "#C6962A") + [-0.4, -0.08, 0.24].map((o) => `<path d="M${x + (o - 0.2) * r} ${y + 0.28 * r}L${x + (o + 0.26) * r} ${y - 0.3 * r}" stroke="#D6A230" stroke-width="${r * 0.09}" stroke-linecap="round"/>`).join("");
    if (t === "h") return hmTile(x, y, r, "#DCCFB4", "#B09C78") + p([[-0.42, -0.42], [0.06, -0.2], [0.06, 0.3], [-0.42, 0.08]], "#FFF3DF") + p([[0.06, -0.2], [0.5, -0.4], [0.5, 0.08], [0.06, 0.3]], "#E7D3B4") + p([[-0.5, -0.4], [-0.2, -0.92], [0.28, -0.74], [0.06, -0.14]], "#CF5A48") + p([[0.28, -0.74], [0.58, -0.4], [0.06, -0.14]], "#A33F33") + p([[0.2, -0.08], [0.34, -0.14], [0.34, 0.16], [0.2, 0.23]], "#7A5238");
    if (t === "w") return hmTile(x, y + r * 0.1, r, "#5FB2DC", "#2F7DAA") + `<path d="M${x - 0.45 * r} ${y + 0.04 * r}q${0.16 * r} ${-0.14 * r} ${0.32 * r} 0t${0.32 * r} 0M${x - 0.15 * r} ${y + 0.32 * r}q${0.13 * r} ${-0.12 * r} ${0.26 * r} 0t${0.26 * r} 0" fill="none" stroke="#C8EAF8" stroke-width="${r * 0.08}" stroke-linecap="round"/>`;
    return hmTile(x, y, r, "#DDE6C8", "#B4C19A");
  }
  // Berge hinten, Wald und Dorf in der Mitte, Felder und Wasser vorn
  function hmScene(s, side, cls = "") {
    const C2 = 11, R = 4, r = 20, rep2 = (k, n) => Array(Math.max(0, n || 0)).fill(k), cells = [];
    for (let row = 0; row < R; row++) for (let c = 0; c < C2; c++) cells.push({ x: 26 + c * r * 1.5, y: 56 + row * r + (c % 2 ? r * 0.5 : 0), back: row, mid: Math.abs(c - 5) });
    const back = [...rep2("g3", s.g[2]), ...rep2("g2", s.g[1]), ...rep2("b3", s.b[2]), ...rep2("g1", s.g[0]), ...rep2("b2", s.b[1]), ...rep2("h", s.h), ...rep2("b1", s.b[0])];
    const front = [...rep2("w", side === "B" ? s.i > 1 ? s.i * 2 : 0 : s.w), ...rep2("f", s.f * 2)];
    const order = [...cells].sort((a, b) => a.back - b.back || a.mid - b.mid);
    front.slice(0, cells.length).forEach((k, i) => order[order.length - 1 - i].k = k);
    const free = order.filter((c) => !c.k);
    back.forEach((k, i) => free[i] && (free[i].k = k));
    return `<svg class="hm-scene ${cls}" viewBox="0 0 352 158" aria-hidden="true">${cells.sort((a, b) => a.y - b.y).map((c) => hmThing(c.k || "x", c.x, c.y, r)).join("")}</svg>`;
  }
  var hmIcon = (k) => `<svg class="hm-ic" viewBox="0 0 48 48" aria-hidden="true">${k === "tiere" ? '<g fill="#E07F3A"><ellipse cx="24" cy="31" rx="10" ry="8.5"/><ellipse cx="11.5" cy="22" rx="4.2" ry="5.6"/><ellipse cx="19.5" cy="14.5" rx="4.2" ry="5.8"/><ellipse cx="28.5" cy="14.5" rx="4.2" ry="5.8"/><ellipse cx="36.5" cy="22" rx="4.2" ry="5.6"/></g>' : k === "geist" ? '<path d="M24 5c10 8 14 15 14 22a14 14 0 0 1-28 0C10 20 14 13 24 5Z" fill="#8A6BB8"/><path d="M24 41V20M24 31l7-6M24 27l-6-5" stroke="#E7DCF5" stroke-width="2.6" stroke-linecap="round" fill="none"/>' : hmThing({ baeume: "b2", berge: "g2", felder: "f", haeuser: "h", wasser: "w", b1: "b1", b2: "b2", b3: "b3", g1: "g1", g2: "g2", g3: "g3" }[k], 24, k === "b3" || k === "g3" ? 35 : 29, k === "b3" || k === "g3" ? 17 : 20)}</svg>`;
  // Tiergesichter als Spieler-Symbole
  var HM_PAL = [["fuchs", "Fuchs", "#DB6B33", "s"], ["hase", "Hase", "#B49A86", "l"], ["frosch", "Frosch", "#5BA452", "f"], ["dachs", "Dachs", "#59616E", "r"], ["eule", "Eule", "#8A6BB8", "t"], ["baer", "Bär", "#8B5A3C", "r"], ["ente", "Ente", "#2F8C86", "n"], ["maus", "Maus", "#9AA3AE", "R"], ["igel", "Igel", "#6E5645", "i"], ["kueken", "Küken", "#E7B62F", "n"], ["wolf", "Wolf", "#54779C", "s"], ["biber", "Biber", "#B0713F", "r"]].map(([k, n, c, e]) => ({ k, n, c, e }));
  function hmFace(a) {
    const two = (f) => f(-1) + f(1), c = a.c, lt = `color-mix(in srgb, ${c} 25%, #fff)`, X = (s, v) => 20 + s * v;
    const ear = { s: (s) => `<path d="M${X(s, 14)} 5L${X(s, 3)} 13L${X(s, 14)} 20Z" fill="${c}"/>`, l: (s) => `<ellipse cx="${X(s, 6)}" cy="8" rx="3.6" ry="9" fill="${c}"/><ellipse cx="${X(s, 6)}" cy="8" rx="1.6" ry="6" fill="${lt}"/>`, r: (s) => `<circle cx="${X(s, 10)}" cy="11" r="4.6" fill="${c}"/>`, R: (s) => `<circle cx="${X(s, 11)}" cy="11" r="7" fill="${c}"/><circle cx="${X(s, 11)}" cy="11" r="4" fill="${lt}"/>`, f: (s) => `<circle cx="${X(s, 7)}" cy="11" r="5.4" fill="${c}"/>`, t: (s) => `<path d="M${X(s, 13)} 6L${X(s, 2)} 12L${X(s, 13)} 18Z" fill="${c}"/>`, i: () => "", n: () => "" }[a.e];
    const bird = ["eule", "ente", "kueken"].includes(a.k), ey = a.e === "f" ? 11 : 20;
    const spikes = a.e === "i" ? `<path d="M4 25L5 17L9 15L10 9L15 10L20 5L25 10L30 9L31 15L35 17L36 25Z" fill="${c}"/>` : "";
    const mask = a.k === "eule" ? two((s) => `<circle cx="${X(s, 5.6)}" cy="20" r="5.4" fill="${lt}"/>`) : a.k === "dachs" ? '<path d="M17 9h6l1.5 24h-9z" fill="#fff"/>' : a.e === "f" ? '<path d="M12 26q8 6 16 0" fill="none" stroke="#1E2B3A" stroke-width="1.8" stroke-linecap="round"/>' : bird ? "" : `<ellipse cx="20" cy="28" rx="7.4" ry="5.4" fill="${lt}"/>`;
    const nose = bird ? '<path d="M15.5 24h9L20 30Z" fill="#F08A24"/>' : a.e === "f" ? "" : '<ellipse cx="20" cy="25.4" rx="2.4" ry="1.8" fill="#1E2B3A"/>';
    return `<svg class="hm-face" viewBox="0 0 40 40" aria-hidden="true">${two(ear)}${spikes}<ellipse cx="20" cy="23" rx="${a.e === "i" ? 11 : 13}" ry="${a.e === "i" ? 10.5 : 12.5}" fill="${a.e === "i" ? "#D9B893" : c}"/>${mask}${two((s) => `${a.e === "f" ? `<circle cx="${X(s, 7)}" cy="${ey}" r="3.4" fill="#fff"/>` : ""}<circle cx="${X(s, a.e === "f" ? 7 : 5.4)}" cy="${ey}" r="1.9" fill="#1E2B3A"/>`)}${nose}</svg>`;
  }
  var HM_DEMO = { ...hmBlank(), b: [2, 3, 3], g: [2, 2, 3], f: 3, h: 4, w: 9 };
  var hmg = {
    id: "harmonies",
    name: "Harmonies",
    theme: "theme-harmonies",
    themeColor: "#DCE8EE",
    dot: "#1F6B66",
    avatar: (p, size = "dot") => `<span class="av av-${size}" aria-hidden="true">${hmFace(pickFor("harmonies", HM_PAL, p.id))}</span>`,
    icons: { pal: HM_PAL, current: (p) => pickFor("harmonies", HM_PAL, p.id), render: hmFace },
    colorOf: (id) => pickFor("harmonies", HM_PAL, id).c,
    winIcon: () => hmFace(HM_PAL[0]),
    logo: () => `<div class="lg-harm">${hmScene(HM_DEMO, "A")}<span>Harmonies</span></div>`,
    header: () => `<div class="hm-head">${hmScene(HM_DEMO, "A")}</div><h1 class="g-title">Harmonies</h1><p class="g-sub">Landschaft bauen, Tiere ansiedeln</p>`,
    decor: () => '<svg class="hm-hills" viewBox="0 0 1440 320" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><path d="M0 150Q240 40 520 130T1010 95T1440 130V320H0Z" fill="#B9D3D6"/><path d="M0 215Q300 110 640 200T1440 175V320H0Z" fill="#9CC3BA"/><path d="M0 270Q380 190 760 255T1440 235V320H0Z" fill="#7FB09B"/></svg>'
  };
  var hmnm = (id, m) => playerName(id, m), hmav = (id, size = "mini") => hmg.avatar({ id }, size);
  // Gleichstand: mehr Tierwürfel gewinnen, sonst geteilter Sieg
  function hmResult(d) {
    const pts = Object.fromEntries(d.players.map((id) => [id, hmPoints(d.s[id], d.side, d.spirits)]));
    const totals = Object.fromEntries(d.players.map((id) => [id, pts[id].summe]));
    const best = Math.max(...Object.values(totals)), tied = d.players.filter((id) => totals[id] === best);
    const known = d.players.every((a) => d.s[a].wuerfel != null || !d.players.some((b) => b !== a && totals[a] === totals[b]));
    const val = (id) => totals[id] * 1e3 + (known ? d.s[id].wuerfel || 0 : 0);
    const places2 = Object.fromEntries(d.players.map((id) => [id, 1 + d.players.filter((o) => val(o) > val(id)).length]));
    return { pts, totals, places: places2, tied, missing: tied.length > 1 && !known };
  }
  function hmBar(p) {
    return stackBar(HM_CATS.map((c) => ({ label: c.name, value: Math.round((p[c.key] || 0) * 10) / 10, color: c.c })).filter((x) => x.value > 0), { label: "Punkte nach Bereich" });
  }
  var hmLegend = (spirits = true) => `<div class="legend">${HM_CATS.filter((c) => spirits || c.key !== "geist").map((c) => `<span><i style="background:${c.c}"></i>${c.name}</span>`).join("")}</div>`;
  var HM_LAST = "kg.harmonies.setup";
  function hmNeu(el, ctx) {
    const d = draft.get("harmonies");
    if (d) return hmPad(el, ctx, d);
    let last = {};
    try {
      last = JSON.parse(localStorage.getItem(HM_LAST)) || {};
    } catch {
    }
    const S = { mode: hmView.mode, side: last.side === "B" ? "B" : "A", spirits: !!last.spirits, sel: /* @__PURE__ */ new Set() };
    const draw = () => {
      el.innerHTML = `${rulesPanel(hmg)}<section class="panel"><div class="setup-grid">
        <label class="field"><span>Gespielt am</span><input type="date" id="mDate" value="${S.date || today()}"></label>
        <div><span class="field-label">Spielart</span>${seg("hmmode", [["multi", "2–4 Spieler"], ["solo", "Solo"]], S.mode)}</div></div>
        <span class="field-label hm-l">Seite des Spielplans</span><div class="hm-sides">${[["A", "Fluss", "Der längste Fluss zählt"], ["B", "Inseln", "Jede Insel zählt 5"]].map(([k, n, t]) => `<button type="button" data-side="${k}" aria-pressed="${S.side === k}"><b>${k}</b><span>${n}<small>${t}</small></span></button>`).join("")}</div>
        <button type="button" class="hm-toggle" data-spirits aria-pressed="${S.spirits}">${hmIcon("geist")}<span>Mit Naturgeist-Karten<small>Variante für Fortgeschrittene</small></span><i></i></button>
        <div id="mPick" class="kpick"></div><button class="btn btn-primary wide" type="button" id="mStart">Punkte zählen</button></section>`;
      const start = $("#mStart", el), min = S.mode === "solo" ? 1 : 2, max = S.mode === "solo" ? 1 : 4, chk = () => start.disabled = S.sel.size < min;
      while (S.sel.size > max) S.sel.delete([...S.sel].pop());
      playerPicker($("#mPick", el), { game: hmg, selected: S.sel, min, max, single: S.mode === "solo", label: S.mode === "solo" ? "Wer hat gespielt?" : "Wer hat mitgespielt?", onChange: chk });
      chk();
      const upd = (fn) => {
        S.date = $("#mDate", el).value;
        fn();
        draw();
      };
      $('[data-seg="hmmode"]', el).onclick = (e) => e.target.dataset.v && upd(() => S.mode = e.target.dataset.v);
      $$("[data-side]", el).forEach((b) => b.onclick = () => upd(() => S.side = b.dataset.side));
      $("[data-spirits]", el).onclick = () => upd(() => S.spirits = !S.spirits);
      start.onclick = () => {
        try {
          localStorage.setItem(HM_LAST, JSON.stringify({ side: S.side, spirits: S.spirits }));
        } catch {
        }
        const players = kSort(S.sel);
        draft.set("harmonies", { date: $("#mDate", el).value || today(), mode: S.mode, side: S.side, spirits: S.spirits, players, cur: players[0], s: Object.fromEntries(players.map((id) => [id, hmBlank()])) });
        ctx.rerender();
      };
    };
    draw();
  }
  // Wertungsblock: ein Spieler nach dem anderen, oben alle Zwischenstände
  function hmPad(el, ctx, d) {
    const save = () => draft.set("harmonies", d), s = () => d.s[d.cur], solo = d.mode === "solo";
    const cnt = (path, n, label, icon = "", note = "") => `<div class="hm-cnt">${icon}<span class="hm-cl">${label}${note ? `<small>${note}</small>` : ""}</span><span class="hm-step"><button type="button" data-c="${path}" data-d="-1" aria-label="${label} weniger" ${n <= (path === "i" ? 1 : 0) ? "disabled" : ""}>−</button><output>${n}</output><button type="button" data-c="${path}" data-d="1" aria-label="${label} mehr">+</button></span></div>`;
    const box = (k, body, hint = "") => {
      const c = HM_CATS.find((x) => x.key === k);
      return `<section class="hm-box" style="--c:${c.c}"><header>${hmIcon(k)}<h3>${c.name}</h3><b data-pt="${k}"></b></header>${body}${hint ? `<p class="hint">${hint}</p>` : ""}</section>`;
    };
    function draw() {
      const x = s(), G = HM_GEISTER[x.geist], i = d.players.indexOf(d.cur), next = d.players[i + 1];
      const y = window.scrollY;
      el.innerHTML = `<div class="hm-who" role="group" aria-label="Spieler">${d.players.map((id) => `<button type="button" data-p="${id}" aria-pressed="${id === d.cur}">${hmav(id, "dot")}<span>${esc(hmnm(id))}</span><b data-sum="${id}"></b></button>`).join("")}</div>
      <section class="hm-stage"><div data-scene></div><div class="hm-total"><small>${esc(hmnm(d.cur))}</small><b data-total></b>${solo ? '<span data-suns></span>' : ""}</div><p class="hm-meta">${fmtDate(d.date)} · Seite ${d.side}${d.spirits ? " · mit Naturgeist" : ""}${d.id ? " · wird bearbeitet" : ""}</p></section>
      <div class="hm-grid">
      ${box("baeume", [0, 1, 2].map((h) => cnt(`b.${h}`, x.b[h], `Höhe ${h + 1}`, hmIcon(`b${h + 1}`), `${HM_H[h]} ${h ? "Punkte" : "Punkt"}`)).join(""), "Nur Stapel mit Grün obendrauf.")}
      ${box("berge", [0, 1, 2].map((h) => cnt(`g.${h}`, x.g[h], `Höhe ${h + 1}`, hmIcon(`g${h + 1}`), `${HM_H[h]} ${h ? "Punkte" : "Punkt"}`)).join(""), "Nur Berge, die an einen anderen Berg grenzen.")}
      ${box("felder", cnt("f", x.f, "Felder", "", "je 5 Punkte"), "Ein Feld = mindestens 2 gelbe Steine nebeneinander, egal wie groß.")}
      ${box("haeuser", cnt("h", x.h, "Gebäude", "", "je 5 Punkte"), "Nur mit mindestens 3 verschiedenen Farben ringsum.")}
      ${d.side === "B" ? box("wasser", cnt("i", x.i, "Inseln", "", "je 5 Punkte"), "Durch Wasser getrennte Flächen, auch leere. Eine Insel hat jeder.") : box("wasser", cnt("w", x.w, "Längster Fluss", "", "Steine von Ende zu Ende"), "Immer den kürzesten Weg zwischen den Enden zählen.")}
      ${box("tiere", `<div class="hm-animals">${x.tiere.map((v, k) => `<label><input type="number" inputmode="numeric" min="0" max="99" value="${v ?? ""}" placeholder="0" data-t="${k}" aria-label="Punkte Tierkarte ${k + 1}"><button type="button" data-tx="${k}" aria-label="Tierkarte ${k + 1} entfernen">×</button></label>`).join("")}<button type="button" class="hm-addt" data-tadd>+ Karte</button></div><label class="hm-cubes"><span>Gelegte Tierwürfel<small>entscheiden bei Gleichstand</small></span><input type="number" inputmode="numeric" min="0" max="75" value="${x.wuerfel ?? ""}" placeholder="–" data-cubes></label>`, "Je Karte die oberste Zahl ohne Würfel, auch bei unfertigen Karten.")}
      ${d.spirits ? box("geist", `<select data-geist aria-label="Naturgeist"><option value="">Kein Naturgeist</option>${Object.entries(HM_GEISTER).map(([k, g2]) => `<option value="${k}" ${x.geist === k ? "selected" : ""}>${g2.n} (${g2.t})</option>`).join("")}</select>${G ? `<button type="button" class="hm-toggle" data-gelegt aria-pressed="${x.gelegt}"><span>Würfel gelegt<small>sonst keine Punkte</small></span><i></i></button>${x.gelegt ? G.auto ? `<p class="hint">${G.info}. Wird aus den Bäumen berechnet.</p>` : G.f.map(([l, v], k) => cnt(`gz.${k}`, x.gz[k] || 0, l, "", `je ${v} ${v === 1 ? "Punkt" : "Punkte"}`)).join("") : ""}` : ""}`) : ""}
      </div>
      <div class="live-actions"><button class="btn btn-ghost" type="button" data-cancel>${d.id ? "Bearbeiten abbrechen" : "Verwerfen"}</button>${next ? `<button class="btn btn-ghost" type="button" data-finish>${d.id ? "Speichern" : "Fertig & speichern"}</button><button class="btn btn-primary" type="button" data-next="${next}">Weiter: ${esc(hmnm(next))}</button>` : `<button class="btn btn-primary" type="button" data-finish>${d.id ? "Änderungen speichern" : "Spiel speichern"}</button>`}</div>`;
      sums();
      window.scrollTo(0, y);
    }
    function sums() {
      const R = hmResult(d), p = R.pts[d.cur];
      d.players.forEach((id) => {
        const b = $(`[data-sum="${id}"]`, el);
        b.textContent = R.totals[id];
        b.parentElement.classList.toggle("lead", !solo && R.places[id] === 1 && R.totals[id] > (d.side === "B" ? 5 : 0));
      });
      $$("[data-pt]", el).forEach((b) => b.textContent = p[b.dataset.pt]);
      $("[data-total]", el).textContent = p.summe;
      $("[data-scene]", el).innerHTML = hmScene(s(), d.side);
      if (solo) $("[data-suns]", el).innerHTML = `${hmSunIc}${hmSuns(p.summe, d.side, d.spirits ? s().geist : "")}`;
    }
    const num = (v, max) => {
      const n = parseInt(v, 10);
      return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : null;
    };
    el.onclick = async (e) => {
      const q = (a) => e.target.closest(`[data-${a}]`), x = s();
      let b;
      if (b = q("c")) {
        const [k, i] = b.dataset.c.split("."), lo = k === "i" ? 1 : 0, f = (v) => Math.max(lo, Math.min(40, (v || 0) + +b.dataset.d));
        if (i != null) x[k][i] = f(x[k][i]);
        else x[k] = f(x[k]);
        const v = i != null ? x[k][i] : x[k];
        b.parentElement.querySelector("output").textContent = v;
        b.parentElement.firstElementChild.disabled = v <= lo;
        save();
        return sums();
      }
      if ((b = q("p")) || (b = q("next"))) {
        d.cur = b.dataset.p || b.dataset.next;
        save();
        draw();
        if (b.dataset.next) $(".hm-who", el).scrollIntoView({ block: "start" });
        return;
      }
      if (q("tadd")) {
        x.tiere.push(null);
        save();
        draw();
        $(`[data-t="${x.tiere.length - 1}"]`, el)?.focus();
      } else if (b = q("tx")) {
        x.tiere.splice(+b.dataset.tx, 1);
        save();
        draw();
      } else if (q("gelegt")) {
        x.gelegt = !x.gelegt;
        save();
        draw();
      } else if (q("cancel")) {
        if (await confirmBox(d.id ? "Bearbeiten abbrechen? Die gespeicherte Partie bleibt, wie sie war." : "Alle Einträge verwerfen?", { ok: d.id ? "Abbrechen" : "Verwerfen", danger: !d.id })) {
          draft.clear("harmonies");
          el.onclick = el.oninput = el.onchange = null;
          ctx.rerender();
        }
      } else if (b = q("finish")) finish(b);
    };
    el.oninput = (e) => {
      const t = e.target;
      if (t.dataset.t != null) s().tiere[+t.dataset.t] = num(t.value, 99);
      else if (t.dataset.cubes != null) s().wuerfel = num(t.value, 75);
      else return;
      save();
      sums();
    };
    el.onchange = (e) => {
      if (e.target.dataset.geist == null) return;
      Object.assign(s(), { geist: e.target.value, gz: [0, 0] });
      save();
      draw();
    };
    async function finish(btn) {
      const R = hmResult(d), none = d.players.filter((id) => R.totals[id] <= (d.side === "B" ? 5 : 0));
      if (none.length) {
        d.cur = none[0];
        draw();
        return toast(`Für ${esc(none.map((id) => hmnm(id)).join(", "))} ist noch nichts eingetragen.`);
      }
      if (!solo && R.missing && !await confirmBox(`${esc(R.tied.map((id) => hmnm(id)).join(" und "))} haben gleich viele Punkte. Dann entscheiden die gelegten Tierwürfel, und die fehlen noch. Trotzdem als geteilten Sieg speichern?`, { title: "Gleichstand", ok: "Geteilter Sieg" })) return;
      const winners = solo ? [] : d.players.filter((id) => R.places[id] === 1), byCubes = !solo && R.tied.length > 1 && winners.length < R.tied.length;
      const suns = solo ? hmSuns(R.totals[d.cur], d.side, d.spirits ? d.s[d.cur].geist : "") : null;
      const m = {
        ...d.id ? { id: d.id, created: d.created } : {},
        game: "harmonies",
        date: d.date,
        mode: d.mode,
        side: d.side,
        spirits: d.spirits,
        players: d.players,
        scores: d.s,
        points: R.pts,
        totals: R.totals,
        places: R.places,
        winners,
        ...solo ? { suns } : {},
        tags: [solo ? "Solo" : plural(d.players.length, "Spieler", "Spieler"), d.side === "A" ? "Seite A: Fluss" : "Seite B: Inseln", ...d.spirits ? ["Naturgeister"] : [], ...byCubes ? ["Tierwürfel entscheiden"] : []]
      };
      btn.disabled = true;
      try {
        await saveMatch(m);
        draft.clear("harmonies");
        el.onclick = el.oninput = el.onchange = null;
        toast(solo ? `<b>${R.totals[d.cur]} Punkte</b>${plural(suns, "Sonne", "Sonnen")} für ${esc(hmnm(d.cur))}.` : `<b>Gespeichert</b>${esc(winners.map((id) => hmnm(id)).join(" & "))} ${winners.length > 1 ? "gewinnen" : "gewinnt"} mit ${R.totals[winners[0]]} Punkten${byCubes ? " dank der Tierwürfel" : ""}.`, { icon: hmav(winners[0] || d.cur, "big") });
        hmView.mode = d.mode;
        hmView.side = "all";
        ctx.go("dashboard");
      } catch (err) {
        toast(esc(err.message));
        btn.disabled = false;
      }
    }
    draw();
  }
  var hmView = { mode: "multi", side: "all" };
  var hmList = () => matchesOf("harmonies", (m) => (m.mode || "multi") === hmView.mode && (hmView.side === "all" || m.side === hmView.side));
  var hmFilter = () => `<div class="filters">${seg("mode", [["multi", "Mehrspieler"], ["solo", "Solo"]], hmView.mode)}${seg("side", [["all", "Alle"], ["A", "A: Fluss"], ["B", "B: Inseln"]], hmView.side)}</div>`;
  var hmBind = (el, redraw) => $$(".filters [data-seg]", el).forEach((x) => x.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    hmView[x.dataset.seg] = b.dataset.v;
    redraw();
  });
  function hmStats(ms) {
    const st = perPlayer(ms);
    for (const s of st) {
      const P = s.results.map((r) => r.m.points?.[s.id]).filter(Boolean), raw = s.results.map((r) => ({ m: r.m, x: r.m.scores?.[s.id] })).filter((r) => r.x);
      s.player = { id: s.id, name: s.name };
      s.cat = {};
      s.catBest = {};
      for (const c of HM_CATS) {
        const v = P.map((p) => p[c.key] || 0);
        s.cat[c.key] = kcAvg(v) ?? 0;
        s.catBest[c.key] = v.length ? Math.max(...v) : 0;
      }
      const sum = P.reduce((a, p) => a + p.summe, 0), mx = (f) => raw.length ? Math.max(...raw.map(f)) : 0;
      s.land = sum ? P.reduce((a, p) => a + p.land, 0) / sum : null;
      s.river = mx((r) => r.m.side === "A" ? r.x.w : 0);
      s.isles = mx((r) => r.m.side === "B" ? r.x.i : 0);
      s.tall = raw.reduce((a, r) => a + r.x.b[2] + r.x.g[2], 0);
      s.cards = kcAvg(raw.map((r) => r.x.tiere.filter((v) => v > 0).length));
      s.cubes = mx((r) => r.x.wuerfel || 0);
      s.c100 = s.totals.filter((t) => t >= 100).length;
      const suns = s.results.map((r) => r.m.suns).filter((v) => v != null);
      s.sunBest = suns.length ? Math.max(...suns) : null;
      s.sunAvg = kcAvg(suns);
      const sp = raw.filter((r) => r.m.spirits && r.x.geist);
      s.spN = sp.length;
      s.spOk = sp.filter((r) => r.x.gelegt).length;
    }
    return st;
  }
  function hmLine(m) {
    const ids = [...m.players].sort((a, b) => (m.places?.[a] ?? 9) - (m.places?.[b] ?? 9));
    return `<ol class="res hm-res">${ids.map((id) => `<li class="${(m.winners || []).includes(id) ? "win" : ""}">${hmav(id)}<span class="nm">${esc(hmnm(id, m))}</span>${m.suns != null ? `<span class="hm-suns">${hmSunIc}${m.suns}</span>` : ""}<b>${m.totals?.[id] ?? "–"}</b>${m.points?.[id] ? hmBar(m.points[id]) : ""}</li>`).join("")}</ol>`;
  }
  function hmDash(el, ctx) {
    const ms = hmList(), st = hmStats(ms), solo = hmView.mode === "solo", d = draft.get("harmonies");
    const T = (title, key, fmt, o = {}) => {
      const r = top(st, key, o);
      return r || !o.opt ? statTile(title, r ? fmt(r.value) : "–", r ? whoList(hmg, r.who) : '<span class="muted">noch niemand</span>', tileNote(st, key, o.note)) : "";
    };
    const pos = (k) => ({ filter: (s) => s[k] > 0, opt: true });
    let rec = null;
    ms.forEach((m) => m.players.forEach((id) => {
      if (m.scores?.[id] && (!rec || m.totals[id] > rec.t)) rec = { t: m.totals[id], id, m };
    }));
    el.innerHTML = `${hmFilter()}${rulesPanel(hmg)}${d ? `<section class="panel hm-run"><span>${d.id ? "Eine Partie wird gerade bearbeitet." : `Angefangene Wertung: ${esc(d.players.map((id) => hmnm(id)).join(", "))}`}</span><button class="btn btn-primary sm" type="button" data-new>Weiter</button></section>` : ""}
    ${ms.length ? `<section class="panel hm-rec"><h2 class="panel-title">Schönste Landschaft</h2>${hmScene(rec.m.scores[rec.id], rec.m.side)}<p>${hmav(rec.id, "dot")}<span><b>${rec.t} Punkte</b> von ${esc(hmnm(rec.id, rec.m))}<small>${fmtDate(rec.m.date)}</small></span></p></section>
    <div class="stats-grid">${[
      ...solo ? [T("Meiste Sonnen", "sunBest", (v) => v), T("Meiste Solo-Partien", "games", (v) => v)] : [T("Meiste Siege", "wins", (v) => v, { filter: (s) => s.wins > 0 }), T("Beste Siegquote", "rate", fmtPct, { min: 3, note: "ab 3 Partien" })],
      T("Bester Schnitt", "avg", (v) => fmtNum(v)),
      T("100er-Club", "c100", (v) => `${v}×`, { filter: (s) => s.c100 > 0, note: "Partien ab 100 Punkten" }),
      T("Längster Fluss", "river", (v) => plural(v, "Stein", "Steine"), pos("river")),
      T("Meiste Inseln", "isles", (v) => v, pos("isles")),
      T("Hoch hinaus", "tall", (v) => v, { ...pos("tall"), note: "Bäume und Berge der Höhe 3" }),
      T("Meiste Tierwürfel", "cubes", (v) => v, { ...pos("cubes"), note: "in einer Partie" })
    ].join("")}</div>
    <section class="panel"><h2 class="panel-title">Wer punktet womit?</h2>${qualOnly(st, `<ul class="hm-mix">${[...qual(st)].sort((a, b) => b.avg - a.avg).map((s) => `<li><span class="who">${hmav(s.id)}${esc(s.name)}</span><b>Ø ${fmtNum(s.avg)}</b>${hmBar(s.cat)}</li>`).join("")}</ul>${hmLegend(ms.some((m) => m.spirits))}`)}</section>
    <section class="panel"><h2 class="panel-title">Zuletzt gespielt</h2>${[...ms].reverse().slice(0, 3).map((m) => `<div class="mini-hist"><span class="hist-date">${fmtDate(m.date)} · ${(m.tags || []).slice(1).map(esc).join(" · ")}</span>${hmLine(m)}</div>`).join("")}<button class="btn btn-ghost wide" type="button" data-all>Alle Partien</button></section>` : `<div class="empty-state panel"><p>Für diese Auswahl gibt es noch keine Partie.</p>${d ? "" : '<button class="btn btn-primary" type="button" data-new>Partie eintragen</button>'}</div>`}`;
    hmBind(el, () => hmDash(el, ctx));
    $$("[data-new]", el).forEach((b) => b.onclick = () => ctx.go("neu"));
    if (ms.length) $("[data-all]", el).onclick = () => ctx.go("verlauf");
  }
  function hmStat(el, ctx) {
    const ms = hmList(), st = hmStats(ms).sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0)), solo = hmView.mode === "solo";
    if (!ms.length) {
      el.innerHTML = `${hmFilter()}<div class="empty-state panel"><p>Für diese Auswahl gibt es noch keine Partien.</p></div>`;
      return hmBind(el, () => hmStat(el, ctx));
    }
    const num = (v) => fmtNum(v), cats = HM_CATS.filter((c) => c.key !== "geist" || ms.some((m) => m.spirits));
    const cols = [{ key: "games", label: "Partien" }, ...solo ? [] : [{ key: "wins", label: "Siege" }, { key: "rate", label: "Quote", fmt: fmtPct }], { key: "avg", label: "Ø Punkte", fmt: num }, { key: "best", label: "Rekord" }, ...solo ? [{ key: "sunAvg", label: "Ø Sonnen", fmt: num }, { key: "sunBest", label: "Meiste Sonnen" }] : []];
    const max = Object.fromEntries(cats.map((c) => [c.key, Math.max(...qual(st).map((s) => s.cat[c.key]))]));
    const bar = (l, val, note, o = {}) => barChart([...l].sort((a, b) => val(b) - val(a)).map((s) => ({ label: s.name, value: val(s), icon: hmav(s.id), color: hmg.colorOf(s.id), note: note ? note(s) : "" })), { digits: 1, ...o });
    const sides = ["A", "B"].map((k) => {
      const v = ms.filter((m) => m.side === k).flatMap((m) => Object.values(m.totals));
      return v.length ? { label: k === "A" ? "A: Fluss" : "B: Inseln", value: kcAvg(v), color: k === "A" ? "#3D8FC0" : "#2F8C86", note: plural(ms.filter((m) => m.side === k).length, "Partie", "Partien") } : null;
    }).filter(Boolean);
    const G = {};
    ms.filter((m) => m.spirits).forEach((m) => m.players.forEach((id) => {
      const x = m.scores?.[id];
      if (!x || !HM_GEISTER[x.geist]) return;
      const g2 = G[x.geist] ||= { n: 0, ok: 0, pts: 0 };
      g2.n++;
      if (x.gelegt) g2.ok++;
      g2.pts += m.points?.[id]?.geist || 0;
    }));
    const spirits = Object.entries(G).sort((a, b) => b[1].n - a[1].n), streaks = st.filter((s) => s.streak);
    const more = `<h3 class="sub-h">Punkte im Verlauf</h3>${trendChart(hmg, ms, (m, id) => m.totals?.[id], { colors: (id) => hmg.colorOf(id), label: "Punkte" })}
      <h3 class="sub-h">Anteil der Landschaft an den Punkten</h3>${bar(qual(st).filter((s) => s.land != null), (s) => s.land * 100, null, { unit: " %", digits: 0, max: 100 })}
      <h3 class="sub-h">Rekorde je Bereich</h3><ul class="kings">${cats.map((c) => {
      const b = st.reduce((a, s) => s.catBest[c.key] > a.catBest[c.key] ? s : a);
      return `<li>${hmIcon(c.key)}<span class="k-cat">${c.name}</span><span class="who">${hmav(b.id)}${esc(b.name)}</span><b>${b.catBest[c.key]}</b></li>`;
    }).join("")}</ul>
      <h3 class="sub-h">Tierkarten mit Punkten je Partie</h3>${bar(qual(st), (s) => s.cards ?? 0)}
      ${sides.length > 1 ? `<h3 class="sub-h">Ø Punkte je Planseite</h3>${barChart(sides)}` : ""}
      ${spirits.length ? `<h3 class="sub-h">Naturgeister</h3><div class="table-wrap"><table class="lb"><thead><tr><th class="l">Karte</th><th>Gewählt</th><th>Würfel gelegt</th><th>Ø Punkte</th></tr></thead><tbody>${spirits.map(([k, g2]) => `<tr><td class="l">${HM_GEISTER[k].n}</td><td>${g2.n}</td><td>${g2.ok}</td><td>${fmtNum(g2.pts / g2.n)}</td></tr>`).join("")}</tbody></table></div>` : ""}
      ${solo ? "" : `${streaks.length ? `<h3 class="sub-h">Längste Siegesserie</h3>${bar(streaks, (s) => s.streak, (s) => s.current ? `aktuell ${s.current}` : "", { digits: 0 })}` : ""}<h3 class="sub-h">Kopf an Kopf</h3><div id="h2h"></div>`}`;
    el.innerHTML = `${hmFilter()}<section class="panel"><h2 class="panel-title">Rangliste</h2>${leaderboard(hmg, st, cols, { sort: solo ? "sunAvg" : "wins" })}</section>
    ${solo ? `<section class="panel"><h2 class="panel-title">So gibt es Sonnen</h2><div class="hm-suntab">${HM_SUN.map((v, i) => `<span><b>${v}</b>${hmSunIc}${i + 1}</span>`).join("")}</div><p class="hint">Dazu +1 für Seite A, +2 ohne Naturgeist oder +1 mit einem Naturgeist, der Gruppen wertet (Löwe, Schmetterling, Rabe, Storch, Libelle).</p></section>` : ""}
    <section class="panel"><h2 class="panel-title">Ø Punkte je Bereich</h2>${qualOnly(st, `<div class="table-wrap"><table class="lb cat-t hm-t"><thead><tr><th class="l">Spieler</th>${cats.map((c) => `<th title="${c.name}">${hmIcon(c.key)}<span class="sr">${c.name}</span></th>`).join("")}</tr></thead><tbody>${qual(st).map((s) => `<tr><td class="l">${hmav(s.id)}<span class="nm">${esc(s.name)}</span></td>${cats.map((c) => `<td class="${max[c.key] > 0 && s.cat[c.key] === max[c.key] ? "best" : ""}">${fmtNum(s.cat[c.key])}</td>`).join("")}</tr>`).join("")}</tbody></table></div><p class="hint">Fett = bester Wert.</p>`)}</section>
    <section class="panel">${details("Mehr Statistiken", more)}</section>`;
    hmBind(el, () => hmStat(el, ctx));
    const h = $("#h2h", el);
    if (h) h2hBlock(h, hmg, ms);
  }
  function hmHist(el, ctx) {
    historyList(el, ctx, { matches: matchesOf("harmonies"), line: hmLine, onEdit: async (m) => {
      const cur = draft.get("harmonies");
      if (cur && !await confirmBox("Es gibt noch eine angefangene Wertung. Verwerfen und diese Partie bearbeiten?", { ok: "Verwerfen", danger: true })) return;
      draft.set("harmonies", { id: m.id, created: m.created, date: m.date, mode: m.mode || "multi", side: m.side || "A", spirits: !!m.spirits, players: m.players, cur: m.players[0], s: JSON.parse(JSON.stringify(Object.fromEntries(m.players.map((id) => [id, { ...hmBlank(), ...m.scores?.[id] || {} }])))) });
      ctx.go("neu");
    } });
  }
  hmg.tabs = { dashboard: hmDash, neu: hmNeu, statistik: hmStat, verlauf: hmHist };
  var harmonies_default = hmg;

  // js/games/voegel.js
  // Auslage: 7 Wunderspalten mit je 3 Karten. Eingetragen wird die sichtbare Zahl; Index = Spalte * 3 + Reihe
  var VG_W = [["gesang", "Gesang"], ["ei", "Ei"], ["schnabel", "Schnabel"], ["zug", "Vogelzug"], ["nest", "Nest"], ["flug", "Flug"], ["feder", "Feder"]];
  var VG_K = {
    "4": { p: 4, s: "a", n: "Karte 4, bernsteinfarben" },
    "5": { p: 5, s: "a", n: "Karte 5, bernsteinfarben" },
    "6": { p: 6, s: "r", n: "Karte 6, rot" },
    "7": { p: 7, s: "r", n: "Karte 7, rot" },
    "7g": { p: 7, s: "g", t: 1, n: "Plättchen 7, grün" },
    "8": { p: 8, s: "a", t: 1, n: "Plättchen 8, bernsteinfarben" },
    "10": { p: 10, s: "g", t: 1, n: "Plättchen 10, grün" },
    x: { p: -3, s: "x", n: "Bedrohung, minus 3" }
  };
  var VG_PARTS = [
    { key: "karten", name: "Vogelkarten", c: "#2E6FA8" },
    { key: "plaettchen", name: "Karten mit Plättchen", c: "#3E9B57" },
    { key: "medaillen", name: "Medaillen", c: "#E0A21B" },
    { key: "bonus", name: "Bonusplättchen", c: "#9A62B5" }
  ];
  var vgBlank = () => ({ g: Array(21).fill(null), bonus: 0, med: null });
  var vgRow = (s, r) => [0, 1, 2, 3, 4, 5, 6].every((c) => s.g[c * 3 + r] && s.g[c * 3 + r] !== "x");
  var vgAutoMed = (s) => [0, 1, 2].filter((r) => vgRow(s, r)).length;
  var vgFull = (s) => vgAutoMed(s) === 3;
  function vgPoints(s) {
    const v = s.g.filter(Boolean).map((k) => VG_K[k]), sum = (f) => v.filter(f).reduce((a, k) => a + k.p, 0);
    const p = { karten: sum((k) => k.s !== "x" && !k.t), plaettchen: sum((k) => k.t), medaillen: 7 * (s.med ?? vgAutoMed(s)), bonus: 2 * s.bonus, bedrohung: sum((k) => k.s === "x") || 0 };
    p.summe = p.karten + p.plaettchen + p.medaillen + p.bonus + p.bedrohung;
    return p;
  }
  // 21 Vögel ohne Bedrohung gewinnen sofort. Für Gleichstand nennt die Anleitung keine Regel: geteilter Sieg
  function vgResult(d) {
    const pts = Object.fromEntries(d.players.map((id) => [id, vgPoints(d.s[id])]));
    const totals = Object.fromEntries(d.players.map((id) => [id, pts[id].summe]));
    const full = d.players.filter((id) => vgFull(d.s[id])), val = (id) => totals[id] + (full.includes(id) ? 1e4 : 0);
    return { pts, totals, full, places: Object.fromEntries(d.players.map((id) => [id, 1 + d.players.filter((o) => val(o) > val(id)).length])) };
  }
  // ---- Zeichnungen ----
  var VG_COL = { r: ["#D9432F", "#A32C1D", "#FFE0D4"], a: ["#F2AC1E", "#BE7A08", "#FFF1C9"], g: ["#46A45C", "#2B7340", "#DFF3DD"] };
  function vgBird([b, w, l], o = {}, flip = false) {
    const beak = { l: "M14 23L-1 28L14 28Z", d: "M14 21L5 25L7 31L14 28Z", s: "M14 23L6 26L14 29Z" }[o.beak || "s"];
    const tail = { l: "M44 34L63 57L55 60L38 46Z", f: "M44 36L62 46L55 49L60 56L40 48Z", s: "M44 36L57 51L49 54L38 46Z", u: "M42 40L57 22L60 33L48 48Z" }[o.tail || "s"];
    const crest = { h: "M21 13L31 2L30 14Z", m: "M17 14L18 5L22 11L26 4L29 13Z" }[o.crest];
    return `<g${flip ? ' transform="translate(60 0) scale(-1 1)"' : ""}><path d="M26 49V57M32 49V57" stroke="#14213D" stroke-width="2.2" stroke-linecap="round"/><path d="${tail}" fill="${w}"/>${crest ? `<path d="${crest}" fill="${w}"/>` : ""}<path d="M12 25C12 14 20 9 28 11C38 14 50 28 51 41C48 49 40 53 30 53C18 53 12 40 12 25Z" fill="${b}"/><path d="M12.5 31C18 27 29 34 30 53C19 53 13 43 12.5 31Z" fill="${l}"/><path d="M27 27C38 25 48 34 53 46C41 48 28 44 27 27Z" fill="${w}"/>${o.cap ? `<path d="M12.5 22C13 13 20 9 28 11C31 12 33 14 35 16C29 21 20 23 12.5 22Z" fill="${o.cap}"/>` : ""}<path d="${beak}" fill="${o.bc || "#14213D"}"/><circle cx="20.5" cy="22" r="3.6" fill="#fff"/><circle cx="20" cy="22" r="2.1" fill="#14213D"/></g>`;
  }
  var VG_POSE = [{ beak: "s", tail: "u" }, { beak: "s", tail: "s" }, { beak: "l", tail: "s" }, { beak: "s", tail: "f" }, { beak: "d", tail: "s", crest: "m" }, { beak: "d", tail: "l" }, { beak: "s", tail: "l", crest: "h" }];
  var vgCat = '<path d="M12 57V27L15 12L25 21H36L46 12L49 27V57Z" fill="#2A3350"/><path d="M17 18L18 25L23 22Z M44 18L43 25L38 22Z" fill="#E58E86"/><path d="M18 33Q23 27 28 33Q23 38 18 33ZM33 33Q38 27 43 33Q38 38 33 33Z" fill="#F6D44D"/><path d="M23 30V36M38 30V36" stroke="#14213D" stroke-width="2.2" stroke-linecap="round"/><path d="M28 41H33L30.5 44Z" fill="#E58E86"/><path d="M8 41L20 43M8 48L20 46M53 41L41 43M53 48L41 46" stroke="#AEB8D2" stroke-width="1.3" stroke-linecap="round"/>';
  var vgPic = (k, col) => k === "x" ? vgCat : vgBird(VG_COL[VG_K[k].s], VG_POSE[col], col % 2 === 1);
  var vgSym = (k) => `<svg class="vg-sym" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${{
    gesang: '<path d="M9 18V6l10-2v11"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="15" r="2.5"/>',
    ei: '<path d="M12 3c4 0 7 6 7 10.500a7 7 0 0 1-14 0C5 9 8 3 12 3Z"/><path d="M9 14h.1M13 11h.1M14 16h.1"/>',
    schnabel: '<path d="M21 5C13 4 6 8 2 13l19 1"/><path d="M4 14c4 4 10 5 17 4"/><path d="M15 9h.1"/>',
    zug: '<path d="M3 8l3 2 3-2M9 14l3 2 3-2M15 8l3 2 3-2"/>',
    nest: '<path d="M3 12c1 6 4 8 9 8s8-2 9-8Z"/><path d="M6 12a3 3.5 0 0 1 6 0M12 12a3 3.5 0 0 1 6 0M7 16h5M13 17h4"/>',
    flug: '<path d="M12 18C10 11 7 8 2 8c1 4 4 6 7 6M12 18c2-7 5-10 10-10-1 4-4 6-7 6"/>',
    feder: '<path d="M5 20L15 9"/><path d="M8 17c7 1 12-5 12-13C12 4 6 9 8 17Z"/>'
  }[k]}</svg>`;
  // Drei Leitungen mit Vögeln, für Kopfbild, Kachel und Rekord-Auslage
  function vgWires(g, cls = "", rows = 3) {
    const W = 470, H = rows * 72 + 12, y = (r) => 66 + r * 72;
    return `<svg class="vg-wires ${cls}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="M10 0V${H}M460 0V${H}" stroke="#14213D" stroke-width="7"/>${Array.from({ length: rows }, (_, r) => `<path d="M2 ${y(r)}H468" stroke="#14213D" stroke-width="3"/><path d="M10 ${y(r) - 8}v8M460 ${y(r) - 8}v8" stroke="#fff" stroke-width="5"/>`).join("")}${g.map((k, i) => {
      const c = Math.floor(i / 3), r = i % 3;
      return k && r < rows ? `<g transform="translate(${22 + c * 62} ${y(r) - 57})">${vgPic(k, c)}</g>` : "";
    }).join("")}</svg>`;
  }
  var VG_DEMO = ["7g", "4", null, "6", "10", "8", "5", null, "10", "7", "8", "5", null, "7g", "6", "4", "x", "10", "8", "6", "4"];
  // Vögel als Spieler-Symbole
  var VG_PAL = [
    ["Rotkehlchen", "#8A6A4F", "#6A4E38", "#E8622C", {}],
    ["Blaumeise", "#F4D03F", "#3B7DC4", "#FBEBA0", { cap: "#2F6DB5" }],
    ["Amsel", "#2B2F3A", "#161A24", "#454B5C", { bc: "#F29A1F", tail: "l" }],
    ["Grünfink", "#7FA63A", "#567A22", "#D9E08A", { beak: "d", bc: "#E3B08F" }],
    ["Dompfaff", "#E2604F", "#6D7887", "#F08B7C", { cap: "#1F2430", beak: "d" }],
    ["Elster", "#1E2A44", "#2F7F8F", "#FFFFFF", { tail: "l", cap: "#1E2A44" }],
    ["Stieglitz", "#D7B48A", "#E9B61C", "#FFF3DF", { cap: "#C9302C", bc: "#E3B08F" }],
    ["Star", "#5B4B8A", "#33295A", "#8D7CC0", { beak: "l", bc: "#F2C230" }],
    ["Spatz", "#B08A63", "#7B5636", "#EADCC6", { cap: "#7C7F86" }],
    ["Kiebitz", "#2D7A66", "#1C5548", "#FFFFFF", { crest: "h" }],
    ["Zaunkönig", "#A8622F", "#7C431B", "#E6C49B", { tail: "u" }],
    ["Bachstelze", "#AAB4BF", "#727E8B", "#FFFFFF", { cap: "#262B36", tail: "l" }]
  ].map(([n, b, w, l, o], i) => ({ k: `v${i}`, n, v: [b, w, l], o, c: ["#C9501F", "#2F6DB5", "#2B2F3A", "#5F8427", "#D24A3B", "#2A7686", "#C79207", "#5B4B8A", "#8F6B45", "#2D7A66", "#A8622F", "#727E8B"][i] }));
  var vgFace = (a) => `<svg class="vg-face" viewBox="-4 -2 68 64" aria-hidden="true">${vgBird(a.v, a.o)}</svg>`;
  var vgg = {
    id: "voegel",
    name: "Das Spiel der Vögel",
    theme: "theme-voegel",
    themeColor: "#A6DAD5",
    dot: "#D9432F",
    avatar: (p, size = "dot") => `<span class="av av-${size}" aria-hidden="true">${vgFace(pickFor("voegel", VG_PAL, p.id))}</span>`,
    icons: { pal: VG_PAL, current: (p) => pickFor("voegel", VG_PAL, p.id), render: vgFace },
    colorOf: (id) => pickFor("voegel", VG_PAL, id).c,
    winIcon: () => vgFace(VG_PAL[0]),
    logo: () => `<div class="lg-voegel"><i></i>${vgWires(VG_DEMO, "", 2)}<span>Vögel</span></div>`,
    header: () => `<div class="vg-head"><i></i>${vgWires(VG_DEMO, "", 2)}</div><h1 class="g-title"><small>Das Spiel der</small>Vögel</h1><p class="g-sub">Arten schützen, Wunder sammeln</p>`
  };
  var vgnm = (id, m) => playerName(id, m), vgav = (id, size = "mini") => vgg.avatar({ id }, size);
  var vgBar = (p) => stackBar(VG_PARTS.map((c) => ({ label: c.name, value: Math.round((p[c.key] || 0) * 10) / 10, color: c.c })).filter((x) => x.value > 0), { label: "Punkte nach Herkunft" });
  var vgLegend = () => `<div class="legend">${VG_PARTS.map((c) => `<span><i style="background:${c.c}"></i>${c.name}</span>`).join("")}</div>`;
  var vgRounds = (n) => n === 3 ? 9 : 8;
  function vgNeu(el, ctx) {
    const d = draft.get("voegel");
    if (d) return d.phase === "runden" ? vgRunden(el, ctx, d) : vgPad(el, ctx, d);
    const sel = /* @__PURE__ */ new Set();
    el.innerHTML = `${rulesPanel(vgg)}<section class="panel"><label class="field"><span>Gespielt am</span><input type="date" id="vDate" value="${today()}"></label>
      <div id="vPick" class="kpick"></div><p class="hint" id="vOrder"></p>
      <div class="vg-start"><button class="btn btn-primary" type="button" data-go="punkte">Punkte zählen</button><button class="btn btn-ghost" type="button" data-go="runden">Runden mitzählen</button></div></section>`;
    const chk = () => {
      $$("[data-go]", el).forEach((b) => b.disabled = sel.size < 2);
      $("#vOrder", el).textContent = sel.size > 1 ? `Reihenfolge: ${[...sel].map((id) => vgnm(id)).join(", ")} · ${vgRounds(sel.size)} Runden` : "Tippt euch in Sitzreihenfolge an, der Startspieler zuerst.";
    };
    playerPicker($("#vPick", el), { game: vgg, selected: sel, min: 2, max: 4, label: "Wer spielt mit?", onChange: chk });
    chk();
    $$("[data-go]", el).forEach((b) => b.onclick = () => {
      const players = [...sel];
      draft.set("voegel", { date: $("#vDate", el).value || today(), phase: b.dataset.go, round: 1, players, cur: players[0], cell: 0, s: Object.fromEntries(players.map((id) => [id, vgBlank()])) });
      ctx.rerender();
    });
  }
  var vgOff = (el) => el.onclick = null;
  async function vgCancel(el, ctx, d) {
    if (!await confirmBox(d.id ? "Bearbeiten abbrechen? Die gespeicherte Partie bleibt, wie sie war." : "Diese Partie verwerfen?", { ok: d.id ? "Abbrechen" : "Verwerfen", danger: !d.id })) return;
    draft.clear("voegel");
    vgOff(el);
    ctx.rerender();
  }
  function vgRunden(el, ctx, d) {
    const n = vgRounds(d.players.length), draw = () => {
      const k = (d.round - 1) % d.players.length, order = [...d.players.slice(k), ...d.players.slice(0, k)], last = d.round >= n;
      el.innerHTML = `${rulesPanel(vgg)}<section class="panel vg-round"><p class="vg-rn">Runde <b>${d.round}</b> von ${n}</p><div class="vg-dots" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i class="${i < d.round ? "on" : ""}"></i>`).join("")}</div>
      <ol class="vg-order">${order.map((id, i) => `<li>${vgav(id, "dot")}<span>${esc(vgnm(id))}${i ? "" : "<small>beginnt und würfelt</small>"}</span></li>`).join("")}</ol>
      ${d.round === 7 ? '<p class="hint">Vor dieser Runde: die abgelegten Szenariokarten neu mischen.</p>' : last ? '<p class="hint">Das ist die letzte Runde.</p>' : ""}
      <div class="live-actions"><button class="btn btn-ghost" type="button" data-back ${d.round < 2 ? "disabled" : ""}>Zurück</button><button class="btn btn-primary" type="button" data-fwd>${last ? "Zur Wertung" : `Weiter zu Runde ${d.round + 1}`}</button></div></section>
      <div class="live-actions"><button class="btn btn-ghost" type="button" data-cancel>Verwerfen</button>${last ? "" : '<button class="btn btn-ghost" type="button" data-score>Schon werten (Auslage voll)</button>'}</div>`;
    };
    el.onclick = (e) => {
      const q = (a) => e.target.closest(`[data-${a}]`);
      if (q("cancel")) return vgCancel(el, ctx, d);
      if (q("score") || q("fwd") && d.round >= n) {
        d.phase = "punkte";
        draft.set("voegel", d);
        vgOff(el);
        return ctx.rerender();
      }
      if (q("fwd")) d.round++;
      else if (q("back")) d.round = Math.max(1, d.round - 1);
      else return;
      draft.set("voegel", d);
      draw();
    };
    draw();
  }
  // Plättchen liegen immer auf zwei oder drei gleichen Vögeln, also passt die Anzahl je Spalte nur in bestimmten Fällen
  function vgOdd(s) {
    return VG_W.filter((_, c) => {
      const v = s.g.slice(c * 3, c * 3 + 3), n = (k) => v.filter((x) => x === k).length;
      return n("7g") === 1 || n("8") === 1 || n("8") === 3 || n("10") % 3 !== 0;
    }).map(([, n]) => n);
  }
  function vgPad(el, ctx, d) {
    const s = () => d.s[d.cur], keep = () => draft.set("voegel", d);
    const key = (k, t, cls = "") => `<button type="button" class="vg-key ${cls}" data-k="${k}" aria-label="${VG_K[k]?.n || "Feld leer"}">${t}</button>`;
    function draw() {
      const x = s(), R = vgResult(d), p = R.pts[d.cur], auto = vgAutoMed(x), med = x.med ?? auto, odd = vgOdd(x), i = d.players.indexOf(d.cur), next = d.players[i + 1], y = window.scrollY;
      const cnt = (k, v, name, note, lo, hi) => `<div class="hm-cnt"><span class="hm-cl">${name}<small>${note}</small></span><span class="hm-step"><button type="button" data-c="${k}" data-d="-1" aria-label="${name} weniger" ${v <= lo ? "disabled" : ""}>−</button><output>${v}</output><button type="button" data-c="${k}" data-d="1" aria-label="${name} mehr" ${v >= hi ? "disabled" : ""}>+</button></span></div>`;
      const cc = Math.floor(d.cell / 3), cr = d.cell % 3;
      el.innerHTML = `<div class="hm-who" role="group" aria-label="Spieler">${d.players.map((id) => `<button type="button" data-p="${id}" aria-pressed="${id === d.cur}" class="${R.places[id] === 1 && R.totals[id] > 0 ? "lead" : ""}">${vgav(id, "dot")}<span>${esc(vgnm(id))}</span><b>${R.totals[id]}</b></button>`).join("")}</div>
      <section class="panel vg-board"><header><h2 class="panel-title">Auslage von ${esc(vgnm(d.cur))}</h2><b class="vg-sum">${p.summe}</b></header>
        <div class="vg-cols" aria-hidden="true">${VG_W.map(([k, n], c) => `<span class="${c === cc ? "on" : ""}">${vgSym(k)}<small>${n}</small></span>`).join("")}</div>
        ${[0, 1, 2].map((r) => `<div class="vg-line ${vgRow(x, r) ? "full" : ""}">${VG_W.map(([, n], c) => {
        const j = c * 3 + r, k = x.g[j], K = VG_K[k];
        return `<button type="button" class="vg-cell ${K ? `s-${K.s} ${K.t ? "t" : ""}` : ""}" data-cell="${j}" aria-pressed="${j === d.cell}" aria-label="${n}, Karte ${r + 1}: ${K ? K.n : "leer"}">${K ? `<svg viewBox="-3 0 67 60" aria-hidden="true">${vgPic(k, c)}</svg><b>${k === "x" ? "−3" : K.p}</b>` : ""}</button>`;
      }).join("")}</div>`).join("")}
        <p class="vg-now">${VG_W[cc][1]}, Karte ${cr + 1}: Welche Zahl siehst du?</p>
        <div class="vg-keys"><div><small>Karte</small><span>${key("4", "4", "s-a")}${key("5", "5", "s-a")}${key("6", "6", "s-r")}${key("7", "7", "s-r")}</span></div><div><small>Plättchen</small><span>${key("7g", "7", "s-g t")}${key("8", "8", "s-a t")}${key("10", "10", "s-g t")}</span></div><div class="vg-k3"><span>${key("x", "Bedrohung −3", "s-x")}${key("", "Leer")}</span></div></div>
        ${odd.length ? `<p class="vg-warn">Bitte prüfen: Bei ${odd.join(", ")} passt die Zahl der Plättchen nicht zu einem Paar oder Drilling.</p>` : ""}
        ${vgFull(x) ? '<p class="vg-win">21 Vögel ohne Bedrohung: Das ist der sofortige Sieg!</p>' : ""}</section>
      <section class="panel vg-extra">${cnt("med", med, "Artenschutzmedaillen", x.med != null && x.med !== auto ? `je 7 Punkte, laut Auslage ${auto}` : "je 7 Punkte, aus vollen Reihen erkannt", 0, 3)}${cnt("bonus", x.bonus, "Bonusplättchen", "je 2 Punkte", 0, 24)}
        <dl class="vg-calc"><div><dt>Vögel</dt><dd>${p.karten + p.plaettchen}</dd></div><div><dt>Medaillen</dt><dd>${p.medaillen}</dd></div><div><dt>Bonus</dt><dd>${p.bonus}</dd></div><div><dt>Bedrohung</dt><dd>${p.bedrohung ? `−${-p.bedrohung}` : 0}</dd></div></dl></section>
      <div class="live-actions"><button class="btn btn-ghost" type="button" data-cancel>${d.id ? "Bearbeiten abbrechen" : "Verwerfen"}</button>${next ? `${d.id ? '<button class="btn btn-ghost" type="button" data-finish>Speichern</button>' : ""}<button class="btn btn-primary" type="button" data-next="${next}">Weiter: ${esc(vgnm(next))}</button>` : `<button class="btn btn-primary" type="button" data-finish>${d.id ? "Änderungen speichern" : "Spiel speichern"}</button>`}</div>`;
      window.scrollTo(0, y);
    }
    el.onclick = (e) => {
      const q = (a) => e.target.closest(`[data-${a}]`), x = s();
      let b, focus = "";
      if (q("cancel")) return vgCancel(el, ctx, d);
      if (b = q("finish")) return finish(b);
      if (b = q("cell")) {
        d.cell = +b.dataset.cell;
        focus = `[data-cell="${d.cell}"]`;
      } else if (b = q("k")) {
        x.g[d.cell] = b.dataset.k || null;
        d.cell = Math.min(20, d.cell + 1);
        focus = `[data-k="${b.dataset.k}"]`;
      } else if (b = q("c")) {
        const dv = +b.dataset.d;
        if (b.dataset.c === "med") {
          x.med = Math.max(0, Math.min(3, (x.med ?? vgAutoMed(x)) + dv));
          if (x.med === vgAutoMed(x)) x.med = null;
        } else x.bonus = Math.max(0, Math.min(24, x.bonus + dv));
        focus = `[data-c="${b.dataset.c}"][data-d="${dv}"]`;
      } else if ((b = q("p")) || (b = q("next"))) {
        d.cur = b.dataset.p || b.dataset.next;
        const free = d.s[d.cur].g.findIndex((k) => !k);
        d.cell = free < 0 ? 0 : free;
        focus = `[data-p="${d.cur}"]`;
        if (b.dataset.next) setTimeout(() => $(".hm-who", el)?.scrollIntoView({ block: "start" }));
      } else return;
      keep();
      draw();
      $(focus, el)?.focus({ preventScroll: true });
    };
    async function finish(btn) {
      const none = d.players.filter((id) => d.s[id].g.every((k) => !k)), R = vgResult(d);
      if (none.length) {
        d.cur = none[0];
        d.cell = 0;
        draw();
        return toast(`Für ${esc(none.map((id) => vgnm(id)).join(", "))} ist noch nichts eingetragen.`);
      }
      if (R.full.length > 1) return toast("Zwei volle Auslagen ohne Bedrohung sind nicht möglich. Bitte prüfen.");
      const winners = d.players.filter((id) => R.places[id] === 1), full = R.full.length > 0;
      const m = {
        ...d.id ? { id: d.id, created: d.created } : {},
        game: "voegel",
        date: d.date,
        players: d.players,
        scores: d.s,
        points: R.pts,
        totals: R.totals,
        places: R.places,
        winners,
        full,
        tags: [plural(d.players.length, "Spieler", "Spieler"), ...full ? ["Sofortsieg"] : [], ...winners.length > 1 ? ["Geteilter Sieg"] : []]
      };
      btn.disabled = true;
      try {
        await saveMatch(m);
        draft.clear("voegel");
        vgOff(el);
        toast(`<b>Gespeichert</b>${esc(winners.map((id) => vgnm(id)).join(" & "))} ${winners.length > 1 ? "gewinnen" : "gewinnt"} ${full ? "sofort mit voller Auslage" : `mit ${R.totals[winners[0]]} Punkten`}.`, { icon: vgav(winners[0], "big") });
        ctx.go("dashboard");
      } catch (err) {
        toast(esc(err.message));
        btn.disabled = false;
      }
    }
    draw();
  }
  var vgList = () => matchesOf("voegel");
  function vgStats(ms) {
    const st = perPlayer(ms);
    for (const s of st) {
      const P = s.results.map((r) => r.m.points?.[s.id]).filter(Boolean), raw = s.results.map((r) => r.m.scores?.[s.id]).filter((x) => x?.g);
      const count = (f) => raw.reduce((a, x) => a + x.g.filter(f).length, 0);
      s.cat = Object.fromEntries([...VG_PARTS.map((c) => c.key), "bedrohung"].map((k) => [k, kcAvg(P.map((p) => p[k] || 0)) ?? 0]));
      s.col = VG_W.map((_, c) => kcAvg(raw.map((x) => x.g.slice(c * 3, c * 3 + 3).reduce((a, k) => a + (k ? VG_K[k].p : 0), 0))) ?? 0);
      s.trios = Math.round(count((k) => k === "10") / 3);
      s.protect = count((k) => VG_K[k]?.t);
      s.threats = count((k) => k === "x");
      s.threatAvg = raw.length ? s.threats / raw.length : null;
      s.medals = P.reduce((a, p) => a + p.medaillen / 7, 0);
      s.birds = kcAvg(raw.map((x) => x.g.filter((k) => k && k !== "x").length));
      s.clean = raw.filter((x) => !x.g.includes("x")).length;
      s.fulls = raw.filter(vgFull).length;
    }
    return st;
  }
  function vgLine(m) {
    const ids = [...m.players].sort((a, b) => (m.places?.[a] ?? 9) - (m.places?.[b] ?? 9));
    return `<ol class="res hm-res">${ids.map((id) => {
      const p = m.points?.[id];
      return `<li class="${(m.winners || []).includes(id) ? "win" : ""}">${vgav(id)}<span class="nm">${esc(vgnm(id, m))}</span>${p?.bedrohung ? `<small class="vg-neg">Bedrohung −${-p.bedrohung}</small>` : ""}<b>${m.totals?.[id] ?? "–"}</b>${p ? vgBar(p) : ""}</li>`;
    }).join("")}</ol>`;
  }
  function vgDash(el, ctx) {
    const ms = vgList(), st = vgStats(ms), d = draft.get("voegel");
    const T = (title, k, fmt, o = {}) => {
      const r = top(st, k, o);
      return statTile(title, r ? fmt(r.value) : "–", r ? whoList(vgg, r.who) : '<span class="muted">noch niemand</span>', tileNote(st, k, o.note));
    };
    const pos = (k) => ({ filter: (s) => s[k] > 0 });
    let rec = null;
    ms.forEach((m) => m.players.forEach((id) => {
      if (m.scores?.[id]?.g && (!rec || m.totals[id] > rec.t)) rec = { t: m.totals[id], id, m };
    }));
    el.innerHTML = `${rulesPanel(vgg)}${d ? `<section class="panel hm-run"><span>${d.id ? "Eine Partie wird gerade bearbeitet." : d.phase === "runden" ? `Es läuft Runde ${d.round} von ${vgRounds(d.players.length)}.` : "Angefangene Wertung"}</span><button class="btn btn-primary sm" type="button" data-new>Weiter</button></section>` : ""}
    ${ms.length ? `<section class="panel vg-rec"><h2 class="panel-title">Beste Auslage</h2>${vgWires(rec.m.scores[rec.id].g)}<p>${vgav(rec.id, "dot")}<span><b>${rec.t} Punkte</b> von ${esc(vgnm(rec.id, rec.m))}<small>${fmtDate(rec.m.date)}</small></span></p></section>
    <div class="stats-grid">${[
      T("Meiste Siege", "wins", (v) => v, pos("wins")),
      T("Beste Siegquote", "rate", fmtPct, { min: 3, note: "ab 3 Partien" }),
      T("Bester Schnitt", "avg", (v) => fmtNum(v)),
      T("Meiste Drillinge", "trios", (v) => v, { ...pos("trios"), note: "rote Art dreimal gerettet" }),
      T("Artenschützer", "protect", (v) => plural(v, "Vogel", "Vögel"), { ...pos("protect"), note: "mit Punkteplättchen aufgewertet" }),
      T("Meiste Medaillen", "medals", (v) => v, pos("medals")),
      T("Pechvogel", "threatAvg", (v) => `Ø ${fmtNum(v)}`, { ...pos("threatAvg"), note: "Bedrohungen je Partie" }),
      T("Ohne Bedrohung", "clean", (v) => `${v}×`, { ...pos("clean"), note: "Partien ganz ohne" })
    ].join("")}</div>
    <section class="panel"><h2 class="panel-title">Woher kommen die Punkte?</h2>${qualOnly(st, `<ul class="hm-mix">${[...qual(st)].sort((a, b) => b.avg - a.avg).map((s) => `<li><span class="who">${vgav(s.id)}${esc(s.name)}</span><b>Ø ${fmtNum(s.avg)}</b>${vgBar(s.cat)}</li>`).join("")}</ul>${vgLegend()}`)}</section>
    <section class="panel"><h2 class="panel-title">Zuletzt gespielt</h2>${[...ms].reverse().slice(0, 3).map((m) => `<div class="mini-hist"><span class="hist-date">${[fmtDate(m.date), ...(m.tags || []).slice(1).map(esc)].join(" · ")}</span>${vgLine(m)}</div>`).join("")}<button class="btn btn-ghost wide" type="button" data-all>Alle Partien</button></section>` : `<div class="empty-state panel"><p>Noch keine Partie eingetragen.</p>${d ? "" : '<button class="btn btn-primary" type="button" data-new>Partie eintragen</button>'}</div>`}`;
    $$("[data-new]", el).forEach((b) => b.onclick = () => ctx.go("neu"));
    if (ms.length) $("[data-all]", el).onclick = () => ctx.go("verlauf");
  }
  function vgStat(el) {
    const ms = vgList(), st = vgStats(ms).sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0));
    if (!ms.length) return void (el.innerHTML = '<div class="empty-state panel"><p>Noch keine Partien.</p></div>');
    const num = (v) => fmtNum(v);
    const cols = [{ key: "games", label: "Partien" }, { key: "wins", label: "Siege" }, { key: "rate", label: "Quote", fmt: fmtPct }, { key: "avg", label: "Ø Punkte", fmt: num }, { key: "best", label: "Rekord" }];
    const mx = VG_W.map((_, c) => Math.max(...qual(st).map((s) => s.col[c])));
    const bar = (l, val, note, o = {}) => barChart([...l].sort((a, b) => val(b) - val(a)).map((s) => ({ label: s.name, value: val(s), icon: vgav(s.id), color: vgg.colorOf(s.id), note: note ? note(s) : "" })), { digits: 1, ...o });
    const groups = {}, streaks = st.filter((s) => s.streak), full = st.filter((s) => s.fulls);
    ms.forEach((m) => (groups[m.players.length] ||= []).push(...Object.values(m.totals || {})));
    const more = `<h3 class="sub-h">Punkte im Verlauf</h3>${trendChart(vgg, ms, (m, id) => m.totals?.[id], { colors: (id) => vgg.colorOf(id), label: "Punkte" })}
      <h3 class="sub-h">Vögel in der Auslage (Ø von 21)</h3>${bar(qual(st), (s) => s.birds ?? 0, null, { max: 21 })}
      <h3 class="sub-h">Bedrohungen je Partie (Ø)</h3>${bar(qual(st), (s) => s.threatAvg ?? 0, (s) => `${s.threats} insgesamt`)}
      <h3 class="sub-h">Aufgewertete Vögel</h3>${bar(st, (s) => s.protect, (s) => plural(s.trios, "Drilling", "Drillinge"), { digits: 0 })}
      <h3 class="sub-h">Artenschutzmedaillen</h3>${bar(st, (s) => s.medals, null, { digits: 0 })}
      ${full.length ? `<h3 class="sub-h">Volle Auslage ohne Bedrohung</h3>${bar(full, (s) => s.fulls, null, { digits: 0 })}` : ""}
      ${streaks.length ? `<h3 class="sub-h">Längste Siegesserie</h3>${bar(streaks, (s) => s.streak, (s) => s.current ? `aktuell ${s.current}` : "", { digits: 0 })}` : ""}
      <h3 class="sub-h">Ø Punkte nach Spielerzahl</h3>${barChart(Object.entries(groups).sort().map(([n, v]) => ({ label: `${n} Spieler`, value: kcAvg(v), note: plural(v.length / +n, "Partie", "Partien") })))}
      <h3 class="sub-h">Kopf an Kopf</h3><div id="h2h"></div>`;
    el.innerHTML = `<section class="panel"><h2 class="panel-title">Rangliste</h2>${leaderboard(vgg, st, cols, { sort: "wins" })}</section>
    <section class="panel"><h2 class="panel-title">Ø Punkte je Wunder</h2>${qualOnly(st, `<div class="table-wrap"><table class="lb cat-t vg-t"><thead><tr><th class="l">Spieler</th>${VG_W.map(([k, n]) => `<th title="${n}">${vgSym(k)}<span class="sr">${n}</span></th>`).join("")}</tr></thead><tbody>${qual(st).map((s) => `<tr><td class="l">${vgav(s.id)}<span class="nm">${esc(s.name)}</span></td>${s.col.map((v, c) => `<td class="${mx[c] > 0 && v === mx[c] ? "best" : ""}">${fmtNum(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div><p class="hint">Von links: ${VG_W.map((w) => w[1]).join(", ")}. Fett = bester Wert.</p>`)}</section>
    <section class="panel">${details("Mehr Statistiken", more)}</section>`;
    h2hBlock($("#h2h", el), vgg, ms);
  }
  function vgHist(el, ctx) {
    historyList(el, ctx, { matches: vgList(), line: vgLine, onEdit: async (m) => {
      if (draft.get("voegel") && !await confirmBox("Es gibt noch eine angefangene Partie. Verwerfen und diese bearbeiten?", { ok: "Verwerfen", danger: true })) return;
      draft.set("voegel", { id: m.id, created: m.created, date: m.date, phase: "punkte", players: m.players, cur: m.players[0], cell: 0, s: JSON.parse(JSON.stringify(Object.fromEntries(m.players.map((id) => [id, { ...vgBlank(), ...m.scores?.[id] || {} }])))) });
      ctx.go("neu");
    } });
  }
  vgg.tabs = { dashboard: vgDash, neu: vgNeu, statistik: vgStat, verlauf: vgHist };
  var voegel_default = vgg;

  // js/games/duell.js
  // Kahlo-Duell läuft in der eigenen Online-App. Hier werden nur fertige Duelle ausgewertet.
  var DU_CATS = { geo: "Erdkunde", his: "Geschichte", tie: "Tiere", nat: "Pflanzen & Natur", all: "Weltall", kor: "Körper & Gesundheit", phy: "Physik & Chemie", mat: "Zahlen & Logik", tec: "Technik & Erfindungen", com: "Computer & Internet", mus: "Musik", fil: "Film", ser: "Serien & TV", buc: "Bücher & Literatur", kun: "Kunst & Architektur", spo: "Sport", ess: "Essen & Trinken", spr: "Sprache & Wörter", myt: "Mythen & Sagen", bre: "Brett- & Kartenspiele", vid: "Videospiele", deu: "Deutschland", rei: "Reisen & Sehenswertes", mob: "Autos & Verkehr", wir: "Marken & Wirtschaft", fes: "Feste & Bräuche", ant: "Antike", mit: "Mittelalter", hau: "Hauptstädte", mee: "Meere & Ozeane", urz: "Urzeit & Dinosaurier", rel: "Religionen", pol: "Politik & Staat", phi: "Philosophie & Psychologie", fre: "Fremdwörter", the: "Theater, Oper & Tanz", mod: "Mode & Design", ent: "Entdecker & Abenteuer", kue: "Küchen der Welt", fus: "Fußball" };
  var duLink = (label, cls = "") => `<a class="tq-online ${cls}" href="https://liviuweb.github.io/kahlo-duell/" target="_blank" rel="noopener">${label}${tqIco}</a>`;
  var duRope = (cls = "") => `<svg class="du-rope ${cls}" viewBox="0 10 100 86" aria-hidden="true"><g fill="#fff"><circle cx="12" cy="34" r="6"/><circle cx="20" cy="31" r="7"/><circle cx="28" cy="34" r="5"/><circle cx="80" cy="80" r="6"/><circle cx="88" cy="77" r="7"/></g><path d="M20 56H80L66 74L51 92L35 72Z" fill="#96745C"/><path d="M51 92L46 58H66V74Z" fill="#7F614D"/><rect x="14" y="48" width="72" height="13" rx="6.5" fill="#6FCA5E"/><path d="M50 49V18" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M52 17L76 26L52 35Z" fill="#FFCF4A"/><path d="M24 49L31 33L38 49Z" fill="#2F9E6A"/></svg>`;
  var dug = {
    id: "duell",
    name: "Kahlo-Duell",
    theme: "theme-tq theme-duell",
    themeColor: "#DDF0FB",
    dot: "#2F8FCB",
    avatar: (p, size = "dot") => `<span class="av av-${size}" aria-hidden="true">${tqTile(esc((p.name || playerName(p.id)).trim().charAt(0).toUpperCase()), pickFor("duell", TQ_PAL, p.id).c)}</span>`,
    icons: { pal: TQ_PAL, current: (p) => pickFor("duell", TQ_PAL, p.id), render: (x) => tqTile("D", x.c) },
    colorOf: (id) => pickFor("duell", TQ_PAL, id).c,
    winIcon: () => tqTile("D", "#2F8FCB", "toast-tq"),
    logoMark: () => duRope(),
    logo: () => `<div class="lg-du">${duRope()}<span class="nm">Kahlo-Duell</span></div>`,
    header: () => `${duRope("hd")}<h1 class="g-title">Kahlo-Duell</h1><p class="g-sub">Quizduelle zu zweit, online und abwechselnd.</p>${duLink("Duell spielen")}`
  };
  var duAll = () => matchesOf("duell");
  // Punkte stehen in totals; bei Aufgabe zählt der Sieger, nicht der Punktestand
  function duStats(ms) {
    const st = perPlayer(ms);
    for (const s of st) {
      Object.assign(s, { player: { id: s.id, name: s.name }, draws: 0, right: 0, asked: 0, secs: 0, perfect: 0, cats: {} });
      for (const m of ms) {
        if (!m.players.includes(s.id)) continue;
        if (!(m.winners || []).length) s.draws++;
        for (const r of m.duell.rounds || []) {
          const a = r.a?.[s.id];
          if (!a) continue;
          const ok = a.filter((x) => x[0] === 0).length, c = s.cats[r.cat] || (s.cats[r.cat] = { ok: 0, n: 0 });
          s.right += ok; s.asked += a.length; c.ok += ok; c.n += a.length;
          s.secs += a.reduce((t, x) => t + (+x[1] || 0), 0);
          if (ok === a.length) s.perfect++;
        }
      }
      s.losses = s.games - s.wins - s.draws;
      s.quote = s.asked ? s.right / s.asked : null;
      s.speed = s.asked ? s.secs / s.asked : null;
    }
    return st;
  }
  function duLine(m) {
    const [a, b] = m.players, side = (id) => `<span class="who ${(m.winners || []).includes(id) ? "du-win" : ""}">${dug.avatar({ id, name: playerName(id, m) }, "mini")}${esc(playerName(id, m))}</span>`;
    return `<div class="du-line">${side(a)}<b>${m.totals?.[a] ?? 0} : ${m.totals?.[b] ?? 0}</b>${side(b)}</div><p class="others">${m.duell.quit ? `${esc(playerName(m.duell.quit, m))} hat aufgegeben. ` : ""}${(m.duell.rounds || []).map((r) => esc(DU_CATS[r.cat] || r.cat)).join(", ")}</p>`;
  }
  var duEmpty = () => `<div class="empty-state panel"><p>Noch kein Duell beendet.</p><p class="hint">Gespielt wird in der App Kahlo-Duell. Fertige Duelle kommen von selbst hierher.</p>${duLink("Duell starten")}</div>`;
  function duDashboard(el, ctx) {
    const ms = duAll();
    if (!ms.length) { el.innerHTML = `${rulesPanel(dug)}${duEmpty()}`; return; }
    const st = duStats(ms), T = tqT(dug, st);
    el.innerHTML = `${rulesPanel(dug)}<div class="stats-grid">${[
      T("Meiste Siege", "wins", (v) => `${v}\xD7`, { filter: (s) => s.wins > 0 }),
      T("Beste Siegquote", "rate", fmtPct, { min: 3, note: "ab 3 Partien" }),
      T("Meiste Punkte", "best", (v) => v, { note: "in einem Duell" }),
      T("Beste Trefferquote", "quote", fmtPct, { filter: (s) => s.asked >= 18, note: "richtige Antworten" }),
      T("Perfekte Runden", "perfect", (v) => `${v}\xD7`, { filter: (s) => s.perfect > 0, note: "alle Fragen richtig" }),
      T("Längste Siegesserie", "streak", (v) => `${v}\xD7`, { filter: (s) => s.streak > 1 })
    ].join("")}</div>
      <section class="panel"><h2 class="panel-title">Zuletzt gespielt</h2>${[...ms].reverse().slice(0, 5).map((m) => `<div class="mini-hist"><span class="hist-date">${fmtDate(m.date)}</span>${duLine(m)}</div>`).join("")}<button class="btn btn-ghost wide" type="button" data-all>Alle Duelle</button></section>`;
    $("[data-all]", el).onclick = () => ctx.go("verlauf");
  }
  function duNeu(el) {
    el.innerHTML = `${rulesPanel(dug)}<section class="panel sd-app"><div class="tq-big">${duRope()}</div><div><h2 class="panel-title">Kahlo-Duell spielt man in der App</h2><p>App öffnen, dich auswählen und jemanden herausfordern. Das Passwort ist dasselbe wie hier.</p>${duLink("Zum Kahlo-Duell")}</div></section>`;
  }
  function duStatistik(el) {
    const ms = duAll();
    if (!ms.length) { el.innerHTML = duEmpty(); return; }
    const st = duStats(ms);
    const cols = [{ key: "games", label: "Duelle" }, { key: "wins", label: "Siege" }, { key: "draws", label: "Remis" }, { key: "losses", label: "Verloren" }, { key: "rate", label: "Quote", fmt: fmtPct }, { key: "quote", label: "Richtig", fmt: (v) => v == null ? "–" : fmtPct(v) }, { key: "speed", label: "\xD8 Sek.", fmt: (v) => v == null ? "–" : fmtNum(v) }];
    const cats = st.map((s) => {
      const l = Object.entries(s.cats).filter(([, c]) => c.n >= 3).sort((a, b) => b[1].ok / b[1].n - a[1].ok / a[1].n || b[1].n - a[1].n);
      if (!l.length) return "";
      const t = ([k, c]) => `${esc(DU_CATS[k] || k)} <small class="muted">${c.ok}/${c.n}</small>`;
      return `<li>${dug.avatar(s.player, "mini")}<div><b>${esc(s.name)}</b><span>Stark: ${t(l[0])}</span>${l.length > 1 ? `<span>Schwach: ${t(l[l.length - 1])}</span>` : ""}</div></li>`;
    }).join("");
    el.innerHTML = `<section class="panel"><h2 class="panel-title">Rangliste</h2>${leaderboard(dug, st, cols)}</section>
      <section class="panel"><h2 class="panel-title">Direkter Vergleich</h2><div data-h2h></div></section>
      ${cats ? `<section class="panel"><h2 class="panel-title">Stärken und Schwächen</h2><ul class="du-cats">${cats}</ul></section>` : ""}`;
    // Sieger statt Punkte vergleichen, damit Aufgaben richtig zählen
    h2hBlock($("[data-h2h]", el), dug, ms.map((m) => ({ ...m, totals: null })));
  }
  dug.tabs = { dashboard: duDashboard, neu: duNeu, statistik: duStatistik, verlauf: (el, ctx) => historyList(el, ctx, { matches: duAll(), line: duLine, empty: duEmpty() }) };
  var duell_default = dug;

  // js/games/schlag.js
  // Flügelschlag und Flossenschlag: ein Eintrag, zwei Spiele. Der Umschalter sitzt im Kopf, alles darunter richtet sich danach.
  var SL_KEY = "kg.schlag.kind";
  var slView = { kind: "fluegel", mode: "multi" };
  try {
    if (localStorage.getItem(SL_KEY) === "flossen") slView.kind = "flossen";
  } catch {
  }
  // Felder einer Zeile: k = Schlüssel, x = Punkte je Stück, min = kleinster Wert
  var SL = {
    fluegel: {
      name: "Flügelschlag",
      sub: "Vögel anlocken, Eier legen, Futter lagern",
      dkey: "schlag.fluegel",
      bot: "Automa",
      max: 7,
      goal: "Rundenziele",
      goal1: "Rundenziel",
      round: "Runde",
      rounds: 4,
      cards: "voegel",
      pad: 9,
      tie: "Futtermarker im Vorrat",
      tieNote: "Gleichstand: Es gewinnt, wer mehr ungenutztes Futter hat.",
      cats: [
        { key: "voegel", name: "Vögel", c: "#1F4E79", note: "aufgedruckte Punkte" },
        { key: "bonus", name: "Bonuskarten", c: "#3B93B5", note: "Punkte laut Karte" },
        { key: "ziele", name: "Rundenziele", c: "#C8482F" },
        { key: "eier", name: "Eier", c: "#EE9B2D", note: "je 1 Punkt" },
        { key: "futter", name: "Gelagertes Futter", c: "#8A5A3B", note: "auf Vogelkarten, je 1 Punkt" },
        { key: "unter", name: "Karten unter Vögeln", c: "#3F7D58", note: "je 1 Punkt" },
        { key: "duell", name: "Duellmarker", c: "#45423A", note: "in der größten Gruppe, je 1 Punkt", ext: "duell" },
        { key: "nektar", name: "Nektar", c: "#D6588F", ext: "oz" },
        { key: "kolibri", name: "Kolibri-Punktetafel", c: "#6B4E9B", note: "Summe, auch minus möglich", ext: "kolibri", min: -30 }
      ],
      ext: { oz: ["Ozeanien", "Nektar: 5 und 2 Punkte je Lebensraum"], kolibri: ["Mittel- und Südamerika", "Kolibri-Punktetafel"], duell: ["Asien: Duellmodus", "Nur zu zweit, mit Duellmarkern"] }
    },
    flossen: {
      name: "Flossenschlag",
      sub: "Fische entdecken, Jungfische schlüpfen lassen, Schwärme bilden",
      dkey: "schlag.flossen",
      bot: "Nautoma",
      max: 5,
      goal: "Wochenerfolge",
      goal1: "Erfolg",
      round: "Woche",
      rounds: 3,
      cards: "fische",
      pad: 15,
      tie: "Verfügbare Fischkarten",
      tieNote: "Gleichstand: Es gewinnt, wer mehr verfügbare Fische hat.",
      cats: [
        { key: "erfolge", name: "Wochenerfolge", c: "#7A5CCF" },
        { key: "ende", name: "„Am Spielende“", c: "#F2B134", note: "Punkte der gelben Fähigkeiten" },
        { key: "fische", name: "Sichtbare Fische", c: "#12898C", note: "aufgedruckte Punkte" },
        { key: "eier", name: "Eier", c: "#F2765A", note: "je 1 Punkt" },
        { key: "jung", name: "Jungfische", c: "#8DBB3C", note: "je 1 Punkt" },
        { key: "schwarm", name: "Schwärme", c: "#E0386B", note: "je 6 Punkte", x: 6 },
        { key: "gefressen", name: "Gefressene Fische", c: "#3E6C8F", note: "Karten und Beutefische, je 1 Punkt" },
        { key: "korallen", name: "Korallen", c: "#C77DBB", ext: "riff" }
      ],
      ext: { riff: ["Haie & Riffe", "Korallen und vollständige Riffe"] }
    }
  };
  // Grüne Zieltafel: Punkte für Platz 1 bis 3 je Runde
  var SL_GREEN = [[4, 1, 0], [5, 2, 1], [6, 3, 2], [7, 4, 3]];
  var SL_WEEK = [["Eier und Jungfische", 1], ["Volle Reihen mit Fischen", 2], ["Schwärme", 2]];
  var SL_REEF = [["Blau, links", 6, "#3C6FC9"], ["Violett, Mitte", 8, "#9A62C4"], ["Grün, rechts", 5, "#3F9A5B"]];
  var SL_HAB = [["Wald", "#3F7D58"], ["Grasland", "#D79A1E"], ["Wasser", "#2F7FB0"]];
  var slK = () => SL[slView.kind];
  var slCats = (d) => SL[d.kind].cats.filter((c) => !c.ext || d.ext?.[c.ext]);
  var slInt = (v) => +v || 0;
  // Plätze teilen: Punkte der belegten Plätze zusammenzählen, durch die Beteiligten teilen, abrunden
  var slSplit = (pts, rank, n) => Math.floor(Array.from({ length: n }, (_, i) => pts[rank - 1 + i] || 0).reduce((a, b) => a + b, 0) / n);
  function slGoalPts(d, r) {
    const P = d.players, v = (id) => d.z[id]?.[r], out = {};
    if (d.kind === "fluegel") {
      for (const id of P) {
        const x = v(id);
        if (d.side !== "gruen") out[id] = slInt(x);
        else if (!x) out[id] = 0;
        else out[id] = slSplit(SL_GREEN[r], 1 + P.filter((o) => v(o) && v(o) < x).length, P.filter((o) => v(o) === x).length);
      }
      return out;
    }
    const base = Object.fromEntries(P.map((id) => [id, slInt(v(id)) * (d.side === "A" ? SL_WEEK[r][1] : 1)]));
    const best = Math.max(...Object.values(base));
    for (const id of P) out[id] = base[id] + (slPlus(d, base, id, best) ? 3 : 0);
    return out;
  }
  // Seite B: Wer beim Wochenerfolg vorn liegt, bekommt 3 extra (auch mehrere)
  var slPlus = (d, base, id, best) => d.kind === "flossen" && d.side === "B" && d.mode !== "solo" && best > 0 && base[id] === best;
  function slNektar(d, h) {
    const P = d.players, v = (id) => slInt(d.s[id].n?.[h]), out = {};
    for (const id of P) {
      const x = v(id), more = P.filter((o) => v(o) > x);
      if (!x) out[id] = 0;
      // Zu sechst und siebt (Schwarmmodus): volle Punkte bei Gleichstand, der nächste Platz bleibt frei
      else if (P.length > 5) out[id] = [5, 2][new Set(more.map(v)).size] || 0;
      else out[id] = slSplit([5, 2], 1 + more.length, P.filter((o) => v(o) === x).length);
    }
    return out;
  }
  var slReef = (s) => SL_REEF.reduce((a, [, b], i) => a + slInt(s.k?.[i]) + (slInt(s.k?.[i]) >= 6 ? b : 0), 0);
  function slCalc(d) {
    const g2 = Array.from({ length: SL[d.kind].rounds }, (_, r) => slGoalPts(d, r)), nek = d.ext.oz && d.mode !== "solo" ? [0, 1, 2].map((h) => slNektar(d, h)) : null;
    const pts = {};
    for (const id of d.players) {
      const s = d.s[id], p = pts[id] = {};
      for (const c of slCats(d)) p[c.key] = slInt(s.f[c.key]) * (c.x || 1);
      p[d.kind === "fluegel" ? "ziele" : "erfolge"] = g2.reduce((a, x) => a + x[id], 0);
      if (nek) p.nektar = nek.reduce((a, x) => a + x[id], 0);
      if (d.ext.riff) p.korallen = slReef(s);
      p.summe = Object.values(p).reduce((a, b) => a + b, 0);
    }
    return { pts, goals: g2, nek };
  }
  function slResult(d) {
    const { pts, goals, nek } = slCalc(d), P = d.players, totals = Object.fromEntries(P.map((id) => [id, pts[id].summe]));
    const best = Math.max(...Object.values(totals)), tied = P.filter((id) => totals[id] === best);
    const known = P.every((a) => d.s[a].vorrat != null || !P.some((b) => b !== a && totals[a] === totals[b]));
    const val = (id) => totals[id] * 1e3 + (known ? d.s[id].vorrat || 0 : 0);
    return { pts, goals, nek, totals, tied, places: Object.fromEntries(P.map((id) => [id, 1 + P.filter((o) => val(o) > val(id)).length])), missing: tied.length > 1 && !known };
  }
  // ---- Zeichnungen: Schwungfedern bzw. Flossenstrahlen wachsen mit den Punkten je Bereich ----
  var slLen = (v) => 46 + 96 * Math.sqrt(Math.min(70, Math.max(0, v)) / 70);
  function slBird(cats, p) {
    const n = cats.length, X = 150, Y = 158;
    const feather = (c, i) => {
      const L = slLen(p[c.key] || 0), a = -112 + 100 * i / Math.max(1, n - 1), w = 13.5;
      return `<g transform="translate(${X} ${Y}) rotate(${a.toFixed(1)})"><path d="M8 -4C${L * 0.35} ${-w} ${L * 0.8} ${-w} ${L} -1C${L * 0.9} ${w * 0.9} ${L * 0.4} ${w} 8 5Z" fill="${c.c}" stroke="#1E1B14" stroke-width="1.6" stroke-linejoin="round"/><path d="M${L - 25} ${-w * 0.72}Q${L - 20} 0 ${L - 26} ${w * 0.74}M${L - 34} ${-w * 0.8}Q${L - 29} 0 ${L - 35} ${w * 0.8}" fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="3.4"/><path d="M12 0H${L - 6}" stroke="#1E1B14" stroke-opacity=".5" stroke-width="1.2"/></g>`;
    };
    const covert = [-96, -74, -52, -30, -10].map((a) => `<path transform="translate(${X} ${Y}) rotate(${a})" d="M0 -7C16 -13 34 -11 42 0C34 11 16 13 0 7Z" fill="#FFF7E0" stroke="#1E1B14" stroke-width="1.6"/>`).join("");
    return `<svg class="sl-art" viewBox="0 0 330 216" aria-hidden="true">
      <path d="M176 168L268 178L258 190L276 196L188 192Z" fill="#1F4E79" stroke="#1E1B14" stroke-width="1.8" stroke-linejoin="round"/>
      ${cats.map((c, i) => [c, i]).reverse().map(([c, i]) => feather(c, i)).join("")}
      <path d="M44 146C58 122 88 124 104 138C130 132 176 144 198 178C172 204 116 208 88 190C66 182 48 168 44 146Z" fill="#FFF7E0" stroke="#1E1B14" stroke-width="1.8"/>
      <path d="M44 146C56 120 90 122 106 139C96 160 74 166 46 154Z" fill="#1E1B14"/><path d="M47 138L18 146L47 153Z" fill="#E4572E" stroke="#1E1B14" stroke-width="1.6" stroke-linejoin="round"/>
      <circle cx="64" cy="140" r="5" fill="#fff"/><circle cx="63" cy="140" r="2.5" fill="#1E1B14"/><path d="M84 190Q120 176 176 186Q130 208 84 190Z" fill="#F0B429"/>${covert}</svg>`;
  }
  function slFish(cats, p) {
    const n = cats.length, X = 176, Y = 108, A = cats.map((c, i) => ({ c, L: slLen(p[c.key] || 0), a: (-56 + 112 * i / Math.max(1, n - 1)) * Math.PI / 180 }));
    const at = (r, a) => `${(X + r * Math.cos(a)).toFixed(1)} ${(Y + r * Math.sin(a)).toFixed(1)}`, h = 56 / Math.max(1, n - 1) * Math.PI / 180;
    const rays = A.map(({ c, L, a }) => `<path d="M${X - 14} ${Y}L${at(L * 0.8, a - h)}Q${at(L * 1.08, a - h * 0.7)} ${at(L, a)}Q${at(L * 1.08, a + h * 0.7)} ${at(L * 0.8, a + h)}Z" fill="${c.c}" stroke="#061A2B" stroke-width="1.6" stroke-linejoin="round"/><path d="M${at(20, a)}L${at(L * 0.86, a)}" stroke="#fff" stroke-opacity=".55" stroke-width="2" stroke-linecap="round"/>`).join("");
    return `<svg class="sl-art" viewBox="0 0 330 216" aria-hidden="true">${rays}
      <path d="M84 66C98 26 142 28 164 78Z" fill="#F2765A" stroke="#061A2B" stroke-width="1.8" stroke-linejoin="round"/><path d="M96 150C104 184 132 182 146 142Z" fill="#F2765A" stroke="#061A2B" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M20 112C44 62 118 48 192 100Q198 108 192 116C122 166 50 160 20 112Z" fill="#FFD9A0" stroke="#061A2B" stroke-width="1.8"/>
      <path d="M86 68Q104 108 88 152Q100 155 112 154Q124 108 108 65Q96 65 86 68ZM136 72Q150 108 138 147Q146 144 156 139Q164 108 154 80Z" fill="#F2765A"/>
      <circle cx="54" cy="100" r="9" fill="#fff" stroke="#061A2B" stroke-width="1.6"/><circle cx="52" cy="100" r="4.4" fill="#061A2B"/><path d="M22 116Q34 122 42 118" fill="none" stroke="#061A2B" stroke-width="2.2" stroke-linecap="round"/><path d="M70 82Q82 106 70 134" fill="none" stroke="#061A2B" stroke-opacity=".5" stroke-width="2"/></svg>`;
  }
  var slArt = (kind, cats, p) => (kind === "fluegel" ? slBird : slFish)(cats, p);
  var SL_DEMO = { fluegel: { voegel: 50, bonus: 26, ziele: 34, eier: 40, futter: 18, unter: 30 }, flossen: { erfolge: 32, ende: 22, fische: 52, eier: 26, jung: 20, schwarm: 44, gefressen: 28 } };
  var slDemo = (kind) => slArt(kind, SL[kind].cats.filter((c) => !c.ext), SL_DEMO[kind]);
  // Spieler-Symbole: eine Farbe je Person, als Vogel oder als Fisch
  var SL_PAL = [["Blauhäher", "#2C6CA8"], ["Rotkehlchen", "#D1492E"], ["Grünspecht", "#4C8C4A"], ["Goldammer", "#E0A21B"], ["Violett", "#7A55B5"], ["Flamingo", "#E07396"], ["Eisvogel", "#159A9C"], ["Wiedehopf", "#D97B34"], ["Zaunkönig", "#875B3E"], ["Schiefer", "#58656F"], ["Weinrot", "#8E2F4F"], ["Oliv", "#8A8B2E"]].map(([n, c], i) => ({ n, c, i }));
  function slFace(a, kind = slView.kind) {
    const lt = `color-mix(in srgb, ${a.c} 28%, #fff)`, v = a.i % 3;
    if (kind === "flossen") return `<svg class="sl-face" viewBox="0 0 40 40" aria-hidden="true"><path d="M25 20L38 9Q35 20 38 31Z" fill="${lt}" stroke="${a.c}" stroke-width="1.5" stroke-linejoin="round"/><path d="M12 12Q19 2 26 13Z" fill="${lt}" stroke="${a.c}" stroke-width="1.5"/><ellipse cx="16" cy="21" rx="14" ry="10.5" fill="${a.c}"/>${v === 0 ? `<path d="M17 11Q21 21 17 31L22 30Q26 21 22 12Z" fill="${lt}"/>` : v === 1 ? `<path d="M4 25Q16 31 28 24Q22 32 15 31.5Q7 31 4 25Z" fill="${lt}"/>` : [[18, 16], [23, 21], [18, 26]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2" fill="${lt}"/>`).join("")}<circle cx="9.5" cy="18.5" r="3.4" fill="#fff"/><circle cx="8.8" cy="18.5" r="1.7" fill="#0B1E2D"/></svg>`;
    return `<svg class="sl-face" viewBox="0 0 40 40" aria-hidden="true">${v === 0 ? `<path d="M20 12L31 1L29 13Z" fill="${a.c}"/>` : ""}<circle cx="23" cy="21" r="14.5" fill="${a.c}"/>${v === 1 ? `<path d="M10 26Q22 20 37 24Q34 35 23 35.5Q13 35 10 26Z" fill="${lt}"/>` : v === 2 ? `<ellipse cx="18" cy="19" rx="8" ry="6.5" fill="${lt}"/>` : `<path d="M13 31Q23 26 34 31Q29 35.5 23 35.5Q17 35.5 13 31Z" fill="${lt}"/>`}<path d="M10 17L1 22L10.5 25Z" fill="#F0A21F" stroke="#1E1B14" stroke-width="1" stroke-linejoin="round"/><circle cx="17" cy="18" r="3.5" fill="#fff"/><circle cx="16.2" cy="18" r="1.8" fill="#1E1B14"/></svg>`;
  }
  var slg = {
    id: "schlag",
    name: "Flügel- & Flossenschlag",
    get theme() {
      return `theme-schlag sl-${slView.kind}`;
    },
    get themeColor() {
      return slView.kind === "fluegel" ? "#F4C94F" : "#17909A";
    },
    dot: "#12898C",
    avatar: (p, size = "dot") => `<span class="av av-${size}" aria-hidden="true">${slFace(pickFor("schlag", SL_PAL, p.id))}</span>`,
    icons: { pal: SL_PAL, current: (p) => pickFor("schlag", SL_PAL, p.id), render: (x) => slFace(x) },
    colorOf: (id) => pickFor("schlag", SL_PAL, id).c,
    winIcon: () => slFace(SL_PAL[0]),
    logo: () => `<div class="lg-schlag"><div class="a">${slDemo("fluegel")}</div><div class="b">${slDemo("flossen")}</div><span>Flügel</span><span>Flossen</span></div>`,
    header: () => `<div class="sl-head">${slDemo(slView.kind)}</div><h1 class="g-title">${slK().name}</h1><p class="g-sub">${slK().sub}</p>
      <div class="sl-switch" role="group" aria-label="Welches Spiel?">${Object.entries(SL).map(([k, x]) => `<button type="button" data-slkind="${k}" aria-pressed="${k === slView.kind}">${slFace(SL_PAL[k === "fluegel" ? 0 : 7], k)}${x.name}</button>`).join("")}</div>`
  };
  if (typeof document !== "undefined") document.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-slkind]");
    if (!b || b.dataset.slkind === slView.kind) return;
    slView.kind = b.dataset.slkind;
    try {
      localStorage.setItem(SL_KEY, slView.kind);
    } catch {
    }
    render();
  });
  var slnm = (id, m) => playerName(id, m), slav = (id, size = "mini") => slg.avatar({ id }, size);
  var slBlank = () => ({ f: {}, n: [], k: [], karten: null, vorrat: null });
  var slBar = (cats, p) => stackBar(cats.map((c) => ({ label: c.name, value: Math.round((p[c.key] || 0) * 10) / 10, color: c.c })).filter((x) => x.value > 0), { label: "Punkte nach Bereich" });
  var slLegend = (cats) => `<div class="legend">${cats.map((c) => `<span><i style="background:${c.c}"></i>${c.name}</span>`).join("")}</div>`;
  var slToggle = (attr, on, title, note) => `<button type="button" class="sl-toggle" ${attr} aria-pressed="${on}"><span>${title}<small>${note}</small></span><i></i></button>`;
  // ---- Neues Spiel ----
  function slNeu(el, ctx) {
    const kind = slView.kind, K = SL[kind], d = draft.get(K.dkey);
    if (d) return slPad(el, ctx, d);
    const LK = `kg.${K.dkey}.setup`;
    let last = {};
    try {
      last = JSON.parse(localStorage.getItem(LK)) || {};
    } catch {
    }
    const S = { mode: slView.mode, side: last.side || (kind === "fluegel" ? "gruen" : "A"), ext: { ...last.ext }, sel: new Set() };
    const sides = kind === "fluegel" ? [["gruen", "Grün", "Platz 1 bis 3 zählt", "#5E9A3C"], ["blau", "Blau", "1 Punkt je Zielobjekt, höchstens 5", "#3B93B5"], ["frei", "Punkte eintippen", "Andere Zieltafel", "#8A5A3B"]] : [["A", "Seite A", "Feste Erfolge", "#12898C"], ["B", "Seite B", "Wechselnde Erfolge, 3 extra für die Besten", "#7A5CCF"]];
    const draw = () => {
      const solo = S.mode === "solo", min = solo ? 1 : 2;
      el.innerHTML = `${rulesPanel(slg, kind)}<section class="panel"><div class="setup-grid">
        <label class="field"><span>Gespielt am</span><input type="date" id="mDate" value="${S.date || today()}"></label>
        <div><span class="field-label">Spielart</span>${seg("slmode", [["multi", `2–${K.max} Spieler`], ["solo", `Solo gegen ${K.bot}`]], S.mode)}</div></div>
        <div id="mPick" class="kpick"></div>
        <div data-goalbox><span class="field-label sl-l">${kind === "fluegel" ? "Zieltafel" : "Erfolgstableau"}</span><div class="sl-sides">${sides.map(([k, n, t, c]) => `<button type="button" data-side="${k}" aria-pressed="${S.side === k}" style="--c:${c}"><b>${n}</b><small>${t}</small></button>`).join("")}</div></div><p class="hint" data-goalhint hidden></p>
        <span class="field-label sl-l">Erweiterungen</span>${Object.entries(K.ext).map(([k, [n, t]]) => slToggle(`data-ext="${k}"`, !!S.ext[k], n, t)).join("")}
        <button class="btn btn-primary wide" type="button" id="mStart">Wertung öffnen</button><p class="hint">Ihr könnt sie schon zu Spielbeginn öffnen und nach jeder ${K.round} das ${kind === "fluegel" ? "Rundenziel" : "Ergebnis"} eintragen. Alles bleibt auf diesem Gerät gespeichert.</p></section>`;
      const chk = () => {
        const n = S.sel.size, duo = !solo && n === 2, own = kind === "fluegel" && (solo || n > 5 || duo && S.ext.duell), dl = $('[data-ext="duell"]', el);
        $("#mStart", el).disabled = n < min;
        if (dl) {
          dl.hidden = !duo;
        }
        $("[data-goalbox]", el).hidden = own;
        const h = $("[data-goalhint]", el);
        h.hidden = !own;
        h.textContent = `Rundenziele: ${solo ? "Im Solospiel" : n > 5 ? "Ab 6 Spielern" : "Im Duellmodus"} tragt ihr die Punkte direkt von der Zieltafel ein.`;
      };
      while (S.sel.size > (solo ? 1 : K.max)) S.sel.delete([...S.sel].pop());
      playerPicker($("#mPick", el), { game: slg, selected: S.sel, min, max: solo ? 1 : K.max, single: solo, label: solo ? "Wer hat gespielt?" : "Wer hat mitgespielt?", onChange: chk });
      chk();
      const upd = (fn) => {
        S.date = $("#mDate", el).value;
        fn();
        draw();
      };
      $('[data-seg="slmode"]', el).onclick = (e) => e.target.dataset.v && upd(() => S.mode = e.target.dataset.v);
      const press = (list2, b) => list2.forEach((x) => x.setAttribute("aria-pressed", x === b));
      $$("[data-side]", el).forEach((b) => b.onclick = () => {
        S.side = b.dataset.side;
        press($$("[data-side]", el), b);
      });
      $$("[data-ext]", el).forEach((b) => b.onclick = () => {
        S.ext[b.dataset.ext] = !S.ext[b.dataset.ext];
        b.setAttribute("aria-pressed", S.ext[b.dataset.ext]);
        chk();
      });
      $("#mStart", el).onclick = () => {
        try {
          localStorage.setItem(LK, JSON.stringify({ side: S.side, ext: S.ext }));
        } catch {
        }
        const players = kSort(S.sel), ext = Object.fromEntries(Object.keys(K.ext).filter((k) => S.ext[k] && (k !== "duell" || !solo && players.length === 2)).map((k) => [k, true]));
        const side = kind === "fluegel" && (solo || players.length > 5 || ext.duell) ? "frei" : S.side;
        draft.set(K.dkey, { kind, date: $("#mDate", el).value || today(), mode: S.mode, side, ext, players, cur: "ziele", auto: null, z: Object.fromEntries(players.map((id) => [id, []])), s: Object.fromEntries(players.map((id) => [id, slBlank()])) });
        ctx.rerender();
      };
    };
    draw();
  }
  // ---- Wertungsblock: erst die gemeinsamen Ziele, dann ein Spieler nach dem anderen ----
  function slPad(el, ctx, d) {
    const K = SL[d.kind], cats = slCats(d), solo = d.mode === "solo", save = () => draft.set(K.dkey, d), fl = d.kind === "fluegel";
    const order = ["ziele", ...d.players];
    let pad = false;
    const get = (path) => {
      const [a, b, c] = path.split("|");
      return a === "z" ? d.z[b]?.[+c] : a === "n" ? d.s[b].n[+c] : a === "k" ? d.s[d.cur].k[+b] : a === "f" ? d.s[d.cur].f[b] : a === "auto" ? d.auto : d.s[d.cur].vorrat;
    };
    const set = (path, v) => {
      const [a, b, c] = path.split("|");
      if (a === "z") d.z[b][+c] = v;
      else if (a === "n") d.s[b].n[+c] = v;
      else if (a === "k") d.s[d.cur].k[+b] = v;
      else if (a === "f") {
        d.s[d.cur].f[b] = v;
        if (b === K.cards && !pad) d.s[d.cur].karten = null;
      } else if (a === "auto") d.auto = v;
      else d.s[d.cur].vorrat = v;
    };
    const num = (path, label, { min = 0, max = 999 } = {}) => {
      const v = get(path);
      return `<span class="sl-num"><button type="button" data-st="-1" data-p="${path}" aria-label="${esc(label)} weniger">−</button><input type="number" inputmode="numeric" min="${min}" max="${max}" value="${v ?? ""}" placeholder="0" data-in="${path}" aria-label="${esc(label)}"><button type="button" data-st="1" data-p="${path}" aria-label="${esc(label)} mehr">+</button></span>`;
    };
    const row = (path, label, note, out = "", o) => `<div class="sl-row"><span class="sl-lb">${label}${note ? `<small>${note}</small>` : ""}</span>${num(path, label.replace(/<[^>]+>/g, ""), o)}${out ? `<b data-out="${out}"></b>` : ""}</div>`;
    const who2 = (id) => `<span class="sl-pl">${slav(id, "dot")}<span>${esc(slnm(id))}</span></span>`;
    const box = (c, title, note, body) => `<section class="sl-box" style="--c:${c}"><header><h3>${title}</h3>${note ? `<small>${note}</small>` : ""}</header>${body}</section>`;
    function goalPage() {
      const pick = (id, r, opts) => `<span class="sl-pick" role="group" aria-label="${esc(slnm(id))}">${opts.map(([v, l, s]) => `<button type="button" data-g="${id}|${r}|${v}" aria-pressed="${d.z[id][r] === v}">${l}${s != null ? `<small>${s}</small>` : ""}</button>`).join("")}</span>`;
      const boxes = Array.from({ length: K.rounds }, (_, r) => {
        const [wn, wx] = SL_WEEK[r] || [];
        const note = fl ? d.side === "gruen" ? "Platz antippen, darunter stehen die Punkte" : d.side === "blau" ? "Zielobjekte, höchstens 5" : "Punkte von der Zieltafel" : d.side === "A" ? `${wn}: Anzahl, je ${plural(wx, "Punkt", "Punkte")}` : `Punkte für den Erfolg${solo ? ", samt Zusatzpunkten" : ""}`;
        return box(fl ? "#C8482F" : "#7A5CCF", `${K.round} ${r + 1}`, note, d.players.map((id) => `<div class="sl-row">${who2(id)}${fl && d.side === "gruen" ? pick(id, r, [...SL_GREEN[r].map((p, i) => [i + 1, `${i + 1}.`, p]), [0, "–", 0]]) : fl && d.side === "blau" ? pick(id, r, [0, 1, 2, 3, 4, 5].map((v) => [v, v])) : num(`z|${id}|${r}`, slnm(id), { max: 99 })}<b data-out="g|${r}|${id}"></b></div>`).join(""));
      }).join("");
      const nek = d.ext.oz && !solo ? `<h2 class="sl-h">Nektar</h2><p class="sl-note">Am Spielende: bezahlte Nektarmarker je Lebensraum. Die Punkte rechnet die App.</p><div class="sl-grid">${SL_HAB.map(([n, c], h) => box(c, n, "5 für die meisten, 2 für die zweitmeisten", d.players.map((id) => `<div class="sl-row">${who2(id)}${num(`n|${id}|${h}`, slnm(id), { max: 99 })}<b data-out="n|${h}|${id}"></b></div>`).join(""))).join("")}</div>` : "";
      const hint = fl && d.side === "gruen" ? "Gleichstand: Tippt für alle Beteiligten denselben Platz an. Die App teilt die Punkte und rundet ab. „–“ heißt Platz 4 oder 5 oder kein Zielobjekt." : !fl && d.side === "B" && !solo ? "Die 3 Zusatzpunkte für die Besten der Woche vergibt die App, bei Gleichstand an alle Beteiligten." : "";
      return `<h2 class="sl-h">${K.goal}</h2>${hint ? `<p class="sl-note">${hint}</p>` : ""}<div class="sl-grid">${boxes}</div>${nek}`;
    }
    function playerPage() {
      const s = d.s[d.cur], cards = cats.find((c) => c.key === K.cards);
      const padHtml = pad ? `<div class="sl-pad"><div class="sl-got">${(s.karten || []).map((v, i) => `<button type="button" data-kx="${i}" aria-label="Karte mit ${v} Punkten entfernen">${v}</button>`).join("") || `<span>Tippe für jede Karte ihre Punkte an.</span>`}</div><div class="sl-keys ${fl ? "" : "wide"}">${Array.from({ length: K.pad + 1 }, (_, v) => `<button type="button" data-kv="${v}">${v}</button>`).join("")}</div>${(s.karten || []).length ? `<p class="hint">${plural(s.karten.length, "Karte", "Karten")}. Antippen entfernt eine Karte.</p>` : ""}</div>` : "";
      const rows = cats.map((c) => {
        if (c.key === "ziele" || c.key === "erfolge") return `<div class="sl-row"><span class="sl-lb"><i style="background:${c.c}"></i>${c.name}<small>aus dem ersten Reiter</small></span><button type="button" class="sl-link" data-to="ziele">Ändern</button><b data-out="c|${c.key}"></b></div>`;
        if (c.key === "nektar" && !solo) return `<div class="sl-row"><span class="sl-lb"><i style="background:${c.c}"></i>${c.name}<small>aus dem ersten Reiter</small></span><button type="button" class="sl-link" data-to="ziele">Ändern</button><b data-out="c|nektar"></b></div>`;
        if (c.key === "korallen") return `<div class="sl-sub"><span class="sl-lb"><i style="background:${c.c}"></i>${c.name}<small>je 1 Punkt, ein volles Riff mit 6 Korallen gibt extra</small></span><b data-out="c|korallen"></b></div>${SL_REEF.map(([n, b, col], i) => `<div class="sl-row in"><span class="sl-lb"><i style="background:${col}"></i>${n}<small>voll: +${b}</small></span>${num(`k|${i}`, `Korallen ${n}`, { max: 6 })}</div>`).join("")}`;
        const r = row(`f|${c.key}`, `<i style="background:${c.c}"></i>${c.name}`, c.key === "nektar" ? "Punkte" : c.note, `c|${c.key}`, { min: c.min || 0 });
        return c === cards ? `${r}<button type="button" class="sl-link pad" data-pad aria-expanded="${pad}">${pad ? "Fertig" : `Karten einzeln antippen${s.karten ? ` (${s.karten.length})` : ""}`}</button>${padHtml}` : r;
      }).join("");
      return `<section class="sl-stage"><div data-art></div><div class="sl-total"><small>${esc(slnm(d.cur))}</small><b data-total></b><span>Punkte</span></div></section>
      <section class="panel sl-sheet">${rows}</section>
      <section class="panel sl-sheet">${row("vorrat", K.tie, solo ? `zählt nur bei Gleichstand mit ${K.bot}` : "zählt nur bei Gleichstand", "", { max: 200 })}${solo ? row("auto", `Punkte ${K.bot}`, "freiwillig, für Sieg oder Niederlage") : ""}</section>`;
    }
    function draw(top2) {
      const i = order.indexOf(d.cur), next = order[i + 1], y = window.scrollY;
      el.innerHTML = `<p class="sl-meta">${fmtDate(d.date)}${d.id ? " · wird bearbeitet" : ""}${Object.keys(d.ext).map((k) => ` · ${K.ext[k][0]}`).join("")}</p>
      <div class="sl-who" role="group" aria-label="Bereich">${order.map((k) => `<button type="button" data-to="${k}" aria-pressed="${k === d.cur}">${k === "ziele" ? `<span class="av av-dot"><svg class="sl-face" viewBox="0 0 40 40" aria-hidden="true"><path d="M11 36V5" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/><path d="M12 6H34L28 13.5L34 21H12Z" fill="${fl ? "#C8482F" : "#7A5CCF"}"/></svg></span><span>${fl ? "Ziele" : "Erfolge"}</span><b data-gn></b>` : `${slav(k, "dot")}<span>${esc(slnm(k))}</span><b data-sum="${k}"></b>`}</button>`).join("")}</div>
      ${d.cur === "ziele" ? goalPage() : playerPage()}
      <div class="live-actions"><button class="btn btn-ghost" type="button" data-cancel>${d.id ? "Bearbeiten abbrechen" : "Verwerfen"}</button>${next ? `${d.id ? '<button class="btn btn-ghost" type="button" data-finish>Speichern</button>' : ""}<button class="btn btn-primary" type="button" data-to="${next}" data-top>Weiter: ${esc(slnm(next))}</button>` : `<button class="btn btn-primary" type="button" data-finish>${d.id ? "Änderungen speichern" : "Spiel speichern"}</button>`}</div>`;
      sums();
      if (top2) $(".sl-who", el).scrollIntoView({ block: "start" });
      else window.scrollTo(0, y);
    }
    const goalN = () => d.players.reduce((a, id) => a + Array.from({ length: K.rounds }, (_, r) => d.z[id][r]).filter((v) => v != null).length, 0);
    function sums() {
      const R = slResult(d), p = R.pts[d.cur];
      $("[data-gn]", el).textContent = `${goalN()}/${d.players.length * K.rounds}`;
      $$("[data-sum]", el).forEach((b) => {
        const id = b.dataset.sum;
        b.textContent = R.totals[id];
        b.parentElement.classList.toggle("lead", !solo && R.places[id] === 1 && R.totals[id] > 0);
      });
      $$("[data-out]", el).forEach((b) => {
        const [a, x, id] = b.dataset.out.split("|");
        if (a === "c") b.textContent = p[x];
        else if (a === "n") b.textContent = R.nek[+x][id];
        else {
          const v = R.goals[+x][id], raw = slInt(d.z[id][+x]), plus = d.kind === "flossen" && d.side === "B" && v > raw;
          b.textContent = d.z[id][+x] == null ? "·" : v;
          b.classList.toggle("plus", plus);
        }
      });
      if (p) {
        $("[data-total]", el).textContent = p.summe;
        $("[data-art]", el).innerHTML = slArt(d.kind, cats, p);
      }
    }
    const lim = (path, v) => {
      const inp = $(`[data-in="${path}"]`, el), lo = +inp.min, hi = +inp.max;
      return Math.max(lo, Math.min(hi, v));
    };
    const cardSum = (s) => {
      s.f[K.cards] = s.karten.reduce((a, b) => a + b, 0);
      save();
      draw();
    };
    const off = () => {
      draft.clear(K.dkey);
      el.onclick = el.oninput = el.onfocusin = null;
    };
    el.onclick = async (e) => {
      const q = (a) => e.target.closest(`[data-${a}]`);
      let b;
      if (b = q("st")) {
        const path = b.dataset.p, v = lim(path, slInt(get(path)) + +b.dataset.st);
        pad = false;
        set(path, v);
        const inp = $(`[data-in="${path}"]`, el);
        inp.value = v;
        save();
        if ($(".sl-pad", el)) draw();
        else sums();
      } else if (b = q("g")) {
        const [id, r, v] = b.dataset.g.split("|");
        d.z[id][+r] = d.z[id][+r] === +v ? null : +v;
        $$("button", b.parentElement).forEach((x) => x.setAttribute("aria-pressed", x === b && d.z[id][+r] != null));
        save();
        sums();
      } else if (b = q("to")) {
        d.cur = b.dataset.to;
        pad = false;
        save();
        draw(b.dataset.top != null || b.classList.contains("sl-link"));
      } else if (q("pad")) {
        const s = d.s[d.cur];
        pad = !pad;
        if (pad && !s.karten) {
          if (s.f[K.cards] && !await confirmBox(`Die eingetragenen ${s.f[K.cards]} Punkte werden durch die Summe der angetippten Karten ersetzt.`, { title: "Neu zusammenzählen?", ok: "Neu zählen" })) {
            pad = false;
            return;
          }
          s.karten = [];
          return cardSum(s);
        }
        if (!pad && s.karten && !s.karten.length) {
          s.karten = null;
          s.f[K.cards] = null;
          save();
        }
        draw();
      } else if (b = q("kv")) {
        const s = d.s[d.cur];
        s.karten.push(+b.dataset.kv);
        cardSum(s);
      } else if (b = q("kx")) {
        const s = d.s[d.cur];
        s.karten.splice(+b.dataset.kx, 1);
        cardSum(s);
      } else if (q("cancel")) {
        if (await confirmBox(d.id ? "Bearbeiten abbrechen? Die gespeicherte Partie bleibt, wie sie war." : "Alle Einträge verwerfen?", { ok: d.id ? "Abbrechen" : "Verwerfen", danger: !d.id })) {
          off();
          ctx.rerender();
        }
      } else if (b = q("finish")) finish(b);
    };
    el.oninput = (e) => {
      const path = e.target.dataset.in;
      if (!path) return;
      const n = parseInt(e.target.value, 10), v = Number.isFinite(n) ? lim(path, n) : null;
      if (v != null && v !== n) e.target.value = v;
      const wasPad = pad;
      pad = false;
      set(path, v);
      if (wasPad) $(".sl-pad", el)?.remove(), $("[data-pad]", el).textContent = "Karten einzeln antippen";
      save();
      sums();
    };
    el.onfocusin = (e) => e.target.dataset?.in && e.target.select();
    async function finish(btn) {
      const R = slResult(d), none = d.players.filter((id) => !R.pts[id][K.cards]);
      if (none.length) {
        d.cur = none[0];
        draw(true);
        return toast(`Für ${esc(none.map((id) => slnm(id)).join(", "))} fehlen noch die Punkte der ${fl ? "Vögel" : "Fische"}.`);
      }
      const open = d.players.length * K.rounds - goalN();
      if (open && !await confirmBox(`Bei den ${K.goal === "Rundenziele" ? "Rundenzielen" : "Wochenerfolgen"} ${open === 1 ? "fehlt noch 1 Eintrag" : `fehlen noch ${open} Einträge`}. Mit 0 Punkten speichern?`, { title: `${K.goal} unvollständig`, ok: "Speichern" })) return;
      if (!solo && R.missing && !await confirmBox(`${esc(R.tied.map((id) => slnm(id)).join(" und "))} haben gleich viele Punkte. Dann entscheidet „${K.tie}“, und das fehlt noch. Trotzdem als geteilten Sieg speichern?`, { title: "Gleichstand", ok: "Geteilter Sieg" })) return;
      const winners = solo ? [] : d.players.filter((id) => R.places[id] === 1), byTie = !solo && R.tied.length > 1 && winners.length < R.tied.length, me = d.players[0];
      let beat = null;
      if (solo && d.auto != null) beat = R.totals[me] !== d.auto ? R.totals[me] > d.auto : fl ? await confirmBox(`Du und ${K.bot} habt beide ${d.auto} Punkte. Es gewinnt, wer mehr Futter übrig hat. Warst das du?`, { title: "Gleichstand", ok: "Ja, gewonnen" }) : true;
      if (beat === void 0) return;
      const side = fl ? { gruen: "Zieltafel grün", blau: "Zieltafel blau", frei: "" }[d.side] : `Seite ${d.side}`;
      const m = {
        ...d.id ? { id: d.id, created: d.created } : {},
        game: "schlag",
        kind: d.kind,
        date: d.date,
        mode: d.mode,
        side: d.side,
        ext: d.ext,
        players: d.players,
        goals: d.z,
        scores: d.s,
        points: R.pts,
        totals: R.totals,
        places: R.places,
        winners,
        ...solo ? { auto: d.auto, beat } : {},
        tags: [K.name, solo ? "Solo" : `${d.players.length} Spieler`, ...side ? [side] : [], ...Object.keys(d.ext).map((k) => K.ext[k][0]), ...byTie ? ["Gleichstand entschieden"] : []]
      };
      btn.disabled = true;
      try {
        await saveMatch(m);
        off();
        toast(solo ? `<b>${R.totals[me]} Punkte</b>${beat == null ? `für ${esc(slnm(me))}.` : beat ? `${K.bot} besiegt!` : `${K.bot} war besser.`}` : `<b>Gespeichert</b>${esc(winners.map((id) => slnm(id)).join(" & "))} ${winners.length > 1 ? "gewinnen" : "gewinnt"} mit ${R.totals[winners[0]]} Punkten.`, { icon: slav(winners[0] || me, "big") });
        slView.mode = d.mode;
        ctx.go("dashboard");
      } catch (err) {
        toast(esc(err.message));
        btn.disabled = false;
      }
    }
    draw();
  }
  // ---- Auswertung ----
  var slAll = () => matchesOf("schlag", (m) => m.kind === slView.kind);
  var slList = () => slAll().filter((m) => (m.mode || "multi") === slView.mode);
  var slFilter = () => slAll().some((m) => m.mode === "solo") || slView.mode === "solo" ? `<div class="filters sl-filter">${seg("mode", [["multi", "Mehrspieler"], ["solo", "Solo"]], slView.mode)}</div>` : "";
  var slBind = (el, redraw) => $$(".filters [data-seg]", el).forEach((x) => x.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    slView.mode = b.dataset.v;
    redraw();
  });
  var slUsed = (ms) => slK().cats.filter((c) => !c.ext || ms.some((m) => m.ext?.[c.ext]));
  function slStats(ms) {
    const st = perPlayer(ms), cats = slK().cats;
    for (const s of st) {
      const R = s.results.map((r) => ({ m: r.m, p: r.m.points?.[s.id], x: r.m.scores?.[s.id] })).filter((r) => r.p);
      s.player = { id: s.id, name: s.name };
      s.cat = {};
      s.catBest = {};
      for (const c of cats) {
        // Erweiterungen nur in Partien mitteln, in denen sie dabei waren
        const v = R.filter((r) => !c.ext || r.m.ext?.[c.ext]).map((r) => r.p[c.key] || 0);
        s.cat[c.key] = kcAvg(v);
        s[`b_${c.key}`] = s.catBest[c.key] = v.length ? Math.max(...v) : 0;
      }
      s.c100 = s.totals.filter((t) => t >= 100).length;
      s.swarms = Math.max(0, ...R.map((r) => slInt(r.x?.f?.schwarm)));
      s.reefs = R.reduce((a, r) => a + (r.m.ext?.riff ? (r.x?.k || []).filter((v) => v >= 6).length : 0), 0);
      s.beat = s.results.filter((r) => r.m.beat).length;
    }
    return st;
  }
  function slLine(m) {
    const ids = [...m.players].sort((a, b) => (m.places?.[a] ?? 9) - (m.places?.[b] ?? 9)), cats = slCats(m);
    return `<ol class="res sl-res">${ids.map((id) => `<li class="${(m.winners || []).includes(id) || m.beat ? "win" : ""}">${slav(id)}<span class="nm">${esc(slnm(id, m))}</span><b>${m.totals?.[id] ?? "–"}</b>${m.points?.[id] ? slBar(cats, m.points[id]) : ""}</li>`).join("")}</ol>${m.auto != null ? `<p class="others">${SL[m.kind].bot}: ${m.auto} Punkte, ${m.beat ? "besiegt" : "verloren"}</p>` : ""}`;
  }
  var slRun = () => {
    const d = draft.get(slK().dkey);
    return d ? `<section class="panel sl-run"><span>${d.id ? "Eine Partie wird gerade bearbeitet." : `Offene Wertung: ${esc(d.players.map((id) => slnm(id)).join(", "))}`}</span><button class="btn btn-primary sm" type="button" data-new>Weiter</button></section>` : "";
  };
  function slDash(el, ctx) {
    const K = slK(), fl = slView.kind === "fluegel", ms = slList(), st = slStats(ms), solo = slView.mode === "solo", cats = slUsed(ms);
    const T = (title, key, fmt, o = {}) => {
      const r = top(st, key, o);
      return r || !o.opt ? statTile(title, r ? fmt(r.value) : "–", r ? whoList(slg, r.who) : '<span class="muted">noch niemand</span>', tileNote(st, key, o.note)) : "";
    };
    const pos = (k, note) => ({ filter: (s) => s[k] > 0, note }), one = "in einer Partie";
    let rec = null;
    ms.forEach((m) => m.players.forEach((id) => {
      if (m.points?.[id] && (!rec || m.totals[id] > rec.t)) rec = { t: m.totals[id], id, m };
    }));
    el.innerHTML = `${slFilter()}${rulesPanel(slg, slView.kind)}${slRun()}
    ${ms.length ? `<section class="panel sl-rec"><div class="sl-recart">${slArt(rec.m.kind, slCats(rec.m), rec.m.points[rec.id])}</div><div><h2 class="panel-title">Rekord</h2><b>${rec.t}</b><p>${slav(rec.id, "dot")}<span>${esc(slnm(rec.id, rec.m))}<small>${fmtDate(rec.m.date)}</small></span></p></div></section>
    <div class="stats-grid">${[
      ...solo ? [T(`${K.bot} besiegt`, "beat", (v) => `${v}×`, pos("beat")), T("Meiste Solo-Partien", "games", (v) => v)] : [T("Meiste Siege", "wins", (v) => v, pos("wins")), T("Beste Siegquote", "rate", fmtPct, { min: 3, note: "ab 3 Partien" })],
      T("Bester Schnitt", "avg", (v) => fmtNum(v)),
      T("100er-Club", "c100", (v) => `${v}×`, pos("c100", "Partien ab 100 Punkten")),
      ...fl ? [T("Wertvollste Vögel", "b_voegel", (v) => v, pos("b_voegel", one)), T("Meiste Eier", "b_eier", (v) => v, pos("b_eier", one)), T("Größter Vogelschwarm", "b_unter", (v) => v, pos("b_unter", "Karten unter Vögeln")), T("Zieljäger", "b_ziele", (v) => v, pos("b_ziele", "Punkte aus Rundenzielen"))] : [T("Wertvollste Fische", "b_fische", (v) => v, pos("b_fische", one)), T("Meiste Schwärme", "swarms", (v) => v, pos("swarms", one)), T("Größter Hunger", "b_gefressen", (v) => v, pos("b_gefressen", "gefressene Fische")), T("Erfolgreichste Wochen", "b_erfolge", (v) => v, pos("b_erfolge", "Punkte aus Wochenerfolgen")), T("Volle Riffe", "reefs", (v) => v, { ...pos("reefs"), opt: true })]
    ].join("")}</div>
    <section class="panel"><h2 class="panel-title">Wer punktet womit?</h2>${qualOnly(st, `<ul class="hm-mix">${[...qual(st)].sort((a, b) => b.avg - a.avg).map((s) => `<li><span class="who">${slav(s.id)}${esc(s.name)}</span><b>Ø ${fmtNum(s.avg)}</b>${slBar(cats, s.cat)}</li>`).join("")}</ul>${slLegend(cats)}`)}</section>
    <section class="panel"><h2 class="panel-title">Zuletzt gespielt</h2>${[...ms].reverse().slice(0, 3).map((m) => `<div class="mini-hist"><span class="hist-date">${fmtDate(m.date)}</span>${slLine(m)}</div>`).join("")}<button class="btn btn-ghost wide" type="button" data-all>Alle Partien</button></section>` : `<div class="empty-state panel"><p>Noch keine Partie ${K.name}${solo ? " allein" : ""} eingetragen.</p><button class="btn btn-primary" type="button" data-new>Partie eintragen</button></div>`}`;
    slBind(el, () => slDash(el, ctx));
    $$("[data-new]", el).forEach((b) => b.onclick = () => ctx.go("neu"));
    if (ms.length) $("[data-all]", el).onclick = () => ctx.go("verlauf");
  }
  function slStat(el, ctx) {
    const ms = slList(), st = slStats(ms).sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0)), solo = slView.mode === "solo", K = slK();
    if (!ms.length) {
      el.innerHTML = `${slFilter()}<div class="empty-state panel"><p>Für ${K.name}${solo ? " allein" : ""} gibt es noch keine Partien.</p></div>`;
      return slBind(el, () => slStat(el, ctx));
    }
    const cats = slUsed(ms), num = (v) => fmtNum(v), Q = qual(st);
    const cols = [{ key: "games", label: "Partien" }, ...solo ? [{ key: "beat", label: `${K.bot} besiegt` }] : [{ key: "wins", label: "Siege" }, { key: "rate", label: "Quote", fmt: fmtPct }], { key: "avg", label: "Ø Punkte", fmt: num }, { key: "best", label: "Rekord" }, { key: "worst", label: "Tiefstwert" }];
    const max = Object.fromEntries(cats.map((c) => [c.key, Math.max(...Q.map((s) => s.cat[c.key] ?? -99))]));
    const bar = (l, val, note, o = {}) => barChart([...l].sort((a, b) => val(b) - val(a)).map((s) => ({ label: s.name, value: val(s), icon: slav(s.id), color: slg.colorOf(s.id), note: note ? note(s) : "" })), { digits: 1, ...o });
    const streaks = st.filter((s) => s.streak);
    const more = `<h3 class="sub-h">Punkte im Verlauf</h3>${trendChart(slg, ms, (m, id) => m.totals?.[id], { colors: (id) => slg.colorOf(id), label: "Punkte" })}
      <h3 class="sub-h">Rekorde je Bereich</h3><ul class="kings">${cats.map((c) => {
      const v = Math.max(...st.map((s) => s.catBest[c.key])), l = st.filter((s) => s.catBest[c.key] === v);
      return `<li><i class="sl-dot" style="background:${c.c}"></i><span class="k-cat">${c.name}</span>${v > 0 ? `${l.slice(0, 3).map((s) => `<span class="who">${slav(s.id)}${esc(s.name)}</span>`).join("")}<b>${v}</b>` : '<span class="muted">noch niemand</span>'}</li>`;
    }).join("")}</ul>
      ${solo ? "" : `${streaks.length ? `<h3 class="sub-h">Längste Siegesserie</h3>${bar(streaks, (s) => s.streak, (s) => s.current ? `aktuell ${s.current}` : "", { digits: 0 })}` : ""}<h3 class="sub-h">Kopf an Kopf</h3><div id="h2h"></div>`}`;
    el.innerHTML = `${slFilter()}<section class="panel"><h2 class="panel-title">Rangliste</h2>${leaderboard(slg, st, cols, { sort: solo ? "avg" : "wins" })}</section>
    <section class="panel"><h2 class="panel-title">Ø Punkte je Bereich</h2>${qualOnly(st, `<div class="sl-fans">${Q.map((s) => `<figure>${slArt(slView.kind, cats, Object.fromEntries(cats.map((c) => [c.key, s.cat[c.key] || 0])))}<figcaption>${slav(s.id)}<span>${esc(s.name)}</span><b>${num(s.avg)}</b></figcaption></figure>`).join("")}</div><div class="table-wrap"><table class="lb sl-t"><thead><tr><th class="l">Bereich</th>${Q.map((s) => `<th>${esc(s.name)}</th>`).join("")}</tr></thead><tbody>${cats.map((c) => `<tr><td class="l"><i class="sl-dot" style="background:${c.c}"></i>${c.name}</td>${Q.map((s) => `<td>${s.cat[c.key] != null && s.cat[c.key] === max[c.key] && Q.length > 1 ? `<b>${num(s.cat[c.key])}</b>` : num(s.cat[c.key])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`)}</section>
    <section class="panel">${details("Mehr Statistiken", more)}</section>`;
    slBind(el, () => slStat(el, ctx));
    const h = $("#h2h", el);
    if (h) h2hBlock(h, slg, ms.map((m) => ({ ...m, totals: null })));
  }
  function slHist(el, ctx) {
    historyList(el, ctx, { matches: slAll(), line: slLine, onEdit: async (m) => {
      const key = SL[m.kind].dkey;
      if (draft.get(key) && !await confirmBox("Es gibt noch eine offene Wertung. Verwerfen und diese Partie bearbeiten?", { ok: "Verwerfen", danger: true })) return;
      const c = JSON.parse(JSON.stringify(m));
      draft.set(key, { id: m.id, created: m.created, kind: m.kind, date: m.date, mode: m.mode || "multi", side: m.side, ext: c.ext || {}, players: m.players, cur: m.players[0], auto: m.auto ?? null, z: Object.fromEntries(m.players.map((id) => [id, c.goals?.[id] || []])), s: Object.fromEntries(m.players.map((id) => [id, { ...slBlank(), ...c.scores?.[id] }])) });
      ctx.go("neu");
    } });
  }
  slg.tabs = { dashboard: slDash, neu: slNeu, statistik: slStat, verlauf: slHist };
  var schlag_default = slg;

  // js/games/registry.js
  var GAMES = [floriferous_default, herbaceous_default, harmonies_default, voegel_default, schlag_default, skyjo_default, flip7_default, feuilles_default, virus_default, dog_default, wizard_default, dominion_default, catan_default, schiffe_default, karten_default, ligretto_default, carcassonne_default, sudoku_default, quiz_default, wordle_default, duell_default];
  var gameById = (id) => GAMES.find((g2) => g2.id === id);

  // js/global.js
  var COLS = ["#2F6FC4", "#D2408A", "#2E8B57", "#E67E22", "#7D3C98", "#C0392B", "#14708C", "#B8860B", "#5D6D7E", "#8E44AD", "#16A085", "#A0522D"];
  var colorOf = (id) => {
    const i = playersByCreated().findIndex((p) => p.id === id);
    return COLS[(i < 0 ? 0 : i) % COLS.length];
  };
  var initial = (id, name, size = "mini") => `<span class="av av-${size} gl-av" style="--c:${colorOf(id)}" aria-hidden="true">${esc((name || "?").trim().charAt(0).toUpperCase())}</span>`;
  var who = (s) => `<span class="who">${initial(s.id, s.name)}${esc(s.name)}</span>`;
  var WD = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
  var MON = ["Jan", "Feb", "M\xE4r", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
  var day = (iso) => {
    const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  function renderGlobal(app2, GAMES2, backIcon2) {
    var _a, _b;
    const ms = store.matches.filter((m) => GAMES2.some((g2) => g2.id === m.game));
    const gName = (id) => GAMES2.find((g2) => g2.id === id)?.name || id;
    const gDot = (id) => GAMES2.find((g2) => g2.id === id)?.dot || "#888";
    const P = /* @__PURE__ */ new Map();
    for (const m of ms) for (const pid of m.players || []) {
      if (!P.has(pid)) P.set(pid, { id: pid, name: playerName(pid, m), games: 0, decided: 0, wins: 0, byGame: {}, dates: /* @__PURE__ */ new Set(), mates: {} });
      // Sudoku, Quiz und Wordle haben keinen Gegner: zählen als gespielt, aber nicht als Sieg oder Niederlage
      const solo1 = m.game === "sudoku" || m.game === "quiz" || m.game === "wordle";
      const s = P.get(pid), won = !solo1 && (m.winners || []).includes(pid), hasWinner = !solo1 && (m.winners || []).length > 0;
      s.games++;
      if (hasWinner) s.decided++;
      if (won) s.wins++;
      s.dates.add(String(m.date).slice(0, 10));
      const bg = (_a = s.byGame)[_b = m.game] || (_a[_b] = { games: 0, decided: 0, wins: 0 });
      bg.games++;
      if (hasWinner) bg.decided++;
      if (won) bg.wins++;
      for (const o of m.players) if (o !== pid) s.mates[o] = (s.mates[o] || 0) + 1;
    }
    const st = [...P.values()].map((s) => {
      const gs = Object.entries(s.byGame);
      const fav = gs.sort((a, b) => b[1].games - a[1].games)[0];
      const best = gs.filter(([, v]) => v.decided >= 5).sort((a, b) => b[1].wins / b[1].decided - a[1].wins / a[1].decided)[0];
      return { ...s, rate: s.decided ? s.wins / s.decided : null, variety: gs.length, nights: s.dates.size, fav: fav?.[0], favN: fav?.[1].games, best: best?.[0], bestRate: best ? best[1].wins / best[1].decided : null };
    });
    const byDate = {};
    ms.forEach((m) => {
      const d = String(m.date).slice(0, 10);
      (byDate[d] || (byDate[d] = [])).push(m);
    });
    const dates = Object.keys(byDate).sort();
    const longest = dates.reduce((a, d) => !a || byDate[d].length > byDate[a].length ? d : a, null);
    const wd = Array(7).fill(0);
    dates.forEach((d) => wd[day(d).getDay()]++);
    const topWd = wd.indexOf(Math.max(...wd));
    const months = {};
    ms.forEach((m) => {
      const k = String(m.date).slice(0, 7);
      months[k] = (months[k] || 0) + 1;
    });
    const mKeys = Object.keys(months).sort().slice(-12);
    const perGame = GAMES2.map((g2) => {
      const gm = ms.filter((m) => m.game === g2.id);
      const wins = {};
      gm.forEach((m) => (m.winners || []).forEach((w) => wins[w] = (wins[w] || 0) + 1));
      const top2 = Object.entries(wins).sort((a, b) => b[1] - a[1]);
      const kings = top2.filter(([, n]) => n === top2[0]?.[1]).map(([id]) => ({ id, name: playerName(id, gm.find((m) => m.players.includes(id))) }));
      return { g: g2, n: gm.length, kings, kingWins: top2[0]?.[1] || 0, players: new Set(gm.flatMap((m) => m.players)).size };
    }).filter((x) => x.n).sort((a, b) => b.n - a.n);
    const pairs = {};
    ms.forEach((m) => {
      const ps = [...m.players || []].sort();
      for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
        const k = ps[i] + "|" + ps[j];
        pairs[k] = (pairs[k] || 0) + 1;
      }
    });
    const topPairs = Object.entries(pairs).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => {
      const [a, b] = k.split("|");
      const m = ms.find((x) => x.players.includes(a));
      const m2 = ms.find((x) => x.players.includes(b));
      return { a: { id: a, name: playerName(a, m) }, b: { id: b, name: playerName(b, m2) }, n };
    });
    const tile = (title, val, w = "", note = "") => `<article class="stat"><h3>${esc(title)}</h3><p class="stat-val">${val}</p>${w ? `<p class="stat-who">${w}</p>` : ""}${note ? `<p class="stat-note">${note}</p>` : ""}</article>`;
    const topBy = (key, filter = () => true, low = false) => {
      const l = st.filter((s) => filter(s) && s[key] != null);
      if (!l.length) return null;
      const v = low ? Math.min(...l.map((s) => s[key])) : Math.max(...l.map((s) => s[key]));
      return { v, w: l.filter((s) => s[key] === v) };
    };
    const T = (title, key, fmt, filter, note) => {
      const r = topBy(key, filter);
      return tile(title, r ? fmt(r.v) : "\u2013", r ? r.w.map(who).join("") : '<span class="muted">noch niemand</span>', note);
    };
    // Über alle Spiele: ab 10 Partien, bei Vielspielern bis 25
    const minAll = Math.max(10, Math.min(25, Math.ceil(Math.max(0, ...st.map((s) => s.decided)) / 4)));
    const sorted = [...st].sort((a, b) => b.wins - a.wins || (b.rate ?? 0) - (a.rate ?? 0) || b.games - a.games);
    const gamesUsed = GAMES2.filter((g2) => ms.some((m) => m.game === g2.id));
    const maxCell = Math.max(1, ...st.flatMap((s) => Object.values(s.byGame).map((v) => v.games)));
    const matrix = `<div class="table-wrap"><table class="lb gl-matrix"><thead><tr><th class="l">Spieler</th>${gamesUsed.map((g2) => `<th title="${esc(g2.name)}"><span class="gl-gdot" style="background:${g2.dot}"></span><span class="gl-gn">${esc(g2.name)}</span></th>`).join("")}</tr></thead>
    <tbody>${sorted.map((s) => `<tr><td class="l">${initial(s.id, s.name)}<span class="nm">${esc(s.name)}</span></td>${gamesUsed.map((g2) => {
      const v = s.byGame[g2.id];
      if (!v) return '<td class="gl-empty">\xB7</td>';
      const a = 0.12 + 0.6 * (v.games / maxCell);
      return `<td style="background:rgba(28,27,25,${a.toFixed(2)});color:${a > 0.45 ? "#fff" : "inherit"}" title="${esc(s.name)} \xB7 ${esc(g2.name)}: ${v.games} Partien, ${v.wins} Siege">${v.games}${v.decided >= 3 ? `<small>${Math.round(v.wins / v.decided * 100)}%</small>` : ""}</td>`;
    }).join("")}</tr>`).join("")}</tbody></table></div>
    <p class="hint">Zahl = Partien, darunter die Siegquote (ab 3 Partien). Je dunkler, desto \xF6fter gespielt.</p>`;
    app2.innerHTML = `
  <header class="hub-top">
    <a class="icon-btn" href="#/" aria-label="Zur\xFCck zur Spielauswahl">${backIcon2}</a>
    <h1 class="hub-title">Gesamtstatistik</h1>
    <span></span>
  </header>
  <main class="hub-main gl">
    ${!ms.length ? '<p class="empty">Sobald Partien eingetragen sind, gibt es hier den \xDCberblick \xFCber alle Spiele.</p>' : `
    <section class="gl-hero">
      <div><b>${ms.length}</b><span>${ms.length === 1 ? "Partie" : "Partien"}</span></div>
      <div><b>${dates.length}</b><span>${dates.length === 1 ? "Spieleabend" : "Spieleabende"}</span></div>
      <div><b>${gamesUsed.length}</b><span>von ${GAMES2.length} Spielen</span></div>
      <div><b>${st.length}</b><span>Spieler</span></div>
    </section>

    <h2 class="gl-h">Bestenliste \xFCber alle Spiele</h2>
    <div class="stats-grid">
      ${T("Meiste Siege", "wins", (v) => v)}
      ${T("Beste Siegquote", "rate", fmtPct, (s) => s.decided >= minAll, `ab ${minAll} Partien mit Sieger`)}
      ${T("Meiste Partien", "games", (v) => v)}
      ${T("Allrounder", "variety", (v) => plural(v, "Spiel", "Spiele"), () => true, "die meisten verschiedenen Spiele")}
      ${T("Treueste Seele", "nights", (v) => plural(v, "Abend", "Abende"), () => true, "an den meisten Spieleabenden dabei")}
      ${tile("L\xE4ngster Abend", longest ? `${byDate[longest].length} Partien` : "\u2013", longest ? fmtDate(longest) : "", longest ? [...new Set(byDate[longest].map((m) => gName(m.game)))].join(", ") : "")}
      ${tile("Lieblingstag", dates.length ? WD[topWd] : "\u2013", "", dates.length ? `${wd[topWd]} von ${dates.length} Abenden` : "")}
      ${tile("\xD8 Partien pro Abend", dates.length ? fmtNum(ms.length / dates.length) : "\u2013")}
    </div>

    <section class="panel"><h2 class="panel-title">Rangliste</h2>
      <div class="table-wrap"><table class="lb"><thead><tr><th class="l">Spieler</th><th>Partien</th><th>Siege</th><th>Quote</th><th>Spiele</th></tr></thead>
      <tbody>${sorted.map((s, i) => `<tr><td class="l"><span class="rank">${i + 1}</span>${initial(s.id, s.name)}<span class="nm">${esc(s.name)}</span></td><td>${s.games}</td><td>${s.wins}</td><td>${s.decided < minAll ? '<span class="muted">\u2013</span>' : fmtPct(s.rate)}</td><td>${s.variety}</td></tr>`).join("")}</tbody></table></div>
      <p class="hint">Siegquote z\xE4hlt nur Partien mit Sieger (ohne Solo-Partien und abgebrochene) und erscheint ab ${minAll} Partien.</p>
    </section>

    <section class="panel"><h2 class="panel-title">Lieblings- und Paradespiele</h2>
      <ul class="kings gl-fav">${sorted.map((s) => `<li>${who(s)}<span class="gl-fv"><small>spielt am liebsten</small>${s.fav ? `${esc(gName(s.fav))} <span class="muted">(${s.favN}\xD7)</span>` : "\u2013"}</span><span class="gl-fv"><small>gewinnt am ehesten</small>${s.best ? `${esc(gName(s.best))} <span class="muted">${fmtPct(s.bestRate)}</span>` : '<span class="muted">noch offen</span>'}</span></li>`).join("")}</ul>
      <p class="hint">\u201EGewinnt am ehesten\u201C: h\xF6chste Siegquote in einem Spiel mit mindestens 5 Partien.</p>
    </section>

    <section class="panel"><h2 class="panel-title">Wer regiert welches Spiel?</h2>
      <ul class="kings gl-kings">${perGame.map((x) => `<li><span class="gl-gdot" style="background:${gDot(x.g.id)}"></span><span class="k-cat">${esc(x.g.name)}</span>${x.kings.length ? `${x.kings.map(who).join(" ")}<b>${plural(x.kingWins, "Sieg", "Siege")}</b>` : '<span class="muted">nur Solo-Partien</span>'}</li>`).join("")}</ul>
    </section>

    <section class="panel"><h2 class="panel-title">Partien je Spiel</h2>
      ${barChart(perGame.map((x) => ({ label: x.g.name, value: x.n, color: x.g.dot, note: `${x.players} Spieler` })), { digits: 0 })}
    </section>

    <section class="panel">${details("Mehr Statistiken", `
      <h3 class="sub-h">Partien pro Monat</h3>${barChart(mKeys.map((k) => ({ label: `${MON[+k.slice(5, 7) - 1]} ${k.slice(2, 4)}`, value: months[k], color: "var(--ink)" })), { digits: 0 })}
      <h3 class="sub-h">Spieleabende nach Wochentag</h3>${barChart([1, 2, 3, 4, 5, 6, 0].map((i) => ({ label: WD[i], value: wd[i], color: "var(--ink)" })).filter((x) => x.value), { digits: 0 })}
      <h3 class="sub-h">Wer spielt was?</h3>${matrix}
      <h3 class="sub-h">Unzertrennlich \u2013 die meisten gemeinsamen Partien</h3><ul class="kings">${topPairs.map((x) => `<li>${who(x.a)}<span class="muted">&amp;</span>${who(x.b)}<b class="gl-right">${x.n}\xD7</b></li>`).join("") || '<li class="muted">Noch keine gemeinsamen Partien.</li>'}</ul>
      <h3 class="sub-h">Siege insgesamt</h3>${barChart(sorted.filter((s) => s.wins).map((s) => ({ label: s.name, value: s.wins, icon: initial(s.id, s.name), color: colorOf(s.id), note: `${s.games} Partien` })), { digits: 0 })}
    `)}</section>`}
  </main>`;
  }

  // js/app.js
  var app;
  var APP_VERSION = "4.5";
  var TABS = [["dashboard", "Dashboard"], ["neu", "Neues Spiel"], ["statistik", "Statistik"], ["verlauf", "Verlauf"]];
  var current = null;
  function parse() {
    const h = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
    if (h[0] === "g" && gameById(h[1])) return { view: "game", game: h[1], tab: h[2] === "einstellungen" || TABS.some(([t]) => t === h[2]) ? h[2] : "dashboard" };
    if (h[0] === "einstellungen") return { view: "settings" };
    if (h[0] === "gesamt") return { view: "global" };
    return { view: "hub" };
  }
  var go = (hash) => {
    if (location.hash === hash) render();
    else location.hash = hash;
  };
  window.addEventListener("hashchange", () => render());
  async function start() {
    if (!savedPassword()) return renderLogin();
    try {
      app.innerHTML = loadingScreen();
      await load();
      render();
    } catch (e) {
      if (e.code === "auth") {
        forget();
        renderLogin("Das gespeicherte Passwort stimmt nicht mehr.");
      } else app.innerHTML = errorScreen(e.message);
    }
  }
  function render() {
    if (!store.loaded) return start();
    const r = parse();
    window.scrollTo(0, 0);
    if (r.view === "game") return renderGame(r.game, r.tab);
    setTheme(null);
    if (r.view === "settings") return renderSettings();
    if (r.view === "global") return renderGlobal(app, GAMES, backIcon);
    renderHub();
  }
  function setTheme(game) {
    document.body.className = game ? `theme ${game.theme}` : "hub";
    delete document.body.dataset.variant;
    document.title = game ? `${game.name} \xB7 KahloGames` : "KahloGames";
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.content = game?.themeColor || "#ECE9E2";
  }
  function renderLogin(msg = "") {
    setTheme(null);
    app.innerHTML = `
  <main class="login">
    <h1 class="wordmark" aria-label="KahloGames">Kahlo<span>Games</span></h1>
    <div class="dots" aria-hidden="true">${GAMES.map((g2) => `<i style="background:${g2.dot}"></i>`).join("")}</div>
    <form class="login-form" id="loginForm">
      <label for="pw">Passwort</label>
      <div class="login-row">
        <input id="pw" type="password" autocomplete="current-password" required>
        <button class="btn btn-ink" type="submit">Weiter</button>
      </div>
      <p class="login-msg" id="loginMsg" role="alert">${esc(msg)}</p>
    </form>
    ${demo ? '<p class="demo-note">Demo-Modus: Daten bleiben nur auf diesem Ger\xE4t, bis die Google-Tabelle verbunden ist.</p>' : ""}
  </main>`;
    $("#loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = e.submitter;
      btn.disabled = true;
      try {
        await login($("#pw").value);
        await start();
      } catch (err) {
        $("#loginMsg").textContent = err.code === "auth" ? "Das Passwort stimmt nicht." : err.message;
        btn.disabled = false;
        $("#pw").select();
      }
    });
    setTimeout(() => $("#pw")?.focus(), 50);
  }
  var loadingScreen = () => `<main class="login"><h1 class="wordmark">Kahlo<span>Games</span></h1><p class="loading">Lade Daten \u2026</p></main>`;
  var errorScreen = (m) => `<main class="login"><h1 class="wordmark">Kahlo<span>Games</span></h1><p class="login-msg">${esc(m)}</p><button class="btn btn-ink" onclick="location.reload()">Erneut versuchen</button></main>`;
  var SORTS = [["partien", "Partien"], ["spieler", "Spieler"], ["zuletzt", "Zuletzt"], ["az", "A\u2013Z"]];
  var SORT_KEY = "kg.hubSort";
  var getSort = () => {
    try {
      const v = localStorage.getItem(SORT_KEY);
      if (SORTS.some(([k]) => k === v)) return v;
    } catch {
    }
    return "partien";
  };
  function renderHub() {
    const sort = getSort();
    const info = GAMES.map((g2) => {
      const ms = matchesOf(g2.id);
      return { g: g2, ms, n: ms.length, players: new Set(ms.flatMap((m) => m.players || [])).size, last: ms.length ? String(ms[ms.length - 1].date) : "" };
    });
    const byName = (a, b) => a.g.name.localeCompare(b.g.name, "de");
    const cmp = {
      partien: (a, b) => b.n - a.n || byName(a, b),
      spieler: (a, b) => b.players - a.players || b.n - a.n || byName(a, b),
      zuletzt: (a, b) => b.last.localeCompare(a.last) || byName(a, b),
      az: byName
    }[sort];
    info.sort(cmp);
    const meta = (x) => {
      if (!x.n) return "Noch keine Partie";
      const last = `zuletzt ${fmtDate(x.last, { day: "2-digit", month: "2-digit" })}`;
      if (sort === "spieler") return `${plural(x.players, "Spieler", "Spieler")} \xB7 ${plural(x.n, "Partie", "Partien")}`;
      return `${plural(x.n, "Partie", "Partien")} \xB7 ${last}`;
    };
    app.innerHTML = `
  <header class="hub-top">
    <h1 class="wordmark small">Kahlo<span>Games</span></h1>
    <div class="hub-right"><span class="ver" title="Version der App">v${APP_VERSION}</span><a class="icon-btn" href="#/gesamt" aria-label="Gesamtstatistik" title="Gesamtstatistik">${chartIcon}</a><a class="icon-btn" href="#/einstellungen" aria-label="Einstellungen">${gearIcon}</a></div>
  </header>
  <main class="hub-main">
    <h2 class="hub-q">Was habt ihr gespielt?</h2>
    <div class="hub-sort" role="group" aria-label="Sortieren nach"><span>Sortiert nach</span>${SORTS.map(([k, l]) => `<button type="button" data-sort="${k}" aria-pressed="${k === sort}">${l}</button>`).join("")}</div>
    <div class="tiles">
      ${info.map((x) => `<a class="tile tile-${x.g.id}" href="#/g/${x.g.id}">
          <div class="tile-logo">${x.g.logo()}</div>
          <div class="tile-meta"><b>${esc(x.g.name)}</b><span>${meta(x)}</span></div>
        </a>`).join("")}
    </div>
    ${store.matches.length ? `<a class="gl-card" href="#/gesamt"><span class="gl-card-ic">${chartIcon}</span><span><b>Gesamtstatistik</b><small>${plural(store.matches.length, "Partie", "Partien")} \xB7 alle Spiele und Spieler im Vergleich</small></span><span class="chev">${backIcon}</span></a>` : ""}
    ${demo ? '<p class="demo-note">Demo-Modus \u2013 noch nicht mit Google Sheets verbunden.</p>' : ""}
  </main>`;
    $$("[data-sort]").forEach((b) => b.addEventListener("click", () => {
      try {
        localStorage.setItem(SORT_KEY, b.dataset.sort);
      } catch {
      }
      renderHub();
    }));
  }
  var gearIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>`;
  var chartIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 20h16"/><path d="M7 16v-5"/><path d="M12 16V6"/><path d="M17 16v-8"/></svg>`;
  var backIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>`;
  function renderSettings() {
    const ps = playersByCreated();
    app.innerHTML = `
  <header class="hub-top">
    <a class="icon-btn" href="#/" aria-label="Zur\xFCck zur Spielauswahl">${backIcon}</a>
    <h1 class="hub-title">Einstellungen</h1>
    <span></span>
  </header>
  <main class="hub-main narrow">
    <section class="s-block">
      <h2>Spieler</h2>
      <form class="add-row" id="addP">
        <input id="newP" placeholder="Name" maxlength="24" autocomplete="off" aria-label="Name des neuen Spielers">
        <button class="btn btn-ink" type="submit">Hinzuf\xFCgen</button>
      </form>
      ${ps.length ? `<ul class="plist">${ps.map((p) => {
      const n = store.matches.filter((m) => (m.players || []).includes(p.id)).length;
      return `<li><button type="button" class="prow" data-id="${p.id}"><span class="pname">${esc(p.name)}${nameBadges(p, "in-list")}</span><span class="pmeta">${plural(n, "Partie", "Partien")}</span><span class="chev">${backIcon}</span></button></li>`;
    }).join("")}</ul>` : '<p class="empty">Noch keine Spieler. Leg oben den ersten an.</p>'}
    </section>
    <section class="s-block">
      <p class="muted small">${demo ? "Demo-Modus: Die Daten liegen nur in diesem Browser." : "Verbunden mit Google Sheets."} Die Symbole der Spieler stellst du im jeweiligen Spiel \xFCber das Zahnrad ein.</p>
    </section>
  </main>`;
    $("#addP").addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = $("#newP").value.trim();
      if (!name) return;
      try {
        await addPlayer(name);
        toast(`<b>${esc(name)}</b> ist dabei.`);
        renderSettings();
      } catch (err) {
        toast(esc(err.message));
      }
    });
    $$(".prow").forEach((b) => b.addEventListener("click", () => editPlayer(b.dataset.id)));
  }
  async function editPlayer(id) {
    const p = store.players.find((x) => x.id === id);
    if (!p) return;
    await modal({
      title: p.name,
      body: `<label class="field"><span>Name</span><input id="pName" value="${esc(p.name)}" maxlength="24"></label>
      <label class="tick prem-tick"><input type="checkbox" id="pPrem" ${isPremium(p) ? "checked" : ""}><span>${kBadge()} Premium: steht beim Ausw\xE4hlen immer oben, alle anderen unter \u201EWeitere Spieler\u201C</span></label>
      <label class="tick prem-tick"><input type="checkbox" id="pHeart" ${hasHeart(p) ? "checked" : ""}><span>${heartBadge()} Herzchen hinter dem Namen</span></label>`,
      actions: [
        { label: "L\xF6schen", danger: true, handler: async () => {
          await removePlayer(p);
          return true;
        } },
        { label: "Abbrechen", value: false },
        { label: "Speichern", primary: true, handler: async (w) => {
          const name = $("#pName", w).value.trim();
          if (!name) return false;
          const prem = $("#pPrem", w).checked, heart = $("#pHeart", w).checked;
          const lk = { ...p.looks || {}, ...prem !== isPremium(p) ? { premium: prem } : {}, ...heart !== hasHeart(p) ? { heart } : {} };
          try {
            await updatePlayer({ id: p.id, name, ...prem !== isPremium(p) || heart !== hasHeart(p) ? { looks: lk } : {} });
            toast("Gespeichert.");
          } catch (e) {
            toast(esc(e.message));
            return false;
          }
          return true;
        } }
      ]
    });
    renderSettings();
  }
  async function removePlayer(p) {
    const pw2 = await modal({
      title: `${p.name} l\xF6schen?`,
      body: `<p>Zum L\xF6schen brauchst du das L\xF6sch-Passwort. Wende dich an Livius.</p>
      <label class="field"><span>L\xF6sch-Passwort</span><input id="pw2" type="password" autocomplete="off"></label>
      <p class="muted small">Bisherige Partien bleiben im Verlauf erhalten.</p>`,
      actions: [{ label: "Abbrechen", value: null }, { label: "Endg\xFCltig l\xF6schen", danger: true, handler: (w) => $("#pw2", w).value || false }]
    });
    if (!pw2) return;
    try {
      await deletePlayer(p.id, pw2);
      toast(`${esc(p.name)} wurde gel\xF6scht.`);
    } catch (e) {
      toast(e.code === "auth2" ? "Falsches L\xF6sch-Passwort. Wende dich an Livius." : esc(e.message));
    }
  }
  function renderGame(id, tab) {
    const g2 = gameById(id);
    setTheme(g2);
    current = { game: g2, tab };
    app.innerHTML = `
  <div class="g-shell">
    ${g2.decor ? g2.decor() : ""}
    <header class="g-top">
      <div class="g-actions"><a class="g-back" href="#/" aria-label="Zur Spielauswahl">${gridIcon}<span>Spiele</span></a><a class="g-gear" href="#/g/${id}/einstellungen" aria-label="Einstellungen f\xFCr ${esc(g2.name)}" ${tab === "einstellungen" ? 'aria-current="page"' : ""}>${gearIcon}</a></div>
      ${g2.header()}
    </header>
    <nav class="g-tabs" aria-label="Bereiche">${TABS.map(([t, l]) => `<a class="g-tab" href="#/g/${id}/${t}" ${t === tab ? 'aria-current="page"' : ""}>${g2.tabIcon ? g2.tabIcon(t) : ""}<span>${l}</span></a>`).join("")}</nav>
    <main class="g-main" id="gMain"></main>
  </div>`;
    const ctx = { game: g2, go: (t) => go(`#/g/${id}/${t}`), rerender: () => {
      const o = $("#gMain"), n = o.cloneNode(false);
      o.replaceWith(n);
      g2.tabs[tab](n, ctx);
    } };
    if (tab === "einstellungen") return gameSettings($("#gMain"), g2);
    g2.tabs[tab]($("#gMain"), ctx);
  }
  function gameSettings(el, g2) {
    const ps = playersByCreated();
    el.innerHTML = `<section class="panel"><h2 class="panel-title">Spieler-Symbole in ${esc(g2.name)}</h2>
    <p class="hint">Tippe auf einen Spieler, um sein Symbol f\xFCr dieses Spiel zu \xE4ndern. Neue Spieler legst du \xFCber das Zahnrad auf der Startseite an.</p>
    ${ps.length ? `<ul class="icon-list">${ps.map((p) => `<li><button type="button" class="icon-row" data-id="${p.id}">${g2.avatar(p, "big")}<span class="pname">${esc(p.name)}</span><span class="chev">${backIcon}</span></button></li>`).join("")}</ul>` : '<p class="empty">Noch keine Spieler angelegt.</p>'}
  </section>`;
    $$(".icon-row", el).forEach((b) => b.addEventListener("click", () => pickIcon(g2, b.dataset.id, el)));
  }
  async function pickIcon(g2, id, el) {
    const p = store.players.find((x) => x.id === id);
    if (!p) return;
    let looks = JSON.parse(JSON.stringify(p.looks || {}));
    const others = store.players.filter((x) => x.id !== id);
    await modal({
      title: `${p.name} in ${g2.name}`,
      cls: "icon-modal",
      body: '<div class="look-ed"></div>',
      onMount: (w) => {
        const box = $(".look-ed", w);
        if (g2.lookEditor) return g2.lookEditor(box, p, looks, (l) => looks = l);
        const pal = g2.icons.pal;
        const draw = () => {
          const cur = looks[g2.id]?.i ?? pal.indexOf(g2.icons.current(p));
          box.innerHTML = `<div class="icon-grid">${pal.map((x, i) => {
            const taken = others.filter((o) => pal.indexOf(g2.icons.current(o)) === i).map((o) => o.name);
            return `<button type="button" class="icon-opt ${i === cur ? "on" : ""}" data-i="${i}" title="${esc(x.n != null && typeof x.n === "string" ? x.n : "")}"><span class="av av-big">${g2.icons.render(x)}</span>${taken.length ? `<small>${esc(taken.join(", "))}</small>` : "<small>&nbsp;</small>"}</button>`;
          }).join("")}</div><p class="hint">Unter einem Symbol steht, wer es gerade hat.</p>`;
        };
        draw();
        box.addEventListener("click", (e) => {
          const b = e.target.closest(".icon-opt");
          if (!b) return;
          looks = { ...looks, [g2.id]: { i: +b.dataset.i } };
          draw();
        });
      },
      actions: [{ label: "Abbrechen", value: false }, { label: "Speichern", primary: true, handler: async () => {
        try {
          await updatePlayer({ id: p.id, looks });
          toast("Symbol gespeichert.");
        } catch (e) {
          toast(esc(e.message));
          return false;
        }
        return true;
      } }]
    });
    gameSettings(el, g2);
  }
  var gridIcon = `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="2.5" width="6" height="6" rx="1.5"/><rect x="11.5" y="2.5" width="6" height="6" rx="1.5"/><rect x="2.5" y="11.5" width="6" height="6" rx="1.5"/><rect x="11.5" y="11.5" width="6" height="6" rx="1.5"/></svg>`;
  onChange(() => {
  });
  var boot = () => {
    app = $("#app");
    app.dataset.ok = "1";
    start();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
