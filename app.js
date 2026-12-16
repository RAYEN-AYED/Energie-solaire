/* ==========================================================================
   Zénith — simulateur solaire, devis, chantiers, parc et chiffres
   ========================================================================== */
(() => {
  'use strict';

  // ---------------------------------------------------------------- outils
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const NS = 'http://www.w3.org/2000/svg';
  const svgEl = (tag, attrs = {}, parent) => {
    const el = document.createElementNS(NS, tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(el);
    return el;
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rad = d => d * Math.PI / 180;
  const deg = r => r * 180 / Math.PI;
  const nf = (v, d = 0) => new Intl.NumberFormat('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
  const dt = v => nf(Math.round(v)) + ' DT';
  const hhmm = h => { const m = Math.round(h * 60); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const store = {
    get(k, d) { try { const v = localStorage.getItem('zenith-' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('zenith-' + k, JSON.stringify(v)); } catch (e) { /* stockage indisponible */ } },
  };

  // ---------------------------------------------------------------- constantes métier
  const PANEL_KW = 0.425;
  const PRICE_KWC = 2700;
  const BATT_PRICE = 4900;
  const BATT_CAP = 10;
  const TARIF = 0.32;      // DT / kWh consommé (moyenne démo)
  const RESALE = 0.12;     // DT / kWh injecté (démo)
  const CO2 = 0.48;        // kg / kWh
  const LAT = rad(36.8);
  const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const MSHORT = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];
  const DOY = [15, 46, 74, 105, 135, 166, 196, 227, 258, 288, 319, 349];
  const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const WEATHER = [.62, .66, .72, .78, .85, .91, .95, .93, .84, .75, .65, .6];
  const GOVS = { Tunis: 1, Ariana: 1, Bizerte: .97, Nabeul: 1, Sousse: 1.03, Monastir: 1.03, Kairouan: 1.05, Sfax: 1.06, 'Gabès': 1.08, Tozeur: 1.12, Jendouba: .96, 'Médenine': 1.09 };
  const ORIENT = { '-90': 'Est', '-45': 'Sud-Est', '0': 'Sud', '45': 'Sud-Ouest', '90': 'Ouest' };
  const ROWS = 3, COLS = 7, CHIMNEY = 5; // cheminée : rangée 0, colonne 5

  // ---------------------------------------------------------------- astronomie
  function sunPos(h, m) {
    const decl = rad(23.45 * Math.sin(2 * Math.PI * (284 + DOY[m]) / 365));
    const w = rad(15 * (h - 12.35));
    const sinA = Math.sin(LAT) * Math.sin(decl) + Math.cos(LAT) * Math.cos(decl) * Math.cos(w);
    const el = Math.asin(clamp(sinA, -1, 1));
    const az = Math.atan2(Math.sin(w), Math.cos(w) * Math.sin(LAT) - Math.tan(decl) * Math.cos(LAT));
    return { el: deg(el), az: deg(az) };
  }
  // éclairement (W/m²) sur un plan d'azimut azp et d'inclinaison tilt, par ciel clair
  function irr(sun, azp, tilt) {
    if (sun.el <= 0) return { g: 0, cos: 0 };
    const a = rad(sun.el), b = rad(tilt);
    const am = 1 / (Math.sin(a) + 0.50572 * Math.pow(sun.el + 6.07995, -1.6364));
    const dni = 1353 * Math.pow(0.7, Math.pow(am, 0.678));
    const cos = Math.sin(a) * Math.cos(b) + Math.cos(a) * Math.sin(b) * Math.cos(rad(sun.az - azp));
    const g = dni * Math.max(0, cos) + 0.1 * dni * (1 + Math.cos(b)) / 2;
    return { g, cos: Math.max(0, cos) };
  }
  // puissance par kWc (kW), par ciel clair
  const perKwc = (h, m, azp, tilt) => irr(sunPos(h, m), azp, tilt).g / 1000 * 0.86;

  // consommation d'une maison (kW)
  const gauss = (x, mu, s) => Math.exp(-((x - mu) ** 2) / (2 * s * s));
  const load = (h, m) => 0.32 + 0.9 * gauss(h, 7.8, 1.1) + 0.55 * gauss(h, 13, 1.6) + 1.7 * gauss(h, 20.3, 1.7) + (m >= 5 && m <= 8 ? 1.1 * gauss(h, 15, 2.6) : 0) + (m <= 1 || m === 11 ? 0.5 * gauss(h, 19, 3) : 0);

  // ---------------------------------------------------------------- état
  const DEFAULT_SIM = { cells: Array.from({ length: ROWS * COLS }, (_, i) => (i >= 7 && i < 14) || (i >= 15 && i < 20)), az: 0, tilt: 30, month: 5, hour: 12, battery: true };
  let sim = Object.assign({}, DEFAULT_SIM, store.get('sim', {}));
  if (!Array.isArray(sim.cells) || sim.cells.length !== ROWS * COLS) sim.cells = DEFAULT_SIM.cells.slice();
  sim.cells[CHIMNEY] = false;

  const DEFAULT_JOBS = [
    { id: 'ZN-2611', name: 'Hichem Trabelsi', gov: 'Sousse', kwc: 4.3, step: 'etude' },
    { id: 'ZN-2612', name: 'Café El Medina', gov: 'Tunis', kwc: 6.8, step: 'etude' },
    { id: 'ZN-2608', name: 'Amel Gharbi', gov: 'Bizerte', kwc: 3.4, step: 'dossier' },
    { id: 'ZN-2609', name: 'Ferme Zitouna', gov: 'Kairouan', kwc: 12.8, step: 'dossier' },
    { id: 'ZN-2605', name: 'Nour Jaziri', gov: 'Nabeul', kwc: 5.1, step: 'pose' },
    { id: 'ZN-2606', name: 'Karim Bouaziz', gov: 'Sfax', kwc: 7.7, step: 'pose' },
    { id: 'ZN-2602', name: 'Leila Mansour', gov: 'Gabès', kwc: 4.7, step: 'service' },
  ];
  const DEFAULT_SITES = [
    { id: 'ZN-2602', name: 'Leila Mansour', gov: 'Gabès', kwc: 4.7, az: 0 },
    { id: 'ZN-2540', name: 'Résidence Les Pins', gov: 'Tunis', kwc: 9.4, az: 0 },
    { id: 'ZN-2551', name: 'Boulangerie Ennour', gov: 'Sousse', kwc: 6, az: -45 },
    { id: 'ZN-2518', name: 'Hôtel Dar Yasmine', gov: 'Tozeur', kwc: 17, az: 0 },
    { id: 'ZN-2563', name: 'Olfa Haddad', gov: 'Sfax', kwc: 3.8, az: 45 },
    { id: 'ZN-2527', name: 'Clinique Azur', gov: 'Monastir', kwc: 14.5, az: 0 },
    { id: 'ZN-2574', name: 'Moez Karoui', gov: 'Nabeul', kwc: 5.5, az: -90 },
    { id: 'ZN-2532', name: 'Ferme Oued Mliz', gov: 'Jendouba', kwc: 11, az: 90 },
  ];
  let jobs = store.get('jobs', null) || DEFAULT_JOBS.map(j => ({ ...j }));
  let sites = store.get('sites', null) || DEFAULT_SITES.map(s => ({ ...s }));
  let seq = store.get('seq', 2613);
  const save = () => { store.set('sim', sim); store.set('jobs', jobs); store.set('sites', sites); store.set('seq', seq); };

  // ---------------------------------------------------------------- toast & modale
  let toastT;
  function toast(msg, bad = false) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.toggle('bad', bad);
    t.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('show'), 2800);
  }
  let lastFocus;
  function openModal(title, body) {
    lastFocus = document.activeElement;
    $('#mTitle').textContent = title;
    $('#mBody').textContent = body;
    $('#modal').hidden = false;
    $('#mClose').focus();
  }
  function closeModal() {
    $('#modal').hidden = true;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  $('#mClose').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
  document.addEventListener('keydown', e => {
    if ($('#modal').hidden) return;
    if (e.key === 'Escape') closeModal();
    if (e.key === 'Tab') { e.preventDefault(); $('#mClose').focus(); }
  });

  // ---------------------------------------------------------------- thème & navigation
  const themeBtn = $('#themeBtn');
  function syncTheme() {
    const light = document.documentElement.dataset.theme === 'light';
    themeBtn.setAttribute('aria-label', light ? 'Passer au thème sombre' : 'Passer au thème clair');
    $('meta[name="theme-color"]').setAttribute('content', light ? '#f7f3ec' : '#0a0f1c');
  }
  themeBtn.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('zenith-theme', next); } catch (e) { /* ignoré */ }
    syncTheme();
  });
  syncTheme();
  const burger = $('#burger'), nav = $('#nav');
  burger.addEventListener('click', () => {
    const open = burger.getAttribute('aria-expanded') !== 'true';
    burger.setAttribute('aria-expanded', open);
    burger.setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu');
    nav.classList.toggle('open', open);
  });
  $$('#nav a').forEach(a => a.addEventListener('click', () => {
    burger.setAttribute('aria-expanded', 'false');
    burger.setAttribute('aria-label', 'Ouvrir le menu');
    nav.classList.remove('open');
  }));

  // apparition au défilement
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.08 }) : null;
  $$('.sec-head, .card, .board, .parc').forEach(el => { if (io && !reduced) { el.classList.add('reveal'); io.observe(el); } });

  // curseurs : remplissage coloré
  const paintRange = r => r.style.setProperty('--p', ((r.value - r.min) / (r.max - r.min) * 100) + '%');

  // ================================================================ SIMULATEUR
  const scene = $('#scene');
  const cellsG = $('#cells');
  const roofPt = (u, v) => [lerp(lerp(170, 630, u), lerp(110, 690, u), v), lerp(150, 300, v)];
  const cellGeo = [];
  (function buildRoof() {
    const u0 = .03, u1 = .97, v0 = .1, v1 = .95, gap = .012;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const ua = lerp(u0, u1, c / COLS) + gap, ub = lerp(u0, u1, (c + 1) / COLS) - gap;
        const va = lerp(v0, v1, r / ROWS) + gap * 2, vb = lerp(v0, v1, (r + 1) / ROWS) - gap * 2;
        const pts = [roofPt(ua, va), roofPt(ub, va), roofPt(ub, vb), roofPt(ua, vb)];
        const cx = pts.reduce((s, p) => s + p[0], 0) / 4, cy = pts.reduce((s, p) => s + p[1], 0) / 4;
        const i = r * COLS + c;
        cellGeo.push({ pts, cx, cy });
        if (i === CHIMNEY) continue;
        const g = svgEl('g', { class: 'cell', 'data-i': i, tabindex: 0, role: 'button' }, cellsG);
        const P = pts.map(p => p.join(',')).join(' ');
        svgEl('polygon', { class: 'slot', points: P }, g);
        const pg = svgEl('g', { class: 'pnl' }, g);
        svgEl('polygon', { class: 'pnl-face', points: P }, pg);
        // quadrillage des cellules du panneau
        for (let k = 1; k < 4; k++) {
          const t = k / 4;
          const a = [lerp(pts[0][0], pts[1][0], t), lerp(pts[0][1], pts[1][1], t)], b = [lerp(pts[3][0], pts[2][0], t), lerp(pts[3][1], pts[2][1], t)];
          svgEl('line', { class: 'pnl-grid', x1: a[0], y1: a[1], x2: b[0], y2: b[1] }, pg);
        }
        const mA = [lerp(pts[0][0], pts[3][0], .5), lerp(pts[0][1], pts[3][1], .5)], mB = [lerp(pts[1][0], pts[2][0], .5), lerp(pts[1][1], pts[2][1], .5)];
        svgEl('line', { class: 'pnl-grid', x1: mA[0], y1: mA[1], x2: mB[0], y2: mB[1] }, pg);
        const sh = [pts[0], [lerp(pts[0][0], pts[1][0], .45), pts[0][1]], [lerp(pts[3][0], pts[2][0], .15), pts[3][1]], pts[3]];
        svgEl('polygon', { class: 'pnl-shine', points: sh.map(p => p.join(',')).join(' '), opacity: 0 }, pg);
      }
    }
    // cheminée
    const ch = cellGeo[CHIMNEY];
    const x0 = ch.cx - 17, x1 = ch.cx + 17, yb = ch.pts[2][1] - 6, yt = ch.pts[0][1] - 48;
    $('#chimneyPoly').setAttribute('points', `${x0},${yt} ${x1},${yt} ${x1},${yb} ${x0},${yb}`);
    $('#chimneyTop').setAttribute('points', `${x0 - 5},${yt - 8} ${x1 + 5},${yt - 8} ${x1 + 5},${yt} ${x0 - 5},${yt}`);
    // étoiles
    for (let k = 0; k < 40; k++) svgEl('circle', { cx: (k * 197) % 800, cy: (k * 89) % 140 + 6, r: k % 3 ? 1 : 1.6, fill: '#fff' }, $('#stars'));
    // collines lointaines (devant le soleil couchant)
    const hills = svgEl('path', { d: 'M0 175 C 90 140, 170 150, 260 165 S 430 130, 520 155 S 700 140, 800 160 L800 400 L0 400 Z', fill: '#4f6a5a', opacity: '.9', id: 'hills' });
    scene.insertBefore(hills, $('#house'));
    const near = svgEl('path', { d: 'M0 260 C 150 240, 300 270, 420 255 S 650 240, 800 262 L800 400 L0 400 Z', fill: '#5f7d4a', id: 'hills2' });
    scene.insertBefore(near, $('#house'));
  })();

  const cellEls = $$('.cell', cellsG);
  const cellEl = i => cellsG.querySelector(`.cell[data-i="${i}"]`);
  const placed = () => sim.cells.filter(Boolean).length;
  const kwc = () => placed() * PANEL_KW;

  // ombre de la cheminée : polygone = base de la cheminée + sa projection opposée au soleil
  function shadowPoly(sun) {
    if (sun.el <= 1) return null;
    const ch = cellGeo[CHIMNEY];
    const L = Math.min(5, 1.15 / Math.tan(rad(sun.el)));
    const dx = -Math.sin(rad(sun.az)) * L * 62;
    const dy = -Math.cos(rad(sun.az)) * L * 14 + 10;
    const base = [[ch.cx - 17, ch.pts[0][1] + 4], [ch.cx + 17, ch.pts[0][1] + 4], [ch.cx + 17, ch.pts[2][1] - 6], [ch.cx - 17, ch.pts[2][1] - 6]];
    const pts = base.concat(base.map(p => [p[0] + dx, p[1] + dy]));
    return hull(pts);
  }
  function hull(P) {
    P = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (const p of P.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  function inPoly(x, y, poly) {
    let ins = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins;
    }
    return ins;
  }
  function shadedSet(sun) {
    const poly = shadowPoly(sun), s = new Set();
    if (!poly) return s;
    cellGeo.forEach((g, i) => { if (i !== CHIMNEY && inPoly(g.cx, g.cy, poly)) s.add(i); });
    return s;
  }

  // production instantanée du toit (kW, ciel clair)
  function roofPower(h, m, cfg = sim) {
    const sun = sunPos(h, m);
    const { g } = irr(sun, cfg.az, cfg.tilt);
    if (!g) return 0;
    const sh = shadedSet(sun);
    let n = 0;
    cfg.cells.forEach((on, i) => { if (on) n += sh.has(i) ? 0.2 : 1; });
    return n * PANEL_KW * g / 1000 * 0.86;
  }

  // simulation d'une journée au quart d'heure, avec batterie
  function simulateDay(m, cfg = sim, upTo = 24, weather = 1) {
    const step = 0.25;
    let soc = BATT_CAP * 0.25;
    const r = { prod: 0, self: 0, exp: 0, imp: 0, load: 0, soc, flows: null, curve: [] };
    for (let h = 0; h <= upTo + 1e-9 && h < 24; h += step) {
      const P = roofPower(h, m, cfg) * weather, L = load(h, m);
      const direct = Math.min(P, L);
      let surplus = P - direct, deficit = L - direct, ch = 0, dis = 0;
      if (cfg.battery) {
        ch = Math.min(surplus, 5, (BATT_CAP - soc) / step);
        dis = Math.min(deficit, 5, Math.max(0, (soc - BATT_CAP * 0.1) / step));
      }
      const exp = surplus - ch, imp = deficit - dis;
      soc = clamp(soc + (ch - dis) * step, 0, BATT_CAP);
      r.prod += P * step; r.exp += exp * step; r.imp += imp * step; r.load += L * step;
      r.flows = { P, L, direct, ch, dis, exp, imp, soc };
      r.curve.push([h, P, L]);
    }
    r.self = r.prod - r.exp;
    r.soc = soc;
    return r;
  }

  // calibrage : un toit plein sud à 30° produit 1 650 kWh par kWc et par an en Tunisie
  const calib = (() => {
    const one = { cells: Array.from({ length: ROWS * COLS }, (_, i) => i === 14), az: 0, tilt: 30, battery: false };
    let y = 0;
    for (let m = 0; m < 12; m++) y += simulateDay(m, one, 24, WEATHER[m]).prod * DAYS[m];
    return 1650 / (y / PANEL_KW);
  })();
  const yieldMonth = (m, az = 0, tilt = 30) => {
    let s = 0;
    for (let h = 4; h <= 20; h += 0.5) s += perKwc(h, m, az, tilt) * 0.5;
    return s * WEATHER[m] * DAYS[m] * calib;
  };

  function annual(cfg = sim) {
    const a = { prod: 0, self: 0, exp: 0 };
    for (let m = 0; m < 12; m++) {
      const d = simulateDay(m, cfg, 24, WEATHER[m] * calib);
      a.prod += d.prod * DAYS[m]; a.self += d.self * DAYS[m]; a.exp += d.exp * DAYS[m];
    }
    a.save = a.self * TARIF + a.exp * RESALE;
    a.cost = kwc() * PRICE_KWC * 0.8 + (cfg.battery ? BATT_PRICE : 0);
    a.roi = a.save > 0 ? a.cost * 1.07 / a.save : 0;
    return a;
  }

  // couleurs du ciel selon la hauteur du soleil
  const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const mixC = (a, b, t) => 'rgb(' + hex(a).map((v, i) => Math.round(lerp(v, hex(b)[i], clamp(t, 0, 1)))).join(',') + ')';
  function skyColors(el) {
    if (el < 0) { const t = (el + 7) / 7; return [mixC('#070d24', '#3b4580', t), mixC('#1a2550', '#ff9a62', t)]; }
    const t = el / 28;
    return [mixC('#3b4580', '#2f6fd6', t), mixC('#ff9a62', '#a9d3ff', t)];
  }

  const sunX = az => clamp(400 + az * 3.3, 20, 780);
  const sunY = el => 170 - el * 1.85;

  function drawArc() {
    let d = '';
    for (let h = 4; h <= 21; h += 0.25) {
      const s = sunPos(h, sim.month);
      if (s.el < -4) continue;
      d += (d ? ' L' : 'M') + sunX(s.az).toFixed(1) + ' ' + sunY(s.el).toFixed(1);
    }
    $('#sunArc').setAttribute('d', d);
  }

  // ------------------------------------------------ rendu de la scène
  let lastShade = '';
  function renderScene() {
    const h = sim.hour, m = sim.month, sun = sunPos(h, m);
    const [c1, c2] = skyColors(sun.el);
    $('#sky1').setAttribute('stop-color', c1);
    $('#sky2').setAttribute('stop-color', c2);
    $('#stars').setAttribute('opacity', clamp(-sun.el / 6, 0, 1));
    scene.classList.toggle('night', sun.el < 0);
    $('#sun').setAttribute('transform', `translate(${sunX(sun.az).toFixed(1)} ${sunY(sun.el).toFixed(1)})`);
    const poly = shadowPoly(sun);
    $('#shadow').setAttribute('points', poly ? poly.map(p => p.map(v => v.toFixed(1)).join(',')).join(' ') : '');
    const sh = shadedSet(sun);
    const { g, cos } = irr(sun, sim.az, sim.tilt);
    const shine = clamp(g / 1000, 0, 1) * (0.25 + 0.6 * cos);
    cellEls.forEach(el => {
      const i = +el.dataset.i, on = sim.cells[i];
      el.classList.toggle('on', on);
      el.classList.toggle('shaded', on && sh.has(i));
      el.querySelector('.pnl-shine').setAttribute('opacity', (on && !sh.has(i) ? shine : 0).toFixed(2));
      const r = Math.floor(i / COLS) + 1, c = i % COLS + 1;
      el.setAttribute('aria-label', `Rangée ${r}, colonne ${c} : ${on ? (sh.has(i) ? 'panneau à l\'ombre' : 'panneau posé') : 'emplacement libre'}`);
    });
    const shadeKey = [...sh].join(',');
    if (shadeKey !== lastShade) lastShade = shadeKey;
    $('#clockTxt').textContent = hhmm(h);
    $('#sunTxt').textContent = sun.el > 0 ? `Soleil à ${Math.round(sun.el)}° · ${sh.size && placed() ? [...sh].filter(i => sim.cells[i]).length + ' panneau(x) à l\'ombre' : 'aucune ombre'}` : 'Nuit : le soleil est couché';
  }

  // ------------------------------------------------ flux d'énergie
  function renderFlow() {
    const d = simulateDay(sim.month, sim, sim.hour);
    const f = d.flows;
    const set = (id, v) => {
      const p = $('#' + id);
      const on = v > 0.02;
      p.classList.toggle('on', on);
      p.style.setProperty('--d', clamp(2.2 - v * 0.28, 0.35, 2.2).toFixed(2) + 's');
    };
    set('fSolHouse', f.direct * (f.P > 0.02 ? 1 : 0));
    set('fSolBatt', f.ch);
    set('fSolGrid', f.exp);
    set('fBattHouse', f.dis);
    set('fGridHouse', f.imp);
    $('#nSol').textContent = nf(f.P, 2) + ' kW';
    $('#nHouse').textContent = nf(f.L, 2) + ' kW';
    $('#nBatt').textContent = sim.battery ? nf(f.soc / BATT_CAP * 100) + ' %' : '—';
    $('#nGrid').textContent = (f.exp > 0.02 ? '↑ ' + nf(f.exp, 2) : f.imp > 0.02 ? '↓ ' + nf(f.imp, 2) : '0') + ' kW';
    $('#battFill').setAttribute('height', sim.battery ? (36 * f.soc / BATT_CAP).toFixed(1) : 0);
    $('#battFill').setAttribute('y', sim.battery ? (48 - 36 * f.soc / BATT_CAP + 2).toFixed(1) : 48);
    let txt;
    if (f.P < 0.02) txt = f.dis > 0.02 ? 'Nuit : la batterie alimente la maison.' : 'Nuit : la maison puise sur le réseau.';
    else if (f.exp > 0.02) txt = f.ch > 0.02 ? 'Surplus : la batterie se charge et le reste part sur le réseau.' : 'Surplus : la maison est couverte, le reste est injecté sur le réseau.';
    else if (f.ch > 0.02) txt = 'Les panneaux couvrent la maison et chargent la batterie.';
    else if (f.imp > 0.02 || f.dis > 0.02) txt = 'Les panneaux ne suffisent pas : ' + (f.dis > 0.02 ? 'la batterie complète.' : 'le réseau complète.');
    else txt = 'La maison tourne à 100 % au soleil.';
    $('#flowTxt').textContent = txt;
    $('#liveKw').textContent = nf(f.P, 2);
    return d;
  }

  // ------------------------------------------------ courbe journalière
  const dc = $('#dayChart');
  const DC = { w: 560, h: 260, l: 40, r: 14, t: 14, b: 30, h0: 5, h1: 20 };
  const dcx = h => DC.l + (h - DC.h0) / (DC.h1 - DC.h0) * (DC.w - DC.l - DC.r);
  let dcMax = 5;
  const dcy = v => DC.h - DC.b - v / dcMax * (DC.h - DC.t - DC.b);
  function renderDayChart() {
    const full = simulateDay(sim.month, sim, 24);
    const pts = full.curve.filter(p => p[0] >= DC.h0 && p[0] <= DC.h1);
    dcMax = Math.max(2, ...pts.map(p => Math.max(p[1], p[2]))) * 1.15;
    dc.innerHTML = '';
    const defs = svgEl('defs', {}, dc);
    const lg = svgEl('linearGradient', { id: 'dayArea', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    svgEl('stop', { offset: 0, 'stop-color': '#ffb627', 'stop-opacity': '.55' }, lg);
    svgEl('stop', { offset: 1, 'stop-color': '#ffb627', 'stop-opacity': '0' }, lg);
    const step = dcMax > 8 ? 2 : 1;
    for (let v = 0; v <= dcMax; v += step) {
      svgEl('line', { class: 'ax', x1: DC.l, x2: DC.w - DC.r, y1: dcy(v), y2: dcy(v) }, dc);
      svgEl('text', { x: DC.l - 8, y: dcy(v) + 4, 'text-anchor': 'end' }, dc).textContent = v;
    }
    svgEl('text', { x: DC.l + 6, y: DC.t + 4 }, dc).textContent = 'kW';
    for (let h = 6; h <= 20; h += 2) svgEl('text', { x: dcx(h), y: DC.h - 8, 'text-anchor': 'middle' }, dc).textContent = h + 'h';
    const line = pts.map((p, i) => (i ? 'L' : 'M') + dcx(p[0]).toFixed(1) + ' ' + dcy(p[1]).toFixed(1)).join(' ');
    svgEl('path', { class: 'area', d: line + ` L${dcx(DC.h1)} ${dcy(0)} L${dcx(DC.h0)} ${dcy(0)} Z` }, dc);
    svgEl('path', { class: 'solLine', d: line }, dc);
    svgEl('path', { class: 'loadLine', d: pts.map((p, i) => (i ? 'L' : 'M') + dcx(p[0]).toFixed(1) + ' ' + dcy(p[2]).toFixed(1)).join(' ') }, dc);
    svgEl('line', { class: 'cursor', id: 'dcCur', y1: DC.t, y2: DC.h - DC.b }, dc);
    svgEl('circle', { class: 'knob', id: 'dcKnob', r: 7 }, dc);
    $('#dayKwh').textContent = nf(full.prod, 1);
    moveDayCursor();
  }
  function moveDayCursor() {
    const x = dcx(sim.hour), P = roofPower(sim.hour, sim.month);
    const cur = $('#dcCur'), k = $('#dcKnob');
    if (!cur) return;
    cur.setAttribute('x1', x); cur.setAttribute('x2', x);
    k.setAttribute('cx', x); k.setAttribute('cy', dcy(P));
  }
  function hourFromChart(e) {
    const r = dc.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width * DC.w;
    return clamp(Math.round((DC.h0 + (x - DC.l) / (DC.w - DC.l - DC.r) * (DC.h1 - DC.h0)) * 4) / 4, DC.h0, DC.h1);
  }
  let dcDrag = false;
  dc.addEventListener('pointerdown', e => { dcDrag = true; stopPlay(); setHour(hourFromChart(e)); });
  window.addEventListener('pointermove', e => { if (dcDrag) setHour(hourFromChart(e)); });
  window.addEventListener('pointerup', () => { dcDrag = false; });

  // ------------------------------------------------ résultats annuels
  function renderResults() {
    const a = annual();
    $('#rKwc').textContent = nf(kwc(), 2);
    $('#rYear').textContent = nf(a.prod);
    $('#rSave').textContent = nf(a.save);
    $('#rRoi').textContent = a.roi ? nf(a.roi, 1) + ' ans' : '—';
    $('#rSelf').textContent = a.prod ? nf(a.self / a.prod * 100) : '0';
    $('#rCo2').textContent = nf(a.prod * CO2);
    $('#leftTxt').textContent = ROWS * COLS - 1 - placed();
    $('#token').classList.toggle('empty', placed() >= ROWS * COLS - 1);
  }

  // ------------------------------------------------ mises à jour
  function setHour(h, persist = true) {
    sim.hour = clamp(h, 5, 20);
    const r = $('#hour');
    r.value = sim.hour; paintRange(r);
    $('#hourOut').textContent = hhmm(sim.hour);
    renderScene(); renderFlow(); moveDayCursor(); renderParcLive();
    if (persist) save();
  }
  function refreshAll() {
    drawArc(); renderScene(); renderFlow(); renderDayChart(); renderResults(); renderParc(); renderStats();
    save();
  }

  // contrôles
  const hourR = $('#hour'), tiltR = $('#tilt'), monthS = $('#month');
  hourR.addEventListener('input', () => { stopPlay(); setHour(+hourR.value); });
  tiltR.addEventListener('input', () => { sim.tilt = +tiltR.value; $('#tiltOut').textContent = sim.tilt + '°'; paintRange(tiltR); refreshAll(); });
  monthS.addEventListener('change', () => { sim.month = +monthS.value; refreshAll(); });
  $('#battery').addEventListener('change', e => { sim.battery = e.target.checked; refreshAll(); });
  const orientBtns = $$('#orient button');
  function syncOrient() { orientBtns.forEach(b => { const on = +b.dataset.az === sim.az; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; }); }
  orientBtns.forEach((b, k) => {
    b.addEventListener('click', () => { sim.az = +b.dataset.az; syncOrient(); refreshAll(); });
    b.addEventListener('keydown', e => {
      const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      const n = orientBtns[(k + d + orientBtns.length) % orientBtns.length];
      n.click(); n.focus();
    });
  });

  // lecture de la journée
  let playRaf = null;
  const playBtn = $('#playBtn');
  function stopPlay() {
    if (playRaf) cancelAnimationFrame(playRaf);
    playRaf = null;
    playBtn.setAttribute('aria-pressed', 'false');
    playBtn.querySelector('span').textContent = 'Jouer la journée';
  }
  playBtn.addEventListener('click', () => {
    if (playRaf) { stopPlay(); return; }
    if (sim.hour >= 19.9) setHour(5, false);
    playBtn.setAttribute('aria-pressed', 'true');
    playBtn.querySelector('span').textContent = 'Pause';
    let last = performance.now();
    const tick = now => {
      const dtS = Math.min(0.1, (now - last) / 1000); last = now;
      const h = sim.hour + dtS * 1.75;
      if (h >= 20) { setHour(20); stopPlay(); return; }
      setHour(h, false);
      playRaf = requestAnimationFrame(tick);
    };
    playRaf = requestAnimationFrame(tick);
  });

  // ------------------------------------------------ pose des panneaux
  function refuse(i, msg) {
    const el = i === CHIMNEY ? null : cellEl(i);
    if (el) { el.classList.remove('refuse'); void el.getBBox(); el.classList.add('refuse'); }
    toast(msg, true);
  }
  function placeAt(i) {
    if (i === CHIMNEY) { toast('Impossible : la cheminée occupe cet emplacement.', true); return false; }
    if (sim.cells[i]) { refuse(i, 'Cet emplacement porte déjà un panneau.'); return false; }
    sim.cells[i] = true;
    refreshAll();
    return true;
  }
  function toggleCell(i) {
    if (sim.cells[i]) { sim.cells[i] = false; refreshAll(); toast('Panneau retiré du toit.'); }
    else if (placeAt(i)) toast('Panneau posé : ' + nf(kwc(), 2) + ' kWc sur le toit.');
  }
  cellEls.forEach(el => {
    el.addEventListener('click', () => { if (!dragging) toggleCell(+el.dataset.i); });
    el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleCell(+el.dataset.i); } });
  });
  // la cheminée réagit aussi
  $('#chimney').addEventListener('click', () => toast('Impossible : la cheminée occupe cet emplacement.', true));

  let dragging = false, ghost = null, hot = null;
  const token = $('#token');
  const cellAt = (x, y) => { const el = document.elementFromPoint(x, y); return el && el.closest ? el.closest('.cell') : null; };
  token.addEventListener('pointerdown', e => {
    if (placed() >= ROWS * COLS - 1) { toast('Le toit est complet.', true); return; }
    e.preventDefault();
    dragging = true;
    try { token.setPointerCapture(e.pointerId); } catch (err) { /* ignoré */ }
    ghost = document.createElement('div');
    ghost.className = 'ghost-pnl';
    document.body.appendChild(ghost);
    moveGhost(e);
  });
  function moveGhost(e) {
    if (!ghost) return;
    ghost.style.left = e.clientX + 'px';
    ghost.style.top = e.clientY + 'px';
    const c = cellAt(e.clientX, e.clientY);
    if (hot && hot !== c) hot.classList.remove('hot');
    hot = c && !sim.cells[+c.dataset.i] ? c : null;
    if (hot) hot.classList.add('hot');
  }
  token.addEventListener('pointermove', moveGhost);
  const endDrag = e => {
    if (!dragging) return;
    const c = cellAt(e.clientX, e.clientY);
    if (ghost) ghost.remove();
    ghost = null;
    if (hot) hot.classList.remove('hot');
    hot = null;
    if (c) { if (placeAt(+c.dataset.i)) toast('Panneau posé : ' + nf(kwc(), 2) + ' kWc sur le toit.'); }
    else {
      const ch = document.elementFromPoint(e.clientX, e.clientY);
      if (ch && ch.closest && ch.closest('#chimney')) toast('Impossible : la cheminée occupe cet emplacement.', true);
    }
    setTimeout(() => { dragging = false; }, 0);
  };
  token.addEventListener('pointerup', endDrag);
  token.addEventListener('pointercancel', endDrag);
  token.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    const i = sim.cells.findIndex((on, k) => !on && k !== CHIMNEY);
    if (i < 0) { toast('Le toit est complet.', true); return; }
    placeAt(i); toast('Panneau posé : ' + nf(kwc(), 2) + ' kWc sur le toit.');
  });
  $('#fillBtn').addEventListener('click', () => { sim.cells = sim.cells.map((_, i) => i !== CHIMNEY); refreshAll(); toast('Toit rempli : 20 panneaux, ' + nf(kwc(), 2) + ' kWc.'); });
  $('#clearBtn').addEventListener('click', () => { sim.cells = sim.cells.map(() => false); refreshAll(); toast('Toit vidé.'); });

  function applyPanels(n) {
    const order = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 0, 1, 2, 3, 4, 6];
    sim.cells = sim.cells.map(() => false);
    order.slice(0, Math.min(n, 20)).forEach(i => { sim.cells[i] = true; });
    refreshAll();
  }

  // ================================================================ DEVIS
  const dGov = $('#dGov');
  Object.keys(GOVS).forEach(g => { const o = document.createElement('option'); o.value = g; o.textContent = g; dGov.appendChild(o); });
  const draft = store.get('draft', {});
  ['dName', 'dPhone', 'dGov', 'dType', 'dBill'].forEach(id => { if (draft[id] != null) $('#' + id).value = draft[id]; });
  if (draft.dBatt) $('#dBatt').checked = true;

  function quote() {
    const bill = +$('#dBill').value, f = GOVS[dGov.value] || 1, type = $('#dType').value;
    const conso = bill * 6 / 0.3;
    const max = type === 'maison' ? 20 : 40;
    const panels = clamp(Math.ceil(conso / (1650 * f) / PANEL_KW), 2, max);
    const k = panels * PANEL_KW, prod = k * 1650 * f;
    const ht = k * PRICE_KWC, batt = $('#dBatt').checked ? BATT_PRICE : 0, aid = ht * 0.2;
    const tva = (ht - aid + batt) * 0.07, total = ht - aid + batt + tva;
    const save = Math.min(prod, conso) * TARIF + Math.max(0, prod - conso) * RESALE;
    return { conso, panels, k, prod, ht, batt, aid, tva, total, save, roi: total / save, cover: Math.min(100, prod / conso * 100) };
  }
  function renderQuote() {
    const q = quote();
    $('#dBillOut').textContent = $('#dBill').value + ' DT';
    paintRange($('#dBill'));
    $('#qKwc').textContent = nf(q.k, 2);
    $('#qPanels').textContent = q.panels;
    $('#qYear').textContent = nf(q.prod);
    $('#qCover').textContent = nf(q.cover);
    $('#qHt').textContent = dt(q.ht);
    $('#qBatt').textContent = q.batt ? dt(q.batt) : '—';
    $('#qAid').textContent = '− ' + dt(q.aid);
    $('#qTva').textContent = dt(q.tva);
    $('#qTotal').textContent = dt(q.total);
    $('#qRoi').textContent = nf(q.roi, 1) + ' ans';
    $('#qSave').textContent = dt(q.save);
    $('#roiFill').style.width = clamp(100 - q.roi / 15 * 100, 6, 100) + '%';
    store.set('draft', { dName: $('#dName').value, dPhone: $('#dPhone').value, dGov: dGov.value, dType: $('#dType').value, dBill: $('#dBill').value, dBatt: $('#dBatt').checked });
    return q;
  }
  $('#devisForm').addEventListener('input', renderQuote);
  $('#devisForm').addEventListener('change', renderQuote);
  $('#toRoof').addEventListener('click', () => {
    const q = quote();
    applyPanels(q.panels);
    toast(q.panels > 20 ? `Toit limité à 20 panneaux (${q.panels} conseillés pour ce bâtiment).` : `${q.panels} panneaux posés sur votre toit.`);
    const top = $('#simulateur').getBoundingClientRect().top + scrollY - 70;
    scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' });
  });
  $('#devisForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('#dName'), phone = $('#dPhone'), err = $('#dErr');
    [name, phone].forEach(i => i.classList.remove('invalid'));
    const tel = phone.value.replace(/\s+/g, '');
    let msg = '';
    if (name.value.trim().length < 3) { name.classList.add('invalid'); msg = 'Indiquez votre nom complet.'; }
    if (!/^[2-9]\d{7}$/.test(tel)) { phone.classList.add('invalid'); msg = msg ? 'Nom et téléphone à compléter.' : 'Numéro tunisien à 8 chiffres attendu (ex. 22 345 678).'; }
    err.textContent = msg;
    if (msg) { (name.classList.contains('invalid') ? name : phone).focus(); return; }
    const q = quote();
    const id = 'ZN-' + (seq++);
    jobs.push({ id, name: name.value.trim(), gov: dGov.value, kwc: Math.round(q.k * 10) / 10, step: 'etude', fresh: true });
    save();
    renderBoard();
    name.value = ''; phone.value = '';
    renderQuote();
    openModal('Étude enregistrée', `Dossier ${id} : ${nf(q.k, 2)} kWc à ${q.panels} panneaux, ${dt(q.total)} TTC. Un technicien Zénith vous appelle sous 24 h ; le chantier rejoint l'étape « Étude technique ».`);
  });

  // ================================================================ CHANTIERS
  const STEPS = [
    { key: 'etude', label: 'Étude technique' },
    { key: 'dossier', label: 'Dossier STEG' },
    { key: 'pose', label: 'Pose' },
    { key: 'service', label: 'Mise en service' },
  ];
  const CREWS = ['Équipe Soleil', 'Équipe Zénith', 'Équipe Aurore'];
  const board = $('#board');
  function renderCrews() {
    const inPose = jobs.filter(j => j.step === 'pose');
    $('#crews').innerHTML = CREWS.map((c, k) => `<div class="crew ${inPose[k] ? 'busy' : ''}"><i></i><span>${c} · ${inPose[k] ? inPose[k].name : 'disponible'}</span></div>`).join('');
  }
  function renderBoard() {
    board.innerHTML = '';
    STEPS.forEach(s => {
      const list = jobs.filter(j => j.step === s.key);
      const col = document.createElement('div');
      col.className = 'col';
      col.dataset.step = s.key;
      col.setAttribute('aria-label', s.label);
      col.innerHTML = `<div class="col-h">${s.label}<span>${list.length}${s.key === 'pose' ? '/3' : ''}</span></div><div class="jobs" role="list"></div>`;
      const box = col.querySelector('.jobs');
      list.forEach(j => {
        const c = document.createElement('div');
        c.className = 'job' + (j.fresh ? ' new' : '');
        c.dataset.id = j.id;
        c.tabIndex = 0;
        c.setAttribute('role', 'listitem');
        c.setAttribute('aria-label', `${j.name}, ${j.gov}, ${nf(j.kwc, 1)} kWc, étape ${s.label}. Flèches gauche et droite pour déplacer.`);
        c.innerHTML = `<div class="job-t">${esc(j.name)}</div><div class="job-m"><span>${j.id} · ${j.gov}</span><span class="job-k">${nf(j.kwc, 1)} kWc</span></div>` +
          (s.key === 'service' ? '<span class="pill">En production</span>' : '<button class="next" type="button">Étape suivante →</button>');
        box.appendChild(c);
        delete j.fresh;
      });
      board.appendChild(col);
    });
    renderCrews();
    $('#kpiJobs').textContent = jobs.filter(j => j.step !== 'service').length;
  }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function moveJob(id, to) {
    const j = jobs.find(x => x.id === id);
    if (!j || j.step === to) return false;
    const col = board.querySelector(`.col[data-step="${to}"]`);
    const deny = msg => { if (col) { col.classList.remove('deny'); void col.offsetWidth; col.classList.add('deny'); } toast(msg, true); return false; };
    if (j.step === 'service') return deny('Une centrale en service ne revient pas en arrière.');
    if (to === 'pose' && jobs.filter(x => x.step === 'pose').length >= 3) return deny('Les 3 équipes de pose sont occupées : le chantier attend.');
    const from = j.step;
    j.step = to;
    if (to === 'service') {
      if (!sites.find(s => s.id === j.id)) sites.unshift({ id: j.id, name: j.name, gov: j.gov, kwc: j.kwc, az: 0, fresh: true });
      toast(`Centrale de ${j.name} mise en service : +${nf(j.kwc, 1)} kWc au parc.`);
    } else if (to === 'pose') {
      toast(`${j.name} : ${CREWS[jobs.filter(x => x.step === 'pose').length - 1]} part sur le chantier.`);
    } else {
      toast(`${j.name} → ${STEPS.find(s => s.key === to).label}.`);
    }
    void from;
    save();
    renderBoard();
    renderParc(); renderStats();
    const card = board.querySelector(`.job[data-id="${id}"]`);
    if (card) card.classList.add('new');
    return true;
  }
  board.addEventListener('click', e => {
    const b = e.target.closest('.next');
    if (!b) return;
    const id = b.closest('.job').dataset.id, j = jobs.find(x => x.id === id);
    const k = STEPS.findIndex(s => s.key === j.step);
    if (k < STEPS.length - 1) moveJob(id, STEPS[k + 1].key);
  });
  board.addEventListener('keydown', e => {
    const card = e.target.closest('.job');
    if (!card || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    e.preventDefault();
    const j = jobs.find(x => x.id === card.dataset.id);
    const k = STEPS.findIndex(s => s.key === j.step) + (e.key === 'ArrowRight' ? 1 : -1);
    if (k < 0 || k >= STEPS.length) return;
    if (moveJob(j.id, STEPS[k].key)) { const c = board.querySelector(`.job[data-id="${j.id}"]`); if (c) c.focus(); }
  });
  // glisser-déposer (souris, doigt, stylet)
  let jd = null;
  board.addEventListener('pointerdown', e => {
    const card = e.target.closest('.job');
    if (!card || e.target.closest('.next') || e.button > 0) return;
    jd = { card, id: card.dataset.id, x: e.clientX, y: e.clientY, started: false, pid: e.pointerId, timer: null, ok: e.pointerType !== 'touch' };
    if (e.pointerType === 'touch') jd.timer = setTimeout(() => { if (jd) { jd.ok = true; startJobDrag(e); } }, 260);
  });
  function startJobDrag(e) {
    jd.started = true;
    const r = jd.card.getBoundingClientRect();
    jd.ghost = jd.card.cloneNode(true);
    jd.ghost.classList.add('job-drag');
    jd.ghost.style.width = r.width + 'px';
    jd.dx = e.clientX - r.left; jd.dy = e.clientY - r.top;
    document.body.appendChild(jd.ghost);
    jd.card.classList.add('dragging');
    placeJobGhost(e);
  }
  function placeJobGhost(e) {
    jd.ghost.style.left = (e.clientX - jd.dx) + 'px';
    jd.ghost.style.top = (e.clientY - jd.dy) + 'px';
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const col = el && el.closest('.col');
    $$('.col', board).forEach(c => c.classList.toggle('over', c === col));
  }
  window.addEventListener('pointermove', e => {
    if (!jd) return;
    if (!jd.started) {
      if (!jd.ok) { if (Math.hypot(e.clientX - jd.x, e.clientY - jd.y) > 10) { clearTimeout(jd.timer); jd = null; } return; }
      if (Math.hypot(e.clientX - jd.x, e.clientY - jd.y) < 6) return;
      startJobDrag(e);
    }
    e.preventDefault();
    placeJobGhost(e);
  }, { passive: false });
  const endJob = e => {
    if (!jd) return;
    clearTimeout(jd.timer);
    if (jd.started) {
      jd.ghost.remove();
      jd.card.classList.remove('dragging');
      $$('.col', board).forEach(c => c.classList.remove('over'));
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const col = el && el.closest('.col');
      if (col) moveJob(jd.id, col.dataset.step);
    }
    jd = null;
  };
  window.addEventListener('pointerup', endJob);
  window.addEventListener('pointercancel', endJob);

  // ================================================================ PARC
  const siteKw = (s, h = sim.hour, m = sim.month) => s.kwc * perKwc(h, m, s.az, 25) * (GOVS[s.gov] || 1);
  function siteDay(s) { let t = 0; for (let h = 5; h <= 20; h += 0.25) t += siteKw(s, h) * 0.25; return t; }
  function renderParc() {
    const q = ($('#parcSearch').value || '').trim().toLowerCase();
    const list = sites.filter(s => !q || (s.name + ' ' + s.gov).toLowerCase().includes(q));
    const box = $('#parcList');
    box.innerHTML = '';
    list.forEach(s => {
      const d = document.createElement('article');
      d.className = 'site' + (s.fresh ? ' fresh' : '');
      d.dataset.id = s.id;
      let path = '', area = '';
      const W = 260, H = 54;
      const mx = s.kwc * 1.05;
      for (let h = 5; h <= 20; h += 0.5) {
        const x = (h - 5) / 15 * W, y = H - 3 - siteKw(s, h) / mx * (H - 8);
        path += (path ? ' L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
      }
      area = path + ` L${W} ${H} L0 ${H} Z`;
      d.innerHTML = `<div class="site-h"><div><div class="site-n">${esc(s.name)}</div><div class="site-c">${s.id} · ${s.gov} · ${nf(s.kwc, 1)} kWc · ${ORIENT[s.az]}</div></div><span class="pill"></span></div>
        <div class="site-kw"><span class="kw">0</span> <small>kW</small></div>
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path class="spa" d="${area}"/><path class="sp" d="${path}"/><circle class="spm" r="4"/></svg>
        <div class="site-c">Aujourd'hui : <b class="day">${nf(siteDay(s), 1)}</b> kWh</div>`;
      box.appendChild(d);
      delete s.fresh;
    });
    $('#parcEmpty').hidden = list.length > 0;
    renderParcLive();
  }
  function renderParcLive() {
    let tot = 0, day = 0;
    const wob = t => 1 + 0.025 * Math.sin(Date.now() / 900 + t);
    sites.forEach((s, k) => { tot += siteKw(s) * wob(k); day += siteDay(s); });
    $$('#parcList .site').forEach(d => {
      const s = sites.find(x => x.id === d.dataset.id);
      if (!s) return;
      const k = sites.indexOf(s), v = siteKw(s) * wob(k);
      d.querySelector('.kw').textContent = nf(v, 2);
      const pill = d.querySelector('.pill');
      const on = v > 0.01;
      pill.textContent = on ? 'En production' : 'En veille';
      pill.classList.toggle('off', !on);
      const x = (sim.hour - 5) / 15 * 260, y = 54 - 3 - siteKw(s) / (s.kwc * 1.05) * 46;
      const m = d.querySelector('.spm');
      m.setAttribute('cx', x.toFixed(1)); m.setAttribute('cy', y.toFixed(1));
    });
    $('#parcKw').textContent = nf(tot, 1);
    $('#parcDay').textContent = nf(day);
    $('#parcHour').textContent = hhmm(sim.hour);
    $('#parcMonth').textContent = MONTHS[sim.month];
    $('#kpiPower').textContent = nf(tot, 1);
    $('#kpiSites').textContent = sites.length;
    $('#kpiCo2').textContent = nf(sites.reduce((a, s) => a + s.kwc * 1650 * (GOVS[s.gov] || 1), 0) * CO2 / 1000, 1);
  }
  $('#parcSearch').addEventListener('input', renderParc);
  setInterval(() => { if (!document.hidden) renderParcLive(); }, 1500);

  // ================================================================ CHIFFRES
  const tip = $('#tip');
  function renderStats() {
    const bars = $('#monthBars');
    const vals = MSHORT.map((_, m) => sites.reduce((a, s) => a + s.kwc * (GOVS[s.gov] || 1) * yieldMonth(m, s.az, 25), 0) / 1000);
    const max = Math.max(...vals);
    if (!bars.children.length) {
      MSHORT.forEach((lbl, m) => {
        const b = document.createElement('button');
        b.className = 'bar';
        b.type = 'button';
        b.setAttribute('role', 'listitem');
        b.innerHTML = `<i></i><span>${lbl}</span>`;
        bars.appendChild(b);
        const show = () => {
          $$('.bar', bars).forEach(x => x.classList.toggle('act', x === b));
          const r = b.querySelector('i').getBoundingClientRect(), pr = bars.parentElement.getBoundingClientRect();
          tip.textContent = `${MONTHS[m][0].toUpperCase() + MONTHS[m].slice(1)} : ${b.dataset.v} MWh`;
          const left = clamp(r.left + r.width / 2 - pr.left, 70, pr.width - 70);
          tip.style.left = left + 'px';
          tip.style.top = (r.top - pr.top) + 'px';
          tip.classList.add('show');
        };
        const hide = () => { tip.classList.remove('show'); b.classList.remove('act'); };
        b.addEventListener('mouseenter', show);
        b.addEventListener('focus', show);
        b.addEventListener('click', show);
        b.addEventListener('mouseleave', hide);
        b.addEventListener('blur', hide);
      });
    }
    $$('.bar', bars).forEach((b, m) => {
      b.dataset.v = nf(vals[m], 1);
      b.setAttribute('aria-label', `${MONTHS[m]} : ${nf(vals[m], 1)} MWh`);
      b.classList.toggle('cur', m === sim.month);
      requestAnimationFrame(() => { b.querySelector('i').style.height = (vals[m] / max * 100) + '%'; });
    });
    // anneau
    const by = {};
    sites.forEach(s => { by[s.gov] = (by[s.gov] || 0) + s.kwc; });
    let arr = Object.entries(by).sort((a, b) => b[1] - a[1]);
    if (arr.length > 5) arr = arr.slice(0, 4).concat([['Autres', arr.slice(4).reduce((a, x) => a + x[1], 0)]]);
    const total = arr.reduce((a, x) => a + x[1], 0);
    const cols = ['#ffb627', '#ff7a3d', '#5b95ff', '#38d39f', '#a78bfa'];
    const dn = $('#donut');
    dn.innerHTML = '';
    const C = 2 * Math.PI * 70;
    let off = 0;
    arr.forEach(([, v], k) => {
      const len = v / total * C;
      svgEl('circle', { cx: 100, cy: 100, r: 70, stroke: cols[k], 'stroke-dasharray': `${Math.max(0, len - 3)} ${C}`, 'stroke-dashoffset': -off, transform: 'rotate(-90 100 100)' }, dn);
      off += len;
    });
    svgEl('text', { x: 100, y: 98, 'font-size': 26, 'font-weight': 700, 'font-family': 'Sora' }, dn).textContent = nf(total, 1);
    svgEl('text', { x: 100, y: 120, 'font-size': 12, opacity: .7 }, dn).textContent = 'kWc installés';
    $('#donutLegend').innerHTML = arr.map(([g, v], k) => `<li><i style="background:${cols[k]}"></i>${g}<b>${nf(v / total * 100)} %</b></li>`).join('');
  }

  $('#resetBtn').addEventListener('click', () => {
    ['sim', 'jobs', 'sites', 'seq', 'draft'].forEach(k => { try { localStorage.removeItem('zenith-' + k); } catch (e) { /* ignoré */ } });
    location.reload();
  });

  // ================================================================ démarrage
  monthS.value = sim.month;
  tiltR.value = sim.tilt; $('#tiltOut').textContent = sim.tilt + '°'; paintRange(tiltR);
  $('#battery').checked = sim.battery;
  syncOrient();
  renderBoard();
  renderQuote();
  refreshAll();
  setHour(sim.hour, false);
})();
