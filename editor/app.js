// Edit video aff — bản web. Chạy hoàn toàn trên trình duyệt; key chỉ lưu ở localStorage.
const $ = s => document.querySelector(s);
const LS = 'aff-editor-v1';

const SECTIONS = {
  mo_dau: 'Mở đầu', gioi_thieu: 'Giới thiệu', can_canh: 'Cận cảnh', dung_thu: 'Dùng thử', keu_goi: 'Kêu gọi mua'
};
// Cảnh gợi ý mặc định, rút ra từ 3 video đối thủ (toàn cảnh tay cầm sản phẩm sát ống kính, không lộ mặt)
const DEFAULT_SCENE = {
  mo_dau: 'Bốc cả nắm sản phẩm đưa sát ống kính (cảnh hút mắt)',
  gioi_thieu: 'Cầm túi/hộp, khoe bao bì và cả túi đầy sản phẩm',
  can_canh: 'Cầm 1 miếng quay thật sát, xoay cho thấy gia vị/thớ',
  dung_thu: 'Bẻ/xé miếng cho thấy độ giòn/dẻo, hoặc cắn thử',
  keu_goi: 'Cầm túi hướng về camera, tay chỉ xuống giỏ hàng'
};

const S = {
  srcFile: null, srcDur: 0, srcUrl: '',
  transcript: [],          // [{start,end,text}]
  script: [],              // [{section,text,scene}]
  voices: [],              // [{blob,url,dur}] theo câu
  clips: [],               // [{file,url,dur,thumbs:[dataURL],name}]
  assign: [],              // chỉ số clip cho từng câu
  clipStart: [],           // giây bắt đầu trong clip cho từng câu (null = tự động)
  srcCuts: [],             // các mốc đổi cảnh trong video gốc (giây)
  scenes: [],              // chế độ đổi cảnh theo nhịp: [{dur, clip, start}] độc lập với câu
  scenesAuto: true, scenesTotal: 0,
  voiceMode: 'voiceRec',
  settings: {}
};

/* ---------- tiện ích ---------- */
function toast(msg, ms = 3000) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), ms); }
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = t => { t = Math.max(0, t || 0); return Math.floor(t / 60) + ':' + (t % 60).toFixed(1).padStart(4, '0'); };
let _ac; const audioCtx = () => (_ac ||= new (window.AudioContext || window.webkitAudioContext)());
async function blobDuration(blob) {
  const buf = await audioCtx().decodeAudioData(await blob.arrayBuffer());
  return buf.duration;
}
function save() {
  cloudSave();
  localStorage.setItem(LS, JSON.stringify({ settings: S.settings, script: S.script, transcript: S.transcript,
    productName: $('#productName').value, productNote: $('#productNote').value, srcUrl: S.srcUrl, srcCuts: S.srcCuts, srcDur: S.srcFile ? 0 : S.srcDur }));
}
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(LS) || '{}');
    S.settings = d.settings || {}; S.script = d.script || []; S.transcript = d.transcript || [];
    $('#productName').value = d.productName || ''; $('#productNote').value = d.productNote || '';
    S.srcUrl = d.srcUrl || ''; S.srcDur = d.srcDur || 0; $('#srcUrl').value = S.srcUrl; S.srcCuts = d.srcCuts || [];
  } catch { }
}
function applySettings() {
  const st = S.settings;
  $('#setEleven').value = st.eleven || ''; $('#setVoice').value = st.voice || '';
  $('#setTtsModel').value = st.ttsModel || 'eleven_v3'; $('#setSttModel').value = st.sttModel || 'scribe_v2';
  $('#setClaude').value = st.claude || ''; $('#setClaudeModel').value = st.claudeModel || 'claude-opus-5-5';
  loadVoiceUI();
  { const sp = st.speed || {}; $('#spGlobal').value = sp.g ?? 1; $('#spMatch').checked = sp.match ?? true; $('#spTrim').checked = sp.trim ?? true; $('#spGlobalVal').textContent = 'x' + (+$('#spGlobal').value).toFixed(2); }
  { const o = st.out || {}; if (o.res) $('#resolution').value = o.res; if (o.q) $('#quality').value = o.q; }
  $('#syncKeys').checked = st.syncKeys ?? true;
  $('#cutMode').value = st.cutMode || 'scene'; $('#sceneLen').value = String(st.sceneLen ?? 0);
}

const stripTags = t => String(t || '').replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
function estDur(text) { return Math.max(1.5, stripTags(text).length / 14); }
const EFFECTS = [['excited', 'hào hứng'], ['happy', 'vui vẻ'], ['laughs', 'cười'], ['chuckles', 'cười khúc khích'], ['surprised', 'ngạc nhiên'],
  ['curious', 'tò mò'], ['whispers', 'thì thầm'], ['shouts', 'hét to'], ['sighs', 'thở dài'], ['sarcastic', 'mỉa mai'], ['mischievously', 'tinh nghịch'], ['pause', 'ngừng một chút']];
const useVoice = i => S.voiceMode !== 'voiceNone' && S.voices[i];
function lineDur(i) { return useVoice(i) ? S.voices[i].dur / voiceRate(i) + 0.08 : estDur(S.script[i]?.text); }
// tốc độ đọc của từng câu: tốc độ chung, và nếu bật "khớp video gốc" thì tăng thêm cho vừa thời lượng lời gốc (tối đa x2)
function voiceRate(i) {
  const g = +($('#spGlobal')?.value || 1), v = S.voices[i];
  if (!v || !$('#spMatch')?.checked || !S.transcript.length) return g;
  let need;
  if (S.transcript.length === S.script.length) {           // giữ nguyên lời: khớp từng câu
    const o = S.transcript[i]; need = v.dur / Math.max(0.3, o.end - o.start);
  } else {                                                  // viết lại: khớp tổng thời lượng
    const tot = S.script.reduce((a, _, k) => a + (S.voices[k]?.dur || estDur(S.script[k].text)), 0);
    const orig = S.transcript[S.transcript.length - 1].end - S.transcript[0].start;
    need = tot / Math.max(1, orig);
  }
  return Math.min(2, Math.max(g, need));
}
// cắt khoảng lặng đầu/cuối, trả về WAV
function encodeWav(buf) {
  const ch = buf.numberOfChannels, len = buf.length, sr = buf.sampleRate, out = new DataView(new ArrayBuffer(44 + len * ch * 2));
  const ws = (o, t) => [...t].forEach((c, k) => out.setUint8(o + k, c.charCodeAt(0)));
  ws(0, 'RIFF'); out.setUint32(4, 36 + len * ch * 2, true); ws(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true);
  out.setUint16(22, ch, true); out.setUint32(24, sr, true); out.setUint32(28, sr * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true);
  ws(36, 'data'); out.setUint32(40, len * ch * 2, true);
  const data = [...Array(ch)].map((_, c) => buf.getChannelData(c)); let o = 44;
  for (let k = 0; k < len; k++) for (let c = 0; c < ch; c++) { const x = Math.max(-1, Math.min(1, data[c][k])); out.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true); o += 2; }
  return new Blob([out], { type: 'audio/wav' });
}
async function makeVoice(raw) {
  const ac = audioCtx(), buf = await ac.decodeAudioData(await raw.arrayBuffer());
  if (!$('#spTrim')?.checked) return { raw, blob: raw, url: URL.createObjectURL(raw), dur: buf.duration };
  const d = buf.getChannelData(0), sr = buf.sampleRate, th = 0.02, pad = Math.round(0.04 * sr);
  let a = 0, b = d.length - 1; while (a < b && Math.abs(d[a]) < th) a++; while (b > a && Math.abs(d[b]) < th) b--;
  a = Math.max(0, a - pad); b = Math.min(d.length, b + pad);
  if (b - a < sr * 0.2) { a = 0; b = d.length; }
  const nb = ac.createBuffer(buf.numberOfChannels, b - a, sr);
  for (let c = 0; c < buf.numberOfChannels; c++) nb.copyToChannel(buf.getChannelData(c).slice(a, b), c);
  const blob = encodeWav(nb); return { raw, blob, url: URL.createObjectURL(blob), dur: nb.duration };
}

/* ---------- tabs ---------- */
document.querySelectorAll('.tabs').forEach(g => g.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  g.querySelectorAll('button').forEach(x => { x.classList.toggle('on', x === b); $('#' + x.dataset.tab).classList.add('hidden'); });
  $('#' + b.dataset.tab).classList.remove('hidden');
  if (g.dataset.group === 'voice') { S.voiceMode = b.dataset.tab; renderVoices(); renderShots(); }
}));

/* ---------- cài đặt ---------- */
$('#btnSettings').onclick = () => $('#settings').classList.toggle('hidden');
$('#btnSaveSettings').onclick = () => {
  S.settings = { ...S.settings, eleven: $('#setEleven').value.trim(), voice: $('#setVoice').value.trim(), ttsModel: $('#setTtsModel').value.trim(),
    sttModel: $('#setSttModel').value.trim(), claude: $('#setClaude').value.trim(), claudeModel: $('#setClaudeModel').value.trim() };
  save(); toast('Đã lưu cài đặt'); $('#settings').classList.add('hidden'); refreshCredits(); renderScript(); renderAssign();
};
$('#btnClearKeys').onclick = () => { $('#setEleven').value = ''; $('#setClaude').value = ''; $('#btnSaveSettings').click(); };
$('#btnLoadVoices').onclick = async () => {
  const key = $('#setEleven').value.trim(); if (!key) return toast('Nhập ElevenLabs key trước');
  try {
    const r = await fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': key } });
    if (!r.ok) throw new Error(r.status + ' ' + await r.text());
    const { voices } = await r.json();
    const sel = $('#voiceList'); sel.innerHTML = '<option value="">— chọn giọng —</option>' +
      voices.map(v => `<option value="${esc(v.voice_id)}">${esc(v.name)} ${v.labels?.language ? '(' + esc(v.labels.language) + ')' : ''}</option>`).join('');
    sel.classList.remove('hidden'); sel.onchange = () => { if (sel.value) $('#setVoice').value = sel.value; };
  } catch (e) { toast('Lỗi tải giọng: ' + e.message, 6000); }
};

/* ---------- BƯỚC 1: video đối thủ & tách lời ---------- */
$('#srcVideo').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  S.srcFile = f; const v = $('#srcPreview'); v.src = URL.createObjectURL(f); v.classList.remove('hidden');
  v.onloadedmetadata = () => { S.srcDur = v.duration; };
  S.srcCuts = []; if (SCENES) analyzeSrcCuts(f);
};

/* phát hiện mốc đổi cảnh của video gốc: so khác biệt giữa các khung hình nhỏ */
async function detectCuts(v, onProgress, step = 0.2) {
  const W = 24, H = 42, c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  let prev = null; const diffs = [];
  for (let t = 0; t < v.duration - 0.05; t += step) {
    await seek(v, t); ctx.drawImage(v, 0, 0, W, H);
    const d = ctx.getImageData(0, 0, W, H).data, g = new Float32Array(W * H);
    for (let k = 0; k < g.length; k++) g[k] = d[4 * k] * 0.3 + d[4 * k + 1] * 0.59 + d[4 * k + 2] * 0.11;
    if (prev) { let sum = 0; for (let k = 0; k < g.length; k++) sum += Math.abs(g[k] - prev[k]); diffs.push({ t: t - step / 2, d: sum / g.length }); }
    prev = g; onProgress?.(t / v.duration);
  }
  const sorted = diffs.map(x => x.d).sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)] || 0;
  const thr = Math.max(14, med * 3), cuts = []; let last = 0;
  diffs.forEach((x, k) => {
    const peak = x.d >= (diffs[k - 1]?.d ?? 0) && x.d >= (diffs[k + 1]?.d ?? 0);
    if (x.d > thr && peak && x.t - last >= 0.8 && v.duration - x.t >= 0.5) { cuts.push(+x.t.toFixed(2)); last = x.t; }
  });
  return cuts;
}
async function analyzeSrcCuts(f) {
  const info = $('#srcCutInfo'); info.textContent = 'Đang dò các mốc đổi cảnh của video gốc...';
  const url = URL.createObjectURL(f);
  try {
    const v = await loadVideo(url); S.srcDur = v.duration;
    try { S.srcCuts = await detectCuts(v, p => info.textContent = `Đang dò mốc đổi cảnh... ${Math.round(p * 100)}%`); }
    finally { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); }
    S.scenesAuto = true; S.scenesTotal = 0; save(); renderCutInfo(); renderShots(); renderAssign();
  } catch (e) { info.textContent = 'Không dò được mốc đổi cảnh: ' + e.message; }
  finally { URL.revokeObjectURL(url); }
}
function renderCutInfo() {
  const n = S.srcCuts.length, info = $('#srcCutInfo'); if (!info) return;
  info.textContent = S.srcDur && (n || S.srcFile) ? `🎞 Video gốc có ${n + 1} cảnh, trung bình ${(S.srcDur / (n + 1)).toFixed(1)}s đổi cảnh một lần${n ? ' (mốc: ' + S.srcCuts.map(c => c.toFixed(1) + 's').join(', ') + ')' : ''}.` : '';
}
// link TikTok: ElevenLabs tự tải qua source_url, trình duyệt chỉ hiện khung xem thử
const tiktokId = u => (String(u).match(/tiktok\.com\/.*?\/(?:video|photo)\/(\d+)/) || String(u).match(/[?&](?:item_id|share_item_id)=(\d+)/) || [])[1];
function cleanUrl(u) { u = String(u || '').trim(); const m = u.match(/https?:\/\/\S+/); return m ? m[0] : u; }
function renderEmbed() {
  const id = tiktokId(S.srcUrl), box = $('#srcEmbed');
  if (!S.srcUrl) { box.innerHTML = ''; return; }
  box.innerHTML = id
    ? `<iframe class="tt-embed" src="https://www.tiktok.com/player/v1/${id}?controls=1&music_info=0&description=0&rel=0" allow="fullscreen" loading="lazy"></iframe>`
    : `<p class="hint">✅ Đã nhận link. Link rút gọn không xem thử được ở đây, nhưng vẫn tách lời được.</p>`;
}
$('#srcUrl').onchange = e => {
  const u = cleanUrl(e.target.value); e.target.value = u;
  if (u && !/^https?:\/\//.test(u)) { toast('Link phải bắt đầu bằng https://'); return; }
  S.srcUrl = u; save(); renderEmbed();
  if (u) { $('[data-tab="sttEleven"]')?.click(); if (!/tiktok\.com/.test(u)) toast('Không phải link TikTok, ElevenLabs vẫn sẽ thử lấy video'); }
};

function splitWords(words) {
  // gom từ (ElevenLabs) thành câu: ngắt ở dấu câu, khoảng lặng > 0.6s, hoặc quá dài
  const out = []; let cur = null;
  for (const w of words) {
    if (w.type === 'audio_event') continue;
    if (w.type === 'spacing') { if (cur) cur.text += ' '; continue; }
    const nWords = cur ? cur.text.trim().split(/\s+/).length : 0;
    if (cur && ((w.start - cur.end > 0.9 && nWords >= 5) || nWords >= 40)) { out.push(cur); cur = null; }
    if (!cur) cur = { start: w.start, end: w.end, text: '' };
    cur.text += w.text; cur.end = w.end;
    if (/[.!?…]$/.test(w.text)) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  const lines = out.map(l => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() })).filter(l => l.text);
  // câu trước chưa có dấu kết thúc mà câu sau quá ngắn thì gộp lại (vd "...anh không" + "tin được luôn ý.")
  const merged = [];
  for (const l of lines) {
    const prev = merged[merged.length - 1];
    if (prev && !/[.!?…]$/.test(prev.text) && l.text.split(' ').length <= 4) { prev.text += ' ' + l.text; prev.end = l.end; }
    else merged.push(l);
  }
  return merged;
}

$('#btnStt').onclick = async () => {
  const key = S.settings.eleven; if (!key) return toast('Chưa có ElevenLabs key (vào ⚙️ Cài đặt)');
  if (!S.srcFile && !S.srcUrl) return toast('Dán link TikTok hoặc chọn file video đối thủ trước');
  const viaUrl = !S.srcFile;
  const b = $('#btnStt'); b.disabled = true; b.textContent = 'Đang tách lời...';
  try {
    const fd = new FormData();
    fd.append('model_id', S.settings.sttModel || 'scribe_v2');
    fd.append('language_code', 'vi');
    fd.append('timestamps_granularity', 'word');
    fd.append('tag_audio_events', 'false');
    if (viaUrl) fd.append('source_url', S.srcUrl); else fd.append('file', S.srcFile, S.srcFile.name);
    if (viaUrl) b.textContent = 'ElevenLabs đang lấy video từ link...';
    const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': key }, body: fd });
    if (!r.ok) {
      const t = await r.text();
      if (viaUrl && r.status !== 401) throw new Error(r.status + ' ' + t.slice(0, 200) + ' → Không lấy được video từ link (video riêng tư hoặc bị chặn). Hãy tải video về máy rồi chọn file.');
      throw new Error(r.status + ' ' + t);
    }
    const j = await r.json();
    if (viaUrl) { const ws = (j.words || []).filter(w => w.type === 'word'); S.srcDur = j.audio_duration_secs || (ws.length ? ws[ws.length - 1].end + 0.5 : 0); }
    S.transcript = splitWords(j.words || []);
    if (!S.transcript.length && j.text) S.transcript = parseManual(j.text.replace(/([.!?])\s+/g, '$1\n'));
    save(); renderSrc(); toast('Đã tách ' + S.transcript.length + ' câu');
  } catch (e) { toast('Lỗi tách lời: ' + e.message, 8000); }
  b.disabled = false; b.textContent = 'Tách lời'; refreshCredits();
};

function parseTime(s) { const p = s.split(':').map(Number); return p.length === 2 ? p[0] * 60 + p[1] : p[0]; }
function parseManual(text) {
  const rows = text.split('\n').map(s => s.trim()).filter(Boolean).map(s => {
    const m = s.match(/^\[?(\d{1,2}:\d{1,2}(?:\.\d+)?|\d+(?:\.\d+)?s)\]?\s*[-–:]?\s*(.+)$/);
    return m ? { start: parseTime(m[1].replace('s', '')), text: m[2] } : { start: null, text: s };
  });
  const total = S.srcDur || rows.reduce((a, r) => a + estDur(r.text), 0);
  if (rows.some(r => r.start == null)) {          // chia thời gian theo độ dài chữ
    const chars = rows.reduce((a, r) => a + r.text.length, 0) || 1; let t = 0;
    rows.forEach(r => { r.start = t; t += total * r.text.length / chars; });
  }
  rows.forEach((r, i) => r.end = i < rows.length - 1 ? rows[i + 1].start : Math.max(total, r.start + 1));
  return rows;
}
$('#btnParseManual').onclick = () => {
  const t = $('#manualText').value.trim(); if (!t) return toast('Dán lời vào trước');
  S.transcript = parseManual(t); save(); renderSrc();
};
$('#btnSample').onclick = () => {
  $('#manualText').value = [
    'Mấy bà ơi, món này em ăn hoài mà không biết chán luôn á.',
    'Da cá mắm tỏi, nguyên một túi to đùng nè.',
    'Nhìn nè, miếng nào miếng nấy phủ đầy sốt mắm tỏi ớt.',
    'Bẻ ra nghe giòn rụm, mặn mặn ngọt ngọt cay cay.',
    'Vừa xem phim vừa nhâm nhi là hết nguyên túi lúc nào không hay.',
    'Mấy bà bấm vào giỏ hàng góc trái đặt liền đi, đang có giá tốt đó.'
  ].join('\n');
  $('#btnParseManual').click();
};
function renderSrc() {
  $('#srcLines').innerHTML = S.transcript.length ? `<table><tr><th>Thời gian</th><th>Lời gốc</th></tr>${S.transcript.map(l =>
    `<tr><td>${fmt(l.start)}</td><td>${esc(l.text)}</td></tr>`).join('')}</table>` : '';
}

/* ---------- BƯỚC 2: lời mới ---------- */
function autoSection(i, n) {
  if (i === 0) return 'mo_dau'; if (i === n - 1 && n > 2) return 'keu_goi';
  const p = i / n; return p < 0.35 ? 'gioi_thieu' : p < 0.6 ? 'can_canh' : p < 0.85 ? 'dung_thu' : 'keu_goi';
}
$('#btnKeep').onclick = () => {
  if (!S.transcript.length) return toast('Làm bước 1 trước');
  const n = S.transcript.length;
  setScript(S.transcript.map((l, i) => { const sec = autoSection(i, n); return { section: sec, text: l.text, scene: DEFAULT_SCENE[sec] }; }));
};
function buildPrompt() {
  const name = $('#productName').value.trim() || '(giống sản phẩm trong lời gốc)';
  const note = $('#productNote').value.trim();
  return `Bạn là người viết kịch bản video TikTok affiliate đồ ăn vặt bằng tiếng Việt.
Dưới đây là lời thoại video của đối thủ, mỗi dòng một câu kèm mốc thời gian.
Hãy viết lại thành lời thoại MỚI cho tôi:
- Giữ cấu trúc: mở đầu (hook) → giới thiệu → cận cảnh → dùng thử → kêu gọi mua.
- Số câu tương đương lời gốc, độ dài mỗi câu tương đương.
- Câu chữ phải mới hoàn toàn, không chép nguyên văn câu nào, giọng nói tự nhiên, gần gũi.
- Sản phẩm: ${name}.${note ? '\n- Ghi chú: ' + note : ''}
- Mỗi câu kèm "scene": mô tả ngắn cảnh cần quay cho câu đó (quay tay cầm sản phẩm, không cần lộ mặt).

Chỉ trả về JSON là một mảng, không giải thích, dạng:
[{"section":"mo_dau|gioi_thieu|can_canh|dung_thu|keu_goi","text":"...","scene":"..."}]

Lời gốc:
${S.transcript.map(l => `[${fmt(l.start)}] ${l.text}`).join('\n')}`;
}
function parseScriptJson(txt) {
  const m = txt.match(/\[[\s\S]*\]/); if (!m) throw new Error('Không thấy JSON dạng [...]');
  const arr = JSON.parse(m[0]);
  return arr.map((x, i) => ({ section: SECTIONS[x.section] ? x.section : autoSection(i, arr.length), text: String(x.text || ''), scene: String(x.scene || DEFAULT_SCENE[x.section] || '') }));
}
$('#btnCopyPrompt').onclick = async () => {
  if (!S.transcript.length) return toast('Làm bước 1 trước');
  try { await navigator.clipboard.writeText(buildPrompt()); toast('Đã copy prompt. Dán vào chat Claude, rồi dán kết quả vào ô bên dưới.', 5000); }
  catch { $('#pasteJson').value = buildPrompt(); toast('Không copy được, prompt đã nằm trong ô bên dưới — tự copy giúp mình'); }
  $('#modeRewrite details').open = true;
};
$('#btnUseJson').onclick = () => { try { setScript(parseScriptJson($('#pasteJson').value)); } catch (e) { toast('JSON lỗi: ' + e.message, 6000); } };

async function claude(content, maxTokens = 8000) {
  const key = S.settings.claude; if (!key) throw new Error('Chưa có Claude key (vào ⚙️ Cài đặt)');
  const { default: Anthropic } = await import('https://esm.sh/@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
  const msg = await client.beta.messages.create({
    model: S.settings.claudeModel || 'claude-opus-5-5', max_tokens: maxTokens,
    betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    output_config: { effort: 'medium' },
    messages: [{ role: 'user', content }]
  });
  if (msg.stop_reason === 'refusal') throw new Error('Claude từ chối yêu cầu này');
  claude.last = msg.usage;
  return msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
}
$('#btnRewriteAI').onclick = async () => {
  if (!S.transcript.length) return toast('Làm bước 1 trước');
  const b = $('#btnRewriteAI'); b.disabled = true; b.textContent = 'Đang viết lại...';
  try { setScript(parseScriptJson(await claude(buildPrompt()))); toast('Đã viết lại xong'); }
  catch (e) { toast('Lỗi: ' + e.message, 7000); }
  b.disabled = false; b.textContent = 'Viết lại bằng Claude (cần key)';
};

function setScript(arr) {
  S.script = arr; S.voices = []; S.assign = []; S.clipStart = []; S.scenes = []; S.scenesAuto = true; save(); renderAll();
}

/* ---------- Claude tự thêm hiệu ứng đọc + viết "cảnh cần có" từ khung hình video gốc ---------- */
const fxAllowed = () => /v3|v4/.test(S.settings.ttsModel || 'eleven_v3');
const PRICE = { opus: [4, 20], sonnet: [2, 10], haiku: [0.1, 0.5], fable: [8, 40] };  // USD / 1 triệu token
function usdCost(u) {
  const m = S.settings.claudeModel || 'claude-opus-5-5', p = PRICE[Object.keys(PRICE).find(k => m.includes(k)) || 'opus'];
  return ((u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0)) * p[0] / 1e6 + (u.output_tokens || 0) * p[1] / 1e6;
}
const vnd = usd => Math.round(usd * 26000 / 100) * 100;
function lineSrcTime(i) {
  if (S.transcript[i]) return S.transcript[i].start;
  const n = S.script.length; return S.srcDur ? S.srcDur * i / Math.max(1, n) : null;
}
async function srcFrames(max = 14) {
  if (!S.srcFile) return [];
  const url = URL.createObjectURL(S.srcFile), v = await loadVideo(url);
  try {
    const D = v.duration, pts = [0, ...S.srcCuts.filter(c => c < D), D];
    let times = pts.slice(0, -1).map((c, j) => (c + pts[j + 1]) / 2);
    if (times.length < 6) { const n = Math.min(max, Math.max(6, Math.ceil(D / 1.5))); times = Array.from({ length: n }, (_, j) => (j + 0.5) * D / n); }
    if (times.length > max) times = Array.from({ length: max }, (_, j) => times[Math.floor(j * times.length / max)]);
    const c = document.createElement('canvas'); c.width = 320; c.height = Math.round(320 * v.videoHeight / v.videoWidth) || 568;
    const out = [];
    for (const t of times) { await seek(v, t); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); out.push({ t, data: c.toDataURL('image/jpeg', 0.7).split(',')[1] }); }
    return out;
  } finally { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); URL.revokeObjectURL(url); }
}
function fxPrompt(hasFrames, forceFx) {
  const fx = forceFx || fxAllowed();
  return `Bạn là người dựng video TikTok affiliate đồ ăn vặt bằng tiếng Việt.
${hasFrames ? 'Các ảnh ở trên là khung hình của video gốc (video mẫu của đối thủ), mỗi ảnh ghi giây của nó.\n' : ''}Dưới đây là lời thoại của tôi, mỗi dòng một câu, kèm mốc thời gian tương ứng trong video gốc và phần của video.
Làm cho TỪNG câu:
1. ${fx ? `Chèn hiệu ứng đọc (audio tag của ElevenLabs v3, viết trong ngoặc vuông) vào chỗ hợp lý để giọng đọc sinh động như người thật đang review. Mỗi câu 0–2 tag, không phải câu nào cũng cần. Chỉ dùng các tag: ${EFFECTS.map(([k, v]) => `[${k}] (${v})`).join(', ')}. GIỮ NGUYÊN từng chữ và dấu câu của câu, chỉ chèn thêm tag.` : 'Không chèn hiệu ứng đọc (giọng đang dùng không hỗ trợ). Giữ nguyên từng chữ của câu.'}
2. Viết "scene": cảnh cần quay cho câu đó, ngắn gọn (dưới 20 chữ), ${hasFrames ? 'bám theo khung hình video gốc ở đúng mốc thời gian (góc máy, tay đang làm gì, sản phẩm trông thế nào)' : 'hợp với nội dung câu'}. Chỉ quay tay cầm sản phẩm sát ống kính, không lộ mặt.
3. Giữ nguyên "section".
Trả về đúng ${S.script.length} phần tử theo đúng thứ tự, chỉ JSON, không giải thích:
[{"section":"mo_dau|gioi_thieu|can_canh|dung_thu|keu_goi","text":"...","scene":"..."}]

Lời:
${S.script.map((l, i) => { const t = lineSrcTime(i); return `${i + 1}. ${t != null ? '[' + fmt(t) + '] ' : ''}(${l.section}) ${l.text}`; }).join('\n')}`;
}
function applyFx(arr) {
  let kept = 0;
  const norm = t => stripTags(t).replace(/[*_`"“”]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  S.script.forEach((l, i) => {
    // ưu tiên dòng trả về có đúng chữ của câu này (Claude có thể thêm dòng chào hỏi, đổi thứ tự)
    const r = arr.find(x => norm(x.text) === norm(l.text)) || (arr.length === S.script.length ? arr[i] : null); if (!r) { kept++; return; }
    const same = norm(r.text) === norm(l.text);
    if (same && r.text.trim() !== l.text) { l.text = r.text.replace(/[*_`]/g, '').trim(); S.voices[i] = null; } else if (!same) kept++;
    if (r.scene) l.scene = r.scene;
  });
  save(); renderAll(); return kept;
}
// cách miễn phí: copy prompt dán vào chat Claude rồi dán kết quả ngược lại
function parseFxReply(txt) {
  try { return parseScriptJson(txt); } catch { }
  return txt.split('\n').map(x => x.replace(/^\s*(\d+[.)]|[-*•])\s*/, '').trim()).filter(Boolean).map(text => ({ text }));
}
$('#btnCopyFx').onclick = async () => {
  const pr = fxPrompt(false, true);
  try { await navigator.clipboard.writeText(pr); toast('Đã copy prompt. Dán vào chat Claude, rồi dán câu trả lời vào ô bên dưới.', 5000); }
  catch { $('#pasteFx').value = pr; $('#pasteFx').select(); toast('Không tự copy được: prompt đã nằm trong ô, bạn tự copy giúp mình'); }
  if (!fxAllowed()) toast('Lưu ý: model giọng đang chọn không đọc được hiệu ứng, nên chọn Eleven v3 trong ⚙️ Cài đặt', 6000);
};
$('#btnUseFx').onclick = () => {
  const t = $('#pasteFx').value.trim(); if (!t) return toast('Dán câu trả lời của Claude vào ô trước');
  if (t.includes('Làm cho TỪNG câu')) return toast('Ô đang chứa prompt, hãy dán câu trả lời của Claude');
  const arr = parseFxReply(t); if (!arr.length) return toast('Không đọc được câu trả lời');
  const kept = applyFx(arr); $('#pasteFx').value = '';
  toast(kept ? `Đã áp dụng ${S.script.length - kept}/${S.script.length} câu. ${kept} câu Claude sửa chữ hoặc thiếu nên giữ lời cũ.` : `Đã áp dụng cho cả ${S.script.length} câu.`, 6000);
};
$('#btnAiFx').onclick = async () => {
  if (!S.script.length) return toast('Chưa có lời (bấm "Dùng nguyên lời" hoặc viết lại trước)');
  if (!S.settings.claude) {
    try { await navigator.clipboard.writeText(fxPrompt(false)); toast('Chưa có Claude key: đã copy prompt (không kèm ảnh). Dán vào chat Claude rồi dán kết quả vào ô "Dán kết quả".', 7000); }
    catch { $('#pasteJson').value = fxPrompt(false); toast('Prompt đã nằm trong ô "Dán kết quả", tự copy giúp mình'); }
    $('[data-tab="modeRewrite"]').click(); $('#modeRewrite details').open = true; return;
  }
  const b = $('#btnAiFx'), label = b.textContent; b.disabled = true;
  try {
    b.textContent = 'Đang lấy khung hình video gốc...';
    const frames = await srcFrames();
    const content = [];
    frames.forEach(f => { content.push({ type: 'text', text: `Giây ${f.t.toFixed(1)}:` }); content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: f.data } }); });
    content.push({ type: 'text', text: fxPrompt(frames.length > 0) });
    b.textContent = `Claude đang xem ${frames.length} khung hình...`;
    const kept = applyFx(parseScriptJson(await claude(content, 6000)));
    const cost = claude.last ? usdCost(claude.last) : 0;
    $('#aiFxHint').textContent = `Lần vừa rồi tốn khoảng ${vnd(cost).toLocaleString('vi-VN')}đ ($${cost.toFixed(3)}).`;
    toast(`Xong! ${fxAllowed() ? 'Đã thêm hiệu ứng đọc và ' : ''}viết lại cảnh cần có${frames.length ? ' theo video gốc' : ''}.${kept ? ` ${kept} câu Claude lỡ sửa chữ nên giữ lời cũ.` : ''}`, 6000);
  } catch (e) { toast('Lỗi: ' + e.message, 7000); }
  b.disabled = false; b.textContent = label;
};
function renderScript() {
  $('#btnAddLine').classList.toggle('hidden', !S.script.length); $('#aiFxBox').classList.toggle('hidden', !S.script.length || !S.settings.claude); $('#fxCopyBox').classList.toggle('hidden', !S.script.length);  // chỉ hiện khi có Claude key
  $('#scriptTable').innerHTML = S.script.map((l, i) => `<div class="line" data-i="${i}">
    <div class="meta">Câu ${i + 1}
      <select data-k="section">${Object.entries(SECTIONS).map(([k, v]) => `<option value="${k}" ${k === l.section ? 'selected' : ''}>${v}</option>`).join('')}</select>
      ${i > 0 ? '<button class="sm ghost" data-act="merge">⤒ Gộp với câu trên</button>' : ''}
      <button class="sm ghost" data-act="split">✂ Tách tại con trỏ</button>
      <button class="sm ghost" data-act="del">Xoá</button></div>
    <textarea data-k="text" rows="2">${esc(l.text)}</textarea>
    <div class="meta">🎭 <select data-act="fx"><option value="">Chèn hiệu ứng đọc tại con trỏ…</option>${EFFECTS.map(([k, v]) => `<option value="${k}">[${k}] ${v}</option>`).join('')}</select></div>
    <label>Cảnh cần có <input data-k="scene" value="${esc(l.scene)}"></label></div>`).join('');
}
$('#scriptTable').addEventListener('input', e => {
  const el = e.target, i = +el.closest('.line').dataset.i, k = el.dataset.k; if (!k) return;
  S.script[i][k] = el.value; if (k === 'text') S.voices[i] = null; save(); renderShots(); renderVoices(); renderAssign(); ttsCostHint();
});
$('#scriptTable').addEventListener('click', e => {
  const act = e.target.dataset.act; if (!['del', 'merge', 'split'].includes(act)) return;
  const row = e.target.closest('.line'), i = +row.dataset.i;
  if (act === 'del') { S.script.splice(i, 1); S.voices.splice(i, 1); S.assign.splice(i, 1); }
  if (act === 'merge') {
    S.script[i - 1].text = (S.script[i - 1].text + ' ' + S.script[i].text).trim();
    S.script.splice(i, 1); S.voices.splice(i - 1, 2, null); S.assign.splice(i, 1);
  }
  if (act === 'split') {
    const ta = row.querySelector('textarea'), t = S.script[i].text; let pos = ta.selectionStart;
    if (/\S/.test(t[pos - 1] || '') && /\S/.test(t[pos] || '')) pos = Math.max(0, t.lastIndexOf(' ', pos)); // không cắt giữa chữ
    if (!pos || pos >= t.length) return toast('Bấm vào chỗ muốn tách trong câu trước, rồi bấm ✂');
    S.script.splice(i, 1, { ...S.script[i], text: t.slice(0, pos).trim() }, { ...S.script[i], text: t.slice(pos).trim() });
    S.voices.splice(i, 1, null, null); S.assign.splice(i, 0, S.assign[i]);
  }
  S.clipStart = []; save(); renderAll();
});
$('#scriptTable').addEventListener('change', e => {
  if (e.target.dataset.act !== 'fx' || !e.target.value) return;
  const row = e.target.closest('.line'), i = +row.dataset.i, ta = row.querySelector('textarea');
  const pos = ta.selectionStart ?? ta.value.length, tag = `[${e.target.value}] `;
  ta.value = ta.value.slice(0, pos) + tag + ta.value.slice(pos); e.target.value = '';
  S.script[i].text = ta.value; S.voices[i] = null; save(); renderVoices();
  ta.focus(); ta.selectionStart = ta.selectionEnd = pos + tag.length;
});
$('#btnAddLine').onclick = () => { S.script.push({ section: 'keu_goi', text: '', scene: DEFAULT_SCENE.keu_goi }); save(); renderAll(); };

/* ---------- BƯỚC 3: giọng đọc ---------- */
function renderVoices() {
  renderVoiceDl();
  const rec = S.voiceMode === 'voiceRec', el = S.voiceMode === 'voiceEleven';
  $('#voiceTable').innerHTML = S.script.map((l, i) => {
    const v = S.voices[i];
    const r = v ? voiceRate(i) : 1, o = S.transcript.length === S.script.length ? S.transcript[i] : null;
    const info = v ? `giọng ${v.dur.toFixed(1)}s${r !== 1 ? ` → ${(v.dur / r).toFixed(1)}s (x${r.toFixed(2)})` : ''}` : 'ước tính ' + estDur(l.text).toFixed(1) + 's';
    return `<div class="line" data-i="${i}"><div class="meta">Câu ${i + 1} · ${info}${o ? ` · gốc ${(o.end - o.start).toFixed(1)}s` : ''}
      ${rec ? `<button class="sm" data-act="rec">${recState.i === i ? '⏹ Dừng' : '🎙 Thu'}</button>` : ''}
      ${el ? `<button class="sm ghost" data-act="tts">🔊 Đọc câu này</button>` : ''}</div>
      <div>${esc(l.text)}</div>${v && S.voiceMode !== 'voiceNone' ? `<audio controls src="${v.url}" data-rate="${r}" style="width:100%;height:34px"></audio>` : ''}</div>`;
  }).join('');
  $('#voiceTable').querySelectorAll('audio[data-rate]').forEach(a => { a.preservesPitch = a.webkitPreservesPitch = true; a.defaultPlaybackRate = a.playbackRate = +a.dataset.rate; });
}
$('#speedBox').addEventListener('input', async e => {
  if (e.target.id === 'spGlobal') $('#spGlobalVal').textContent = 'x' + (+e.target.value).toFixed(2);
  if (e.target.id === 'spTrim') for (let i = 0; i < S.voices.length; i++) if (S.voices[i]) S.voices[i] = await makeVoice(S.voices[i].raw);
  S.settings.speed = { g: +$('#spGlobal').value, match: $('#spMatch').checked, trim: $('#spTrim').checked }; save();
  renderVoices(); renderShots(); renderAssign();
});
const recState = { i: -1, rec: null };
$('#voiceTable').addEventListener('click', async e => {
  const act = e.target.dataset.act; if (!act) return;
  const i = +e.target.closest('.line').dataset.i;
  if (act === 'tts') { e.target.disabled = true; try { await tts(i); } catch (er) { toast('Lỗi đọc: ' + er.message, 7000); } renderVoices(); refreshCredits(); }
  if (act === 'rec') {
    if (recState.i === i) { recState.rec.stop(); return; }
    if (recState.rec) recState.rec.stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream); const chunks = [];
      rec.ondataavailable = ev => chunks.push(ev.data);
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/mp4' });
        try { S.voices[i] = await makeVoice(blob); } catch (er) { toast('Không đọc được bản thu: ' + er.message); }
        recState.i = -1; recState.rec = null; renderVoices(); renderAssign();
      };
      rec.start(); recState.i = i; recState.rec = rec; renderVoices();
    } catch (er) { toast('Không mở được micro: ' + er.message, 6000); }
  }
});
async function tts(i) {
  const st = S.settings; if (!st.eleven) throw new Error('Chưa có ElevenLabs key'); if (!st.voice) throw new Error('Chưa chọn giọng (voice ID)');
  const model = st.ttsModel || 'eleven_v3', vs = voiceSettings();
  // chỉ v3/v4 hiểu hiệu ứng [..]; model khác sẽ đọc to chữ trong ngoặc nên bỏ đi
  const text = /eleven_v[34]/.test(model) ? S.script[i].text : stripTags(S.script[i].text);
  const call = settings => fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(st.voice)}?output_format=mp3_44100_128`, {
    method: 'POST', headers: { 'xi-api-key': st.eleven, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({ text, model_id: model, language_code: 'vi', voice_settings: settings })
  });
  let r = await call(vs);
  if (r.status === 400 || r.status === 422) r = await call({ stability: vs.stability, speed: vs.speed }); // model không nhận hết thông số thì gửi bớt
  if (!r.ok) throw new Error(r.status + ' ' + await r.text());
  const blob = await r.blob();
  S.voices[i] = await makeVoice(blob);
}
function voiceSettings() {
  return { stability: +$('#vsStability').value, similarity_boost: +$('#vsSimilarity').value, style: +$('#vsStyle').value,
    speed: +$('#vsSpeed').value, use_speaker_boost: $('#vsBoost').checked };
}
function loadVoiceUI() {
  const st = S.settings, vs = st.vs || {};
  $('#vsModel').value = st.ttsModel || 'eleven_v3';
  $('#vsStability').value = vs.stability ?? 0.5; $('#vsSimilarity').value = vs.similarity_boost ?? 0.75;
  $('#vsStyle').value = vs.style ?? 0; $('#vsSpeed').value = vs.speed ?? 1; $('#vsBoost').checked = vs.use_speaker_boost ?? true;
  $('#curVoice').textContent = st.voiceName || st.voice || 'chưa chọn';
  showVsValues();
}
function showVsValues() {
  ['vsSimilarity', 'vsStyle', 'vsSpeed'].forEach(id => { const o = $('#' + id + 'Val'); if (o) o.textContent = (+$('#' + id).value).toFixed(2); });
  $('#fxHint').classList.toggle('hidden', /eleven_v[34]/.test($('#vsModel').value));
}
$('#voiceEleven').addEventListener('input', e => {
  if (!e.target.id?.startsWith('vs')) return;
  if (e.target.id === 'vsModel') S.settings.ttsModel = e.target.value.trim(); else S.settings.vs = voiceSettings();
  $('#setTtsModel').value = S.settings.ttsModel || 'eleven_v3';
  S.voices = S.voices.map(() => null); save(); showVsValues(); renderVoices();
});
function setVoice(id, name) {
  S.settings.voice = id; S.settings.voiceName = name; $('#setVoice').value = id; save();
  $('#curVoice').textContent = name || id; S.voices = S.voices.map(() => null); renderVoices(); toast('Đã chọn giọng ' + (name || id));
}
function voiceRow(v, shared) {
  const tags = [v.gender || v.labels?.gender, v.age || v.labels?.age, v.descriptive || v.labels?.description, v.accent || v.labels?.accent].filter(Boolean).map(esc).join(' · ');
  return `<div class="line"><div class="meta"><b style="color:#eee">${esc(v.name)}</b> ${tags}</div>
    ${v.preview_url ? `<audio controls preload="none" src="${esc(v.preview_url)}" style="width:100%;height:34px"></audio>` : ''}
    <button class="sm" data-voice="${esc(v.voice_id)}" data-name="${esc(v.name)}" ${shared ? `data-owner="${esc(v.public_owner_id)}"` : ''}>Dùng giọng này</button></div>`;
}
async function eleven(path, opt = {}) {
  const key = S.settings.eleven; if (!key) throw new Error('Chưa có ElevenLabs key (vào ⚙️ Cài đặt)');
  const r = await fetch('https://api.elevenlabs.io' + path, { ...opt, headers: { 'xi-api-key': key, 'Content-Type': 'application/json', ...(opt.headers || {}) } });
  if (!r.ok) throw new Error(r.status + ' ' + await r.text());
  return r.json();
}
$('#btnMyVoices').onclick = async () => {
  try { const { voices } = await eleven('/v1/voices'); $('#voiceResults').innerHTML = voices.map(v => voiceRow(v, false)).join('') || '<p class="hint">Chưa có giọng nào.</p>'; }
  catch (e) { toast('Lỗi: ' + e.message, 7000); }
};
$('#btnFindVoices').onclick = async () => {
  const q = new URLSearchParams({ language: 'vi', page_size: '30', sort: 'usage_character_count_1y' });
  const g = $('#vfGender').value; if (g) q.set('gender', g);
  const sText = $('#vfSearch').value.trim(); if (sText) q.set('search', sText);
  try {
    const { voices } = await eleven('/v1/shared-voices?' + q);
    $('#voiceResults').innerHTML = voices.map(v => voiceRow(v, true)).join('') || '<p class="hint">Không tìm thấy, thử bỏ bớt điều kiện.</p>';
  } catch (e) { toast('Lỗi: ' + e.message, 7000); }
};
$('#voiceResults').addEventListener('click', async e => {
  const b = e.target.closest('[data-voice]'); if (!b) return;
  let id = b.dataset.voice; const name = b.dataset.name;
  if (b.dataset.owner) {  // giọng trong thư viện: thêm vào "My Voices" trước
    b.disabled = true; b.textContent = 'Đang thêm...';
    try { id = (await eleven(`/v1/voices/add/${encodeURIComponent(b.dataset.owner)}/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify({ new_name: name }) })).voice_id || id; }
    catch (er) { b.disabled = false; b.textContent = 'Dùng giọng này'; return toast('Không thêm được giọng (gói miễn phí có thể không cho dùng giọng thư viện qua API): ' + er.message, 9000); }
  }
  setVoice(id, name);
});

$('#btnTtsAll').onclick = async () => {
  const b = $('#btnTtsAll'); b.disabled = true;
  try { for (let i = 0; i < S.script.length; i++) { b.textContent = `Đang đọc ${i + 1}/${S.script.length}...`; await tts(i); renderVoices(); } toast('Đã đọc xong'); }
  catch (e) { toast('Lỗi đọc: ' + e.message, 7000); }
  b.disabled = false; b.textContent = 'Đọc tất cả câu'; renderAssign(); refreshCredits();
};

/* ---------- tải giọng đọc về ---------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = ~0; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; }
async function makeZip(files) {   // zip không nén (âm thanh vốn đã nén)
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  for (const f of files) {
    const data = new Uint8Array(await f.blob.arrayBuffer()), name = enc.encode(f.name), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(12, 0x21, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
    parts.push(h.buffer, name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(14, 0x21, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(c.buffer, name); off += 30 + name.length + data.length;
  }
  const size = central.reduce((a, b) => a + b.byteLength, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, e.buffer], { type: 'application/zip' });
}
const extOf = b => /wav/.test(b.type) ? 'wav' : /mpeg|mp3/.test(b.type) ? 'mp3' : /mp4|m4a|aac/.test(b.type) ? 'm4a' : /ogg/.test(b.type) ? 'ogg' : 'webm';
function offerDownload(blob, name, label) {
  const url = URL.createObjectURL(blob);
  $('#voiceDlOut').innerHTML = `<a href="${url}" download="${name}"><button class="big">⬇️ ${label} (${(blob.size / 1e6).toFixed(1)} MB)</button></a><p class="hint">Trên iPhone: bấm nút → Tải về, file nằm trong app Tệp (Files) → Tải về.</p>`;
  $('#voiceDlOut a').click();
}
function renderVoiceDl() {
  const n = S.script.filter((_, i) => S.voices[i]).length;
  $('#voiceDl').classList.toggle('hidden', !n);
  if (!n) return;
  const sped = S.script.some((_, i) => S.voices[i] && Math.abs(voiceRate(i) - 1) > 0.01);
  $('#voiceDlHint').textContent = `${n}/${S.script.length} câu đã có giọng. Cả bài: các câu nối đúng thời gian như trong video, đã cắt lặng${sped ? ' và chỉnh tốc độ (giữ độ trầm), nên phải phát hết một lượt, mất khoảng ' + Math.ceil(lineTimes().reduce((a, l) => a + l.dur, 0)) + ' giây' : ''}. Từng câu: mỗi câu một file ở tốc độ gốc, tên file ghi tốc độ cần chỉnh (vd x1.30).`;
}
async function voiceMix(onProgress) {
  const lines = lineTimes(), total = lines.reduce((a, l) => a + l.dur, 0), has = lines.filter(l => S.voices[l.i]);
  if (has.every(l => Math.abs(voiceRate(l.i) - 1) < 0.01)) {      // không đổi tốc độ: ghép ngay, không cần chờ
    const sr = 44100, oc = new OfflineAudioContext(1, Math.ceil((total + 0.2) * sr), sr);
    for (const l of has) { const n = oc.createBufferSource(); n.buffer = await audioCtx().decodeAudioData(await S.voices[l.i].blob.arrayBuffer()); n.connect(oc.destination); n.start(l.start); }
    return { blob: encodeWav(await oc.startRendering()), ext: 'wav' };
  }
  // có chỉnh tốc độ: phát và thu theo thời gian thực để giữ nguyên cao độ giọng
  const ac = audioCtx(); await ac.resume(); const dest = ac.createMediaStreamDestination();
  const els = has.map(l => { const a = new Audio(S.voices[l.i].url); a.preservesPitch = a.webkitPreservesPitch = true; a.play().then(() => { if (!a._live) a.pause(); }).catch(() => { }); return { a, l }; });
  await new Promise(r => setTimeout(r, 300));
  els.forEach(({ a }) => { a.pause(); a.currentTime = 0; ac.createMediaElementSource(a).connect(dest); });
  const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(m => window.MediaRecorder?.isTypeSupported?.(m)) || '';
  const rec = new MediaRecorder(dest.stream, mime ? { mimeType: mime } : {}), chunks = [];
  rec.ondataavailable = e => e.data.size && chunks.push(e.data); const done = new Promise(r => rec.onstop = r);
  rec.start(500); const t0 = performance.now();
  els.forEach(({ a, l }) => setTimeout(() => { a._live = true; a.playbackRate = voiceRate(l.i); a.play().catch(() => { }); }, l.start * 1000));
  const iv = setInterval(() => onProgress?.((performance.now() - t0) / 1000 / total), 250);
  await new Promise(r => setTimeout(r, (total + 0.3) * 1000)); clearInterval(iv);
  rec.stop(); await done; els.forEach(({ a }) => a.pause());
  const type = (rec.mimeType || mime || 'audio/webm').split(';')[0];
  return { blob: new Blob(chunks, { type }), ext: type.includes('mp4') ? 'm4a' : 'webm' };
}
$('#btnDlVoiceAll').onclick = async () => {
  const b = $('#btnDlVoiceAll'), label = b.textContent; b.disabled = true;
  try {
    const { blob, ext } = await voiceMix(p => b.textContent = `Đang ghép giọng... ${Math.min(100, Math.round(p * 100))}%`);
    offerDownload(blob, `giong-doc-ca-bai-${Date.now()}.${ext}`, `Tải giọng cả bài (${ext.toUpperCase()})`);
  } catch (e) { toast('Lỗi: ' + e.message, 6000); }
  b.disabled = false; b.textContent = label;
};
$('#btnDlVoiceZip').onclick = async () => {
  const files = S.script.map((l, i) => S.voices[i] && { name: `cau-${String(i + 1).padStart(2, '0')}_x${voiceRate(i).toFixed(2)}.${extOf(S.voices[i].blob)}`, blob: S.voices[i].blob }).filter(Boolean);
  files.push({ name: 'loi-thoai.txt', blob: new Blob([S.script.map((l, i) => `${i + 1}. ${stripTags(l.text)}`).join('\n')], { type: 'text/plain' }) });
  offerDownload(await makeZip(files), `giong-doc-tung-cau-${Date.now()}.zip`, 'Tải giọng từng câu (.zip)');
};

/* ---------- BƯỚC 4: clip ---------- */
/* hai cách ghép: "scene" = đổi cảnh theo nhịp riêng (có thể đổi giữa câu, như video mẫu); "line" = mỗi câu một cảnh */
const SCENES = false;   // chế độ đổi cảnh theo nhịp / ghép nhanh: tạm tắt theo yêu cầu, làm tiếp ở nhánh scenes-quick-wip
const sceneMode = () => SCENES && (S.settings.cutMode || 'scene') === 'scene';
function lineTimes() { let t = 0; return S.script.map((l, i) => { const d = lineDur(i), o = { i, start: t, dur: d, text: stripTags(l.text) }; t += d; return o; }); }
function suggestScenes(total, lines) {
  const len = +(S.settings.sceneLen || 0);
  let cuts;
  if (!len && S.srcCuts.length && S.srcDur) {        // theo nhịp video gốc
    const k = total / S.srcDur;
    if (k > 0.75 && k < 1.33) cuts = S.srcCuts.map(c => c * k);   // dài gần bằng video gốc: cắt đúng các mốc tương ứng
    else {   // dài/ngắn hơn nhiều: lặp lại nhịp (độ dài từng cảnh) của video gốc
      const pts = [0, ...S.srcCuts, S.srcDur], lens = pts.slice(1).map((x, j) => x - pts[j]); cuts = [];
      for (let t = 0, j = 0; ; j++) { t += lens[j % lens.length]; if (t >= total - 0.5) break; cuts.push(t); }
    }
  }
  else { const n = Math.max(1, Math.round(total / (len || 3))); cuts = Array.from({ length: n - 1 }, (_, j) => (j + 1) * total / n); }
  const bounds = lines.slice(1).map(l => l.start);
  cuts = cuts.map(c => bounds.find(b => Math.abs(b - c) < 0.35) ?? c).sort((a, b) => a - b);  // gần ranh giới câu thì cắt đúng ranh giới
  const pts = [0]; for (const c of cuts) if (c - pts[pts.length - 1] >= 0.8 && total - c >= 0.8) pts.push(c);
  pts.push(total);
  return pts.slice(0, -1).map((p, j) => ({ dur: +(pts[j + 1] - p).toFixed(2), clip: null, start: null }));
}
function ensureScenes() {
  if (!sceneMode() || !S.script.length) return;
  const lines = lineTimes(), total = lines.reduce((a, l) => a + l.dur, 0);
  if (S.scenes.length && !(S.scenesAuto && Math.abs(S.scenesTotal - total) > 0.05)) return;
  const old = S.scenes; S.scenes = suggestScenes(total, lines); S.scenesTotal = total; S.scenesAuto = true;
  S.scenes.forEach((sc, j) => { if (old[j]) { sc.clip = old[j].clip; sc.start = old[j].start; } });
  if (S.clips.length && S.scenes.some(sc => sc.clip == null)) assignByOrder(true);
}
// thông tin cho cảnh j: lời đang nói và cảnh gợi ý (lấy từ câu ở giữa cảnh)
function sceneInfo(seg, lines) {
  const a = seg.start, b = seg.start + seg.dur, mid = (a + b) / 2;
  const on = lines.filter(l => l.start < b - 0.05 && l.start + l.dur > a + 0.05);
  const ml = lines.find(l => mid < l.start + l.dur) || lines[lines.length - 1];
  return { words: on.map(l => l.text).join(' / '), desc: ml ? S.script[ml.i].scene : '', line: ml?.i };
}
function shotItems() {
  if (!sceneMode()) return S.script.map((l, i) => ({ tag: SECTIONS[l.section], desc: l.scene, dur: lineDur(i), words: stripTags(l.text) }));
  ensureScenes(); const { segs, lines } = buildTimeline();
  return segs.map(sg => { const inf = sceneInfo(sg, lines); return { tag: `${fmt(sg.start)}`, desc: inf.desc, dur: sg.dur, words: inf.words }; });
}
function renderShots() {
  $('#shotList').innerHTML = shotItems().map(x => `<li><span class="tag">${esc(x.tag)}</span> ${esc(x.desc)} <span class="hint">(~${x.dur.toFixed(1)}s)</span>${sceneMode() ? `<div class="hint">lời: ${esc(x.words)}</div>` : ''}</li>`).join('');
}
$('#btnCopyShots').onclick = async () => {
  const txt = shotItems().map((x, i) => `${i + 1}. ${x.desc} (~${Math.ceil(x.dur)}s) — lời: ${x.words}`).join('\n');
  try { await navigator.clipboard.writeText(txt); toast('Đã copy danh sách cảnh'); } catch { toast('Không copy được'); }
};
// iPhone (Safari) không tải dữ liệu video khi chưa phát: phải gắn vào trang, tắt tiếng, phát thử rồi dừng,
// và mọi bước chờ đều có giới hạn thời gian để không bị treo.
function loadVideo(url) {
  return new Promise((res, rej) => {
    const v = document.createElement('video');
    v.muted = v.defaultMuted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('muted', ''); v.preload = 'auto';
    v.style.cssText = 'position:fixed;left:-10px;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
    document.body.appendChild(v);
    let done = false; const ok = () => { if (!done) { done = true; res(v); } };
    v.onloadedmetadata = () => { const p = v.play(); if (p) p.then(() => { v.pause(); ok(); }).catch(ok); else ok(); setTimeout(ok, 2500); };
    v.onloadeddata = ok;
    v.onerror = () => { if (!done) { done = true; v.remove(); rej(new Error('không đọc được video này (định dạng lạ?)')); } };
    setTimeout(() => { if (!done) { done = true; if (v.duration > 0) res(v); else { v.remove(); rej(new Error('đọc video quá lâu')); } } }, 20000);
    v.src = url; v.load();
  });
}
function seek(v, t) {
  return new Promise(res => {
    if (Math.abs(v.currentTime - t) < 0.01) return res();
    const to = setTimeout(() => { v.onseeked = null; res(); }, 3000);
    v.onseeked = () => { clearTimeout(to); v.onseeked = null; res(); }; v.currentTime = t;
  });
}
const BLANK = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="16"><rect width="9" height="16" fill="#222"/><text x="4.5" y="10" font-size="6" text-anchor="middle" fill="#888">🎬</text></svg>');
async function grabFrames(v, ratios, w = 240) {
  const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w * v.videoHeight / v.videoWidth || w * 16 / 9);
  const out = [];
  for (const r of ratios) {
    try { await seek(v, Math.max(0, Math.min(v.duration - 0.05, v.duration * r))); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); out.push(c.toDataURL('image/jpeg', 0.7)); }
    catch { out.push(BLANK); }
  }
  return out;
}
$('#clipFiles').onchange = async e => {
  const files = [...e.target.files].sort((a, b) => a.lastModified - b.lastModified || a.name.localeCompare(b.name));
  const st = $('#clipStatus'), errs = [];
  for (const [n, f] of files.entries()) {
    st.textContent = `Đang đọc clip ${n + 1}/${files.length}...`;
    try {
      const url = URL.createObjectURL(f), v = await loadVideo(url);
      S.clips.push({ file: f, url, name: f.name, dur: v.duration, w: v.videoWidth, h: v.videoHeight, thumbs: await grabFrames(v, [0.2, 0.5, 0.8]) });
      v.pause(); v.removeAttribute('src'); v.load(); v.remove();   // giải phóng bộ nhớ (iPhone)
      renderClips();
    } catch (er) { errs.push(`${f.name}: ${er.message}`); }
  }
  st.textContent = files.length ? `Đã thêm ${files.length - errs.length}/${files.length} clip.` + (errs.length ? ' Lỗi: ' + errs.join('; ') : '') : '';
  e.target.value = ''; renderClips(); updateQualityHint(); ensureScenes(); if (!S.assign.some(x => x != null)) assignByOrder(); else assignByOrder(true); renderAssign();
};
function renderClips() {
  $('#clipGrid').innerHTML = S.clips.map((c, i) => `<div class="clip"><b>${i + 1}</b><img src="${c.thumbs[1]}"><div>${c.dur.toFixed(1)}s</div>
    <button class="sm ghost" data-del="${i}">Bỏ</button></div>`).join('');
}
$('#clipGrid').addEventListener('click', e => {
  const i = e.target.dataset.del; if (i == null) return;
  S.clips.splice(+i, 1); S.clipStart = []; S.assign = S.assign.map(a => a == null ? null : a == +i ? null : a > +i ? a - 1 : a);
  S.scenes.forEach(sc => { sc.start = null; if (sc.clip != null) sc.clip = sc.clip == +i ? null : sc.clip > +i ? sc.clip - 1 : sc.clip; });
  renderClips(); renderAssign();
});
// mỗi "đoạn" là 1 cảnh (chế độ cảnh) hoặc 1 câu (chế độ câu)
const unitCount = () => sceneMode() ? S.scenes.length : S.script.length;
const unitClip = i => Math.min(S.clips.length - 1, Math.max(0, (sceneMode() ? S.scenes[i]?.clip : S.assign[i]) ?? 0));
function setUnitClip(i, k) { if (sceneMode()) { S.scenes[i].clip = k; S.scenes[i].start = null; } else { S.assign[i] = k; S.clipStart[i] = null; } }
function setUnitStart(i, t) { if (sceneMode()) S.scenes[i].start = t; else S.clipStart[i] = t; }
function assignByOrder(onlyEmpty) {
  const m = S.clips.length; if (!m) return;
  // đủ clip: mỗi đoạn 1 clip; thiếu clip: chia đều các đoạn liên tiếp cho từng clip
  const n = S.script.length; S.assign = S.script.map((_, i) => onlyEmpty && S.assign[i] != null && S.assign[i] < m ? S.assign[i] : m >= n ? i : Math.floor(i * m / n));
  const ns = S.scenes.length; S.scenes.forEach((sc, j) => { if (onlyEmpty && sc.clip != null) return; sc.clip = j % m; sc.start = null; });   // thiếu clip thì xoay vòng để cảnh nào cũng đổi hình
}
$('#btnAssignOrder').onclick = () => { if (!S.clips.length) return toast('Chọn clip trước'); ensureScenes(); assignByOrder(); S.clipStart = []; renderAssign(); };
$('#cutMode').onchange = e => { S.settings.cutMode = e.target.value; save(); ensureScenes(); renderShots(); renderAssign(); };
$('#sceneLen').onchange = e => { S.settings.sceneLen = +e.target.value; save(); S.scenesAuto = true; S.scenesTotal = -1; ensureScenes(); renderShots(); renderAssign(); };
$('#btnResplit').onclick = () => { S.scenesAuto = true; S.scenesTotal = -1; ensureScenes(); renderShots(); renderAssign(); toast(`Đã chia ${S.scenes.length} cảnh`); };
$('#btnAssignAI').onclick = async () => {
  if (!S.clips.length || !S.script.length) return toast('Cần có lời (bước 2) và clip');
  ensureScenes(); const { segs, lines } = buildTimeline(), sm = sceneMode();
  const b = $('#btnAssignAI'); b.disabled = true; b.textContent = 'AI đang xem clip...';
  try {
    const content = [];
    S.clips.forEach((c, i) => {
      content.push({ type: 'text', text: `Clip ${i + 1} (dài ${c.dur.toFixed(1)}s), 3 khung hình:` });
      c.thumbs.forEach(t => content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: t.split(',')[1] } }));
    });
    const unit = sm ? 'cảnh' : 'câu', n = segs.length;
    content.push({ type: 'text', text: sm ? `Đây là các cảnh của video TikTok (cắt cảnh theo nhịp, có thể đổi cảnh giữa câu):
${segs.map((sg, j) => { const inf = sceneInfo(sg, lines); return `Cảnh ${j + 1} (${fmt(sg.start)}, dài ${sg.dur.toFixed(1)}s): cảnh gợi ý: ${inf.desc} | lời đang nói: ${inf.words}`; }).join('\n')}`
      : `Đây là kịch bản video TikTok, mỗi câu có "cảnh cần có":
${S.script.map((l, i) => `Câu ${i + 1} (~${lineDur(i).toFixed(1)}s): cảnh: ${l.scene} | lời: ${l.text}`).join('\n')}` });
    content.push({ type: 'text', text: `Chọn clip phù hợp nhất cho từng ${unit}. Một clip có thể dùng cho nhiều ${unit}, ưu tiên đa dạng, hai ${unit} liền nhau nên khác clip để video có nhịp.
Chỉ trả về JSON là mảng số thứ tự clip (bắt đầu từ 1), dài đúng ${n} phần tử, ví dụ [1,2,2,3].` });
    const txt = await claude(content, 2000);
    const arr = JSON.parse(txt.match(/\[[\d,\s]*\]/)[0]);
    for (let i = 0; i < n; i++) { const k = (arr[i] ?? arr[arr.length - 1]) - 1; setUnitClip(i, k >= 0 && k < S.clips.length ? k : 0); }
    if (!sm) S.clipStart = [];
    renderAssign(); toast('AI đã xếp clip');
  } catch (e) { toast('Lỗi: ' + e.message, 7000); }
  b.disabled = false; b.textContent = 'AI xem clip rồi tự xếp (cần Claude key)';
};
function renderAssign() {
  const box = $('#assignTable'); $('#sceneOpts').classList.toggle('hidden', !sceneMode());
  $('#btnAssignAI').classList.toggle('hidden', !S.settings.claude);
  const qi = $('#quickInfo');
  if (!S.clips.length || !S.script.length) { box.innerHTML = ''; qi.textContent = !S.script.length ? 'Làm bước 2 (lời) trước, rồi chọn clip.' : 'Chọn các clip đã quay theo đúng thứ tự, tool tự nối cho đủ độ dài lời.'; return; }
  ensureScenes();
  const { segs, lines, total } = buildTimeline(), sm = sceneMode();
  qi.textContent = `✅ Đã nối ${S.clips.length} clip theo thứ tự quay thành ${segs.length} ${sm ? 'cảnh' : 'câu'}, video dài ${total.toFixed(1)}s${sm ? `, đổi cảnh mỗi ~${(total / segs.length).toFixed(1)}s` : ''}.${sm && S.clips.length < segs.length ? ' Ít clip hơn số cảnh nên clip được dùng xoay vòng (lấy đoạn tiếp theo, không lặp lại hình).' : ''}`;
  box.innerHTML = `<p class="hint">${sm ? `Video được chia thành ${segs.length} cảnh, đổi cảnh theo nhịp riêng (có thể đổi giữa câu). Sửa số giây để cảnh dài/ngắn hơn, ✂ để tách đôi một cảnh.` : 'Câu ngắn hơn clip: tool chỉ lấy một đoạn đúng bằng độ dài câu.'} Kéo thanh "Lấy từ giây" để chọn đoạn đẹp nhất.</p>
  <table><tr><th>${sm ? 'Cảnh' : 'Câu'}</th><th>Clip & đoạn dùng</th><th></th></tr>${segs.map((sg, i) => {
    const c = S.clips[sg.clip], d = sg.dur, max = Math.max(0, c.dur - 0.1);
    const end = Math.min(c.dur, sg.clipStart + d * sg.vrate), short = c.dur - sg.clipStart < d - 0.05;
    const manual = sm ? S.scenes[i].start != null : S.clipStart[i] != null, inf = sm ? sceneInfo(sg, lines) : null, last = i === segs.length - 1;
    return `<tr data-i="${i}">
    <td>${i + 1}<br>${sm ? `<span class="hint">${fmt(sg.start)}</span><br>${last ? `<span class="hint">${d.toFixed(1)}s<br>(đến hết)</span>` : `<input class="dur" type="number" data-k="dur" min="0.5" step="0.1" value="${d.toFixed(1)}">s`}` : `<span class="hint">${d.toFixed(1)}s</span>`}</td>
    <td><select data-k="clip">${S.clips.map((x, k) => `<option value="${k}" ${sg.clip === k ? 'selected' : ''}>Clip ${k + 1} (${x.dur.toFixed(1)}s)</option>`).join('')}</select>
      <div class="hint">${esc(sm ? inf.desc : S.script[i].scene)}</div>
      ${sm ? `<div class="hint">🗣 ${esc(inf.words)}</div>` : ''}
      <label>Lấy từ giây <b>${sg.clipStart.toFixed(1)}</b> → ${end.toFixed(1)}s ${manual ? '' : '<span class="tag">tự động</span>'}
        <input type="range" data-k="start" min="0" max="${max.toFixed(1)}" step="0.1" value="${sg.clipStart.toFixed(1)}"></label>
      <div class="row" style="margin:4px 0 0"><button class="sm" data-k="trim">🔍 Chỉnh thời gian</button>${sm ? `${d >= 1.6 ? '<button class="sm ghost" data-k="split">✂ Tách đôi</button>' : ''}${segs.length > 1 ? '<button class="sm ghost" data-k="del">Gộp vào cảnh trước</button>' : ''}` : ''}</div>
      ${short ? `<div class="hint">⚠️ Clip ngắn hơn ${sm ? 'cảnh' : 'câu'} ${(d - (c.dur - sg.clipStart)).toFixed(1)}s, sẽ ${$('#shortMode').value === 'slow' ? 'làm chậm clip' : 'lặp lại từ đầu clip'}.</div>` : ''}</td>
    <td><canvas data-k="thumb" width="54" height="96" style="border-radius:6px;background:#000"></canvas></td></tr>`;
  }).join('')}</table>`;
  box.querySelectorAll('tr[data-i]').forEach(tr => drawThumb(+tr.dataset.i, segs[+tr.dataset.i].clipStart));
}
const thumbVids = {};
async function drawThumb(i, t) {
  const c = S.clips[unitClip(i)], cv = $(`#assignTable tr[data-i="${i}"] canvas`); if (!c || !cv) return;
  const v = await (thumbVids[c.url] ||= loadVideo(c.url));
  await (v._q = (v._q || Promise.resolve()).then(async () => {
    await seek(v, Math.min(t, v.duration - 0.05));
    const s = Math.max(cv.width / v.videoWidth, cv.height / v.videoHeight), w = v.videoWidth * s, h = v.videoHeight * s;
    cv.getContext('2d').drawImage(v, (cv.width - w) / 2, (cv.height - h) / 2, w, h);
  }));
}
$('#assignTable').addEventListener('change', e => {
  const tr = e.target.closest('tr'); if (!tr) return; const i = +tr.dataset.i;
  if (e.target.dataset.k === 'clip') setUnitClip(i, +e.target.value);
  if (e.target.dataset.k === 'start') setUnitStart(i, +e.target.value);
  if (e.target.dataset.k === 'dur') { S.scenes[i].dur = Math.max(0.5, +e.target.value || 0.5); S.scenesAuto = false; renderShots(); }
  renderAssign();
});
$('#assignTable').addEventListener('input', e => {
  if (e.target.dataset.k !== 'start') return;
  const i = +e.target.closest('tr').dataset.i; e.target.parentElement.querySelector('b').textContent = (+e.target.value).toFixed(1);
  drawThumb(i, +e.target.value);
});
$('#shortMode').onchange = () => renderAssign();
$('#assignTable').addEventListener('click', e => {
  const k = e.target.dataset.k; if (!['trim', 'split', 'del'].includes(k)) return;
  const i = +e.target.closest('tr').dataset.i;
  if (k === 'trim') return openTrim(i);
  const seg = buildTimeline().segs[i];
  if (k === 'split') { const h = +(seg.dur / 2).toFixed(2); S.scenes.splice(i, 1, { ...S.scenes[i], dur: h }, { dur: +(seg.dur - h).toFixed(2), clip: S.scenes[i].clip, start: null }); }
  if (k === 'del') { const j = i > 0 ? i - 1 : 0, o = i > 0 ? i : 1; S.scenes[j].dur = +(buildTimeline().segs[j].dur + buildTimeline().segs[o].dur).toFixed(2); S.scenes.splice(o, 1); }
  S.scenesAuto = false; renderShots(); renderAssign();
});

/* màn hình lớn chọn đoạn clip: kéo mốc, xem thử đúng đoạn sẽ dùng */
const trim = { i: -1, start: 0, dur: 0, rate: 1, loop: true, raf: 0 };
function openTrim(i) {
  const { segs, lines } = buildTimeline(), seg = segs[i], c = S.clips[seg.clip], v = $('#trimVideo');
  Object.assign(trim, { i, start: seg.clipStart, dur: seg.dur * seg.vrate, rate: seg.vrate, max: Math.max(0, c.dur - 0.1) });
  $('#trimTitle').textContent = `${sceneMode() ? 'Cảnh' : 'Câu'} ${i + 1} · cần ${seg.dur.toFixed(1)}s · Clip ${seg.clip + 1} (${c.dur.toFixed(1)}s)`;
  $('#trimText').textContent = sceneMode() ? sceneInfo(seg, lines).words : stripTags(S.script[i].text);
  const r = $('#trimRange'); r.max = trim.max.toFixed(1); r.value = trim.start.toFixed(1);
  v.src = c.url; v.muted = true; $('#trimMute').textContent = '🔇';
  v.onloadedmetadata = () => { v.currentTime = trim.start; };
  $('#trimModal').classList.remove('hidden'); document.body.style.overflow = 'hidden';
  trimShow();
}
function trimShow() {
  const end = Math.min(S.clips[buildTimeline().segs[trim.i].clip].dur, trim.start + trim.dur);
  $('#trimVal').textContent = `${trim.start.toFixed(1)}s → ${end.toFixed(1)}s`;
  const pct = x => (x / (trim.max + 0.1) * 100).toFixed(2) + '%';
  $('#trimBar').style.left = pct(trim.start); $('#trimBar').style.width = `calc(${pct(end)} - ${pct(trim.start)})`;
}
function trimSet(t, show = true) {
  trim.start = Math.max(0, Math.min(trim.max, Math.round(t * 10) / 10));
  $('#trimRange').value = trim.start.toFixed(1); trimShow();
  const v = $('#trimVideo'); if (show) { trimStop(); v.currentTime = trim.start; }
}
function trimStop() { cancelAnimationFrame(trim.raf); $('#trimVideo').pause(); $('#trimPlay').textContent = '▶️ Xem thử đoạn này'; }
function trimPlay() {
  const v = $('#trimVideo');
  if (!v.paused) return trimStop();
  v.currentTime = trim.start; v.playbackRate = trim.rate; v.play().catch(() => { });
  $('#trimPlay').textContent = '⏸ Dừng';
  const tick = () => {
    if (v.currentTime >= trim.start + trim.dur - 0.03 || v.ended) {
      if (trim.loop) { v.currentTime = trim.start; if (v.paused) v.play().catch(() => { }); } else return trimStop();
    }
    trim.raf = requestAnimationFrame(tick);
  };
  trim.raf = requestAnimationFrame(tick);
}
function closeTrim(saveIt) {
  trimStop(); $('#trimModal').classList.add('hidden'); document.body.style.overflow = '';
  if (saveIt) { setUnitStart(trim.i, trim.start); renderAssign(); toast(`${sceneMode() ? 'Cảnh' : 'Câu'} ${trim.i + 1}: lấy từ giây ${trim.start.toFixed(1)}`); }
  $('#trimVideo').removeAttribute('src'); $('#trimVideo').load();
}
$('#trimRange').addEventListener('input', e => trimSet(+e.target.value));
$('#trimModal').addEventListener('click', e => {
  const k = e.target.dataset.trim; if (!k) return;
  if (k === 'play') trimPlay();
  if (k === 'save') closeTrim(true);
  if (k === 'cancel') closeTrim(false);
  if (k === 'loop') { trim.loop = !trim.loop; e.target.textContent = trim.loop ? '🔁 Lặp lại: bật' : '🔁 Lặp lại: tắt'; }
  if (k === 'mute') { const v = $('#trimVideo'); v.muted = !v.muted; e.target.textContent = v.muted ? '🔇' : '🔊'; }
  if (k === 'here') trimSet($('#trimVideo').currentTime, false);
  if (/^[-+]/.test(k)) trimSet(trim.start + +k);
});

/* ---------- BƯỚC 5: xuất video ---------- */
$('#musicFile').onchange = e => { S.music = e.target.files[0] || null; };

function buildTimeline() {
  const lines = lineTimes(), total = lines.reduce((a, l) => a + l.dur, 0);
  let units;
  if (sceneMode()) {
    units = []; let t = 0;
    S.scenes.forEach((sc, j) => {
      if (t >= total - 0.05) return;
      const d = j === S.scenes.length - 1 ? total - t : Math.min(sc.dur, total - t);
      units.push({ dur: d, clip: unitClip(j), manual: sc.start }); t += d;
    });
    if (units.length && t < total - 0.01) units[units.length - 1].dur += total - t;
  } else units = S.script.map((_, i) => ({ dur: lineDur(i), clip: unitClip(i), manual: S.clipStart[i] }));
  const segs = []; let t = 0; const used = {};
  units.forEach((u, i) => {
    const d = u.dur, c = u.clip;
    // đoạn liền nhau dùng chung clip thì chạy tiếp, không quay lại đầu clip
    const prevSame = i > 0 && units[i - 1].clip === c, manual = u.manual != null;
    const clipDur = S.clips[c]?.dur || 1;
    const start = manual ? u.manual : (used[c] || 0) % Math.max(0.1, clipDur - 0.1);
    // clip còn lại ngắn hơn đoạn: lặp lại (mặc định) hoặc làm chậm cho vừa (chậm nhất 0.5x)
    const left = clipDur - start, slow = $('#shortMode')?.value === 'slow' && left < d;
    const vrate = slow ? Math.max(0.5, left / d) : 1;
    segs.push({ i, start: t, dur: d, clip: c, clipStart: start, vrate, jump: manual || !prevSame });
    used[c] = start + d * vrate; t += d;
  });
  return { segs, lines, total };
}
// bitrate theo độ phân giải x chất lượng (Mbps)
const BITRATE = { 720: { std: 4, high: 8, max: 12 }, 1080: { std: 8, high: 14, max: 20 } };
const bitrate = () => BITRATE[$('#resolution').value][$('#quality').value] * 1e6;
function updateQualityHint() {
  const mb = bitrate() / 8e6 * 30 + 0.5;  // ước tính cho video 30 giây, tính cả tiếng
  const big = S.clips.filter(c => Math.min(c.w || 0, c.h || 0) >= 1080).length;
  $('#qualityHint').textContent = `Video 30 giây nặng khoảng ${Math.round(mb)} MB.` +
    (big && $('#resolution').value === '720' ? ` ${big} clip của bạn là 1080p, chọn 1080×1920 để giữ nét.` : '') +
    ($('#resolution').value === '1080' ? ' iPhone đời cũ có thể giật khi xuất 1080p, nếu giật thì quay về 720p.' : '');
  S.settings.out = { res: $('#resolution').value, q: $('#quality').value }; save();
}
$('#resolution').onchange = $('#quality').onchange = updateQualityHint;
function pickMime() {
  const list = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1.4D401F,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4;codecs=avc3,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  return list.find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
}
function drawCover(ctx, v, W, H) {
  const vw = v.videoWidth, vh = v.videoHeight; if (!vw) return;
  const s = Math.max(W / vw, H / vh), w = vw * s, h = vh * s;
  ctx.drawImage(v, (W - w) / 2, (H - h) / 2, w, h);
}
function drawSub(ctx, text, W, H) {
  const fs = Math.round(W * 0.056); ctx.font = `800 ${fs}px -apple-system, system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const words = text.split(' '), lines = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > W * 0.84 && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur);
  const lh = fs * 1.25, y0 = H * 0.72 - (lines.length - 1) * lh / 2;
  lines.forEach((ln, k) => {
    const y = y0 + k * lh; ctx.lineWidth = fs * 0.18; ctx.strokeStyle = '#000'; ctx.strokeText(ln, W / 2, y);
    ctx.fillStyle = '#fff'; ctx.fillText(ln, W / 2, y);
  });
}

let playing = null; // { stop() } khi đang xem trước / xuất
async function runTimeline(record) {
  if (playing) return;
  if (!S.script.length) return toast('Chưa có lời (bước 2)');
  if (!S.clips.length) return toast('Chưa có clip (bước 4)');
  if (S.voiceMode !== 'voiceNone' && S.script.some((_, i) => !S.voices[i])) {
    if (!confirm('Có câu chưa có giọng đọc. Những câu đó sẽ im lặng theo thời gian ước tính. Tiếp tục?')) return;
  }
  if (record && (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream)) return toast('Trình duyệt này không hỗ trợ xuất video. Dùng Safari (iOS 15+) hoặc Chrome.', 6000);
  const btns = [$('#btnRender'), $('#btnPreview')]; btns.forEach(b => b.disabled = true);
  let stopped = false; const music = [];
  playing = { stop() { stopped = true; } }; $('#btnStopPreview').classList.remove('hidden');
  if (record) $('#output').innerHTML = '';
  const status = $('#renderStatus'); const setStatus = h => status.innerHTML = h;
  const ac = audioCtx(); await ac.resume();
  const keepClip = $('#keepClipAudio').checked;
  // mở khoá phát video trên iPhone (phải gọi ngay trong lúc bấm nút)
  const voiceEls = S.script.map((_, i) => {
    if (!useVoice(i)) return null;
    const a = new Audio(S.voices[i].url); a.preload = 'auto'; a.preservesPitch = a.webkitPreservesPitch = true;
    a.play().then(() => { if (!a._live) a.pause(); }).catch(() => { }); return a;
  });
  const vids = S.clips.map(c => { const v = document.createElement('video'); v.setAttribute('playsinline', ''); v.style.cssText = 'position:fixed;left:-10px;top:0;width:2px;height:2px;opacity:0;pointer-events:none'; document.body.appendChild(v); v.src = c.url; v.playsInline = true; v.muted = !keepClip; v.loop = true; v.preload = 'auto'; v.play().then(() => { if (!v._live) v.pause(); }).catch(() => { }); return v; });
  try {
    setStatus('Đang chuẩn bị...');
    await Promise.all(vids.map(v => v.readyState >= 2 ? 0 : new Promise(r => { v.onloadeddata = r; setTimeout(r, 5000); })));
    const res = +$('#resolution').value, W = res, H = Math.round(res * 16 / 9);
    const cv = $('#canvas'); cv.width = W; cv.height = H; cv.classList.remove('hidden');
    const ctx = cv.getContext('2d'); ctx.imageSmoothingQuality = 'high'; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    ensureScenes(); const { segs, lines, total } = buildTimeline();

    // âm thanh
    // xem trước: phát ra loa; xuất: thu vào luồng ghi hình
    const dest = record ? ac.createMediaStreamDestination() : ac.destination;
    voiceEls.forEach((a, i) => { if (!a) return; a.pause(); a.currentTime = 0; ac.createMediaElementSource(a).connect(dest); });
    let musicBuf = null; if (S.music) musicBuf = await ac.decodeAudioData(await S.music.arrayBuffer());
    const clipGain = ac.createGain(); clipGain.gain.value = keepClip ? +$('#clipVol').value : 0; clipGain.connect(dest);
    if (keepClip) vids.forEach(v => { try { ac.createMediaElementSource(v).connect(clipGain); } catch { } });

    let rec = null, mime = '', chunks = [], done = null;
    if (record) {
      const stream = new MediaStream([...cv.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
      mime = pickMime(); rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: bitrate() } : {});
      rec.ondataavailable = e => e.data.size && chunks.push(e.data);
      done = new Promise(r => rec.onstop = r);
    }

    await seek(vids[segs[0].clip], segs[0].clipStart); drawCover(ctx, vids[segs[0].clip], W, H);
    if (rec) rec.start(500);
    const t0 = ac.currentTime + 0.15;
    if (musicBuf) { const n = ac.createBufferSource(), g = ac.createGain(); n.buffer = musicBuf; n.loop = true; g.gain.value = +$('#musicVol').value; n.connect(g).connect(dest); n.start(t0); n.stop(t0 + total + 0.3); music.push(n); }

    let cur = -1, curL = -1, active = null;
    const subs = $('#showSubs').checked;
    await new Promise(resolve => {
      const tick = async () => {
        const t = ac.currentTime - t0;
        if (t >= total || stopped) return resolve();
        const kl = Math.max(0, lines.findIndex(l => t < l.start + l.dur));
        if (kl !== curL) {   // giọng đọc chạy theo câu, độc lập với việc đổi cảnh
          curL = kl; const va = voiceEls[lines[kl].i]; if (va) { va._live = true; va.currentTime = 0; va.playbackRate = voiceRate(lines[kl].i); va.play().catch(() => { }); }
        }
        const k = Math.max(0, segs.findIndex(s => t < s.start + s.dur));
        if (k !== cur) {
          cur = k; const s = segs[k], v = vids[s.clip];
          const continuing = active === v && !s.jump;
          if (!continuing) { if (active && active !== v) active.pause(); v._live = true; v.currentTime = s.clipStart; v.play().catch(() => { }); active = v; }
          else if (v.paused) v.play().catch(() => { });
          v.playbackRate = s.vrate;
          // chuẩn bị trước clip của câu tiếp theo
          const nx = segs[k + 1]; if (nx && nx.clip !== s.clip) vids[nx.clip].currentTime = nx.clipStart;
          setStatus(`${record ? 'Đang xuất' : 'Đang xem trước'}... ${sceneMode() ? 'cảnh' : 'câu'} ${k + 1}/${segs.length} <progress value="${t}" max="${total}"></progress>`);
        }
        if (active && active.readyState >= 2) drawCover(ctx, active, W, H);
        if (subs) drawSub(ctx, lines[curL].text, W, H);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    if (rec) { await new Promise(r => setTimeout(r, 300)); rec.stop(); await done; }
    vids.forEach(v => v.pause()); voiceEls.forEach(a => a && a.pause()); music.forEach(n => { try { n.stop(); } catch { } });
    if (!record || stopped) { setStatus(stopped ? 'Đã dừng.' : '✅ Xem trước xong. Ưng rồi thì bấm Xuất video.'); return; }
    const type = (rec.mimeType || mime || 'video/webm').split(';')[0];
    const blob = new Blob(chunks, { type }); const url = URL.createObjectURL(blob);
    const ext = type.includes('mp4') ? 'mp4' : 'webm';
    $('#output').innerHTML = `<video class="preview" controls playsinline src="${url}"></video>
      <a href="${url}" download="video-aff-${Date.now()}.${ext}"><button class="big">⬇️ Tải video (${ext.toUpperCase()}, ${(blob.size / 1e6).toFixed(1)} MB)</button></a>
      ${ext === 'webm' ? '<p class="hint">Trình duyệt này chỉ xuất được WebM. TikTok vẫn nhận WebM; muốn MP4 thì xuất bằng Safari/Chrome mới.</p>' : ''}
      <p class="hint">Trên iPhone: mở video → nút Chia sẻ → Lưu video.</p>`;
    setStatus('✅ Xong, ' + total.toFixed(1) + ' giây'); cv.classList.add('hidden');
  } catch (e) { setStatus('❌ Lỗi: ' + esc(e.message)); console.error(e); }
  finally { vids.forEach(v => { v.pause(); v.remove(); }); playing = null; btns.forEach(b => b.disabled = false); $('#btnStopPreview').classList.add('hidden'); }
}
$('#btnPreview').onclick = () => runTimeline(false);
$('#btnRender').onclick = () => runTimeline(true);
$('#btnStopPreview').onclick = () => playing && playing.stop();
// chế độ nhanh: nối clip theo thứ tự rồi xem trước luôn (1 nút)
$('#btnQuick').onclick = () => {
  if (!S.script.length) return toast('Chưa có lời (bước 2)');
  if (!S.clips.length) return toast('Chọn clip đã quay trước');
  ensureScenes(); assignByOrder(true);
  renderAssign(); $('#step5').scrollIntoView({ behavior: 'smooth' }); runTimeline(false);
};

/* ---------- làm lại từ đầu (giữ cài đặt, key) ---------- */
$('#btnReset').onclick = () => {
  if (!confirm('Làm lại từ đầu?\n\nSẽ xoá: video đối thủ, lời thoại, giọng đọc đã tạo, clip đã thêm, nhạc nền và video đã xuất.\nGiữ nguyên: API key, giọng đọc, tốc độ, chất lượng và các cài đặt khác.')) return;
  if (playing) playing.stop();
  const urls = [...S.voices.map(v => v?.url), ...S.clips.map(c => c?.url), $('#srcPreview').src].filter(u => u && u.startsWith('blob:'));
  $('#output a[href^="blob:"]') && urls.push($('#output a').href);
  urls.forEach(u => { try { URL.revokeObjectURL(u); } catch { } });
  Object.values(thumbVids).forEach(p => p.then(v => v.remove?.()).catch(() => { }));
  Object.keys(thumbVids).forEach(k => delete thumbVids[k]);
  Object.assign(S, { srcFile: null, srcDur: 0, srcUrl: '', transcript: [], script: [], voices: [], clips: [], assign: [], clipStart: [], music: null, srcCuts: [], scenes: [], scenesAuto: true, scenesTotal: 0 });
  $('#srcCutInfo').textContent = '';
  const v = $('#srcPreview'); v.pause(); v.removeAttribute('src'); v.load(); v.classList.add('hidden');
  ['#srcVideo', '#clipFiles', '#musicFile'].forEach(id => { const el = $(id); if (el) el.value = ''; });
  ['#srcUrl', '#manualText', '#productName', '#productNote', '#pasteJson'].forEach(id => { const el = $(id); if (el) el.value = ''; });
  ['#output', '#renderStatus', '#clipStatus'].forEach(id => { const el = $(id); if (el) el.innerHTML = ''; });
  $('#canvas').classList.add('hidden');
  save(); renderAll();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  toast('Đã xoá bài đang làm. Cài đặt và key vẫn giữ nguyên.');
};


/* ---------- credit ElevenLabs còn lại ---------- */
async function refreshCredits() {
  const el = $('#credits'), key = S.settings.eleven;
  if (!key) { el.textContent = ''; return; }
  try {
    const r = await fetch('https://api.elevenlabs.io/v1/user/subscription', { headers: { 'xi-api-key': key } });
    if (r.status === 401 || r.status === 403) { el.innerHTML = '⚠️ Không xem được credit: key chưa bật quyền <b>User → Read</b> trên ElevenLabs.'; return; }
    if (!r.ok) throw new Error(r.status);
    const j = await r.json(), left = Math.max(0, j.character_limit - j.character_count);
    const reset = j.next_character_count_reset_unix ? new Date(j.next_character_count_reset_unix * 1000).toLocaleDateString('vi-VN') : '';
    const low = left < j.character_limit * 0.1;
    el.innerHTML = `🔊 ElevenLabs: còn <b style="color:${low ? '#ff7b7b' : '#eee'}">${left.toLocaleString('vi-VN')}</b> / ${j.character_limit.toLocaleString('vi-VN')} credit` +
      ` (gói ${esc(j.tier)})${reset ? ' · làm mới ngày ' + reset : ''} <button class="sm ghost" id="btnCredits">↻</button>`;
  } catch (e) { el.innerHTML = 'Không xem được credit ElevenLabs (' + esc(e.message) + ') <button class="sm ghost" id="btnCredits">↻</button>'; }
}
$('#credits').addEventListener('click', e => { if (e.target.id === 'btnCredits') refreshCredits(); });
function ttsCostHint() {
  const n = S.script.reduce((a, l) => a + l.text.length, 0);
  $('#ttsCost').textContent = n ? `Đọc tất cả tốn khoảng ${n.toLocaleString('vi-VN')} credit (mỗi ký tự 1 credit; Flash rẻ hơn tuỳ gói).` : '';
}

/* ---------- đăng nhập Google (dùng chung với Weekly Hours) & đồng bộ cài đặt ---------- */
// Cài đặt lưu ở users/{uid}/data/editor, cùng chỗ với dữ liệu Weekly Hours; quy tắc Firestore chỉ cho chính chủ đọc/ghi.
const cloud = { doc: null, user: null, t: null, applying: false };
function cloudSave() {
  if (!cloud.doc || cloud.applying) return;
  clearTimeout(cloud.t);
  cloud.t = setTimeout(() => {
    const st = { ...S.settings };
    if (!(st.syncKeys ?? true)) { delete st.eleven; delete st.claude; }   // không đồng bộ key nếu tắt
    const json = JSON.stringify(st); if (json === cloud.last) return; cloud.last = json;
    cloud.doc.set({ settings: st, updatedAt: Date.now() }).catch(e => setAcct('Không lưu lên tài khoản được (' + (e.code || 'lỗi') + ')'));
  }, 800);
}
function setAcct(html) { $('#acct').innerHTML = html; }
function initCloud() {
  const cfg = window.FIREBASE_CONFIG;
  if (!cfg || !window.firebase) { setAcct('Chỉ lưu trên trình duyệt này.'); return; }
  try { if (!firebase.apps.length) firebase.initializeApp(cfg); } catch { setAcct('Không kết nối được tài khoản.'); return; }
  const auth = firebase.auth();
  auth.onAuthStateChanged(async u => {
    cloud.user = u; cloud.doc = null;
    if (!u) { setAcct('Chưa đăng nhập, cài đặt chỉ lưu trên máy này. <button class="sm" id="btnLogin">Đăng nhập Google</button>'); return; }
    setAcct(`☁️ ${esc(u.email || 'Đã đăng nhập')} · cài đặt đồng bộ mọi máy <button class="sm ghost" id="btnLogout">Đăng xuất</button>`);
    const ref = firebase.firestore().collection('users').doc(u.uid).collection('data').doc('editor');
    try {
      const sn = await ref.get(); cloud.doc = ref;
      if (sn.exists) {
        const remote = sn.data().settings || {};
        // key chỉ có trên máy này mà chưa đồng bộ thì giữ lại
        cloud.applying = true; S.settings = { ...remote, eleven: remote.eleven || S.settings.eleven || '', claude: remote.claude || S.settings.claude || '' };
        save(); applySettings(); renderAll(); updateQualityHint(); cloud.applying = false; refreshCredits();
        toast('Đã tải cài đặt từ tài khoản');
      }
      cloudSave();   // đẩy cài đặt hiện tại lên (lần đầu đăng nhập)
    } catch (e) { setAcct('Không đọc được cài đặt trên tài khoản (' + esc(e.code || 'lỗi') + ')'); }
  });
  $('#acct').addEventListener('click', async e => {
    if (e.target.id === 'btnLogin') { try { await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()); } catch (er) { toast('Không đăng nhập được (' + (er.code || 'lỗi') + ')'); } }
    if (e.target.id === 'btnLogout') { await auth.signOut(); }
  });
}
$('#syncKeys').onchange = e => { S.settings.syncKeys = e.target.checked; save(); };

/* ---------- khởi động ---------- */
function renderAll() { renderEmbed(); renderCutInfo(); renderSrc(); renderScript(); renderVoices(); ttsCostHint(); renderShots(); renderClips(); renderAssign(); }
load(); applySettings();
renderAll(); updateQualityHint(); initCloud(); refreshCredits();
window.__S = S; // để kiểm tra
