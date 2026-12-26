/* Mes révisions : appli de révision (PWA)
   Données : Supabase (fonctions rev_*), cache local pour le hors-ligne. */
{
'use strict';

const API = 'https://bhdxkvogiisinpljzhlb.supabase.co/rest/v1/rpc/';
const KEY = 'sb_publishable_swW9Tvty1DZreBwR0tWs7g_d8_F8P_O';
const LS = { code: 'rev-code', cache: 'rev-cache', queue: 'rev-queue', prefs: 'rev-prefs' };
const BOX_DAYS = [0, 1, 2, 4, 8, 16, 30];
const TYPES = {
  fiche: { ic: '💡', name: 'Fiche' },
  quiz: { ic: '❓', name: 'Quiz' },
  cartes: { ic: '🃏', name: 'Cartes mémoire' },
  associe: { ic: '🧩', name: 'Jeu des paires' },
  ranger: { ic: '🪵', name: 'Jeu : ranger' },
  lien: { ic: '🎬', name: 'Vidéo ou lien' }
};
const STD_SUBJECTS = {
  '6e': [['francais', 'Français', '📖', '#b4462f'], ['maths', 'Maths', '🔢', '#2f7d4f'], ['histoire', 'Histoire', '🏛️', '#9a6b12'], ['geo', 'Géographie', '🌍', '#2a7f8f'], ['emc', 'EMC', '🤝', '#5b6470'], ['anglais', 'Anglais', '💬', '#7a4a9a'], ['physique', 'Physique', '⚡', '#24608f'], ['svt', 'SVT', '🌱', '#3d8a3a']],
  other: [['francais', 'Français', '📖', '#b4462f'], ['maths', 'Maths', '🔢', '#2f7d4f'], ['histoire', 'Histoire', '🏛️', '#9a6b12'], ['geo', 'Géographie', '🌍', '#2a7f8f'], ['emc', 'EMC', '🤝', '#5b6470'], ['anglais', 'Anglais', '💬', '#7a4a9a'], ['physique', 'Physique-chimie', '⚡', '#24608f'], ['svt', 'SVT', '🌱', '#3d8a3a'], ['techno', 'Technologie', '⚙️', '#6b5b70'], ['lv2', 'LV2', '🗣️', '#a3487a']]
};

/* ---------- utilitaires ---------- */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pad = n => String(n).padStart(2, '0');
const dayStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return dayStr(d); };
const nowIso = () => new Date().toISOString();
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const hash = s => { let h = 5381; for (const c of String(s)) h = ((h << 5) + h + c.codePointAt(0)) | 0; return (h >>> 0).toString(36); };
const load = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } };
const num = s => parseFloat(String(s).replace(/\s/g, '').replace(',', '.'));
const decimals = s => (String(s).split(/[,.]/)[1] || '').length;
const padDec = (s, n) => { const [a, b = ''] = String(s).split(','); return n ? a + ',' + b.padEnd(n, '0') : a; };
function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); }

/* ---------- état ---------- */
const S = {
  code: load(LS.code, null),
  data: load(LS.cache, null),      // {child_name, settings, content[], progress{}}
  queue: load(LS.queue, { progress: {}, events: [] }),
  prefs: load(LS.prefs, { big: false, autoread: false, level: null }),
  parentPin: null,
  session: null                     // {start, mins}
};

/* ---------- API ---------- */
async function rpc(fn, args) {
  const r = await fetch(API + fn, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  const txt = await r.text();
  let j = null; try { j = JSON.parse(txt); } catch { }
  if (!r.ok) { const e = new Error((j && j.message) || txt || r.status); e.code = j && j.message; throw e; }
  return j;
}
function setSync(state) { const s = $('#sync'); s.className = state; s.title = { '': 'Tout est enregistré', off: 'Hors ligne : enregistré sur cet appareil', err: 'Problème de synchronisation' }[state] || ''; }

function progressMap(rows) { const m = {}; for (const r of rows || []) m[r.key] = r; return m; }

async function pull() {
  const d = await rpc('rev_load', { p_code: S.code });
  const server = progressMap(d.progress);
  // remise à zéro demandée par le parent : on oublie la progression gardée sur cet appareil
  const reset = d.settings && d.settings.reset_at;
  if (reset && reset !== load('rev-reset', null)) {
    if (S.data) S.data.progress = {};
    S.queue = { progress: {}, events: [] }; save(LS.queue, S.queue); save('rev-reset', reset);
  }
  const local = (S.data && S.data.progress) || {};
  // on garde la version la plus récente de chaque clé
  for (const k in local) if (!server[k] || server[k].updated_at < local[k].updated_at) server[k] = local[k];
  S.data = { child_name: d.child_name, settings: d.settings || {}, content: d.content, progress: server };
  save(LS.cache, S.data);
}
let flushing = false;
async function flush() {
  if (flushing || !S.code) return;
  const prog = Object.values(S.queue.progress), ev = S.queue.events.slice();
  if (!prog.length && !ev.length) { setSync(''); return; }
  flushing = true;
  try {
    await rpc('rev_sync', { p_code: S.code, p_progress: prog, p_events: ev });
    for (const p of prog) if (S.queue.progress[p.key] === p) delete S.queue.progress[p.key];
    S.queue.events = S.queue.events.slice(ev.length);
    save(LS.queue, S.queue); setSync('');
  } catch (e) { setSync(navigator.onLine ? 'err' : 'off'); flushing = false; return; }
  flushing = false;
  if (Object.keys(S.queue.progress).length || S.queue.events.length) setTimeout(flush, 50);
}
function setProgress(key, data) {
  const row = { key, data, updated_at: nowIso() };
  S.data.progress[key] = row; S.queue.progress[key] = row;
  save(LS.cache, S.data); save(LS.queue, S.queue); flush();
}
function logEvent(kind, data) { S.queue.events.push({ client_id: uid(), at: nowIso(), kind, data }); save(LS.queue, S.queue); flush(); }
const prog = key => (S.data.progress[key] || {}).data;

/* ---------- contenu ---------- */
const C = () => S.data.content;
const byId = id => C().find(x => x.id === id);
const kids = (pid, kind) => C().filter(x => x.parent_id === pid && (!kind || x.kind === kind)).sort((a, b) => a.pos - b.pos || a.title.localeCompare(b.title));
const levels = () => C().filter(x => x.kind === 'level').sort((a, b) => a.pos - b.pos);
const pathOf = id => { const p = []; let n = byId(id); while (n) { p.unshift(n); n = n.parent_id && byId(n.parent_id); } return p; };
function itemsOf(act) {
  const d = act.data || {};
  if (d.type === 'quiz') return (d.questions || []).map(q => ({ key: `item:${act.id}:${hash(q.q + '|' + q.answers[0])}`, kind: 'q', q, act }));
  if (d.type === 'cartes') return (d.cards || []).map(c => ({ key: `item:${act.id}:${hash(c.front)}`, kind: 'c', c, act }));
  return [];
}
function dueItems() {
  const today = dayStr(), out = [];
  for (const a of C().filter(x => x.kind === 'activity')) for (const it of itemsOf(a)) { const p = prog(it.key); if (p && p.due <= today) out.push(it); }
  return out.sort((a, b) => (prog(a.key).due).localeCompare(prog(b.key).due));
}
function recordItem(key, ok) {
  const p = prog(key) || { box: 0, right: 0, wrong: 0 };
  const box = ok ? Math.min((p.box || 0) + 1, BOX_DAYS.length - 1) : 1;
  setProgress(key, { box, due: ok ? addDays(BOX_DAYS[box]) : addDays(1), right: (p.right || 0) + (ok ? 1 : 0), wrong: (p.wrong || 0) + (ok ? 0 : 1), last: dayStr() });
}
function chapterStats(chId) {
  const acts = kids(chId, 'activity'); let done = 0;
  for (const a of acts) if (prog('act:' + a.id)) done++;
  return { total: acts.length, done };
}

/* ---------- élevage ---------- */
function leaves() { let n = 0; for (const k in S.data.progress) if (k.startsWith('act:') || k.startsWith('rev:')) n += (S.data.progress[k].data.done || 0); return n; }
const PHASME = [[0, 'Un œuf de phasme'], [1, 'Bébé phasme (1re mue)'], [3, 'Petit phasme (2e mue)'], [6, 'Jeune phasme (3e mue)'], [10, 'Phasme ado (4e mue)'], [15, 'Grand phasme (5e mue)'], [21, 'Phasme adulte !']];
const TORTUE = [[30, 'Un œuf de tortue !'], [34, 'Bébé tortue'], [42, 'Petite tortue'], [52, 'Jeune tortue'], [65, 'Grande tortue'], [80, 'Tortue adulte !']];
function petState() {
  const n = leaves();
  const tab = n >= 30 ? TORTUE : PHASME;
  let i = 0; while (i + 1 < tab.length && n >= tab[i + 1][0]) i++;
  const next = tab[i + 1] ? tab[i + 1][0] : (n >= 30 ? null : 30);
  const from = tab[i][0];
  const target = next ?? (n >= 30 ? null : 30);
  return { n, who: n >= 30 ? 'tortue' : 'phasme', stage: i, label: tab[i][1], next: target, pct: target ? Math.round((n - from) / (target - from) * 100) : 100, toNext: target ? target - n : 0 };
}
function petSvg(st) {
  if (st.who === 'phasme') {
    if (st.stage === 0) return `<svg viewBox="0 0 150 110" aria-hidden="true"><path d="M20 92 Q75 70 130 92" stroke="#7a5a2e" stroke-width="5" fill="none"/><ellipse cx="75" cy="72" rx="13" ry="10" fill="#8a6a3c"/><ellipse cx="72" cy="68" rx="4" ry="3" fill="#b89664"/></svg>`;
    const s = 0.45 + st.stage * 0.09, L = 110 * s, x0 = 75 - L / 2, y = 60;
    const legs = [0.22, 0.5, 0.7].map((f, k) => { const x = x0 + L * f, a = 9 * s + 3, h = 7 * s + 3, d = 20 * s + 8, o = (k - 1) * 3 * s; return `<path d="M${x} ${y} l${-a + o} ${-h} l${-3 * s} ${d} M${x} ${y} l${a + o} ${-h} l${3 * s} ${d}" stroke="#3f7a35" stroke-width="${1.6 + s}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`; }).join('');
    return `<svg viewBox="0 0 150 110" aria-hidden="true"><path d="M5 98 Q75 82 145 98" stroke="#7a5a2e" stroke-width="5" fill="none"/><ellipse cx="128" cy="86" rx="10" ry="5" fill="#4f9a45" transform="rotate(-25 128 86)"/>${legs}<line x1="${x0}" y1="${y}" x2="${x0 + L}" y2="${y}" stroke="#4f8f3f" stroke-width="${4 + 3 * s}" stroke-linecap="round"/><circle cx="${x0 + L + 2}" cy="${y}" r="${3 + 2 * s}" fill="#3f7a35"/><path d="M${x0 + L + 3} ${y - 2} l${14 * s} -${16 * s} M${x0 + L + 3} ${y - 1} l${18 * s} -${8 * s}" stroke="#3f7a35" stroke-width="1.5" fill="none"/><circle cx="${x0 + L + 4}" cy="${y - 1}" r="1.3" fill="#111"/></svg>`;
  }
  if (st.stage === 0) return `<svg viewBox="0 0 150 110" aria-hidden="true"><ellipse cx="75" cy="96" rx="60" ry="8" fill="#c9b98f"/><ellipse cx="75" cy="72" rx="20" ry="24" fill="#f3ead2" stroke="#c9b98f" stroke-width="3"/></svg>`;
  const s = 0.5 + st.stage * 0.1;
  return `<svg viewBox="0 0 150 110" aria-hidden="true"><ellipse cx="75" cy="100" rx="66" ry="7" fill="#c9b98f"/><g transform="translate(75 92) scale(${s})"><ellipse cx="-38" cy="-4" rx="10" ry="8" fill="#9aa86a"/><ellipse cx="-22" cy="4" rx="9" ry="7" fill="#9aa86a"/><ellipse cx="22" cy="4" rx="9" ry="7" fill="#9aa86a"/><ellipse cx="52" cy="-14" rx="14" ry="11" fill="#a3b26f"/><circle cx="58" cy="-17" r="2.4" fill="#111"/><path d="M-45 0 A45 40 0 0 1 45 0 Z" fill="#b5893f" stroke="#7d5a22" stroke-width="3"/><path d="M-15 -30 l15 -8 15 8 0 16 -15 8 -15 -8z M-40 -6 l12 -16 M40 -6 l-12 -16" fill="#d0a75a" stroke="#7d5a22" stroke-width="2.5"/></g></svg>`;
}
function weekDots() {
  const days = new Set(); for (const k in S.data.progress) { const d = S.data.progress[k].data; if (d && d.last) days.add(d.last); }
  const now = new Date(), dow = (now.getDay() + 6) % 7, out = [];
  for (let i = 0; i < 7; i++) { const d = new Date(now); d.setDate(now.getDate() - dow + i); out.push(`<span class="${days.has(dayStr(d)) ? 'on' : ''}">${'LMMJVSD'[i]}</span>`); }
  return `<div class="week" aria-label="Jours travaillés cette semaine">${out.join('')}</div>`;
}
function petCard() {
  const st = petState();
  const nxt = st.next ? `Encore ${st.toNext} feuille${st.toNext > 1 ? 's' : ''} pour la prochaine étape` : 'Bravo, ta tortue est adulte !';
  return `<div class="card pet">${petSvg(st)}<div><b>${esc(st.label)}</b><div class="bar"><i style="width:${st.pct}%"></i></div><small class="soft">🌿 ${st.n} feuille${st.n > 1 ? 's' : ''} · ${nxt}${st.who === 'phasme' ? '<br>À 30 feuilles : une tortue à adopter !' : ''}</small>${weekDots()}</div></div>`;
}

/* ---------- figures (angles) ----------
   spec : "angle 50" + options : "rapporteur", 3 lettres (ex. "ABC"), "sans-arc" */
function parseFig(s) {
  const t = String(s || '').trim();
  let m2 = t.match(/^adj\s+(\d{1,3})\s+(\d{1,3})(.*)$/i);
  if (m2) return { kind: 'adj', a: +m2[1], b: +m2[2], hide: /cache/i.test(m2[3]), lines: /mesures/i.test(m2[3]) || /cache/i.test(m2[3]) };
  m2 = t.match(/^graduee\s+([\d.,]+)\s+([\d.,]+)(.*)$/i);
  if (m2) { const opt = m2[3]; const pas = (opt.match(/pas=([\d.,]+)/i) || [])[1]; const pts = [...opt.matchAll(/([A-Z])=([\d.,]+)(\?)?/g)].map(x => ({ n: x[1], v: num(x[2]), hide: !!x[3] })); return { kind: 'grad', a: num(m2[1]), b: num(m2[2]), pas: pas ? num(pas) : 1, pts }; }
  m2 = t.match(/^(cercle|droites|mediatrice|milieu|demidroite)\b\s*(.*)$/i);
  if (m2) return { kind: m2[1].toLowerCase(), opt: m2[2].trim().toLowerCase() };
  m2 = t.match(/^bis\s+(\d{1,3})(.*)$/i);
  if (m2) return { kind: 'bis', a: +m2[1], hide: /cache/i.test(m2[2]), total: /total/i.test(m2[2]), plain: /seul/i.test(m2[2]) };
  m2 = t.match(/^opp\s+(\d{1,3})(.*)$/i);
  if (m2) return { kind: 'opp', a: +m2[1], hide: /cache/i.test(m2[2]) };
  const m = t.match(/^angle\s+(\d{1,3})(.*)$/i); if (!m) return null;
  const rest = m[2].trim().split(/\s+/).filter(Boolean);
  return { kind: 'angle', deg: Math.min(180, +m[1]), protractor: rest.some(w => /^rapporteur$/i.test(w)), letters: (rest.find(w => /^[A-Z]{3}$/.test(w)) || ''), arc: !rest.some(w => /^sans-arc$/i.test(w)) };
}
function arcPath(cx, cy, r, a0, a1, col, fill) {
  const p = d => [cx + r * Math.cos(d * Math.PI / 180), cy - r * Math.sin(d * Math.PI / 180)];
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  return `<path d="M${cx} ${cy} L${x0} ${y0} A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 0 ${x1} ${y1} Z" fill="${fill}" stroke="none"/><path d="M${x0} ${y0} A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 0 ${x1} ${y1}" fill="none" stroke="${col}" stroke-width="2.5"/>`;
}
function figLabel(cx, cy, r, d, txt, col) { const x = cx + r * Math.cos(d * Math.PI / 180), y = cy - r * Math.sin(d * Math.PI / 180); return `<text x="${x}" y="${y + 5}" font-size="14" font-weight="700" text-anchor="middle" fill="${col}">${esc(txt)}</text>`; }
function figAdj(f) {
  const cx = 70, cy = 122, R = 120, ray = d => { const x = cx + R * Math.cos(d * Math.PI / 180), y = cy - R * Math.sin(d * Math.PI / 180); return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>`; };
  const o = '#e8782a', g = '#2f7d4f', s = f.a + f.b;
  const out = [arcPath(cx, cy, 42, 0, f.a, o, 'rgba(232,120,42,.25)'), arcPath(cx, cy, 34, f.a, s, g, 'rgba(47,125,79,.22)'), ray(0), ray(f.a), ray(s)];
  if (s === 90) out.push(`<path d="M${cx + 12} ${cy} V${cy - 12} H${cx}" fill="none" stroke="currentColor" stroke-width="1.5"/>`);
  out.push(figLabel(cx, cy, 62, f.a / 2, f.a + '°', o), figLabel(cx, cy, 58, f.a + f.b / 2, f.hide ? '?' : f.b + '°', g));
  const top = Math.max(0, Math.min(cy - R * Math.sin(Math.min(s, 90) * Math.PI / 180), cy - 60) - 8);
  return `<svg class="fig" viewBox="${s > 90 ? -50 : 0} ${top} ${s > 90 ? 290 : 240} ${cy + 14 - top}" role="img" aria-label="Deux angles côte à côte">${out.join('')}</svg>`;
}
function figOpp(f) {
  const cx = 120, cy = 80, R = 105, o = '#e8782a', g = '#2f7d4f';
  const line = d => { const dx = R * Math.cos(d * Math.PI / 180), dy = R * Math.sin(d * Math.PI / 180); return `<line x1="${cx - dx}" y1="${cy + dy}" x2="${cx + dx}" y2="${cy - dy}" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>`; };
  const out = [arcPath(cx, cy, 34, 0, f.a, o, 'rgba(232,120,42,.25)'), arcPath(cx, cy, 34, 180, 180 + f.a, g, 'rgba(47,125,79,.22)'), line(0), line(f.a)];
  out.push(figLabel(cx, cy, 52, f.a / 2, f.a + '°', o), figLabel(cx, cy, 52, 180 + f.a / 2, f.hide ? '?' : f.a + '°', g));
  return `<svg class="fig" viewBox="0 0 240 160" role="img" aria-label="Deux angles opposés par le sommet">${out.join('')}</svg>`;
}
const fmtN = v => String(Math.round(v * 1000) / 1000).replace('.', ',');
const svgT = (x, y, t, o = {}) => `<text x="${x}" y="${y}" font-size="${o.s || 14}" font-weight="${o.w || 700}" text-anchor="${o.a || 'middle'}" fill="${o.c || 'currentColor'}"${o.i ? ' font-style="italic"' : ''}>${esc(t)}</text>`;
const svgL = (x1, y1, x2, y2, o = {}) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${o.c || 'currentColor'}" stroke-width="${o.w || 2.5}" stroke-linecap="round"${o.d ? ' stroke-dasharray="6 5"' : ''}/>`;
const cross = (x, y, c) => svgL(x - 5, y - 5, x + 5, y + 5, { c, w: 2 }) + svgL(x - 5, y + 5, x + 5, y - 5, { c, w: 2 });
const svgWrap = (w, h, body, label) => `<svg class="fig" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">${body}</svg>`;
const O_ = '#e8782a', G_ = '#2f7d4f';
const GEO = {
  grad(f) {
    const x0 = 20, x1 = 300, y = 60, n = Math.round((f.b - f.a) / f.pas), X = v => x0 + (v - f.a) / (f.b - f.a) * (x1 - x0), out = [];
    out.push(svgL(x0 - 6, y, x1 + 14, y), `<path d="M${x1 + 14} ${y - 5} l8 5 l-8 5" fill="currentColor"/>`);
    for (let k = 0; k <= n; k++) { const v = f.a + k * f.pas, x = X(v), major = Math.abs(v - Math.round(v)) < 1e-9 || f.pas >= 1; out.push(svgL(x, y - (major ? 8 : 5), x, y + (major ? 8 : 5), { w: major ? 2 : 1.2 })); if (major) out.push(svgT(x, y + 26, fmtN(v), { s: 13, w: 600 })); }
    for (const p of f.pts) { const x = X(p.v); out.push(cross(x, y, O_), svgT(x, y - 16, p.n, { c: O_, s: 15 })); if (f.pas < 1 && !p.hide && Math.abs(p.v - Math.round(p.v)) > 1e-9) out.push(svgT(x, y + 44, fmtN(p.v), { c: O_, s: 12 })); if (p.hide) out.push(svgT(x, y + 44, '?', { c: O_, s: 13 })); }
    return svgWrap(330, 112, out.join(''), 'Une demi-droite graduée');
  },
  cercle(f) {
    const cx = 120, cy = 95, r = 75, P = d => [cx + r * Math.cos(d * Math.PI / 180), cy - r * Math.sin(d * Math.PI / 180)];
    const [ax, ay] = P(40), [cxx, cyy] = P(105), [bx, by] = P(285), [ex, ey] = P(200);
    const hl = k => f.opt.includes(k) ? { c: O_, w: 4 } : {};
    const out = [`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="currentColor" stroke-width="2.5"/>`,
      svgL(cx, cy, ax, ay, hl('rayon')), svgL(cxx, cyy, bx, by, hl('diam')), svgL(ex, ey, bx, by, hl('corde')),
      `<circle cx="${cx}" cy="${cy}" r="3" fill="currentColor"/>`, svgT(cx + 14, cy + 4, 'O', { s: 14 }),
      svgT(ax + 10, ay - 4, 'A'), svgT(cxx - 4, cyy - 8, 'C'), svgT(bx + 6, by + 16, 'B'), svgT(ex - 12, ey + 4, 'E')];
    return svgWrap(240, 190, out.join(''), 'Un cercle de centre O');
  },
  droites(f) {
    const out = [];
    if (f.opt.startsWith('perp')) { out.push(svgL(30, 110, 230, 60), svgL(110, 20, 140, 140)); const ix = 126.5, iy = 85.9; out.push(`<path d="M${ix + 9.7} ${iy - 2.4} l2.4 9.7 l-9.7 2.4" fill="none" stroke="${O_}" stroke-width="2.5"/>`, svgT(36, 98, '(d)', { s: 13 }), svgT(98, 30, "(d')", { s: 13 })); }
    else if (f.opt.startsWith('para')) out.push(svgL(20, 60, 230, 30), svgL(20, 120, 230, 90), svgT(28, 50, '(d)', { s: 13 }), svgT(28, 112, "(d')", { s: 13 }));
    else out.push(svgL(20, 40, 220, 130), svgL(20, 130, 220, 40), cross(120, 85, O_), svgT(120, 72, 'O', { c: O_ }), svgT(30, 30, '(d₁)', { s: 13 }), svgT(210, 30, '(d₂)', { s: 13 }));
    return svgWrap(240, 150, out.join(''), 'Deux droites');
  },
  milieu() {
    const out = [svgL(30, 70, 230, 70), cross(30, 70), cross(230, 70), cross(130, 70, O_), svgT(30, 50, 'A'), svgT(230, 50, 'B'), svgT(130, 50, 'I', { c: O_ }),
      svgL(76, 62, 84, 78, { c: O_ }), svgL(176, 62, 184, 78, { c: O_ })];
    return svgWrap(260, 100, out.join(''), 'Le milieu I du segment [AB]');
  },
  demidroite() {
    const out = [svgL(40, 70, 230, 70), `<path d="M40 60 h-6 v20 h6" fill="none" stroke="${O_}" stroke-width="3"/>`, svgT(40, 50, 'A', { c: O_ }), cross(150, 70), svgT(150, 50, 'B'), `<path d="M230 64 l10 6 l-10 6" fill="currentColor"/>`, svgT(232, 94, 'x', { i: 1, w: 400 })];
    return svgWrap(260, 105, out.join(''), 'Une demi-droite');
  },
  mediatrice() {
    const out = [svgL(30, 130, 210, 130), cross(30, 130), cross(210, 130), svgT(22, 152, 'A'), svgT(218, 152, 'B'), svgL(120, 20, 120, 160, { c: G_ }), svgT(132, 34, '(d)', { c: G_, s: 13 }),
      `<path d="M120 120 h10 v10" fill="none" stroke="${O_}" stroke-width="2.5"/>`, svgT(110, 150, 'I', { s: 13 }),
      svgL(72, 124, 78, 136, { c: O_ }), svgL(162, 124, 168, 136, { c: O_ }), cross(120, 55), svgT(108, 52, 'C'), svgL(120, 55, 30, 130, { d: 1, w: 1.8 }), svgL(120, 55, 210, 130, { d: 1, w: 1.8 })];
    return svgWrap(240, 170, out.join(''), 'La médiatrice du segment [AB]');
  }
};
function figBis(f) {
  // f.a = angle total ; bissectrice en pointillés ; total : affiche la mesure totale ; cache : moitiés en "?" ; seul : sans mesures
  const cx = 70, cy = 122, R = 125, h = f.a / 2, o = '#e8782a';
  const ray = (d, dash) => { const x = cx + R * Math.cos(d * Math.PI / 180), y = cy - R * Math.sin(d * Math.PI / 180); return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="${dash ? '#2f7d4f' : 'currentColor'}" stroke-width="3" stroke-linecap="round"${dash ? ' stroke-dasharray="7 6"' : ''}/>`; };
  const tick = (r, d) => { const x = cx + r * Math.cos(d * Math.PI / 180), y = cy - r * Math.sin(d * Math.PI / 180), nx = Math.cos(d * Math.PI / 180) * 5, ny = -Math.sin(d * Math.PI / 180) * 5; return `<line x1="${x - nx}" y1="${y - ny}" x2="${x + nx}" y2="${y + ny}" stroke="${o}" stroke-width="2.5"/>`; };
  const out = [arcPath(cx, cy, 40, 0, h, o, 'rgba(232,120,42,.22)'), arcPath(cx, cy, 40, h, f.a, o, 'rgba(232,120,42,.22)'), tick(40, h / 2), tick(40, h + h / 2), ray(0), ray(f.a), ray(h, true)];
  if (!f.plain) {
    const lab = f.hide ? '?' : (Number.isInteger(h) ? h : String(h).replace('.', ',')) + '°';
    if (f.total) out.push(figLabel(cx, cy, 24, f.a / 2, '', o), `<text x="${cx + 8}" y="${cy + 20}" font-size="13" font-weight="700" fill="currentColor">en tout : ${f.a}°</text>`);
    out.push(figLabel(cx, cy, 62, h / 2, lab, o), figLabel(cx, cy, 62, h + h / 2, lab, o));
  }
  const s = f.a, top = Math.max(0, Math.min(cy - R * Math.sin(Math.min(s, 90) * Math.PI / 180), cy - 60) - 8);
  return `<svg class="fig" viewBox="${s > 90 ? -55 : 0} ${top} ${s > 90 ? 295 : 240} ${cy + 26 - top}" role="img" aria-label="Un angle et sa bissectrice">${out.join('')}</svg>`;
}
function figSpecText(f) { return f && f.kind === 'angle' ? ['angle', f.deg, f.protractor ? 'rapporteur' : '', f.letters || '', f.arc === false ? 'sans-arc' : ''].filter(x => x !== '').join(' ') : ''; }
function figureSvg(f) {
  if (typeof f === 'string') f = parseFig(f);
  if (f && f.kind === 'adj') return figAdj(f);
  if (f && f.kind === 'opp') return figOpp(f);
  if (f && f.kind === 'bis') return figBis(f);
  if (f && GEO[f.kind]) return GEO[f.kind](f);
  if (!f || f.kind !== 'angle') return '';
  const P = f.protractor, cx = 120, cy = P ? 130 : 118, R = P ? 100 : 105, a = f.deg * Math.PI / 180;
  const pt = (r, ang) => [cx + r * Math.cos(ang), cy - r * Math.sin(ang)];
  const [x2, y2] = pt(R, a), out = [];
  if (P) {
    out.push(`<path d="M${cx - 108} ${cy} A108 108 0 0 1 ${cx + 108} ${cy} Z" fill="rgba(232,120,42,.08)" stroke="#c9a27a" stroke-width="1.2"/>`);
    for (let d = 0; d <= 180; d += 5) { const r0 = d % 10 ? 101 : 97, A = d * Math.PI / 180, [p1x, p1y] = pt(108, A), [p2x, p2y] = pt(r0, A); out.push(`<line x1="${p1x}" y1="${p1y}" x2="${p2x}" y2="${p2y}" stroke="#8a6a4a" stroke-width="${d % 10 ? .6 : 1}"/>`); }
    for (let d = 0; d <= 180; d += 10) { const A = d * Math.PI / 180, [ix, iy] = pt(87, A), [ox, oy] = pt(115, A); out.push(`<text x="${ix}" y="${iy + 3}" font-size="8.5" text-anchor="middle" fill="#2f7d4f" font-weight="700">${d}</text><text x="${ox}" y="${oy + 3}" font-size="7" text-anchor="middle" fill="#a0a0a0">${180 - d}</text>`); }
    out.push(`<circle cx="${cx}" cy="${cy}" r="2.5" fill="#e8782a"/>`);
  }
  out.push(`<line x1="${cx}" y1="${cy}" x2="${cx + R}" y2="${cy}" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><line x1="${cx}" y1="${cy}" x2="${x2}" y2="${y2}" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>`);
  if (f.arc !== false && f.deg > 0) {
    if (f.deg === 90) out.push(`<path d="M${cx + 16} ${cy} V${cy - 16} H${cx}" fill="none" stroke="#e8782a" stroke-width="2.5"/>`);
    else { const r = P ? 22 : 30, [ax, ay] = pt(r, a); out.push(`<path d="M${cx + r} ${cy} A${r} ${r} 0 0 0 ${ax} ${ay}" fill="${f.deg < 180 ? 'rgba(232,120,42,.25)' : 'none'}" stroke="#e8782a" stroke-width="2.5"/>`); }
  }
  if (f.letters) {
    const [A, B, C] = f.letters, lab = (t, x, y) => `<text x="${x}" y="${y}" font-size="15" font-weight="700" text-anchor="middle" fill="currentColor">${esc(t)}</text>`;
    const [cxl, cyl] = pt(R + 12, a);
    out.push(lab(A, cx + R + 10, cy + 5), lab(B, cx - 8 * Math.cos(a / 2) , cy + 16), lab(C, cxl, cyl + 5));
  }
  const top = P ? 6 : Math.min(cy - R * Math.sin(a) - 16, cy - 40);
  return `<svg class="fig" viewBox="0 ${Math.max(0, top - 4)} 240 ${cy + 26 - Math.max(0, top - 4)}" role="img" aria-label="Un angle${P ? ' avec un rapporteur' : ''}">${out.join('')}</svg>`;
}

/* ---------- lecture à voix haute ---------- */
function speakable(t) { return String(t).replace(/…/g, ', ').replace(/\s>\s|^>\s|\s>$/g, ' plus grand que ').replace(/\s<\s|^<\s|\s<$/g, ' plus petit que ').replace(/^>$/, 'plus grand que').replace(/^<$/, 'plus petit que').replace(/^=$/, 'égal').replace(/\s=\s/g, ' égale ').replace(/\|/g, ', '); }
function speak(t) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(speakable(t)); u.lang = 'fr-FR'; u.rate = 0.92;
  const v = speechSynthesis.getVoices().find(v => v.lang && v.lang.startsWith('fr')); if (v) u.voice = v;
  speechSynthesis.speak(u);
}
const sayBtn = t => 'speechSynthesis' in window ? `<button class="say" data-say="${esc(t)}">🔊 Écouter</button>` : '';
function autoSay(t) { if (S.prefs.autoread) setTimeout(() => speak(t), 250); }

/* ---------- séance (minuteur doux) ---------- */
let timerInt = null;
function startSession() {
  if (S.session) return;
  S.session = { start: Date.now(), mins: (S.data.settings && S.data.settings.session_minutes) || 10, warned: false };
  $('#timer').hidden = false;
  timerInt = setInterval(tick, 1000); tick();
}
function tick() {
  if (!S.session) return;
  const pct = Math.min(100, (Date.now() - S.session.start) / (S.session.mins * 600));
  $('#timerbar').style.width = pct + '%';
  $('#timerbar').style.background = pct >= 100 ? 'var(--sun)' : '';
}
function sessionOver() { return S.session && Date.now() - S.session.start >= S.session.mins * 60000; }
function endSession() { clearInterval(timerInt); S.session = null; $('#timer').hidden = true; }

/* ---------- navigation ---------- */
function go(h) { location.hash = h; }
window.addEventListener('hashchange', route);
function header(title, back) {
  $('#crumb').textContent = title;
  $('#back').hidden = !back;
  $('#back').onclick = () => back && go(back);
}
function route() {
  speechSynthesis && speechSynthesis.cancel && speechSynthesis.cancel();
  const v = $('#view');
  if (!S.code) return viewSetup(v);
  if (!S.data) { v.innerHTML = '<p class="loading">Chargement…</p>'; return; }
  const [r, a, b] = location.hash.replace(/^#\/?/, '').split('/');
  window.scrollTo(0, 0);
  if (r === 'm') return viewSubject(v, a);
  if (r === 'c') return viewChapter(v, a);
  if (r === 'a') return runActivity(v, byId(a));
  if (r === 'revoir') return runReview(v);
  if (r === 'parent') return viewParent(v, a, b);
  return viewHome(v);
}

/* ---------- écrans élève ---------- */
function viewSetup(v) {
  header('Mes révisions');
  v.innerHTML = `<h1>Bienvenue !</h1><p>Pour relier cet appareil, entre le code famille (il est dans le message envoyé aux parents).</p>
  <form id="f" class="stack"><label>Code famille<input id="code" autocomplete="off" autocapitalize="none" spellcheck="false"></label><button class="btn">Valider</button><p id="err" class="soft"></p></form>`;
  $('#f').onsubmit = async e => {
    e.preventDefault(); const c = $('#code').value.trim().toLowerCase();
    $('#err').textContent = 'Vérification…';
    try { S.code = c; await pull(); save(LS.code, c); route(); }
    catch (er) { S.code = null; $('#err').textContent = /code_invalide/.test(er.message) ? 'Ce code ne marche pas. Vérifie-le.' : 'Pas de connexion internet. Réessaie.'; }
  };
}
function currentLevel() {
  const lv = levels(); const act = lv.filter(l => l.data.active !== false);
  return byId(S.prefs.level) && byId(S.prefs.level).data.active !== false ? byId(S.prefs.level) : (act[act.length - 1] || lv[0]);
}
function viewHome(v) {
  const name = S.data.child_name || '';
  header('Mes révisions');
  const lv = currentLevel(); const due = dueItems().length;
  const subs = lv ? kids(lv.id, 'subject') : [];
  v.innerHTML = `<h1>Coucou ${esc(name)} !</h1>${petCard()}
  ${due ? `<div style="margin-top:14px"><button class="btn sun wide" id="rev">🔁 À revoir aujourd'hui : ${due} question${due > 1 ? 's' : ''}</button></div>` : ''}
  <h2>Choisis une matière</h2>
  <div class="levels">${levels().map(l => `<button data-lv="${esc(l.id)}" class="${l === lv ? 'on' : ''} ${l.data.active === false ? 'lock' : ''}">${esc(l.title)}${l.data.active === false ? ' 🔒' : ''}</button>`).join('')}</div>
  <div class="tiles" style="margin-top:12px">${subs.map(s => { const ch = kids(s.id, 'chapter'); return `<button class="tile" style="--c:${esc(s.data.color || '#2f7d4f')}" data-go="#/m/${esc(s.id)}"><span class="ic">${esc(s.data.icon || '📘')}</span><b>${esc(s.title)}</b><small>${ch.length ? ch.length + ' chapitre' + (ch.length > 1 ? 's' : '') : 'Bientôt'}</small></button>`; }).join('')}</div>
  <div class="foot"><button id="big">${S.prefs.big ? 'Texte normal' : 'Texte plus grand'}</button> · <button id="auto">${S.prefs.autoread ? 'Ne plus lire tout seul' : 'Lire les consignes tout seul'}</button> · <button data-go="#/parent">Espace parent</button></div>`;
  if (due) $('#rev').onclick = () => go('#/revoir');
  v.querySelectorAll('[data-lv]').forEach(b => b.onclick = () => { const l = byId(b.dataset.lv); if (l.data.active === false) return toast('Ce niveau s\'ouvrira plus tard.'); S.prefs.level = l.id; save(LS.prefs, S.prefs); route(); });
  $('#big').onclick = () => { S.prefs.big = !S.prefs.big; save(LS.prefs, S.prefs); applyPrefs(); route(); };
  $('#auto').onclick = () => { S.prefs.autoread = !S.prefs.autoread; save(LS.prefs, S.prefs); route(); };
}
function viewSubject(v, id) {
  const s = byId(id); if (!s) return go('#/');
  header(s.title, '#/');
  const ch = kids(id, 'chapter');
  v.innerHTML = `<h1>${esc(s.data.icon || '')} ${esc(s.title)}</h1>${ch.length ? `<div class="list">${ch.map(c => { const st = chapterStats(c.id); return `<button class="item" data-go="#/c/${esc(c.id)}"><span class="ic">📗</span><span class="tx">${esc(c.title)}<small>${st.done}/${st.total} activités faites</small></span>${st.total && st.done === st.total ? '<span class="ok">✓</span>' : ''}</button>`; }).join('')}</div>` : `<div class="card"><p>Pas encore de chapitre ici.</p><p class="soft">Les chapitres arrivent au fil de l'année.</p></div>`}`;
}
function viewChapter(v, id) {
  const c = byId(id); if (!c) return go('#/');
  header(c.title, '#/m/' + c.parent_id);
  const acts = kids(id, 'activity');
  v.innerHTML = `<h1>${esc(c.title)}</h1>${c.data.intro ? `<p>${esc(c.data.intro)}</p>` : ''}
  <div class="list">${acts.map(a => { const p = prog('act:' + a.id); const t = TYPES[a.data.type] || TYPES.fiche; return `<button class="item" data-go="#/a/${esc(a.id)}"><span class="ic">${t.ic}</span><span class="tx">${esc(a.title)}<small>${t.name} · ${esc(a.data.minutes || 3)} min${p && p.best != null ? ' · meilleur : ' + p.best + ' %' : ''}</small></span>${p ? '<span class="ok">✓</span>' : ''}</button>`; }).join('') || '<p class="soft">Pas encore d\'activité.</p>'}</div>`;
}

/* ---------- moteur d'activités ---------- */
function finish(v, act, score, total, wrong, extra) {
  const key = act ? 'act:' + act.id : 'rev:' + dayStr();
  const p = prog(key) || { done: 0 };
  const pct = total ? Math.round(score / total * 100) : null;
  const before = petState();
  setProgress(key, { done: (p.done || 0) + 1, best: pct == null ? p.best : Math.max(p.best ?? 0, pct), lastPct: pct, last: dayStr() });
  const chapter = act ? byId(act.parent_id) : null, subject = chapter ? byId(chapter.parent_id) : null;
  logEvent('activity', { id: act ? act.id : 'revoir', title: act ? act.title : 'À revoir', type: act ? act.data.type : 'revoir', chapter: chapter && chapter.title, subject: subject && subject.title, score, total, wrong: (wrong || []).slice(0, 20), seconds: Math.round((Date.now() - (extra && extra.t0 || Date.now())) / 1000) });
  const after = petState();
  const grew = after.label !== before.label;
  const msg = pct == null ? 'Bien joué !' : pct === 100 ? 'Parfait !' : pct >= 70 ? 'Très bien !' : pct >= 40 ? 'Bon travail, on continue !' : 'Tu as essayé, c\'est comme ça qu\'on apprend !';
  const back = act ? '#/c/' + act.parent_id : '#/';
  const over = sessionOver();
  v.innerHTML = `<div class="reward">${petSvg(after)}<div class="big-num pop">+1 🌿</div><h1 style="margin:0">${esc(msg)}</h1>
   ${pct != null ? `<p>${score} sur ${total} du premier coup</p>` : ''}
   ${grew ? `<div class="note good pop"><b>Ton ${after.who} a grandi !</b><br>${esc(after.label)}</div>` : ''}
   ${over ? `<div class="note">⏳ Tes ${S.session.mins} minutes sont finies. Tu peux faire une pause, tu l'as bien méritée !</div>` : ''}
   <div class="row" style="justify-content:center">${over ? `<button class="btn" id="stop">Faire une pause</button><button class="btn ghost" id="more">Encore une</button>` : `<button class="btn" id="more">Continuer</button>`}</div></div>`;
  if (over) $('#stop').onclick = () => { endSession(); go('#/'); };
  $('#more').onclick = () => { if (over) { S.session.start = Date.now(); } go(back); };
  if (grew) speak(`Ton ${after.who} a grandi ! ${after.label}`);
}

function runActivity(v, act) {
  if (!act || act.kind !== 'activity') return go('#/');
  const path = pathOf(act.id);
  header(act.title, '#/c/' + act.parent_id);
  startSession();
  const t = act.data.type;
  const R = { fiche: runFiche, quiz: runQuiz, cartes: runCartes, associe: runAssocie, ranger: runRanger, lien: runLien }[t];
  if (!R) { v.innerHTML = '<p>Activité inconnue.</p>'; return; }
  R(v, act, path);
}

function dots(n, i, res) { return `<div class="dots">${Array.from({ length: n }, (_, k) => `<i class="${res[k] === true ? 'on' : res[k] === false ? 'ko' : k === i ? 'on' : ''}" style="${k === i ? 'outline:2px solid var(--leaf);outline-offset:2px' : ''}"></i>`).join('')}</div>`; }

function runFiche(v, act) {
  const steps = act.data.steps || []; let i = 0; const t0 = Date.now();
  const draw = () => {
    const s = steps[i];
    v.innerHTML = `<div class="stage">${dots(steps.length, i, {})}<p class="step-title">${esc(s.title || '')}</p>${sayBtn([s.title, s.text, s.example].filter(Boolean).join('. '))}${s.figure ? figureSvg(s.figure) : ''}<div class="step-text">${esc(s.text || '')}</div>${s.example ? `<div class="example">${esc(s.example)}</div>` : ''}
    <div class="row" style="justify-content:space-between;margin-top:auto">${i ? '<button class="btn ghost" id="prev">← Avant</button>' : '<span></span>'}<button class="btn" id="next">${i < steps.length - 1 ? 'Suivant →' : 'J\'ai compris ✓'}</button></div></div>`;
    autoSay([s.title, s.text].filter(Boolean).join('. '));
    if (i) $('#prev').onclick = () => { i--; draw(); };
    $('#next').onclick = () => { if (i < steps.length - 1) { i++; draw(); } else finish(v, act, 0, 0, [], { t0 }); };
  };
  if (!steps.length) { v.innerHTML = '<p>Fiche vide.</p>'; return; }
  draw();
}

/* Quiz : 6 questions max par partie, priorité aux questions à revoir ou jamais vues */
function pickQuestions(act, max = 6) {
  const items = itemsOf(act), today = dayStr();
  const score = it => { const p = prog(it.key); if (!p) return 1; if (p.due <= today) return 0; return 2 + (p.box || 0); };
  return shuffle(items).sort((a, b) => score(a) - score(b)).slice(0, max);
}
function quizEngine(v, list, onEnd, opts = {}) {
  // list : [{key, q:{q,answers,hint,explain}}]
  let i = 0, score = 0; const res = {}, wrong = [], retry = []; let queue = list.slice();
  const draw = () => {
    const it = queue[i], q = it.q, isRetry = i >= list.length;
    const answers = shuffle(q.answers.map((a, k) => ({ a, ok: k === 0 })));
    let tries = 0;
    v.innerHTML = `<div class="stage">${dots(list.length, Math.min(i, list.length - 1), res)}${isRetry ? '<p class="soft" style="text-align:center;margin:0">On réessaie celle-ci</p>' : ''}<div class="q">${esc(q.q)}</div>${q.figure ? figureSvg(q.figure) : ''}${sayBtn(q.q)}
    <div class="answers">${answers.map((x, k) => `<button data-k="${k}">${esc(x.a)}</button>`).join('')}</div>
    <div id="fb"></div>${q.hint ? '<button class="btn ghost small" id="hint" style="align-self:center">💡 Un indice ?</button>' : ''}</div>`;
    autoSay(q.q);
    if (q.hint) $('#hint').onclick = () => { $('#fb').innerHTML = `<div class="note">💡 ${esc(q.hint)}</div>`; $('#hint').remove(); speak(q.hint); };
    v.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
      const x = answers[+b.dataset.k]; tries++;
      if (x.ok) {
        b.classList.add('good', 'pop');
        v.querySelectorAll('[data-k]').forEach(o => { o.disabled = true; if (o !== b) o.classList.add('dim'); });
        if (!isRetry) { const first = tries === 1; res[i] = first; if (first) score++; else { wrong.push(q.q + ' → ' + q.answers[0]); retry.push(it); } recordItem(it.key, first); }
        $('#fb').innerHTML = `<div class="note good">✓ ${tries === 1 ? 'Bravo !' : 'Oui, c\'est ça !'}${q.explain ? '\n' + esc(q.explain) : ''}</div><div class="row end" style="margin-top:12px"><button class="btn" id="nx">Suivant →</button></div>`;
        const h = $('#hint'); if (h) h.remove();
        $('#nx').onclick = next;
      } else {
        b.classList.add('bad', 'shake'); b.disabled = true;
        if (tries >= 2 || answers.length === 2) {
          const good = [...v.querySelectorAll('[data-k]')].find(o => answers[+o.dataset.k].ok);
          good.classList.add('good'); v.querySelectorAll('[data-k]').forEach(o => o.disabled = true);
          if (!isRetry) { res[i] = false; wrong.push(q.q + ' → ' + q.answers[0]); retry.push(it); recordItem(it.key, false); }
          $('#fb').innerHTML = `<div class="note">La bonne réponse : <b>${esc(q.answers[0])}</b>${q.explain ? '\n' + esc(q.explain) : ''}</div><div class="row end" style="margin-top:12px"><button class="btn" id="nx">Suivant →</button></div>`;
          const h = $('#hint'); if (h) h.remove();
          $('#nx').onclick = next;
          if (q.explain) speak(q.explain);
        } else {
          $('#fb').innerHTML = `<div class="note">Pas tout à fait. ${q.hint ? '💡 ' + esc(q.hint) : 'Essaie encore !'}</div>`;
          const h = $('#hint'); if (h) h.remove();
        }
      }
    });
  };
  const next = () => {
    i++;
    if (i === list.length && retry.length && !opts.noRetry) queue = list.concat(retry.slice(0, 3));
    if (i < queue.length) draw(); else onEnd(score, list.length, wrong);
  };
  draw();
}
function runQuiz(v, act) {
  const t0 = Date.now();
  const list = pickQuestions(act).map(it => ({ key: it.key, q: it.q }));
  if (!list.length) { v.innerHTML = '<p>Quiz vide.</p>'; return; }
  quizEngine(v, list, (s, n, w) => finish(v, act, s, n, w, { t0 }));
}

function cardEngine(v, list, onEnd) {
  // list : [{key, c:{front,back}}]
  let deck = list.slice(), i = 0, score = 0; const seen = new Set(), wrong = [], res = {};
  const draw = () => {
    const it = deck[i], c = it.c; let flipped = false;
    const paint = () => {
      v.innerHTML = `<div class="stage">${dots(list.length, Math.min(seen.size, list.length - 1), res)}<button class="flash ${flipped ? 'back' : ''}" id="card">${esc(flipped ? c.back : c.front)}</button>${sayBtn(flipped ? c.back : c.front)}
      ${flipped ? `<div class="row" style="justify-content:center"><button class="btn ghost" id="no">↺ Pas encore</button><button class="btn" id="yes">✓ Je savais</button></div>` : `<p class="soft" style="text-align:center">Dis la réponse dans ta tête, puis touche la carte.</p><button class="btn" id="flip" style="align-self:center">Retourner</button>`}</div>`;
      if (!flipped) { autoSay(c.front); $('#card').onclick = $('#flip').onclick = () => { flipped = true; paint(); }; }
      else {
        autoSay(c.back);
        const answer = ok => {
          const first = !seen.has(it.key);
          if (first) { seen.add(it.key); res[seen.size - 1] = ok; if (ok) score++; else wrong.push(c.front + ' → ' + c.back); recordItem(it.key, ok); }
          if (!ok && deck.filter(x => x === it).length < 2) deck.push(it);
          i++; if (i < deck.length) draw(); else onEnd(score, list.length, wrong);
        };
        $('#yes').onclick = () => answer(true); $('#no').onclick = () => answer(false);
      }
    };
    paint();
  };
  draw();
}
function runCartes(v, act) {
  const t0 = Date.now();
  const list = pickQuestions(act, 8).map(it => ({ key: it.key, c: it.c }));
  if (!list.length) { v.innerHTML = '<p>Pas de carte.</p>'; return; }
  cardEngine(v, list, (s, n, w) => finish(v, act, s, n, w, { t0 }));
}

function runAssocie(v, act) {
  const t0 = Date.now();
  const all = shuffle(act.data.pairs || []); const rounds = [];
  for (let k = 0; k < all.length; k += 4) rounds.push(all.slice(k, k + 4));
  if (rounds.length > 1 && rounds[rounds.length - 1].length === 1) rounds[rounds.length - 2].push(...rounds.pop());
  let r = 0, errors = 0; const wrong = [];
  const draw = () => {
    const pairs = rounds[r]; let sel = null, left = pairs.length;
    const L = shuffle(pairs.map((p, k) => ({ t: p[0], k }))), Rr = shuffle(pairs.map((p, k) => ({ t: p[1], k })));
    v.innerHTML = `<div class="stage"><p class="q" style="font-size:1.1em">Touche deux cases qui veulent dire la même chose.</p>${sayBtn('Touche deux cases qui veulent dire la même chose.')}
    <div class="pairs"><div class="col">${L.map(x => `<button data-s="L" data-k="${x.k}">${esc(x.t)}</button>`).join('')}</div><div class="col">${Rr.map(x => `<button data-s="R" data-k="${x.k}">${esc(x.t)}</button>`).join('')}</div></div>
    <p class="soft" style="text-align:center">Manche ${r + 1} sur ${rounds.length}</p></div>`;
    autoSay('Touche deux cases qui veulent dire la même chose.');
    v.querySelectorAll('.pairs button').forEach(b => b.onclick = () => {
      if (!sel) { sel = b; b.classList.add('sel'); return; }
      if (sel === b) { b.classList.remove('sel'); sel = null; return; }
      if (sel.dataset.s === b.dataset.s) { sel.classList.remove('sel'); sel = b; b.classList.add('sel'); return; }
      if (sel.dataset.k === b.dataset.k) {
        const a = sel; a.classList.remove('sel'); b.classList.add('sel');
        setTimeout(() => { a.classList.add('done'); b.classList.add('done'); }, 250);
        sel = null; left--;
        if (!left) setTimeout(() => { r++; if (r < rounds.length) draw(); else { const total = all.length; finish(v, act, Math.max(0, total - errors), total, wrong, { t0 }); } }, 600);
      } else {
        errors++; const p = pairs[+sel.dataset.k]; wrong.push(p[0] + ' ↔ ' + p[1]);
        [sel, b].forEach(x => { x.classList.remove('sel'); x.classList.add('shake'); setTimeout(() => x.classList.remove('shake'), 400); });
        sel = null;
      }
    });
  };
  if (!rounds.length) { v.innerHTML = '<p>Jeu vide.</p>'; return; }
  draw();
}

const stickSvg = `<svg viewBox="0 0 60 26" aria-hidden="true"><path d="M14 13 l-5 9 M14 13 l5 9 M28 13 l-5 9 M28 13 l5 9 M40 13 l-5 9 M40 13 l5 9" stroke="#3f7a35" stroke-width="2" stroke-linecap="round"/><line x1="6" y1="13" x2="52" y2="13" stroke="#4f8f3f" stroke-width="5" stroke-linecap="round"/><circle cx="54" cy="13" r="3.5" fill="#3f7a35"/></svg>`;
function runRanger(v, act) {
  const t0 = Date.now(); const rounds = act.data.rounds || []; let r = 0, score = 0; const wrong = [];
  const draw = () => {
    const rd = rounds[r]; const desc = /d[ée]croissant|plus grand au plus petit|plus lourde? à la plus l[ée]g/i.test(rd.prompt || '');
    const words = rd.items.some(s => isNaN(num(s)));
    const sorted = words ? rd.items.slice() : rd.items.slice().sort((a, b) => desc ? num(b) - num(a) : num(a) - num(b));
    const maxDec = Math.max(...rd.items.map(decimals));
    let placed = [], errors = 0, helped = false;
    const items = shuffle(rd.items);
    const paint = () => {
      const show = s => helped ? padDec(s, maxDec) : s;
      v.innerHTML = `<div class="stage">${dots(rounds.length, r, {})}<p class="q" style="font-size:1.15em">${esc(rd.prompt || 'Range du plus petit au plus grand.')}</p>${sayBtn(rd.prompt || 'Range du plus petit au plus grand.')}
      <div class="placed" aria-label="Déjà rangés">${placed.map(s => `<span>${esc(show(s))} ${esc(rd.unit || '')}</span>`).join('') || '<span style="background:none;color:var(--soft);font-weight:400">Touche le premier…</span>'}</div>
      <div class="sticks">${items.filter(s => !placed.includes(s)).map(s => `<button data-v="${esc(s)}">${stickSvg}${esc(show(s))} ${esc(rd.unit || '')}</button>`).join('')}</div>
      <div id="fb"></div>${!helped && maxDec ? '<button class="btn ghost small" id="help" style="align-self:center">💡 Aide : ajouter les zéros</button>' : ''}</div>`;
      if (!placed.length) autoSay(rd.prompt || '');
      const h = $('#help'); if (h) h.onclick = () => { helped = true; paint(); };
      v.querySelectorAll('[data-v]').forEach(b => b.onclick = () => {
        if (b.dataset.v === sorted[placed.length]) {
          placed.push(b.dataset.v);
          if (placed.length === sorted.length) {
            if (!errors) score++; else wrong.push(rd.items.join(' ; '));
            paint(); $('#fb').innerHTML = `<div class="note good">✓ ${errors ? 'Rangé !' : 'Parfait, du premier coup !'}</div><div class="row end" style="margin-top:12px"><button class="btn" id="nx">Suivant →</button></div>`;
            $('#nx').onclick = () => { r++; if (r < rounds.length) draw(); else finish(v, act, score, rounds.length, wrong, { t0 }); };
          } else paint();
        } else {
          errors++; b.classList.add('shake'); setTimeout(() => b.classList.remove('shake'), 400);
          $('#fb').innerHTML = `<div class="note">Pas encore celui-là. ${maxDec && !helped ? 'Astuce : écris-les tous avec le même nombre de chiffres après la virgule.' : 'Compare d\'abord la partie entière.'}</div>`;
        }
      });
    };
    paint();
  };
  if (!rounds.length) { v.innerHTML = '<p>Jeu vide.</p>'; return; }
  draw();
}
function runLien(v, act) {
  const t0 = Date.now(); const u = String(act.data.url || '');
  v.innerHTML = `<div class="stage"><p class="q">${esc(act.title)}</p>${act.data.text ? `<p class="step-text">${esc(act.data.text)}</p>` : ''}${/^https:\/\//.test(u) ? `<a class="btn" href="${esc(u)}" target="_blank" rel="noopener">▶ Ouvrir</a>` : '<p class="soft">Lien manquant.</p>'}<button class="btn ghost" id="done" style="margin-top:auto">J'ai regardé ✓</button></div>`;
  $('#done').onclick = () => finish(v, act, 0, 0, [], { t0 });
}

function runReview(v) {
  header('À revoir', '#/'); startSession();
  const t0 = Date.now();
  const due = dueItems().slice(0, 6);
  if (!due.length) { v.innerHTML = '<div class="card"><p>Rien à revoir aujourd\'hui. Bravo !</p></div>'; return; }
  const qs = due.filter(x => x.kind === 'q').map(x => ({ key: x.key, q: x.q }));
  const cs = due.filter(x => x.kind === 'c').map(x => ({ key: x.key, c: x.c }));
  let score = 0, total = 0, wrong = [];
  const end = () => finish(v, null, score, total, wrong, { t0 });
  const doCards = () => cs.length ? cardEngine(v, cs, (s, n, w) => { score += s; total += n; wrong = wrong.concat(w); end(); }) : end();
  if (qs.length) quizEngine(v, qs, (s, n, w) => { score += s; total += n; wrong = wrong.concat(w); doCards(); }, { noRetry: true });
  else doCards();
}

/* ---------- espace parent ---------- */
async function parentCall(fn, args) { return rpc(fn, Object.assign({ p_code: S.code, p_pin: S.parentPin }, args)); }
function viewParent(v, tab, arg) {
  endSession();
  header('Espace parent', '#/');
  if (!S.parentPin) return pinPad(v);
  const tabs = [['suivi', 'Suivi'], ['contenu', 'Contenu'], ['reglages', 'Réglages']];
  tab = tab || 'suivi';
  v.innerHTML = `<div class="tabs">${tabs.map(([k, l]) => `<button class="${k === tab ? 'on' : ''}" data-go="#/parent/${k}">${l}</button>`).join('')}<button data-act="lock" style="margin-left:auto">🔒 Verrouiller</button></div><div id="pv"><p class="loading">Chargement…</p></div>`;
  v.querySelector('[data-act=lock]').onclick = () => { S.parentPin = null; go('#/'); };
  const pv = $('#pv');
  if (tab === 'suivi') return parentSuivi(pv);
  if (tab === 'contenu') return arg ? parentEdit(pv, arg) : parentContenu(pv);
  if (tab === 'reglages') return parentReglages(pv);
}
function pinPad(v) {
  let pin = '';
  v.innerHTML = `<h1 style="text-align:center">Code parent</h1><div class="pinshow" id="ps"></div><div class="pin">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '⌫', 0, 'OK'].map(k => `<button data-k="${k}">${k}</button>`).join('')}</div><p id="perr" class="soft" style="text-align:center"></p>`;
  const show = () => $('#ps').textContent = '•'.repeat(pin.length);
  v.querySelectorAll('[data-k]').forEach(b => b.onclick = async () => {
    const k = b.dataset.k;
    if (k === '⌫') pin = pin.slice(0, -1);
    else if (k === 'OK') {
      $('#perr').textContent = 'Vérification…';
      try { await rpc('rev_parent', { p_code: S.code, p_pin: pin }); S.parentPin = pin; route(); }
      catch (e) { pin = ''; show(); $('#perr').textContent = /pin_invalide/.test(e.message) ? 'Code incorrect.' : 'Il faut une connexion internet.'; }
      return;
    } else if (pin.length < 8) pin += k;
    show();
  });
}
async function parentSuivi(pv) {
  let ev;
  try { ev = (await parentCall('rev_parent', {})).events.filter(e => e.kind === 'activity'); }
  catch (e) { pv.innerHTML = '<p>Impossible de charger le suivi (connexion ?).</p>'; return; }
  const days = []; for (let i = 13; i >= 0; i--) days.push(addDays(-i));
  const perDay = Object.fromEntries(days.map(d => [d, 0]));
  for (const e of ev) { const d = dayStr(new Date(e.at)); if (d in perDay) perDay[d] += Math.max(1, Math.round((e.data.seconds || 60) / 60)); }
  const maxM = Math.max(10, ...Object.values(perDay));
  const last7 = ev.filter(e => new Date(e.at) > new Date(Date.now() - 7 * 864e5));
  const scored = ev.filter(e => e.data.total);
  const rate = scored.length ? Math.round(scored.reduce((s, e) => s + e.data.score, 0) / scored.reduce((s, e) => s + e.data.total, 0) * 100) : null;
  const byCh = {};
  for (const e of scored) { const k = (e.data.subject || '') + ' · ' + (e.data.chapter || e.data.title); byCh[k] = byCh[k] || [0, 0]; byCh[k][0] += e.data.score; byCh[k][1] += e.data.total; }
  const miss = {};
  for (const e of ev) for (const w of e.data.wrong || []) miss[w] = (miss[w] || 0) + 1;
  const missTop = Object.entries(miss).sort((a, b) => b[1] - a[1]).slice(0, 10);
  const mins7 = last7.reduce((s, e) => s + (e.data.seconds || 0), 0) / 60;
  pv.innerHTML = `<div class="kpis"><div class="kpi"><b>${last7.length}</b><span>activités sur 7 jours</span></div><div class="kpi"><b>${Math.round(mins7)} min</b><span>de travail sur 7 jours</span></div><div class="kpi"><b>${rate == null ? '–' : rate + ' %'}</b><span>réussite du premier coup</span></div><div class="kpi"><b>${dueItems().length}</b><span>questions à revoir</span></div></div>
  <h2>Minutes par jour (14 jours)</h2><div class="card"><div class="bars">${days.map(d => `<div><i style="height:${perDay[d] / maxM * 100}%" title="${perDay[d]} min"></i>${d.slice(8)}</div>`).join('')}</div></div>
  <h2>Réussite par chapitre</h2><div class="card">${Object.keys(byCh).length ? Object.entries(byCh).map(([k, [s, t]]) => { const p = Math.round(s / t * 100); return `<div class="hbar"><span>${esc(k)}</span><div class="t"><i style="width:${p}%"></i></div><b>${p} %</b></div>`; }).join('') : '<p class="soft">Pas encore de données.</p>'}</div>
  <h2>Ce qui bloque le plus</h2><div class="card">${missTop.length ? `<table><tbody>${missTop.map(([q, n]) => `<tr><td>${esc(q)}</td><td>${n} fois</td></tr>`).join('')}</tbody></table>` : '<p class="soft">Rien pour l\'instant.</p>'}</div>
  <h2>Dernières activités</h2><div class="card">${ev.length ? `<table><tbody>${ev.slice(0, 20).map(e => `<tr><td>${esc(new Date(e.at).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</td><td>${esc(e.data.title)}<br><small class="soft">${esc(e.data.subject || '')}</small></td><td>${e.data.total ? e.data.score + '/' + e.data.total : '✓'}</td></tr>`).join('')}</tbody></table>` : '<p class="soft">Pas encore d\'activité.</p>'}</div>
  <div class="row" style="margin-top:16px"><button class="btn ghost" id="copy">Copier un résumé (pour le PAP ou un RDV)</button></div>`;
  $('#copy').onclick = async () => {
    const txt = [`Suivi des révisions de ${S.data.child_name} (sur l'appli, ${ev.length} activités enregistrées)`, `7 derniers jours : ${last7.length} activités, ${Math.round(mins7)} minutes.`, rate != null ? `Réussite du premier coup : ${rate} %.` : '', 'Par chapitre :', ...Object.entries(byCh).map(([k, [s, t]]) => `- ${k} : ${Math.round(s / t * 100)} %`), missTop.length ? 'Questions les plus souvent ratées :' : '', ...missTop.map(([q, n]) => `- ${q.replace(/\n/g, ' ')} (${n} fois)`)].filter(Boolean).join('\n');
    try { await navigator.clipboard.writeText(txt); toast('Résumé copié'); } catch { toast('Copie impossible sur cet appareil'); }
  };
}

function parentContenu(pv) {
  const row = (n, depth) => {
    const t = n.kind === 'activity' ? (TYPES[n.data.type] || {}).ic : n.kind === 'level' ? '🎓' : n.kind === 'subject' ? (n.data.icon || '📘') : '📗';
    const add = n.kind === 'level' ? 'subject' : n.kind === 'subject' ? 'chapter' : n.kind === 'chapter' ? 'activity' : null;
    return `<div class="item lvl${depth}"><span class="ic">${esc(t)}</span><span class="tx">${esc(n.title)}${n.kind === 'level' && n.data.active === false ? ' <small>(fermé)</small>' : ''}</span>
      <button class="mini" data-up="${esc(n.id)}" aria-label="Monter">↑</button><button class="mini" data-go="#/parent/contenu/${esc(n.id)}" aria-label="Modifier">✎</button>${add ? `<button class="mini" data-add="${add}" data-p="${esc(n.id)}" aria-label="Ajouter dedans">＋</button>` : ''}</div>`;
  };
  const walk = (pid, depth, out) => { for (const n of (pid ? kids(pid) : levels())) { out.push(row(n, depth)); if (n.kind !== 'activity') walk(n.id, depth + 1, out); } return out; };
  pv.innerHTML = `<p class="soft">Touche ＋ pour ajouter une matière, un chapitre ou une activité. Touche ✎ pour modifier ou supprimer. Tu peux aussi me demander dans le projet : « ajoute le chapitre fractions » et je m'en occupe.</p>
  <div class="list tree">${walk(null, 0, []).join('')}</div><div class="row" style="margin-top:14px"><button class="btn ghost" data-add="level" data-p="">＋ Ajouter un niveau</button></div>`;
  pv.querySelectorAll('[data-add]').forEach(b => b.onclick = () => go(`#/parent/contenu/new:${b.dataset.add}:${b.dataset.p}`));
  pv.querySelectorAll('[data-up]').forEach(b => b.onclick = async () => {
    const n = byId(b.dataset.up); const sib = n.parent_id ? kids(n.parent_id) : levels(); const i = sib.indexOf(n); if (i < 1) return;
    const prev = sib[i - 1];
    sib.forEach((s, k) => s.pos = k + 1); [n.pos, prev.pos] = [prev.pos, n.pos];
    try { for (const s of sib) await parentCall('rev_content_put', { p_row: s }); save(LS.cache, S.data); parentContenu(pv); } catch (e) { toast('Erreur : ' + e.message); }
  });
}

/* format texte <-> données des activités */
const FORMATS = {
  fiche: { help: 'Une étape par bloc, séparés par une ligne vide.\n1re ligne = titre de l\'étape.\nLignes suivantes = explication.\nLigne commençant par « Ex: » = exemple encadré.\nLigne « # angle 50 » = dessin d\'un angle (options : rapporteur, ABC).\n« # adj 30 60 » = deux angles côte à côte (option : cache).\n« # opp 50 » = angles opposés par le sommet (option : cache).\n« # bis 70 » = angle et sa bissectrice (options : cache, total, seul).\n\nExemple :\nLa virgule\nElle sépare la partie entière de la partie décimale.\nEx: 8,25 → 8 et 25',
    toText: d => (d.steps || []).map(s => [s.title, s.text, s.figure ? '# ' + s.figure : '', ...(s.example ? String(s.example).split('\n').map(l => 'Ex: ' + l) : [])].filter(Boolean).join('\n')).join('\n\n'),
    fromText: t => ({ steps: t.split(/\n\s*\n/).map(b => b.trim()).filter(Boolean).map(b => { const ls = b.split('\n'); const ex = ls.filter(l => /^ex\s*:/i.test(l)).map(l => l.replace(/^ex\s*:\s*/i, '')); const fg = (ls.find(l => /^#\s/.test(l)) || '').slice(2).trim(); return { title: ls[0], text: ls.slice(1).filter(l => !/^ex\s*:/i.test(l) && !/^#\s/.test(l)).join('\n'), example: ex.join('\n'), figure: fg }; }) }) },
  quiz: { help: 'Une question par bloc, séparés par une ligne vide.\n= bonne réponse (une seule)\n- mauvaise réponse (1 à 3)\n? indice (facultatif)\n! explication (facultatif)\n# angle 50 = dessin (options : rapporteur, ABC)\n\nExemple :\nQuel nombre est le plus grand ?\n= 8,5\n- 8,25\n? Écris 8,5 avec deux chiffres : 8,50\n! 8,50 > 8,25',
    toText: d => (d.questions || []).map(q => [q.q, '= ' + q.answers[0], ...q.answers.slice(1).map(a => '- ' + a), q.hint ? '? ' + q.hint : '', q.explain ? '! ' + q.explain : '', q.figure ? '# ' + q.figure : ''].filter(Boolean).join('\n')).join('\n\n'),
    fromText: t => ({ questions: t.split(/\n\s*\n/).map(b => b.trim()).filter(Boolean).map(b => { const ls = b.split('\n'); const q = ls.filter(l => !/^[=\-?!#]\s/.test(l)).join('\n'); const figure = (ls.find(l => /^#\s/.test(l)) || '').slice(2).trim(); const good = ls.filter(l => /^=\s/.test(l)).map(l => l.slice(2).trim()); const bad = ls.filter(l => /^-\s/.test(l)).map(l => l.slice(2).trim()); const hint = (ls.find(l => /^\?\s/.test(l)) || '').slice(2).trim(); const ex = (ls.find(l => /^!\s/.test(l)) || '').slice(2).trim(); return { q, answers: [good[0] || '', ...bad], hint, explain: ex, figure }; }).filter(q => q.q && q.answers[0] && q.answers.length > 1) }) },
  cartes: { help: 'Une carte par ligne : recto | verso\n\nExemple :\nQue veut dire > ? | plus grand que',
    toText: d => (d.cards || []).map(c => `${c.front} | ${c.back}`).join('\n'),
    fromText: t => ({ cards: t.split('\n').map(l => l.split('|')).filter(p => p.length >= 2 && p[0].trim()).map(p => ({ front: p[0].trim(), back: p.slice(1).join('|').trim() })) }) },
  associe: { help: 'Une paire par ligne : gauche | droite\n\nExemple :\n0,5 | 5 dixièmes',
    toText: d => (d.pairs || []).map(p => `${p[0]} | ${p[1]}`).join('\n'),
    fromText: t => ({ pairs: t.split('\n').map(l => l.split('|')).filter(p => p.length >= 2 && p[0].trim()).map(p => [p[0].trim(), p[1].trim()]) }) },
  ranger: { help: 'Une manche par ligne : consigne | unité | valeurs séparées par ;\nPour des nombres, l\'appli trouve elle-même le bon ordre ; pour des mots, écris-les dans le bon ordre. Écris « décroissant » dans la consigne pour ranger du plus grand au plus petit.\n\nExemple :\nRange du plus petit au plus grand | cm | 6,2 ; 6,45 ; 7',
    toText: d => (d.rounds || []).map(r => `${r.prompt || ''} | ${r.unit || ''} | ${r.items.join(' ; ')}`).join('\n'),
    fromText: t => ({ rounds: t.split('\n').map(l => l.split('|').map(s => s.trim())).filter(p => p.length >= 1 && p[p.length - 1]).map(p => ({ prompt: p.length >= 3 ? p[0] : 'Range du plus petit au plus grand.', unit: p.length >= 2 ? p[p.length - 2] : '', items: p[p.length - 1].split(';').map(s => s.trim()).filter(Boolean) })).filter(r => r.items.length >= 2) }) },
  lien: { help: '1re ligne : adresse (https://…)\nLignes suivantes : ce qu\'il faut regarder ou faire.',
    toText: d => [d.url || '', d.text || ''].join('\n').trim(),
    fromText: t => { const ls = t.split('\n'); return { url: ls[0].trim(), text: ls.slice(1).join('\n').trim() }; } }
};

function parentEdit(pv, arg) {
  let n, isNew = false;
  if (arg.startsWith('new:')) {
    const [, kind, parent] = arg.split(':'); isNew = true;
    n = { id: kind.slice(0, 3) + '-' + uid(), parent_id: parent || null, kind, pos: (parent ? kids(parent).length : levels().length) + 1, title: '', data: kind === 'activity' ? { type: 'quiz', minutes: 3 } : kind === 'level' ? { active: true } : kind === 'subject' ? { icon: '📘', color: '#2f7d4f' } : {} };
  } else { n = JSON.parse(JSON.stringify(byId(arg) || {})); if (!n.id) return go('#/parent/contenu'); }
  const kindName = { level: 'niveau', subject: 'matière', chapter: 'chapitre', activity: 'activité' }[n.kind];
  const parentPath = n.parent_id ? pathOf(n.parent_id).map(x => x.title).join(' › ') : '';
  const t = n.data.type;
  pv.innerHTML = `<h2 style="margin-top:0">${isNew ? 'Nouveau' : 'Modifier'} : ${kindName}</h2>${parentPath ? `<p class="soft">Dans : ${esc(parentPath)}</p>` : ''}
  <form id="ef" class="stack">
   <label>Titre<input id="e-title" value="${esc(n.title)}" required></label>
   ${n.kind === 'level' ? `<label><span><input type="checkbox" id="e-active" ${n.data.active !== false ? 'checked' : ''} style="width:auto"> Niveau ouvert (visible par l'enfant)</span></label>${!isNew && !kids(n.id).length ? '<button type="button" class="btn ghost small" id="e-std">Ajouter les matières habituelles</button>' : ''}` : ''}
   ${n.kind === 'subject' ? `<div class="row"><label style="flex:1">Icône (un emoji)<input id="e-icon" value="${esc(n.data.icon || '')}"></label><label style="flex:1">Couleur<input id="e-color" type="color" value="${esc(n.data.color || '#2f7d4f')}" style="height:48px"></label></div>` : ''}
   ${n.kind === 'chapter' ? `<label>Phrase d'introduction (facultatif)<textarea id="e-intro" style="min-height:80px;font-family:inherit">${esc(n.data.intro || '')}</textarea></label>` : ''}
   ${n.kind === 'activity' ? `<div class="row"><label style="flex:2">Type<select id="e-type">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${k === t ? 'selected' : ''}>${v.ic} ${v.name}</option>`).join('')}</select></label><label style="flex:1">Durée (min)<input id="e-min" type="number" min="1" max="15" value="${esc(n.data.minutes || 3)}"></label></div>
     <div class="help" id="e-help"></div><label>Contenu<textarea id="e-body">${esc(FORMATS[t] ? FORMATS[t].toText(n.data) : '')}</textarea></label><p class="soft" id="e-count"></p>` : ''}
   <div class="row"><button class="btn">Enregistrer</button><button type="button" class="btn ghost" id="e-cancel">Annuler</button>${n.kind === 'activity' && !isNew ? '<button type="button" class="btn ghost" id="e-try">Essayer</button>' : ''}${!isNew ? '<button type="button" class="btn ghost" id="e-del" style="margin-left:auto;color:var(--bad);border-color:var(--bad)">Supprimer</button>' : ''}</div>
   <p id="e-err" class="soft"></p>
  </form><div id="confirm"></div>`;
  const ty = $('#e-type');
  const upd = () => { if (!ty) return; const f = FORMATS[ty.value]; $('#e-help').textContent = f.help; const d = f.fromText($('#e-body').value); const c = d.questions || d.cards || d.pairs || d.rounds || d.steps; $('#e-count').textContent = c ? `${c.length} élément${c.length > 1 ? 's' : ''} reconnu${c.length > 1 ? 's' : ''}` : ''; };
  if (ty) { ty.onchange = upd; $('#e-body').oninput = upd; upd(); }
  $('#e-cancel').onclick = () => go('#/parent/contenu');
  const stdBtn = $('#e-std');
  if (stdBtn) stdBtn.onclick = async () => {
    const list = STD_SUBJECTS[n.title === '6e' ? '6e' : 'other'];
    try { let k = 1; for (const [id, title, icon, color] of list) { const row = { id: n.title + '-' + id, parent_id: n.id, kind: 'subject', pos: k++, title, data: { icon, color } }; await parentCall('rev_content_put', { p_row: row }); C().push(row); } save(LS.cache, S.data); toast('Matières ajoutées'); go('#/parent/contenu'); } catch (e) { $('#e-err').textContent = 'Erreur : ' + e.message; }
  };
  $('#ef').onsubmit = async e => {
    e.preventDefault();
    n.title = $('#e-title').value.trim(); if (!n.title) return;
    if (n.kind === 'level') n.data.active = $('#e-active').checked;
    if (n.kind === 'subject') { n.data.icon = $('#e-icon').value.trim(); n.data.color = $('#e-color').value; }
    if (n.kind === 'chapter') n.data.intro = $('#e-intro').value.trim();
    if (n.kind === 'activity') {
      const type = ty.value; const parsed = FORMATS[type].fromText($('#e-body').value);
      const c = parsed.questions || parsed.cards || parsed.pairs || parsed.rounds || parsed.steps;
      if (c && !c.length) { $('#e-err').textContent = 'Je ne reconnais aucun élément : regarde l\'exemple au-dessus.'; return; }
      n.data = Object.assign({ type, minutes: +$('#e-min').value || 3 }, parsed);
    }
    $('#e-err').textContent = 'Enregistrement…';
    try {
      await parentCall('rev_content_put', { p_row: n });
      const i = C().findIndex(x => x.id === n.id); if (i >= 0) C()[i] = n; else C().push(n);
      save(LS.cache, S.data); toast('Enregistré');
      go(n.kind === 'activity' || n.kind === 'level' ? '#/parent/contenu' : '#/parent/contenu');
    } catch (er) { $('#e-err').textContent = 'Erreur : ' + er.message; }
  };
  const tr = $('#e-try'); if (tr) tr.onclick = () => { S.parentPin = S.parentPin; go('#/a/' + n.id); };
  const del = $('#e-del');
  if (del) del.onclick = () => {
    const sub = C().filter(x => pathOf(x.id).some(p => p.id === n.id)).length - 1;
    $('#confirm').innerHTML = `<div class="note">Supprimer « ${esc(n.title)} »${sub > 0 ? ` et les ${sub} élément${sub > 1 ? 's' : ''} qu'il contient` : ''} ? <div class="row" style="margin-top:10px"><button class="btn sun small" id="c-yes">Oui, supprimer</button><button class="btn ghost small" id="c-no">Non</button></div></div>`;
    $('#c-no').onclick = () => $('#confirm').innerHTML = '';
    $('#c-yes').onclick = async () => {
      try { await parentCall('rev_content_del', { p_id: n.id }); const gone = new Set(C().filter(x => pathOf(x.id).some(p => p.id === n.id)).map(x => x.id)); S.data.content = C().filter(x => !gone.has(x.id)); save(LS.cache, S.data); toast('Supprimé'); go('#/parent/contenu'); }
      catch (er) { $('#e-err').textContent = 'Erreur : ' + er.message; }
    };
  };
}

function parentReglages(pv) {
  const link = location.origin + location.pathname + '?famille=' + encodeURIComponent(S.code);
  pv.innerHTML = `<form id="rf" class="stack card"><label>Prénom de l'enfant<input id="r-name" value="${esc(S.data.child_name || '')}"></label>
   <label>Durée d'une séance (minutes)<input id="r-min" type="number" min="5" max="30" value="${esc((S.data.settings || {}).session_minutes || 10)}"></label>
   <button class="btn">Enregistrer</button><p id="r-msg" class="soft"></p></form>
  <h2>Changer le code parent</h2><form id="pf" class="stack card"><label>Nouveau code (4 à 8 chiffres)<input id="p-new" inputmode="numeric" pattern="[0-9]{4,8}" autocomplete="off"></label><button class="btn">Changer</button><p id="p-msg" class="soft"></p></form>
  <h2>Remettre à zéro</h2><div class="card stack"><p>Efface toute la progression (feuilles, scores, questions à revoir, suivi). Le contenu et les codes sont gardés. Sur chaque appareil, ferme puis rouvre l'appli.</p><button class="btn ghost" id="rz" style="color:var(--bad);border-color:var(--bad)">Remettre la progression à zéro</button><div id="rzc"></div></div>
  <h2>Ajouter un appareil</h2><div class="card stack"><p>Ouvre ce lien sur le téléphone ou la tablette, puis « Ajouter à l'écran d'accueil ». La progression est la même sur tous les appareils.</p><div class="help" style="word-break:break-all">${esc(link)}</div><button class="btn ghost" id="cp">Copier le lien</button></div>`;
  $('#rz').onclick = () => {
    $('#rzc').innerHTML = `<div class="note">Tout effacer ? Ça ne peut pas être annulé.<div class="row" style="margin-top:10px"><button class="btn sun small" id="rz-yes">Oui, tout effacer</button><button class="btn ghost small" id="rz-no">Non</button></div></div>`;
    $('#rz-no').onclick = () => $('#rzc').innerHTML = '';
    $('#rz-yes').onclick = async () => {
      try { const r = await parentCall('rev_reset', {}); S.data.progress = {}; S.queue = { progress: {}, events: [] }; save(LS.queue, S.queue); save(LS.cache, S.data); save('rev-reset', r.reset_at); S.data.settings = Object.assign({}, S.data.settings, { reset_at: r.reset_at }); $('#rzc').innerHTML = '<p class="soft">C\'est fait : tout est remis à zéro.</p>'; }
      catch (er) { $('#rzc').innerHTML = '<p class="soft">Erreur : ' + esc(er.message) + '</p>'; }
    };
  };
  $('#cp').onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Lien copié'); } catch { toast('Copie impossible'); } };
  $('#rf').onsubmit = async e => {
    e.preventDefault(); const settings = Object.assign({}, S.data.settings, { session_minutes: +$('#r-min').value || 10 });
    try { await parentCall('rev_settings', { p_settings: settings, p_child_name: $('#r-name').value.trim() }); S.data.settings = settings; S.data.child_name = $('#r-name').value.trim() || S.data.child_name; save(LS.cache, S.data); $('#r-msg').textContent = 'Enregistré.'; } catch (er) { $('#r-msg').textContent = 'Erreur : ' + er.message; }
  };
  $('#pf').onsubmit = async e => {
    e.preventDefault(); const nw = $('#p-new').value.trim();
    if (!/^\d{4,8}$/.test(nw)) { $('#p-msg').textContent = 'Le code doit faire 4 à 8 chiffres.'; return; }
    try { await parentCall('rev_set_pin', { p_new: nw }); S.parentPin = nw; $('#p-new').value = ''; $('#p-msg').textContent = 'Code changé.'; } catch (er) { $('#p-msg').textContent = 'Erreur : ' + er.message; }
  };
}

/* ---------- démarrage ---------- */
function applyPrefs() { document.body.classList.toggle('big', !!S.prefs.big); }
document.addEventListener('click', e => {
  const s = e.target.closest('[data-say]'); if (s) { speak(s.dataset.say); return; }
  const g = e.target.closest('[data-go]'); if (g) go(g.dataset.go);
});
window.addEventListener('online', () => { flush(); });
setInterval(flush, 30000);

async function boot() {
  applyPrefs();
  const qp = new URLSearchParams(location.search).get('famille');
  if (qp) { S.code = qp.trim().toLowerCase(); save(LS.code, S.code); history.replaceState(null, '', location.pathname + location.hash); }
  route();
  if (S.code) {
    const hadData = !!S.data;
    try { await pull(); setSync(''); }
    catch (e) {
      if (/code_invalide/.test(e.message)) { S.code = null; S.data = null; localStorage.removeItem(LS.code); }
      else setSync('off');
    }
    flush();
    const r = location.hash.replace(/^#\/?/, '').split('/')[0];
    if (!hadData || (r !== 'a' && r !== 'revoir' && r !== 'parent')) route();
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
}
boot();
}
