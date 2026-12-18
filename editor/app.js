// Dịch video Trung → Việt (kiểu kênh Noumii) — chạy hoàn toàn trên trình duyệt.
// Gemini nghe & dịch → SRT; che vùng chữ Trung (làm mờ / nền màu) + đè chữ Việt khớp SRT;
// xuất MP4 (WebCodecs) không lời hoặc giữ tiếng gốc; tải SRT để lồng giọng trong CapCut.
'use strict';
const $ = s => document.querySelector(s);
const LS = 'nm:set:v1';
const STYLE_DEF = 'Tự nhiên, đời thường như người Việt nói chuyện; xưng hô đúng vai (anh/em, mẹ/con, cô/cháu…); câu ngắn gọn, giàu cảm xúc, dễ nghe khi đọc thành giọng nói.';
const DEF = {
  key: '', model: 'auto', style: STYLE_DEF, gloss: '',
  cover: { x: .12, y: .83, w: .76, h: .12 }, mode: 'blur', blur: 2, dim: 40, color: '#000000',
  tsize: 5.5, tcolor: '#ffffff', outline: true, bold: true, always: true,
  audio: 'mute', q: 'auto', showZh: false,
  fit: true, vrate: 6.1, vpause: .43, vlead: .48, vver: 2, minSpd: .6, base: 1,
  cover2: null, tstyle: 'outline', upper: false, boxColor: '#000000', boxOp: 85,
  bars: { on: false, top: 7, bot: 12, color: '#14213d', line: true, lcolor: '#f4a261' },
  logoPos: 'tr', logoSize: 12, wm: '', wmPos: 'br', wmOp: 70, disc: '', discSec: 15,
  con: 100, sat: 100, bri: 100, zoom: 100, flip: false
};
const S = { set: load(), lines: [], file: null, url: null, pkey: null, dur: 0, cur: -1, drag: null, tr: null, ex: null };

function load() {
  let sv = {}; try { sv = JSON.parse(localStorage.getItem(LS) || '{}') || {} } catch { }
  const st = { ...DEF, ...sv };
  if ((sv.vver || 0) < 2) Object.assign(st, { vrate: 6.1, vpause: .43, vlead: .48, vver: 2 });
  if (!st.model || st.model === 'gemini-2.5-flash') st.model = 'auto';
  const c = st.cover; if (c && c.x === .05 && c.y === .72 && c.w === .9 && c.h === .1) st.cover = { ...DEF.cover };
  return st;
}
let saveT = 0;
function saveSet() { try { localStorage.setItem(LS, JSON.stringify(S.set)) } catch { } }
function saveLines() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    if (!S.pkey) return;
    try { localStorage.setItem(S.pkey, JSON.stringify({ lines: S.lines, at: Date.now() })); flashSaved() }
    catch { toast('Không lưu được bản dịch (bộ nhớ trình duyệt đầy)') }
  }, 400);
}
function flashSaved() { const e = $('#savest'); e.textContent = '✓ Đã lưu'; clearTimeout(e._t); e._t = setTimeout(() => e.textContent = '', 1500) }
function toast(t, ms = 2600) { const e = $('#toast'); e.textContent = t; e.classList.add('show'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('show'), ms) }
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Chờ bộ giải/mã hoá rảnh bằng sự kiện 'dequeue' (không bị Chrome làm chậm khi tab ở nền như setTimeout).
function waitDeq(...cs) {
  return new Promise(r => { let t; const f = () => { clearTimeout(t); cs.forEach(c => c.removeEventListener('dequeue', f)); r() }; cs.forEach(c => c.addEventListener('dequeue', f)); t = setTimeout(f, 100) });
}
// Giữ màn hình không tắt khi chạy lâu (không chờ quá 1 giây nếu trình duyệt không trả lời).
async function wake() {
  try { return await Promise.race([navigator.wakeLock?.request('screen').catch(() => null), sleep(1000).then(() => null)]) } catch { return null }
}

/* ---------- thời gian & SRT ---------- */
function fmt(t, ms = true) {
  t = Math.max(0, t || 0);
  const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
  const ss = ms ? s.toFixed(2).padStart(5, '0') : String(Math.floor(s)).padStart(2, '0');
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + ss;
}
function parseT(v) {
  if (typeof v === 'number') return v;
  v = String(v || '').trim().replace(',', '.');
  if (!v) return NaN;
  const p = v.split(':').map(Number);
  if (p.some(isNaN)) return NaN;
  return p.reduce((a, x) => a * 60 + x, 0);
}
function srtT(t) {
  const ms = Math.round(Math.max(0, t) * 1000);
  const h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000), s = Math.floor(ms % 60000 / 1000), r = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(r).padStart(3, '0')}`;
}
function toSRT(lines) {
  return lines.filter(l => (l.vi || '').trim()).map((l, i) => `${i + 1}\n${srtT(l.s)} --> ${srtT(l.e)}\n${l.vi.trim()}\n`).join('\n');
}
function parseSRT(txt) {
  const out = [];
  for (const blk of txt.replace(/\r/g, '').replace(/^\uFEFF/, '').split(/\n\s*\n/)) {
    const ls = blk.split('\n').filter(Boolean);
    const i = ls.findIndex(l => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = ls[i].split('-->').map(x => parseT(x.trim().split(' ')[0]));
    if (isNaN(a) || isNaN(b)) continue;
    out.push({ s: a, e: b, zh: '', vi: ls.slice(i + 1).join(' ').replace(/<[^>]+>/g, '').trim() });
  }
  return out;
}
function tidy(lines) {
  lines = lines.filter(l => isFinite(l.s) && isFinite(l.e) && (l.vi || l.zh)).sort((a, b) => a.s - b.s);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.e <= l.s) l.e = l.s + 1;
    if (lines[i + 1] && l.e > lines[i + 1].s) l.e = Math.max(l.s + .2, lines[i + 1].s);
  }
  return lines;
}
const words = s => (String(s || '').trim().match(/\S+/g) || []).length;
/* hoàn tác */
const undoStack = [];
function snap() { undoStack.push(JSON.stringify(S.lines)); if (undoStack.length > 30) undoStack.shift(); $('#undoBtn').disabled = false }
function undo() {
  if (!undoStack.length) return;
  S.lines = JSON.parse(undoStack.pop()); $('#undoBtn').disabled = !undoStack.length;
  renderLines(); saveLines(); draw(); toast('Đã hoàn tác');
}

/* ---------- khớp giọng đọc: ước tính thời lượng & bản đồ thời gian ---------- */
// Đo thật giọng "Cô gái hoạt ngôn" (CapCut, 18/12/2026): ~6,1 chữ/giây, mỗi dấu ngắt giữa câu ~0,43 s, đầu+cuối câu ~0,48 s.
const VSAMPLES = [
  'Tối hôm đó trời mưa rất to, tôi một mình đi bộ về nhà và nghe thấy tiếng ai đó gọi tên tôi.',
  'Em gái tôi biến mất rồi!',
  'Ông ấy nhìn tôi, cười nhạt, rồi chậm rãi nói rằng cái nồi này không phải để nấu cơm.'
];
const pauses = t => (String(t).trim().replace(/[\s,;:.!?…\-–—"'”’)\]]+$/, '').match(/[,;:.!?…]+/g) || []).length;
function est(l) {
  const w = words(l.vi); if (!w) return 0;
  return (S.set.vlead ?? .48) + w / (S.set.vrate || 6.1) + pauses(l.vi) * (S.set.vpause ?? .43);
}
const capOf = l => (l.e - l.s) / (S.set.fit ? Math.min(S.set.minSpd, S.set.base || 1) : (S.set.base || 1));
const maxW = l => Math.max(2, Math.floor((capOf(l) - (S.set.vlead ?? .48)) * (S.set.vrate || 6.1)));
const isLong = l => est(l) > capOf(l) + .01;
const isBad = l => isLong(l) || !(l.vi || '').trim() || l.e - l.s < .25;
const cpsTxt = l => `${l.ok ? '✓ ' : ''}${(l.e - l.s).toFixed(1)}s · ${words(l.vi)} chữ · đọc ~${est(l).toFixed(1)}s`;
// Bản đồ thời gian nguồn → thời gian video xuất. Câu nào giọng đọc dài hơn khoảng trống thì đoạn video đó chậm lại
// (không chậm hơn mức "chậm tối đa"); ngoài các câu thì chạy theo tốc độ chung.
function buildMap() {
  const st = S.set, b = st.base || 1, ms = Math.min(st.minSpd || .6, b);
  const D = Math.max(S.dur || 0, S.lines.length ? S.lines[S.lines.length - 1].e : 0);
  const K = [[0, 0]]; let src = 0, out = 0, stretched = 0, over = 0;
  for (const l of S.lines) {
    if (l.s < src || l.e <= l.s) continue;
    out += (l.s - src) / b; src = l.s; K.push([src, out]);
    const sd = l.e - l.s; let od = sd / b;
    if (st.fit) { const need = est(l) && est(l) + .08; if (need > od) { stretched++; if (need > sd / ms) over++; od = Math.min(need, sd / ms) } }
    out += od; src = l.e; K.push([src, out]);
  }
  if (D > src) { out += (D - src) / b; K.push([D, out]) }
  return { K, D, out, stretched, over, ident: b === 1 && Math.abs(out - D) < .01 };
}
function mapT(M, t) {
  const K = M.K; if (K.length < 2) return t / (S.set.base || 1);
  if (t >= K[K.length - 1][0]) { const [a, b] = K[K.length - 1]; return b + (t - a) / (S.set.base || 1) }
  let lo = 0, hi = K.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (K[m][0] <= t) lo = m; else hi = m }
  const [s0, o0] = K[lo], [s1, o1] = K[hi];
  return s1 > s0 ? o0 + (t - s0) * (o1 - o0) / (s1 - s0) : o0;
}
function fitInfo() {
  const el = $('#fitInfo'); if (!el) return;
  if (!S.lines.length) { el.textContent = 'Chưa có lời.'; return }
  const M = buildMap(), d = M.out - M.D;
  el.innerHTML = `Video xuất: <b>${fmt(M.D, false)} → ${fmt(M.out, false)}</b> (${d >= 0 ? '+' : ''}${M.D ? Math.round(d / M.D * 100) : 0}%) · ${M.stretched} câu được làm chậm cho kịp giọng`
    + (M.over ? ` · <span class="long">${M.over} câu vẫn dài quá mức chậm tối đa — rút gọn ở bước 4</span>` : ' · <span class="ok">không câu nào bị chồng giọng</span>');
}
let fitT = 0; const fitLater = () => { clearTimeout(fitT); fitT = setTimeout(fitInfo, 300) };

/* ---------- ảnh khung / logo (lưu trong IndexedDB) ---------- */
const idb = (() => {
  let p; const db = () => p || (p = new Promise((res, rej) => { const r = indexedDB.open('nm', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) }));
  return {
    get: async k => { const d = await db(); return new Promise((res, rej) => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error) }) },
    set: async (k, v) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); v == null ? t.objectStore('kv').delete(k) : t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error) }) }
  };
})();
const IMG = { frame: null, logo: null };
async function loadImg(k) { try { const b = await idb.get(k); IMG[k] = b ? await createImageBitmap(b) : null } catch { IMG[k] = null } imgUI(); draw() }
function imgUI() { for (const k of ['frame', 'logo']) { const e = $('#' + k + 'St'); if (e) e.textContent = IMG[k] ? `✓ đã có (${IMG[k].width}×${IMG[k].height})` : 'chưa có'; const d = $('#' + k + 'Del'); if (d) d.classList.toggle('hidden', !IMG[k]) } }

/* ---------- vẽ khung hình (dùng chung cho xem trước & xuất) ---------- */
function lineAt(t, L = S.lines) {
  let lo = 0, hi = L.length - 1, r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (L[m].s <= t) { r = m; lo = m + 1 } else hi = m - 1 }
  return r >= 0 && t < L[r].e ? r : -1;
}
function nearLine(t, L = S.lines) { return lineAt(t, L) >= 0 || lineAt(t + .25, L) >= 0 || lineAt(t - .25, L) >= 0 }

function drawSource(ctx, src, W, H, rot) {
  const st = S.set, z = (st.zoom || 100) / 100;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (z < 1) { ctx.fillStyle = st.bars?.color || '#000'; ctx.fillRect(0, 0, W, H) }
  const f = [];
  if ((st.con ?? 100) !== 100) f.push(`contrast(${st.con}%)`);
  if ((st.sat ?? 100) !== 100) f.push(`saturate(${st.sat}%)`);
  if ((st.bri ?? 100) !== 100) f.push(`brightness(${st.bri}%)`);
  ctx.filter = f.length ? f.join(' ') : 'none';
  ctx.translate(W / 2, H / 2);
  if (st.flip) ctx.scale(-1, 1);
  if (z !== 1) ctx.scale(z, z);
  if (rot) ctx.rotate(rot * Math.PI / 180);
  const sw = rot % 180 ? H : W, sh = rot % 180 ? W : H;
  ctx.drawImage(src, -sw / 2, -sh / 2, sw, sh);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.filter = 'none';
}
function wrap(ctx, text, maxW) {
  const out = []; let cur = '';
  for (const w of text.split(/\s+/)) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width <= maxW || !cur) cur = t; else { out.push(cur); cur = w }
  }
  if (cur) out.push(cur);
  return out;
}
const px = (c, W, H) => [Math.round(c.x * W), Math.round(c.y * H), Math.round(c.w * W), Math.round(c.h * H)];
function coverRect(ctx, c, W, H, mode) {
  const st = S.set, [rx, ry, rw, rh] = px(c, W, H); if (rw < 2 || rh < 2) return;
  ctx.save(); ctx.beginPath(); ctx.rect(rx, ry, rw, rh); ctx.clip();
  if (mode === 'solid') { ctx.fillStyle = st.color; ctx.fillRect(rx, ry, rw, rh) }
  else {
    const b = Math.max(2, st.blur / 100 * Math.min(W, H) * 1.6), m = Math.ceil(b * 2);
    const sx = Math.max(0, rx - m), sy = Math.max(0, ry - m), sw = Math.min(W, rx + rw + m) - sx, sh = Math.min(H, ry + rh + m) - sy;
    ctx.filter = `blur(${b.toFixed(1)}px)`;
    ctx.drawImage(ctx.canvas, sx, sy, sw, sh, sx, sy, sw, sh);
    ctx.drawImage(ctx.canvas, sx, sy, sw, sh, sx, sy, sw, sh);
    ctx.filter = 'none';
    if (st.dim > 0) { ctx.fillStyle = `rgba(0,0,0,${st.dim / 100})`; ctx.fillRect(rx, ry, rw, rh) }
  }
  ctx.restore();
}
function corner(pos, W, H, w, h, m) { return [pos[1] === 'l' ? m : W - m - w, pos[0] === 't' ? m : H - m - h] }
function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})` }
function render(ctx, src, W, H, t, o = {}) {
  const st = S.set, tout = o.tout ?? t;
  ctx.filter = 'none'; ctx.globalAlpha = 1;
  drawSource(ctx, src, W, H, o.rot || 0);
  if (o.raw) return;
  const LN = o.lines || S.lines, li = lineAt(t, LN);
  const sample = li < 0 && o.sample ? SAMPLE_VI : '';
  // 1. che chữ Trung
  if (st.always || nearLine(t, LN) || sample) {
    if (st.mode !== 'none') coverRect(ctx, st.cover, W, H, st.mode);
    if (st.cover2) coverRect(ctx, st.cover2, W, H, st.mode === 'none' ? 'solid' : st.mode);
  }
  // 2. thanh khung trên/dưới + ảnh khung
  const B = st.bars;
  if (B?.on) {
    const th = Math.round(B.top / 100 * H), bh = Math.round(B.bot / 100 * H), lw = Math.max(2, Math.round(H / 270));
    ctx.fillStyle = B.color; if (th) ctx.fillRect(0, 0, W, th); if (bh) ctx.fillRect(0, H - bh, W, bh);
    if (B.line) { ctx.fillStyle = B.lcolor; if (th) ctx.fillRect(0, th - lw, W, lw); if (bh) ctx.fillRect(0, H - bh, W, lw) }
  }
  if (IMG.frame) ctx.drawImage(IMG.frame, 0, 0, W, H);
  // 3. logo, watermark
  const m = Math.round(Math.min(W, H) * .025);
  if (IMG.logo) {
    const lw = Math.round(W * (st.logoSize || 12) / 100), lh = Math.round(lw * IMG.logo.height / IMG.logo.width);
    const [x, y] = corner(st.logoPos || 'tr', W, H, lw, lh, m); ctx.drawImage(IMG.logo, x, y, lw, lh);
  }
  if ((st.wm || '').trim()) {
    const fs = Math.round(H * .026); ctx.font = `700 ${fs}px Arial, sans-serif`; ctx.textBaseline = 'top';
    const tw = ctx.measureText(st.wm).width; const [x, y] = corner(st.wmPos || 'br', W, H, tw, fs, m);
    ctx.textAlign = 'left'; ctx.globalAlpha = (st.wmOp ?? 70) / 100; ctx.lineWidth = fs * .15; ctx.strokeStyle = '#000'; ctx.lineJoin = 'round';
    ctx.strokeText(st.wm, x, y); ctx.fillStyle = '#fff'; ctx.fillText(st.wm, x, y); ctx.globalAlpha = 1;
  }
  // 4. dòng cảnh báo đầu video
  if ((st.disc || '').trim() && tout < (st.discSec ?? 15)) {
    const fs = Math.round(H * .026), ls = st.disc.toUpperCase().split('\n');
    ctx.font = `800 ${fs}px Arial, sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.lineJoin = 'round';
    const x = m + fs * .6, y0 = (B?.on ? Math.round(B.top / 100 * H) : 0) + m;
    ctx.fillStyle = '#e63946'; ctx.fillRect(m, y0, Math.max(3, fs * .25), ls.length * fs * 1.2);
    ls.forEach((ln, i) => { ctx.lineWidth = fs * .2; ctx.strokeStyle = '#000'; ctx.strokeText(ln, x, y0 + i * fs * 1.2); ctx.fillStyle = '#fff'; ctx.fillText(ln, x, y0 + i * fs * 1.2) });
  }
  // 5. phụ đề Việt (trong vùng 1)
  const [rx, ry, rw, rh] = px(st.cover, W, H);
  if (((li >= 0 && LN[li].vi) || sample) && rw > 2 && rh > 2) {
    let text = sample || LN[li].vi.trim(); if (st.upper) text = text.toLocaleUpperCase('vi');
    const box = st.tstyle === 'box';
    let fs = st.tsize / 100 * Math.min(W, H), lines, lh;
    for (let k = 0; k < 6; k++) {
      ctx.font = `${st.bold ? 800 : 500} ${fs.toFixed(1)}px Arial, "Helvetica Neue", "Segoe UI", sans-serif`;
      lines = wrap(ctx, text, rw * (box ? .9 : .94)); lh = fs * (box ? 1.32 : 1.18);
      if (lines.length * lh <= rh * 1.05 || k === 5) break;
      fs *= .88;
    }
    S.lastFs = fs; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    const cx = rx + rw / 2, y0 = ry + rh / 2 - (lines.length - 1) * lh / 2;
    lines.forEach((ln, i) => {
      const y = y0 + i * lh;
      if (box) {
        const tw = ctx.measureText(ln).width, pw = fs * .45, ph = lh * .5;
        ctx.fillStyle = hexA(st.boxColor || '#000000', (st.boxOp ?? 85) / 100);
        ctx.beginPath(); ctx.roundRect(cx - tw / 2 - pw, y - ph, tw + pw * 2, ph * 2, fs * .18); ctx.fill();
      } else if (st.outline) { ctx.lineWidth = fs * .18; ctx.strokeStyle = '#000'; ctx.strokeText(ln, cx, y) }
      ctx.fillStyle = st.tcolor; ctx.fillText(ln, cx, y);
    });
  }
  if (o.guide) {
    const g = (c, col, on) => {
      const [x, y, w, h] = px(c, W, H);
      ctx.save(); ctx.setLineDash([10, 6]); ctx.lineWidth = Math.max(2, W / (on ? 360 : 600)); ctx.strokeStyle = col; ctx.strokeRect(x, y, w, h);
      if (on) { const hs = Math.max(12, W / 40); ctx.fillStyle = col; ctx.fillRect(x + w - hs, y + h - hs, hs, hs) }
      ctx.restore();
    };
    g(st.cover, '#fe2c55', (S.edit || 1) === 1); if (st.cover2) g(st.cover2, '#22c3ee', S.edit === 2);
  }
}

/* ---------- xem trước ---------- */
const vid = $('#vid'), pv = $('#pv'), pctx = pv.getContext('2d');
let rafOn = false;
const SAMPLE_VI = 'Hôm nay tụi mình cùng đi ăn một bữa thật ngon nha mọi người';
let demo = null;
function demoFrame() {
  if (demo) return demo;
  const W = 1920, H = 1080, c = new OffscreenCanvas(W, H), x = c.getContext('2d');
  let g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#f6c28b'); g.addColorStop(.55, '#e98a6a'); g.addColorStop(1, '#3b2a3f');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = 'rgba(255,240,200,.85)'; x.beginPath(); x.arc(1450, 330, 120, 0, 7); x.fill();
  x.fillStyle = '#5a3d4f'; x.beginPath(); x.moveTo(0, 700); [[300, 560], [620, 680], [980, 520], [1350, 690], [1700, 580], [1920, 660], [1920, 1080], [0, 1080]].forEach(p => x.lineTo(...p)); x.fill();
  x.fillStyle = '#2b1e2c'; x.fillRect(0, 820, W, 260);
  const person = (cx, s, col) => { x.fillStyle = col; x.beginPath(); x.arc(cx, 560 * s + 120 * (1 - s), 60 * s, 0, 7); x.fill(); x.beginPath(); x.roundRect(cx - 85 * s, 630 * s + 160 * (1 - s), 170 * s, 300 * s, 60 * s); x.fill() };
  person(720, 1, '#1d1420'); person(1180, .95, '#241a28');
  x.font = '700 64px "Microsoft YaHei","PingFang SC","Noto Sans CJK SC","Noto Serif CJK SC",sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.lineWidth = 10; x.strokeStyle = '#000';
  x.strokeText('我们今天一起去吃一顿好吃的吧，大家', W / 2, 955); x.fillStyle = '#fff'; x.fillText('我们今天一起去吃一顿好吃的吧，大家', W / 2, 955);
  x.font = '600 34px sans-serif'; x.fillStyle = 'rgba(255,255,255,.7)'; x.textAlign = 'right'; x.fillText('抖音 @xiaomei', W - 40, 60);
  x.font = '700 52px "Microsoft YaHei","PingFang SC","Noto Sans CJK SC","Noto Serif CJK SC",sans-serif'; x.textAlign = 'center'; x.fillStyle = '#fff'; x.strokeText('两小时前', W / 2, 130); x.fillText('两小时前', W / 2, 130);
  x.textAlign = 'left'; x.fillStyle = 'rgba(255,255,255,.75)'; x.font = '600 30px sans-serif'; x.fillText('KHUNG MẪU 1920×1080 — chọn video để xem trên video thật', 40, 60);
  return demo = c;
}
function sizeInfo(W, H) {
  const c = S.set.cover;
  $('#sizeInfo').innerHTML = `Khung ${W}×${H} · vùng chữ <b>${Math.round(c.w * W)}×${Math.round(c.h * H)} px</b> (${Math.round(c.w * 100)}% ngang × ${Math.round(c.h * 100)}% cao) · chữ Việt cao khoảng <b>${Math.round(S.lastFs || 0)} px</b>`;
}
function draw() {
  if (!S.file) {
    const d = demoFrame(); if (pv.width !== d.width || pv.height !== d.height) { pv.width = d.width; pv.height = d.height }
    render(pctx, d, pv.width, pv.height, -1, { raw: $('#rawChk').checked, guide: true, sample: true });
    sizeInfo(pv.width, pv.height); return;
  }
  if (!vid.videoWidth) return;
  if (pv.width !== vid.videoWidth || pv.height !== vid.videoHeight) { pv.width = vid.videoWidth; pv.height = vid.videoHeight }
  render(pctx, vid, pv.width, pv.height, vid.currentTime, { raw: $('#rawChk').checked, guide: vid.paused || !!S.drag, sample: vid.paused && !S.rev && $('#sampleChk').checked });
  sizeInfo(pv.width, pv.height);
  $('#tc').textContent = fmt(vid.currentTime, false) + ' / ' + fmt(S.dur, false);
  if (document.activeElement !== $('#seek')) $('#seek').value = vid.currentTime;
  markCur();
}
function loop() {
  if (S.stopAt != null && vid.currentTime >= S.stopAt) { S.stopAt = null; vid.pause() }
  draw(); if (!vid.paused && !vid.ended) requestAnimationFrame(loop); else rafOn = false;
}
vid.addEventListener('play', () => { $('#playBtn').textContent = '⏸ Dừng'; if (!rafOn) { rafOn = true; requestAnimationFrame(loop) } });
vid.addEventListener('pause', () => { $('#playBtn').textContent = '▶ Phát'; draw() });
vid.addEventListener('seeked', draw);
vid.addEventListener('loadeddata', draw);
$('#playBtn').onclick = () => { S.stopAt = null; vid.paused ? vid.play() : vid.pause() };
$('#seek').oninput = e => { vid.currentTime = +e.target.value };
$('#rawChk').onchange = draw; $('#sampleChk').onchange = draw;
$('#sndChk').onchange = e => { vid.muted = !e.target.checked };
$('#prevLine').onclick = () => { const t = vid.currentTime - .3; const i = S.lines.findLastIndex(l => l.s < t); seekTo(i >= 0 ? S.lines[i].s : 0) };
$('#nextLine').onclick = () => { const i = S.lines.findIndex(l => l.s > vid.currentTime + .05); if (i >= 0) seekTo(S.lines[i].s) };
function seekTo(t) { vid.currentTime = Math.min(Math.max(0, t + .01), S.dur || t) }

// kéo vẽ / di chuyển / đổi cỡ vùng che
function ptr(e) { const r = pv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, r } }
pv.addEventListener('pointerdown', e => {
  const key = S.edit === 2 && S.set.cover2 ? 'cover2' : 'cover', p = ptr(e), c = S.set[key], hs = 18 / p.r.width;
  const inR = p.x >= c.x && p.x <= c.x + c.w && p.y >= c.y && p.y <= c.y + c.h;
  const corner = Math.abs(p.x - (c.x + c.w)) < hs * 1.4 && Math.abs(p.y - (c.y + c.h)) < hs * 1.4 * p.r.width / p.r.height;
  S.drag = { key, kind: corner ? 'size' : inR ? 'move' : 'new', p0: p, c0: { ...c } };
  pv.setPointerCapture(e.pointerId); e.preventDefault();
});
pv.addEventListener('pointermove', e => {
  if (!S.drag) return;
  const p = ptr(e), d = S.drag, c0 = d.c0, cl = v => Math.min(1, Math.max(0, v));
  let c;
  if (d.kind === 'move') {
    c = { ...c0, x: cl(c0.x + p.x - d.p0.x), y: cl(c0.y + p.y - d.p0.y) };
    c.x = Math.min(c.x, 1 - c.w); c.y = Math.min(c.y, 1 - c.h);
  } else if (d.kind === 'size') c = { ...c0, w: Math.max(.03, cl(p.x) - c0.x), h: Math.max(.015, cl(p.y) - c0.y) };
  else { const x1 = cl(d.p0.x), y1 = cl(d.p0.y), x2 = cl(p.x), y2 = cl(p.y); c = { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.max(.03, Math.abs(x2 - x1)), h: Math.max(.015, Math.abs(y2 - y1)) } }
  S.set[d.key] = c; draw();
});
const endDrag = () => { if (S.drag) { S.drag = null; saveSet(); draw() } };
pv.addEventListener('pointerup', endDrag); pv.addEventListener('pointercancel', endDrag);
document.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => {
  S.set[S.edit === 2 && S.set.cover2 ? 'cover2' : 'cover'] = { bottom: { x: .12, y: .83, w: .76, h: .12 }, band: { x: 0, y: .8, w: 1, h: .2 }, mid: { x: .12, y: .7, w: .76, h: .13 }, top: { x: .12, y: .04, w: .76, h: .12 } }[b.dataset.preset];
  saveSet(); draw();
});

/* ---------- chọn video ---------- */
$('#fileIn').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  if (S.tr || S.ex) { toast('Đang chạy tác vụ, hãy dừng trước'); return }
  if (S.rev) revClose();
  undoStack.length = 0; $('#undoBtn').disabled = true; S.stopAt = null; vid.playbackRate = 1;
  S.file = f; if (S.url) URL.revokeObjectURL(S.url);
  S.url = URL.createObjectURL(f); vid.src = S.url; vid.muted = !$('#sndChk').checked;
  S.pkey = `nm:p:${f.name}:${f.size}`;
  let saved = null; try { saved = JSON.parse(localStorage.getItem(S.pkey) || 'null') } catch { }
  S.lines = saved?.lines || [];
  renderLines();
  $('#stage').classList.remove('hidden'); $('#ctrl').classList.remove('hidden');
  $('#finfo').textContent = `${f.name} · ${(f.size / 1048576).toFixed(0)} MB · đang đọc…`;
  await new Promise(r => { vid.onloadedmetadata = r; vid.onerror = r });
  S.dur = isFinite(vid.duration) ? vid.duration : 0; $('#seek').max = S.dur; fitInfo(); draw();
  $('#finfo').textContent = vid.videoWidth
    ? `${f.name} · ${vid.videoWidth}×${vid.videoHeight} · ${fmt(S.dur, false)} · ${(f.size / 1048576).toFixed(0)} MB`
    : `${f.name} · trình duyệt không phát được video này để xem trước (vẫn thử xuất được nếu là H.264/H.265).`;
  if (saved?.lines?.length) toast(`Đã mở lại ${saved.lines.length} câu đã dịch của video này`);
  updBtns();
};
function updBtns() {
  const busy = !!(S.tr || S.ex);
  $('#trBtn').disabled = !S.file || busy;
  $('#exBtn').disabled = !S.file || busy || !window.VideoEncoder;
  $('#fileIn').disabled = busy;
}

/* ---------- danh sách lời ---------- */
const box = $('#lines');
function renderLines() {
  $('#lcount').textContent = S.lines.length + ' câu';
  box.classList.toggle('nozh', !S.set.showZh);
  if (!S.lines.length) { box.innerHTML = '<div class="empty">Chưa có lời. Bấm "Nghe &amp; dịch cả video" ở bước 2 hoặc nhập file SRT.</div>'; return }
  const only = $('#badOnly').checked;
  const nBad = S.lines.filter(isBad).length, nOk = S.lines.filter(l => l.ok).length;
  $('#revCount').textContent = `Đã duyệt ${nOk}/${S.lines.length} · cần sửa ${nBad}`;
  const rows = S.lines.map((l, i) => [l, i]).filter(([l]) => !only || isBad(l));
  if (!rows.length) { box.innerHTML = '<div class="empty">🎉 Không còn câu nào cần sửa.</div>'; return }
  box.innerHTML = rows.map(([l, i]) => `<div class="ln${isLong(l) ? ' long' : ''}" data-i="${i}">
    <div class="tm"><input class="ts" value="${fmt(l.s)}" aria-label="Bắt đầu"><input class="te" value="${fmt(l.e)}" aria-label="Kết thúc">
      <div class="act"><button data-a="go" title="Xem câu này">▶</button><button data-a="mg" title="Gộp với câu sau">⤵</button><button data-a="del" title="Xoá câu">✕</button></div>
      <span class="cps">${cpsTxt(l)}</span></div>
    <div class="tx">${l.zh ? `<div class="zh">${esc(l.zh)}</div>` : ''}<textarea rows="1">${esc(l.vi)}</textarea></div></div>`).join('');
  if (!AUTO_H) box.querySelectorAll('textarea').forEach(fit);
  S.cur = -1; markCur(); fitLater();
}
const AUTO_H = CSS.supports?.('field-sizing', 'content');
function fit(t) { if (AUTO_H) return; t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px' }
function rowInfo(el) { const r = el.closest('.ln'); return r ? { r, i: +r.dataset.i } : null }
function refreshRow(r, i) {
  fitLater();
  const l = S.lines[i]; r.classList.toggle('long', isLong(l));
  r.querySelector('.cps').textContent = cpsTxt(l);
}
box.addEventListener('input', e => {
  const x = rowInfo(e.target); if (!x || e.target.tagName !== 'TEXTAREA') return;
  S.lines[x.i].vi = e.target.value; fit(e.target); refreshRow(x.r, x.i); saveLines(); if (vid.paused) draw();
  if (S.rev && S.rev.list[S.rev.pos] === x.i) { $('#revVi').value = e.target.value; revMeta() }
});
box.addEventListener('change', e => {
  const x = rowInfo(e.target); if (!x || e.target.tagName !== 'INPUT') return;
  const v = parseT(e.target.value), l = S.lines[x.i], k = e.target.classList.contains('ts') ? 's' : 'e';
  if (isNaN(v)) { e.target.value = fmt(l[k]); toast('Thời gian không hợp lệ (ví dụ 01:23.40)'); return }
  l[k] = v; if (l.e <= l.s) l.e = l.s + .5;
  const order = S.lines.map(x => x.s).join();
  S.lines.sort((a, b) => a.s - b.s);
  if (order !== S.lines.map(x => x.s).join()) { if (S.rev) revClose(); renderLines() } else { e.target.value = fmt(v); refreshRow(x.r, x.i) }
  saveLines(); draw();
});
box.addEventListener('click', e => {
  const b = e.target.closest('button[data-a]'); if (!b) return;
  const x = rowInfo(b);
  if (b.dataset.a === 'go') { seekTo(S.lines[x.i].s); vid.pause() }
  if (b.dataset.a === 'mg') { if (mergeNext(x.i)) { renderLines(); draw(); toast('Đã gộp với câu sau') } }
  if (b.dataset.a === 'del') { snap(); S.lines.splice(x.i, 1); renderLines(); saveLines(); draw() }
});
box.addEventListener('focusin', e => { const x = rowInfo(e.target); if (x && e.target.tagName === 'TEXTAREA' && vid.paused && Math.abs(vid.currentTime - S.lines[x.i].s) > .05 && lineAt(vid.currentTime) !== x.i) seekTo(S.lines[x.i].s) });
function markCur() {
  const i = lineAt(vid.currentTime); if (i === S.cur) return;
  box.querySelector('.ln.on')?.classList.remove('on');
  S.cur = i; if (i < 0) return;
  const r = box.querySelector(`.ln[data-i="${i}"]`); if (!r) return;
  r.classList.add('on');
  if ($('#follow').checked && !vid.paused) box.scrollTop = r.offsetTop - box.offsetTop - box.clientHeight / 3;
}
$('#addLine').onclick = () => {
  if (!S.file) return toast('Chọn video trước');
  const t = vid.currentTime, nx = S.lines.find(l => l.s > t);
  S.lines.push({ s: t, e: Math.min(t + 2, nx ? nx.s : t + 2), zh: '', vi: '' }); S.lines.sort((a, b) => a.s - b.s);
  renderLines(); saveLines();
  box.querySelector(`.ln[data-i="${S.lines.findIndex(l => l.s === t)}"] textarea`)?.focus();
};
$('#clrLines').onclick = () => { if (S.lines.length && confirm('Xoá toàn bộ lời thoại của video này?')) { snap(); S.lines = []; renderLines(); saveLines(); draw() } };
$('#zhChk').onchange = e => { S.set.showZh = e.target.checked; saveSet(); box.classList.toggle('nozh', !e.target.checked) };
function dlSRT() {
  if (!S.lines.some(l => (l.vi || '').trim())) return toast('Chưa có lời tiếng Việt để xuất');
  { const n0 = S.lines.length; S.lines = tidy(S.lines); if (S.lines.length !== n0) renderLines() }
  const M = buildMap(), out = S.lines.map(l => ({ ...l, s: mapT(M, l.s), e: mapT(M, l.e) }));
  const b = new Blob(['\uFEFF' + toSRT(out)], { type: 'application/x-subrip' });
  if (!M.ident) toast('SRT đã khớp theo video xuất (đã giãn cho kịp giọng). Nhớ dùng với video xuất từ cùng cài đặt này.', 4500);
  const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = base() + '_vi.srt'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const base = () => (S.file?.name || 'video').replace(/\.[^.]+$/, '');
$('#srtBtn').onclick = dlSRT; $('#srtBtn2').onclick = dlSRT;
$('#srtIn').onchange = async e => {
  const f = e.target.files[0]; if (!f) return; e.target.value = '';
  if (!S.file) return toast('Chọn video trước rồi mới nhập SRT');
  const ls = parseSRT(await f.text());
  if (!ls.length) return toast('Không đọc được câu nào trong file SRT');
  if (S.lines.length && !confirm(`Thay ${S.lines.length} câu hiện có bằng ${ls.length} câu từ file SRT?`)) return;
  snap(); S.lines = tidy(ls); renderLines(); saveLines(); draw(); toast(`Đã nhập ${ls.length} câu`);
};

/* ---------- duyệt nhanh ---------- */
function revList() {
  const f = $('#revSel').value;
  return S.lines.map((l, i) => [l, i]).filter(([l]) => f === 'all' || (f === 'bad' ? isBad(l) : !l.ok)).map(([, i]) => i);
}
function revOpen() {
  if (!S.file) return toast('Chọn video trước');
  const list = revList();
  if (!list.length) return toast($('#revSel').value === 'all' ? 'Chưa có câu nào' : 'Không còn câu nào cần duyệt 🎉');
  const cur = Math.max(0, list.findIndex(i => S.lines[i].e > vid.currentTime));
  S.rev = { list, pos: cur };
  $('#rev').classList.remove('hidden'); $('#rev').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  revGo(cur);
}
function revClose() { S.rev = null; S.stopAt = null; vid.pause(); vid.playbackRate = 1; $('#rev').classList.add('hidden'); renderLines() }
function revGo(p) {
  const R = S.rev; if (!R) return;
  if (p >= R.list.length) { revClose(); toast('✓ Đã duyệt xong danh sách'); return }
  R.pos = Math.max(0, p); const l = S.lines[R.list[R.pos]];
  $('#revPos').textContent = `${R.pos + 1}/${R.list.length}`;
  $('#revTime').textContent = `${fmt(l.s)} → ${fmt(l.e)}`;
  $('#revZh').textContent = l.zh || '(không có câu tiếng Trung)';
  $('#revVi').value = l.vi || ''; revMeta();
  $('#revVi').focus(); $('#revVi').select();
  revPlay();
  const r = box.querySelector(`.ln[data-i="${R.list[R.pos]}"]`); if (r) box.scrollTop = r.offsetTop - box.offsetTop - 40;
}
function revPlay() {
  const R = S.rev; if (!R) return; const l = S.lines[R.list[R.pos]];
  vid.playbackRate = +$('#rate').value || 1;
  vid.currentTime = Math.max(0, l.s - .05); S.stopAt = Math.max(l.s + .05, l.e - .06); vid.play().catch(() => { });
}
function revMeta() {
  const R = S.rev; if (!R) return; const l = S.lines[R.list[R.pos]];
  const m = $('#revMeta'), long = isLong(l);
  m.innerHTML = `${(l.e - l.s).toFixed(1)} giây · <b class="${long ? 'long' : ''}">${words(l.vi)} chữ</b> (nên ≤ ${maxW(l)} chữ)${long ? ' — <span class="long">hơi dài, giọng đọc có thể không kịp</span>' : ''}${!(l.vi || '').trim() ? ' — <span class="long">câu trống</span>' : ''}`;
  $('#revVi').classList.toggle('longb', long);
}
$('#revBtn').onclick = revOpen;
$('#revClose').onclick = revClose;
$('#revPrev').onclick = () => revGo(S.rev.pos - 1);
$('#revSkip').onclick = () => revGo(S.rev.pos + 1);
$('#revPlayB').onclick = revPlay;
$('#revOk').onclick = () => { const i = S.rev.list[S.rev.pos]; S.lines[i].ok = true; saveLines(); const r = box.querySelector(`.ln[data-i="${i}"] .cps`); if (r) r.textContent = cpsTxt(S.lines[i]); revGo(S.rev.pos + 1) };
function mergeNext(i) {
  const a = S.lines[i], b = S.lines[i + 1];
  if (!b) { toast('Đây là câu cuối, không có câu sau để gộp'); return false }
  if (b.s - a.e > 1.5 && !confirm(`Câu sau cách ${(b.s - a.e).toFixed(1)} giây. Vẫn gộp?`)) return false;
  snap();
  a.vi = [a.vi, b.vi].map(x => (x || '').trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ');
  a.zh = [a.zh, b.zh].filter(Boolean).join(''); a.e = Math.max(a.e, b.e); a.ok = false;
  S.lines.splice(i + 1, 1); saveLines(); return true;
}
$('#revMerge').onclick = () => {
  const R = S.rev, i = R.list[R.pos];
  if (!mergeNext(i)) return;
  R.list = R.list.filter(x => x !== i + 1).map(x => x > i + 1 ? x - 1 : x);
  renderLines(); revGo(R.pos); toast('Đã gộp với câu sau');
};
$('#revDel').onclick = () => {
  const R = S.rev, i = R.list[R.pos]; snap(); S.lines.splice(i, 1);
  R.list = R.list.filter(x => x !== i).map(x => x > i ? x - 1 : x); saveLines(); renderLines(); revGo(R.pos);
};
$('#rate').onchange = () => { vid.playbackRate = +$('#rate').value || 1; S.set.rate = $('#rate').value; saveSet() };
$('#revVi').addEventListener('input', e => {
  const R = S.rev; if (!R) return; const i = R.list[R.pos];
  S.lines[i].vi = e.target.value; revMeta(); saveLines(); if (vid.paused) draw();
  const r = box.querySelector(`.ln[data-i="${i}"]`); if (r) { const t = r.querySelector('textarea'); t.value = e.target.value; fit(t); refreshRow(r, i) }
});
$('#revVi').addEventListener('keydown', e => {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#revOk').click() }
  else if (e.key === 'Escape') { e.preventDefault(); revPlay() }
  else if (e.ctrlKey && e.key === 'ArrowLeft') { e.preventDefault(); revGo(S.rev.pos - 1) }
  else if (e.ctrlKey && e.key === 'ArrowRight') { e.preventDefault(); revGo(S.rev.pos + 1) }
});
$('#badOnly').onchange = renderLines;
$('#undoBtn').onclick = undo;

/* ---------- tìm & thay ---------- */
$('#repBtn').onclick = () => {
  const f = $('#findIn').value; if (!f) return toast('Nhập chữ cần tìm');
  const r = $('#repIn').value, re = new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  const n = S.lines.reduce((a, l) => a + ((l.vi || '').match(re) || []).length, 0);
  if (!n) return toast(`Không thấy "${f}"`);
  snap(); S.lines.forEach(l => { l.vi = (l.vi || '').replace(re, r) });
  renderLines(); saveLines(); draw(); toast(`Đã thay ${n} chỗ`);
};

/* ---------- AI rút gọn câu dài ---------- */
const FIX_SCHEMA = { type: 'ARRAY', items: { type: 'OBJECT', properties: { i: { type: 'INTEGER' }, vi: { type: 'STRING' } }, required: ['i', 'vi'] } };
$('#fixBtn').onclick = async () => {
  const idx = S.lines.map((l, i) => [l, i]).filter(([l]) => isLong(l)).map(([, i]) => i);
  if (!idx.length) return toast('Không có câu nào dài quá 🎉');
  if (!S.set.key) { $('#key').focus(); return toast('Dán Gemini API key ở bước 2 trước') }
  if (S.tr || S.fix) return;
  const b = $('#fixBtn'), old = b.textContent; S.fix = { stop: false }; b.disabled = true;
  snap(); let done = 0;
  try {
    for (let k = 0; k < idx.length; k += 120) {
      const part = idx.slice(k, k + 120);
      b.textContent = `✨ Đang rút gọn ${Math.min(k + 120, idx.length)}/${idx.length}…`;
      const list = part.map(i => { const l = S.lines[i]; return `${i} | tối đa ${maxW(l)} chữ | ${l.zh ? 'Trung: ' + l.zh + ' | ' : ''}Việt: ${l.vi}` }).join('\n');
      const out = await geminiRetry([{ text: `Rút gọn từng câu phụ đề tiếng Việt dưới đây để giọng đọc kịp trong thời gian cho phép. Giữ đúng ý chính và cảm xúc, nói tự nhiên như người Việt, giữ nguyên tên riêng và cách xưng hô. Mỗi câu KHÔNG vượt quá số chữ tối đa ghi kèm.
${S.set.gloss ? 'Tên riêng / xưng hô cố định:\n' + S.set.gloss + '\n' : ''}Mỗi dòng: số thứ tự | giới hạn | câu gốc.
${list}
Trả về mảng JSON {i, vi} với i là số thứ tự giữ nguyên.` }], S.fix, FIX_SCHEMA, m => { b.textContent = '✨ ' + m.slice(0, 60) });
      for (const x of Array.isArray(out) ? out : []) if (part.includes(x.i) && String(x.vi || '').trim()) { S.lines[x.i].vi = String(x.vi).trim(); done++ }
      renderLines(); saveLines(); draw();
    }
    const left = S.lines.filter(isLong).length;
    toast(`Đã rút gọn ${done} câu${left ? ` · còn ${left} câu hơi dài, sửa tay nhé` : ''}. Không ưng thì bấm ↶ Hoàn tác.`, 4500);
  } catch (e) { renderLines(); toast('Lỗi: ' + e.message + (done ? ` (đã rút gọn ${done} câu trước khi lỗi)` : ''), 5000) }
  finally { S.fix = null; b.disabled = false; b.textContent = old }
};

/* ---------- cài đặt che chữ ---------- */
const getK = k => k.split('.').reduce((o, x) => o?.[x], S.set);
function setK(k, v) { const p = k.split('.'); let o = S.set; for (let i = 0; i < p.length - 1; i++) o = o[p[i]] = { ...(o[p[i]] || {}) }; o[p[p.length - 1]] = v }
const LINE_KEYS = ['vrate', 'vpause', 'vlead', 'minSpd', 'base', 'fit'];
function syncUI() {
  document.querySelectorAll('[data-k]').forEach(el => {
    const v = getK(el.dataset.k);
    if (el.type === 'checkbox') el.checked = !!v; else if (document.activeElement !== el) el.value = v ?? '';
    const val = el.closest('label')?.querySelector('.val');
    if (val && el.type === 'range') val.textContent = (+el.value).toLocaleString('vi') + (val.dataset.u || '');
  });
  document.querySelectorAll('[data-seg]').forEach(g => g.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === String(getK(g.dataset.seg)))));
  document.querySelectorAll('[data-show]').forEach(el => {
    const [k, v] = el.dataset.show.split('='), cur = getK(k);
    el.classList.toggle('hidden', v === undefined ? !cur : String(cur) !== v);
  });
  $('#editSeg').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.v === (S.edit || 1)));
  $('#delCover2').classList.toggle('hidden', !S.set.cover2);
}
let lineT = 0;
function bindSettings() {
  const st = S.set;
  for (const id of ['key', 'model', 'style', 'gloss']) {
    const el = $('#' + id); el.value = st[id] || '';
    el.addEventListener('change', () => { if (id === 'key' || id === 'model') { autoModel = null; modelList = null; badModels.clear(); for (const k in busyUntil) delete busyUntil[k] } st[id] = el.value.trim() || (id === 'model' ? DEF.model : id === 'style' ? STYLE_DEF : ''); if (id !== 'key' && id !== 'gloss') el.value = st[id]; saveSet() });
  }
  for (const id of ['audio', 'q']) { const el = $('#' + id); el.value = st[id]; el.onchange = () => { st[id] = el.value; saveSet() } }
  $('#zhChk').checked = st.showZh; $('#rate').value = st.rate || '1';
  document.querySelectorAll('[data-k]').forEach(el => {
    const k = el.dataset.k, ev = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(ev, () => {
      const v = el.type === 'checkbox' ? el.checked : (el.type === 'range' || el.tagName === 'SELECT' && !isNaN(+el.value) && el.value !== '') ? +el.value : el.value;
      setK(k, v); saveSet(); syncUI(); draw(); fitLater();
      if (LINE_KEYS.includes(k)) { clearTimeout(lineT); lineT = setTimeout(renderLines, 250) }
    });
  });
  document.querySelectorAll('[data-seg]').forEach(g => g.onclick = e => { const b = e.target.closest('button'); if (!b) return; setK(g.dataset.seg, b.dataset.v); saveSet(); syncUI(); draw() });
  $('#editSeg').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    S.edit = +b.dataset.v;
    if (S.edit === 2 && !S.set.cover2) { S.set.cover2 = { x: .35, y: .06, w: .3, h: .1 }; saveSet(); toast('Đã thêm vùng che 2 (xanh). Kéo trên khung để đặt đúng chỗ chữ Trung.') }
    syncUI(); draw();
  };
  $('#delCover2').onclick = () => { S.set.cover2 = null; S.edit = 1; saveSet(); syncUI(); draw() };
  $('#presetKenh').onclick = () => {
    Object.assign(S.set, {
      mode: 'none', tstyle: 'box', upper: true, bold: true, tcolor: '#ffffff', boxColor: '#000000', boxOp: 85, tsize: 3.4,
      cover: { x: .08, y: .865, w: .84, h: .12 }, bars: { on: true, top: 7, bot: 15, color: '#14213d', line: true, lcolor: '#f4a261' }
    });
    if (!S.set.wm) S.set.wm = 'YTB: TÊN KÊNH';
    if (!S.set.disc) S.set.disc = 'Nội dung video chỉ là hư cấu, không có thật\nKhông bắt chước hay làm theo';
    S.edit = 1; saveSet(); syncUI(); draw();
    toast('Đã áp kiểu khung kênh. Nếu chữ Trung chưa bị che hết: tăng "Thanh dưới" hoặc thêm vùng che.', 4500);
  };
  bindKits();
  $('#cfReset').onclick = () => { Object.assign(S.set, { con: 100, sat: 100, bri: 100, zoom: 100, flip: false }); saveSet(); syncUI(); draw() };
  for (const k of ['frame', 'logo']) {
    $('#' + k + 'In').onchange = async e => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try { await idb.set(k, f); await loadImg(k); toast(k === 'frame' ? 'Đã thêm ảnh khung' : 'Đã thêm logo') } catch (er) { toast('Không lưu được ảnh: ' + er.message) }
    };
    $('#' + k + 'Del').onclick = async () => { await idb.set(k, null); await loadImg(k) };
  }
  $('#vsample').innerHTML = VSAMPLES.map((t, i) => `<div class="vs"><span>${i + 1}. ${esc(t)}</span><button class="ghost sm" data-copy="${i}">Copy</button>
    <input type="text" class="mini vsec" data-i="${i}" placeholder="vd 00:00:04:21" style="max-width:150px"></div>`).join('');
  $('#vsample').onclick = e => { const b = e.target.closest('[data-copy]'); if (b) navigator.clipboard.writeText(VSAMPLES[+b.dataset.copy]).then(() => toast('Đã copy câu ' + (+b.dataset.copy + 1)), () => toast('Không copy được, hãy bôi đen và copy tay')) };
  $('#vcal').onclick = () => {
    // nhận "00:00:04:21" (giờ:phút:giây:khung, 30 khung/giây) hoặc "4.7" giây
    const fps = 30, tc = v => { v = String(v).trim().replace(',', '.'); if (!v) return NaN; const p = v.split(':').map(Number); if (p.some(isNaN)) return NaN; return p.length === 4 ? p[0] * 3600 + p[1] * 60 + p[2] + p[3] / fps : p.length === 1 ? p[0] : NaN };
    const rows = [...document.querySelectorAll('.vsec')].map(el => ({ t: VSAMPLES[+el.dataset.i], d: tc(el.value) })).filter(r => isFinite(r.d) && r.d > 0);
    if (!rows.length) return toast('Nhập thời gian đo được, vd 00:00:04:21');
    let lead = S.set.vlead ?? .48, rate = S.set.vrate || 6.1, pause = S.set.vpause ?? .43;
    if (rows.length >= 3) {
      // bình phương nhỏ nhất cho d = lead + chữ/rate + ngắt*pause
      const X = rows.map(r => [1, words(r.t), pauses(r.t)]), y = rows.map(r => r.d);
      const A = [0, 1, 2].map(i => [0, 1, 2].map(j => X.reduce((a, x) => a + x[i] * x[j], 0))), bb = [0, 1, 2].map(i => X.reduce((a, x, k) => a + x[i] * y[k], 0));
      for (let i = 0; i < 3; i++) { const piv = A[i][i]; if (Math.abs(piv) < 1e-9) break; for (let j = 0; j < 3; j++) if (j !== i) { const f = A[j][i] / piv; for (let k = 0; k < 3; k++) A[j][k] -= f * A[i][k]; bb[j] -= f * bb[i] } }
      const sol = [0, 1, 2].map(i => bb[i] / A[i][i]);
      if (sol.every(isFinite) && sol[1] > .05 && sol[0] > -.2 && sol[0] < 2 && sol[2] >= 0 && sol[2] < 1.5) { lead = Math.max(0, sol[0]); rate = 1 / sol[1]; pause = sol[2] }
      else return toast('Số đo chưa hợp lý, kiểm tra lại các ô');
    } else {
      const r = rows[0]; rate = words(r.t) / (r.d - lead - pauses(r.t) * pause);
      if (!isFinite(rate) || rate < 2 || rate > 12) return toast('Số đo chưa hợp lý, kiểm tra lại');
    }
    Object.assign(S.set, { vrate: Math.round(rate * 10) / 10, vpause: Math.round(pause * 100) / 100, vlead: Math.round(lead * 100) / 100 });
    saveSet(); syncUI(); renderLines(); vInfo();
    toast(`Đã cập nhật: ${S.set.vrate} chữ/giây · ngắt ${S.set.vpause}s · đầu/cuối ${S.set.vlead}s`, 4000);
  };
  vInfo();
  syncUI(); loadImg('frame'); loadImg('logo');
}

function vInfo() { const e = $('#vInfo'); if (e) e.textContent = `Đang dùng: ${S.set.vrate} chữ/giây · mỗi dấu ngắt giữa câu ${S.set.vpause}s · đầu/cuối câu ${S.set.vlead}s`; }

/* ---------- bộ giao diện (lưu nhiều bộ khung + chữ + logo) ---------- */
const KIT_KEYS = ['cover', 'cover2', 'mode', 'blur', 'dim', 'color', 'always', 'tstyle', 'upper', 'bold', 'outline', 'tsize', 'tcolor', 'boxColor', 'boxOp',
  'bars', 'logoPos', 'logoSize', 'wm', 'wmPos', 'wmOp', 'disc', 'discSec', 'con', 'sat', 'bri', 'zoom', 'flip'];
const kitCopy = () => JSON.parse(JSON.stringify(Object.fromEntries(KIT_KEYS.map(k => [k, S.set[k] ?? null]))));
async function kits() { try { return (await idb.get('kits')) || [] } catch { return [] } }
async function kitList(sel) {
  const ks = await kits(), el = $('#kitSel');
  el.innerHTML = ks.length ? ks.map((k, i) => `<option value="${i}">${esc(k.name)}</option>`).join('') : '<option value="">(chưa có bộ nào — chỉnh xong bấm Lưu)</option>';
  if (sel != null && ks[sel]) el.value = sel; else if (S.set.kit != null) { const i = ks.findIndex(k => k.name === S.set.kit); if (i >= 0) el.value = i }
  $('#kitApply').disabled = $('#kitDel').disabled = $('#kitExport').disabled = !ks.length;
}
async function kitApply(k) {
  Object.assign(S.set, JSON.parse(JSON.stringify(k.set)), { kit: k.name });
  await idb.set('frame', k.frame || null); await idb.set('logo', k.logo || null);
  S.edit = 1; saveSet(); syncUI(); await loadImg('frame'); await loadImg('logo'); draw();
}
const b2d = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b) });
const d2b = async d => d ? (await fetch(d)).blob() : null;
function bindKits() {
  kitList();
  $('#kitSave').onclick = async () => {
    const ks = await kits(), name = (window.prompt('Đặt tên cho bộ giao diện (vd: Kênh Cáo — khung xanh):', S.set.kit || '') || '').trim();
    if (!name) return;
    const i = ks.findIndex(k => k.name === name);
    if (i >= 0 && !confirm(`Đã có bộ "${name}". Ghi đè bằng cài đặt hiện tại?`)) return;
    const kit = { name, set: kitCopy(), frame: await idb.get('frame').catch(() => null) || null, logo: await idb.get('logo').catch(() => null) || null, at: Date.now() };
    if (i >= 0) ks[i] = kit; else ks.push(kit);
    try { await idb.set('kits', ks) } catch (e) { return toast('Không lưu được: ' + e.message) }
    S.set.kit = name; saveSet(); await kitList(i >= 0 ? i : ks.length - 1); toast(`Đã lưu bộ "${name}"`);
  };
  $('#kitApply').onclick = async () => { const ks = await kits(), k = ks[+$('#kitSel').value]; if (!k) return; await kitApply(k); toast(`Đã áp bộ "${k.name}"`) };
  $('#kitDel').onclick = async () => {
    const ks = await kits(), i = +$('#kitSel').value; if (!ks[i] || !confirm(`Xoá bộ "${ks[i].name}"?`)) return;
    const [k] = ks.splice(i, 1); await idb.set('kits', ks); if (S.set.kit === k.name) { S.set.kit = null; saveSet() } await kitList(); toast(`Đã xoá bộ "${k.name}"`);
  };
  $('#kitExport').onclick = async () => {
    const ks = await kits(), k = ks[+$('#kitSel').value]; if (!k) return;
    const out = { app: 'weekly-dich-video', v: 1, name: k.name, set: k.set, frame: k.frame ? await b2d(k.frame) : null, logo: k.logo ? await b2d(k.logo) : null };
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' }));
    a.download = 'bo-giao-dien-' + k.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() + '.json';
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  $('#kitImport').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (j.app !== 'weekly-dich-video' || !j.set || !j.name) throw new Error('File không phải bộ giao diện của công cụ này');
      const set = Object.fromEntries(KIT_KEYS.filter(k => k in j.set).map(k => [k, j.set[k]]));
      const isImg = d => d == null || /^data:image\//.test(d);
      if (!isImg(j.frame) || !isImg(j.logo)) throw new Error('Ảnh trong file không hợp lệ');
      const ks = await kits(); let name = String(j.name).slice(0, 60);
      while (ks.some(k => k.name === name)) name += ' (nhập)';
      ks.push({ name, set, frame: await d2b(j.frame), logo: await d2b(j.logo), at: Date.now() });
      await idb.set('kits', ks); await kitList(ks.length - 1); toast(`Đã nhập bộ "${name}". Bấm Áp dụng để dùng.`, 3500);
    } catch (er) { toast('Không nhập được: ' + er.message, 4000) }
  };
}

/* ---------- đọc MP4 (mp4box) ---------- */
const CH = 4 << 20;
function trakDesc(mp, id) {
  const tr = mp.getTrackById(id);
  for (const en of tr.mdia.minf.stbl.stsd.entries) {
    const b = en.avcC || en.hvcC || en.vpcC || en.av1C;
    if (b) { const ds = new DataStream(undefined, 0, DataStream.BIG_ENDIAN); b.write(ds); return new Uint8Array(ds.buffer, 8) }
    if (en.esds) { try { return new Uint8Array(en.esds.esd.descs[0].descs[0].data) } catch { } }
  }
  return undefined;
}
// Đọc file theo từng khúc, chỉ giữ trong bộ nhớ phần đang xử lý.
async function demux(file, { pick, init, onSample, signal, onProg }) {
  if (!window.MP4Box) throw new Error('Không tải được thư viện đọc MP4 (kiểm tra mạng rồi tải lại trang).');
  const mp = MP4Box.createFile(false); let info = null, err = null, inited = false;
  const q = [], want = new Map(); let total = 0, done = 0;
  mp.onError = e => err = e;
  mp.onReady = i => {
    info = i;
    for (const id of pick(i)) { want.set(id, 0); total += i.tracks.find(t => t.id === id).nb_samples }
    // Lấy mẫu của MỌI luồng (luồng không cần thì bỏ ngay) để thư viện giải phóng được từng khúc file đã đọc.
    for (const t of i.tracks) mp.setExtractionOptions(t.id, null, { nbSamples: 200 });
    mp.start();
  };
  mp.onSamples = (id, u, ss) => { if (want.has(id)) { for (const s of ss) q.push([id, s]) } else if (ss.length) mp.releaseUsedSamples(id, ss[ss.length - 1].number + 1) };
  const drain = async () => {
    while (q.length) {
      if (signal.stop) throw new Error('STOP');
      const [id, s] = q.shift();
      await onSample(id, s); done++; want.set(id, want.get(id) + 1);
      if (s.number % 50 === 49 || !q.length) mp.releaseUsedSamples(id, s.number + 1);
    }
    onProg && total && onProg(done / total);
  };
  let off = 0, guard = 0;
  while (off < file.size) {
    if (signal.stop) throw new Error('STOP');
    if (++guard > file.size / 65536 + 2000) throw new Error('Đọc file bị lặp, file có thể bị lỗi.');
    const buf = await file.slice(off, Math.min(file.size, off + CH)).arrayBuffer(); buf.fileStart = off;
    const next = mp.appendBuffer(buf);
    if (err) throw new Error('File MP4 bị lỗi hoặc không hỗ trợ: ' + err);
    if (info && !inited) { inited = true; if (!want.size) throw new Error('Không tìm thấy luồng cần thiết trong video.'); await init(info, mp) }
    if (inited) await drain();
    if (info && total && done >= total) break;
    off = typeof next === 'number' && next !== off && next < file.size ? next : off + buf.byteLength;
  }
  mp.flush();
  if (!info) throw new Error('Không đọc được thông tin video. Chỉ hỗ trợ MP4/MOV.');
  if (!inited) { inited = true; await init(info, mp) }
  await drain();
  return info;
}
const usOf = (v, ts) => v * 1e6 / ts;

/* ---------- tách âm thanh 16 kHz mono ---------- */
async function extractAudio(file, signal, onProg) {
  if (!window.AudioDecoder) throw new Error('Trình duyệt không hỗ trợ tách âm thanh. Dùng Chrome/Edge bản mới.');
  const R = 16000; let out = new Int16Array(Math.ceil(R * ((S.dur || 300) + 10))), n = 0;
  let acc = 0, cnt = 0, ph = 0, ratio = 0, tmp = [];
  let dec, aid, fail = null;
  const push = v => { if (n >= out.length) { const o2 = new Int16Array(out.length * 2); o2.set(out); out = o2 } out[n++] = Math.max(-32768, Math.min(32767, Math.round(v * 32767))) };
  await demux(file, {
    signal, onProg,
    pick: i => { const a = i.audioTracks[0]; if (!a) throw new Error('Video không có âm thanh để dịch.'); aid = a.id; return [a.id] },
    init: async (i, mp) => {
      const a = i.audioTracks[0];
      const cfg = { codec: a.codec, sampleRate: a.audio.sample_rate, numberOfChannels: a.audio.channel_count, description: trakDesc(mp, a.id) };
      const sup = await AudioDecoder.isConfigSupported(cfg).catch(() => ({ supported: false }));
      if (!sup.supported) throw new Error('Không giải mã được âm thanh dạng ' + a.codec);
      dec = new AudioDecoder({
        output: d => {
          try {
            const fr = d.numberOfFrames, ch = d.numberOfChannels;
            if (!ratio) ratio = d.sampleRate / R;
            for (let c = 0; c < ch; c++) { if (!tmp[c] || tmp[c].length < fr) tmp[c] = new Float32Array(fr); d.copyTo(tmp[c], { planeIndex: c, format: 'f32-planar' }) }
            for (let k = 0; k < fr; k++) {
              let v = 0; for (let c = 0; c < ch; c++) v += tmp[c][k];
              acc += v / ch; cnt++; ph += 1;
              if (ph >= ratio) { push(acc / cnt); ph -= ratio; acc = 0; cnt = 0 }
            }
          } catch (e) { fail = e } finally { d.close() }
        }, error: e => fail = e
      });
      dec.configure(cfg);
    },
    onSample: async (id, s) => {
      if (fail) throw fail;
      dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: usOf(s.cts, s.timescale), duration: usOf(s.duration, s.timescale), data: s.data }));
      while (dec.decodeQueueSize > 40 && !fail) await waitDeq(dec);
    }
  });
  await dec.flush(); dec.close();
  if (fail) throw fail;
  return { pcm: out.subarray(0, n), rate: R };
}
function wavBlob(pcm, rate) {
  const h = new DataView(new ArrayBuffer(44)), w = (o, s) => [...s].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); h.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true); h.setUint32(24, rate, true);
  h.setUint32(28, rate * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); w(36, 'data'); h.setUint32(40, pcm.length * 2, true);
  return new Blob([h, pcm.slice().buffer], { type: 'audio/wav' });
}
const b64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob) });
// Chia ~4 phút/đoạn, cắt ở chỗ im lặng nhất gần mốc để không cắt ngang câu.
function chunks(pcm, rate, target = 240) {
  const N = pcm.length, out = []; let a = 0;
  while (a < N) {
    let b = a + target * rate;
    if (b >= N - 30 * rate) { out.push([a, N]); break }
    const win = rate / 4; let best = b, bestE = Infinity;
    for (let c = b - 15 * rate; c < b + 15 * rate; c += win) {
      let e = 0; for (let k = c; k < c + win; k += 4) e += Math.abs(pcm[k]);
      if (e < bestE) { bestE = e; best = c + win / 2 }
    }
    out.push([a, Math.round(best)]); a = Math.round(best);
  }
  return out;
}

/* ---------- Gemini ---------- */
const SCHEMA = { type: 'ARRAY', items: { type: 'OBJECT', properties: { s: { type: 'NUMBER' }, e: { type: 'NUMBER' }, zh: { type: 'STRING' }, vi: { type: 'STRING' } }, required: ['s', 'e', 'zh', 'vi'] } };
// Tự chọn model Flash mới nhất mà key này dùng được (Google hay ngừng model cũ, vd gemini-2.5-flash báo 404 với key mới).
const GAPI = 'https://generativelanguage.googleapis.com/v1beta';
let autoModel = null, modelList = null; const badModels = new Set(), busyUntil = {};
// Thứ tự ưu tiên: Flash bản ổn định mới nhất → các bản Flash cũ hơn → gemini-flash-latest → Flash-Lite → Pro.
async function pickModel(signal) {
  if (!modelList) {
    const r = await fetch(`${GAPI}/models?pageSize=1000`, { headers: { 'x-goog-api-key': S.set.key }, signal });
    const j = await r.json().catch(() => null);
    if (!r.ok) { const m = j?.error?.message || 'HTTP ' + r.status; throw new Error(/API key/i.test(m) || r.status === 400 || r.status === 403 ? 'API key không đúng hoặc chưa bật Gemini API.' : m) }
    const ms = (j?.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace(/^models\//, ''));
    const ver = n => { const v = n.match(/^gemini-(\d+)(?:\.(\d+))?/); return v ? +v[1] + (+v[2] || 0) / 100 : 0 };
    const by = re => ms.filter(n => re.test(n)).sort((a, b) => ver(b) - ver(a));
    const bad = /(image|tts|live|audio|embedding|vision|thinking|exp|robotics|computer|nano|omni|customtools)/;
    modelList = [...new Set([
      ...by(/^gemini-\d+(\.\d+)?-flash$/), ...ms.filter(n => n === 'gemini-flash-latest'),
      ...by(/^gemini-\d+(\.\d+)?-flash-preview$/), ...by(/^gemini-\d+(\.\d+)?-flash-lite$/), ...ms.filter(n => n === 'gemini-flash-lite-latest'),
      ...by(/^gemini-\d+(\.\d+)?-pro$/)
    ])].filter(n => !bad.test(n));
    if (!modelList.length) throw new Error('Key này không có model Gemini nào dùng được.');
  }
  const now = Date.now(), ok = modelList.filter(n => !badModels.has(n));
  if (!ok.length) throw new Error('Không còn model Gemini nào dùng được với key này.');
  const free = ok.find(n => !(busyUntil[n] > now));
  const pick = free || ok.slice().sort((a, b) => busyUntil[a] - busyUntil[b])[0];
  if (pick !== autoModel) { autoModel = pick; const h = $('#modelUsed'); if (h) h.textContent = 'Đang dùng: ' + pick }
  return pick;
}
async function gemini(parts, signal, schema = SCHEMA) {
  const st = S.set, parent = signal.ctl || (signal.ctl = new AbortController());
  const rc = new AbortController(), kill = () => rc.abort(); parent.signal.addEventListener('abort', kill, { once: true });
  const tm = setTimeout(() => { rc.timedOut = true; rc.abort() }, 240000);
  const auto = !st.model || st.model === 'auto';
  try {
    const model = auto ? await pickModel(rc.signal) : st.model;
    let r;
    try {
      r = await fetch(`${GAPI}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', signal: rc.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': st.key },
        body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { temperature: .3, responseMimeType: 'application/json', responseSchema: schema } })
      });
    } catch (e) {
      if (rc.timedOut) { const er = new Error('Gemini phản hồi quá lâu'); er.retry = true; er.wait = 2000; throw er }
      if (parent.signal.aborted) throw new Error('STOP');
      const er = new Error('Lỗi mạng khi gọi Gemini: ' + e.message); er.retry = true; er.wait = 3000; throw er;
    }
    const j = await r.json().catch(() => null);
    if (!r.ok) {
      const m = j?.error?.message || 'HTTP ' + r.status;
      if (r.status === 404 || /no longer available|not found|not supported/i.test(m) && r.status < 500) {
        if (auto) { badModels.add(model); autoModel = null; const e = new Error('Model cũ đã ngừng, đang chọn model khác…'); e.retry = true; e.wait = 500; throw e }
        throw new Error(`Model "${model}" không dùng được với key này. Để ô Model là "auto" cho công cụ tự chọn.`);
      }
      const busy = r.status === 503 || r.status === 429 || /high demand|overloaded|unavailable|exhausted/i.test(m);
      if (auto && busy && modelList && modelList.filter(n => !badModels.has(n)).length > 1) {
        busyUntil[model] = Date.now() + (r.status === 429 ? 600000 : 180000); autoModel = null;
        const e = new Error(`${model} đang ${r.status === 429 ? 'hết lượt' : 'quá tải'}, chuyển sang model khác…`); e.retry = true; e.wait = 600; e.noCount = true; throw e;
      }
      const e = new Error(r.status === 429 ? 'Hết lượt Gemini (quota) — đang đợi để thử lại. ' + m : r.status === 400 && /API key/i.test(m) ? 'API key không đúng.' : m);
      e.retry = r.status === 429 || r.status >= 500; e.wait = r.status === 429 ? 30000 : 4000; throw e;
    }
    const c = j?.candidates?.[0], txt = (c?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
    if (!txt) { const e = new Error('Gemini không trả kết quả (' + (c?.finishReason || j?.promptFeedback?.blockReason || '?') + ')'); e.retry = true; e.wait = 3000; throw e }
    try { return JSON.parse(txt) } catch { const e = new Error('Gemini trả sai định dạng'); e.retry = true; e.wait = 1000; throw e }
  } finally { clearTimeout(tm); parent.signal.removeEventListener('abort', kill) }
}
// Gọi Gemini có thử lại: đổi model khi quá tải/hết lượt (không tính lượt), lỗi tạm thời thì đợi tăng dần.
async function geminiRetry(parts, sig, schema, say) {
  for (let tr = 0, sw = 0; ;) {
    if (sig.stop) throw new Error('STOP');
    try { return await gemini(parts, sig, schema) }
    catch (e) {
      if (sig.stop || e.message === 'STOP') throw new Error('STOP');
      if (e.noCount && sw < 12) { sw++; say?.(e.message); await sleep(e.wait); continue }
      if (e.noCount) {   // đã thử hết các model mà vẫn quá tải / hết lượt → đợi lâu rồi xoay vòng lại
        if (tr >= 6) throw new Error('Tất cả model Gemini đang quá tải hoặc hết lượt. Đợi 10–15 phút rồi bấm dịch lại (phần đã dịch vẫn được giữ).');
        tr++; sw = 0; for (const k in busyUntil) delete busyUntil[k];
        const w = 15000 * tr; say?.(`Mọi model Gemini đang quá tải. Đợi ${Math.round(w / 1000)} giây rồi thử lại…`); await sleep(w); continue;
      }
      if (!e.retry || tr >= 6) throw e;
      tr++; const w = Math.min(60000, (e.wait || 3000) * tr); say?.(`${e.message} Thử lại sau ${Math.round(w / 1000)} giây…`); await sleep(w);
    }
  }
}
function trPrompt(k, n, dur, prev) {
  const st = S.set;
  return `Bạn là biên dịch viên phụ đề chuyên nghiệp Trung → Việt cho kênh TikTok Việt (phim ngắn, truyện, đời sống).
Đoạn âm thanh này là phần ${k + 1}/${n} của một video, dài ${dur.toFixed(1)} giây.
Nhiệm vụ:
1. Nghe kỹ và chép lại MỌI câu nói tiếng Trung (thoại và lời dẫn). Bỏ qua đoạn chỉ có nhạc, lời bài hát, tiếng động.
2. Ghi thời điểm bắt đầu "s" và kết thúc "e" của mỗi câu, tính bằng GIÂY kể từ đầu đoạn âm thanh này (số thập phân 1 chữ số), khớp sát lúc người nói bắt đầu và dừng.
3. Dịch sang tiếng Việt ("vi"). Phong cách: ${st.style || STYLE_DEF}
4. Mỗi câu tiếng Việt phải đọc kịp trong khoảng thời gian của nó (tối đa khoảng 4 chữ/giây). Câu dài thì tách thành nhiều câu nhỏ, mỗi câu có thời gian riêng. Mỗi câu không quá 14 chữ.
5. "zh" là câu tiếng Trung gốc tương ứng.
${st.gloss ? 'Tên riêng / xưng hô bắt buộc dùng:\n' + st.gloss + '\n' : ''}${prev ? 'Ngữ cảnh — các câu cuối của phần trước (để giữ thống nhất tên và cách xưng hô):\n' + prev + '\n' : ''}Trả về mảng JSON các câu theo thứ tự thời gian.`;
}
async function transcribe() {
  if (!S.file) return;
  if (!S.set.key) { $('#key').focus(); return toast('Dán Gemini API key trước đã') }
  // Lần trước bị ngắt giữa chừng → hỏi dịch tiếp các phần còn thiếu (không tốn lượt dịch lại phần đã xong).
  const TK = S.pkey + ':tr'; let prevSt = null; try { prevSt = JSON.parse(localStorage.getItem(TK) || 'null') } catch { }
  let resume = false;
  if (prevSt && prevSt.done?.length < prevSt.n && S.lines.length)
    resume = confirm(`Lần trước mới dịch xong ${prevSt.done.length}/${prevSt.n} phần.\n\nOK = dịch tiếp các phần còn thiếu (giữ nguyên ${S.lines.length} câu đã có)\nHuỷ = chọn dịch lại từ đầu`);
  if (!resume && S.lines.length && !confirm(`Video này đã có ${S.lines.length} câu. Nghe & dịch lại sẽ thay toàn bộ. Tiếp tục?`)) return;
  if (S.rev) revClose();
  const sig = S.tr = { stop: false }; updBtns();
  const pg = progUI('#trProg'), lock = await wake();
  try {
    pg('Đang tách âm thanh…', 0);
    const { pcm, rate } = await extractAudio(S.file, sig, p => pg(`Đang tách âm thanh… ${Math.round(p * 100)}%`, p * .15));
    if (pcm.length < rate) throw new Error('Âm thanh quá ngắn.');
    if (S.lines.length) snap();
    const parts = chunks(pcm, rate), res = new Array(parts.length).fill(null);
    const secs = parts.map(([a, b]) => [+(a / rate).toFixed(2), +(b / rate).toFixed(2)]);
    const same = prevSt && prevSt.n === parts.length && prevSt.parts?.every((p, i) => Math.abs(p[0] - secs[i][0]) < .6 && Math.abs(p[1] - secs[i][1]) < .6);
    const done = new Set(resume && same ? prevSt.done : []);
    if (resume && !same) toast('Cách chia phần đã khác lần trước — dịch lại từ đầu.', 4000);
    if (done.size) { const old = S.lines; for (const k of done) res[k] = old.filter(l => l.s >= secs[k][0] - .01 && l.s < secs[k][1] - .01).map(l => ({ ...l })) }
    const saveTr = () => { try { localStorage.setItem(TK, JSON.stringify({ n: parts.length, parts: secs, done: [...done] })) } catch { } };
    saveTr();
    let nDone = done.size;
    const one = async (k, prev) => {
      const [a, b] = parts[k], t0 = a / rate, dur = (b - a) / rate;
      const data = await b64(wavBlob(pcm.subarray(a, b), rate));
      let out;
      try { out = await geminiRetry([{ inline_data: { mime_type: 'audio/wav', data } }, { text: trPrompt(k, parts.length, dur, prev) }], sig, SCHEMA, m => pg(`Phần ${k + 1}: ${m}`, null)) }
      catch (e) { if (e.message === 'STOP') throw e; throw new Error(`Phần ${k + 1}: ${e.message}`) }
      const got = [];
      for (const x of Array.isArray(out) ? out : []) {
        const s0 = +x.s, e0 = +x.e; if (!isFinite(s0) || !isFinite(e0)) continue;
        const ss = Math.min(Math.max(0, s0), dur), ee = Math.min(Math.max(ss + .3, e0), dur + .5);
        got.push({ s: +(t0 + ss).toFixed(2), e: +(t0 + ee).toFixed(2), zh: String(x.zh || '').trim(), vi: String(x.vi || '').trim() });
      }
      res[k] = got; nDone++; done.add(k); saveTr();
      S.lines = tidy(res.flatMap(r => r || []).map(l => ({ ...l }))); renderLines(); saveLines(); draw();
      pg(`Gemini đã dịch xong ${nDone}/${parts.length} phần…`, .15 + .85 * nDone / parts.length);
    };
    // Phần 1 chạy trước để chốt tên riêng/xưng hô, các phần sau chạy song song 4 phần một lúc cho nhanh.
    pg(`Gemini đang nghe & dịch (${parts.length} phần, mỗi phần ~4 phút)…`, .16);
    if (done.size) pg(`Dịch tiếp ${parts.length - done.size} phần còn thiếu…`, .15 + .85 * done.size / parts.length);
    if (!done.has(0)) await one(0, '');
    const ctx0 = (res[0] || []).slice(-8).map(l => `${l.zh} → ${l.vi}`).join('\n');
    const todo = parts.map((_, k) => k).filter(k => k > 0 && !done.has(k));
    // Một phần lỗi hẳn: không nhận phần mới nhưng để các phần đang dịch chạy xong (đỡ phí lượt), rồi mới báo lỗi.
    let halt = false;
    const worker = async () => { try { while (todo.length && !sig.stop && !halt) { const k = todo.shift(); await one(k, ctx0) } } catch (e) { halt = true; throw e } };
    const rs = await Promise.allSettled(Array.from({ length: Math.max(1, Math.min(4, todo.length)) }, worker));
    const bad = rs.find(r => r.status === 'rejected' && r.reason?.message !== 'STOP'); if (bad) throw bad.reason;
    if (rs.some(r => r.status === 'rejected')) throw new Error('STOP');
    pg(`Xong: ${S.lines.length} câu. Xem lại ở bước 4.`, 1, true);
    toast('Đã dịch xong ' + S.lines.length + ' câu');
  } catch (e) {
    if (e.message === 'STOP' || e.name === 'AbortError') pg(`Đã dừng. Đã giữ ${S.lines.length} câu — bấm dịch lại để dịch tiếp phần còn thiếu.`, null, true);
    else { console.error(e); pg('Lỗi: ' + e.message + ' — các phần đã xong vẫn được giữ, bấm dịch lại để dịch tiếp.', null, true, true) }
  } finally { S.tr = null; updBtns(); lock?.release?.() }
}
$('#trBtn').onclick = transcribe;
$('#trStop').onclick = () => { if (S.tr) { S.tr.stop = true; S.tr.ctl?.abort() } };
function progUI(sel) {
  const el = $(sel); el.classList.remove('hidden'); el.querySelector('button').classList.remove('hidden');
  return (txt, p, end, err) => {
    const t = el.querySelector('.ptxt'); t.textContent = txt; t.classList.toggle('err', !!err);
    if (p != null) el.querySelector('i').style.width = (p * 100).toFixed(1) + '%';
    if (end) el.querySelector('button').classList.add('hidden');
  };
}

/* ---------- xuất video (WebCodecs) ---------- */
function rotOf(m) {
  if (!m) return 0;
  const a = m[0] / 65536, b = m[1] / 65536;
  return ((Math.round(Math.atan2(b, a) * 180 / Math.PI / 90) * 90) % 360 + 360) % 360;
}
async function pickCodec(W, H, fps, br) {
  const list = W * H > 2228224 ? ['avc1.640033', 'avc1.4d0033', 'avc1.420033'] : ['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'avc1.640033'];
  for (const codec of list) {
    for (const hw of ['prefer-hardware', 'no-preference']) {
      const cfg = { codec, width: W, height: H, bitrate: br, framerate: fps, hardwareAcceleration: hw, avc: { format: 'avc' } };
      try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return cfg } catch { }
    }
  }
  throw new Error('Máy này không mã hoá được H.264. Thử Chrome/Edge bản mới.');
}
async function exportVideo() {
  if (!S.file) return;
  if (!window.VideoEncoder || !window.Mp4Muxer) return toast('Cần Chrome/Edge bản mới trên máy tính để xuất video');
  if (!S.lines.length && !confirm('Chưa có lời tiếng Việt. Vẫn xuất video chỉ che chữ?')) return;
  S.lines = tidy(S.lines); renderLines();
  const name = base() + '_vi.mp4';
  let fh = null, ws = null;
  if (window.showSaveFilePicker) {
    try { fh = await showSaveFilePicker({ suggestedName: name, types: [{ description: 'Video MP4', accept: { 'video/mp4': ['.mp4'] } }] }) }
    catch (e) { if (e.name === 'AbortError') return; fh = null }
  }
  const sig = S.ex = { stop: false }; updBtns(); $('#exDone').innerHTML = ''; const lock = await wake();
  const pg = progUI('#exProg'); pg('Đang chuẩn bị…', 0);
  let dec, enc, mux, fail = null, n = 0, firstTs = null, lastT = 0, W, H, rot = 0, gop = 60;
  const t0 = performance.now();
  const M = buildMap(), LN = S.lines.map(l => ({ ...l }));
  const keep = S.set.audio === 'keep' && M.ident;
  if (S.set.audio === 'keep' && !M.ident) toast('Video có giãn tốc độ nên không giữ được tiếng gốc — xuất không lời.', 4000);
  let oc, octx, aFirst = true, aCfg = null, aId = -1, fd = 1e6 / 30, nextOut = 0, lastPg = 0;
  try {
    if (fh) ws = await fh.createWritable();
    const info = await demux(S.file, {
      signal: sig,
      pick: i => {
        const v = i.videoTracks[0]; if (!v) throw new Error('Không tìm thấy hình trong video.');
        const a = i.audioTracks[0];
        return keep && a && /^mp4a/.test(a.codec) ? [v.id, a.id] : [v.id];
      },
      init: async (i, mp) => {
        const v = i.videoTracks[0], a = i.audioTracks[0];
        rot = rotOf(v.matrix);
        let dw = v.track_width || v.video.width, dh = v.track_height || v.video.height;
        if (rot % 180) [dw, dh] = [dh, dw];
        const sc = Math.min(1, (S.set.q === 'fast' ? 1280 : 1920) / Math.max(dw, dh));
        W = Math.round(dw * sc / 2) * 2; H = Math.round(dh * sc / 2) * 2;
        const fps = Math.min(60, Math.max(10, v.nb_samples / (v.movie_duration / i.timescale || v.duration / v.timescale) || 30));
        gop = Math.round(fps * 2); fd = 1e6 / Math.round(fps);
        const k = { auto: .11, fast: .1, high: .2, small: .06 }[S.set.q] || .11;
        const ecfg = await pickCodec(W, H, Math.round(fps), Math.round(Math.min(20e6, Math.max(1.5e6, W * H * fps * k))));
        const dcfg = { codec: v.codec, codedWidth: v.video.width, codedHeight: v.video.height, description: trakDesc(mp, v.id) };
        const ds = await VideoDecoder.isConfigSupported(dcfg).catch(() => ({ supported: false }));
        if (!ds.supported) throw new Error(`Trình duyệt không giải mã được video dạng ${v.codec}${/^(hvc1|hev1)/.test(v.codec) ? ' (H.265/HEVC). Trên Windows cài "HEVC Video Extensions" từ Microsoft Store rồi thử lại, hoặc đổi video sang H.264' : ''}.`);
        oc = new OffscreenCanvas(W, H); octx = oc.getContext('2d', { alpha: false });
        const target = ws ? new Mp4Muxer.FileSystemWritableFileStreamTarget(ws) : new Mp4Muxer.ArrayBufferTarget();
        const useA = keep && a && /^mp4a/.test(a.codec);
        if (useA) aId = a.id;
        if (useA) aCfg = { codec: a.codec, sampleRate: a.audio.sample_rate, numberOfChannels: a.audio.channel_count, description: trakDesc(mp, a.id) };
        mux = new Mp4Muxer.Muxer({
          target, fastStart: ws ? false : 'in-memory', firstTimestampBehavior: 'offset',
          video: { codec: 'avc', width: W, height: H },
          audio: useA ? { codec: 'aac', sampleRate: aCfg.sampleRate, numberOfChannels: aCfg.numberOfChannels } : undefined
        });
        enc = new VideoEncoder({ output: (c, m) => { try { mux.addVideoChunk(c, m) } catch (e) { fail = e } }, error: e => fail = e });
        enc.configure(ecfg);
        dec = new VideoDecoder({
          output: f => {
            try {
              if (fail || sig.stop) return;
              if (firstTs == null) firstTs = f.timestamp;
              const t = (f.timestamp - firstTs) / 1e6; lastT = t;
              const dt = (f.duration || fd) / 1e6, o0 = mapT(M, t), o1 = mapT(M, t + dt) * 1e6;
              render(octx, f, W, H, t, { rot, tout: o0, lines: LN });
              // Đoạn được làm chậm: lặp lại khung hình để video xuất vẫn đều khung/giây.
              while (nextOut < o1 - 1) {
                const nf = new VideoFrame(oc, { timestamp: Math.round(nextOut), duration: Math.round(fd) });
                enc.encode(nf, { keyFrame: n % gop === 0 }); nf.close(); n++; nextOut += fd;
              }
            } catch (e) { fail = e } finally { f.close() }
          }, error: e => fail = e
        });
        dec.configure(dcfg);
      },
      onSample: async (id, s) => {
        if (fail) throw fail;
        const us = usOf(s.cts, s.timescale), du = usOf(s.duration, s.timescale);
        if (id === aId) { mux.addAudioChunkRaw(s.data, 'key', us, du, aFirst ? { decoderConfig: aCfg } : undefined); aFirst = false; return }
        dec.decode(new EncodedVideoChunk({ type: s.is_sync ? 'key' : 'delta', timestamp: us, duration: du, data: s.data }));
        while ((dec.decodeQueueSize > 10 || enc.encodeQueueSize > 10) && !fail && !sig.stop) await waitDeq(dec, enc);
        if (performance.now() - lastPg > 400) {
          lastPg = performance.now(); const p = S.dur ? Math.min(1, lastT / S.dur) : 0, el = (performance.now() - t0) / 1000;
          pg(`Đang xuất… ${Math.round(p * 100)}%${p > .02 ? ` · nhanh gấp ${(lastT / el).toFixed(1)}× · còn ~${fmtLeft(el / p - el)}` : ''}`, p);
        }
      },
    });
    void info;
    await dec.flush(); await enc.flush();
    if (fail) throw fail;
    mux.finalize();
    dec.close(); enc.close();
    if (ws) { await ws.close(); $('#exDone').innerHTML = `<div class="done">✓ Đã lưu <b>${esc(fh.name)}</b> vào thư mục bạn chọn (${n} khung hình, ${fmtLeft((performance.now() - t0) / 1000)}).</div>` }
    else {
      const url = URL.createObjectURL(new Blob([mux.target.buffer], { type: 'video/mp4' }));
      $('#exDone').innerHTML = `<div class="done">✓ Xuất xong. <a href="${url}" download="${esc(name)}">⬇ Tải ${esc(name)}</a></div>`;
      $('#exDone a').click();
    }
    pg('Xong!', 1, true); toast('Đã xuất video');
  } catch (e) {
    try { dec?.state !== 'closed' && dec?.close(); enc?.state !== 'closed' && enc?.close() } catch { }
    try { await ws?.abort() } catch { }
    if (e.message === 'STOP') pg('Đã dừng xuất.', null, true);
    else { console.error(e); pg('Lỗi: ' + (e.message || e), null, true, true) }
  } finally { S.ex = null; updBtns(); lock?.release?.() }
}
function fmtLeft(s) { s = Math.max(0, Math.round(s)); return s >= 60 ? Math.floor(s / 60) + ' phút ' + (s % 60) + 's' : s + 's' }
$('#exBtn').onclick = exportVideo;
$('#exStop').onclick = () => { if (S.ex) S.ex.stop = true };

/* ---------- khởi động ---------- */
bindSettings(); renderLines(); updBtns(); draw();
navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.t === 'wh-update' && !$('#updbar')) { const d = document.createElement('div'); d.id = 'updbar'; d.innerHTML = 'Có bản cập nhật mới <button class="sm">Tải lại</button>'; d.querySelector('button').onclick = () => { if (S.ex || S.tr) return toast('Đang chạy tác vụ — đợi xong rồi tải lại'); location.reload() }; document.body.appendChild(d) } });
if (!window.VideoEncoder || !window.VideoDecoder) $('#browserWarn').classList.remove('hidden');
window.addEventListener('beforeunload', e => { if (S.ex || S.tr) { e.preventDefault(); e.returnValue = '' } });
