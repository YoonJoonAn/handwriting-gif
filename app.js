'use strict';
/* 화면 동작: 사진 불러오기 → 글씨 추출(Ink) → 미리보기 애니메이션 → GIF·영상·PNG 저장(Gif) */
(function () {
  const $ = id => document.getElementById(id);
  const stage = $('stage'), sctx = stage.getContext('2d');
  const state = { src: null, res: null, tl: null, t0: 0, raf: 0, urls: [], busy: false };

  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  function style(forVideo) {
    const m = $('bgMode').value, ink = hex($('ink').value);
    let bg = m === 'white' ? [255, 255, 255] : m === 'paper' ? [250, 246, 235] : m === 'custom' ? hex($('bg').value) : null;
    if (!bg && forVideo) bg = [255, 255, 255];
    return { ink, bg };
  }
  const params = () => ({ sens: +$('sens').value, mode: $('mode').value, dur: +$('dur').value, size: +$('size').value });
  function say(el, text) { $(el).textContent = text || ''; }
  function revokeAll() { state.urls.forEach(u => URL.revokeObjectURL(u)); state.urls = []; }
  function track(blob) { const u = URL.createObjectURL(blob); state.urls.push(u); return u; }

  /* ---------- 사진 불러오기 ---------- */
  async function loadFile(file) {
    if (!file) return;
    say('msg', '사진을 읽는 중…');
    try {
      let bmp;
      try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
      catch (e) { bmp = await createImageBitmap(file); }
      useSource(bmp, bmp.width, bmp.height);
      say('msg', file.name ? file.name : '');
    } catch (e) {
      say('msg', '이 사진은 열 수 없습니다. JPG·PNG 로 저장해서 올려 주세요(아이폰은 설정에서 "가장 호환되는" 형식).');
    }
  }
  function useSource(img, w, h) { state.src = { img, w, h }; $('stepEdit').hidden = false; $('stepSave').hidden = false; drawOrig(); schedule(0); }

  function drawOrig() {
    const o = $('orig'), s = state.src; if (!s) return;
    const k = Math.min(1, 900 / Math.max(s.w, s.h));
    o.width = Math.round(s.w * k); o.height = Math.round(s.h * k);
    o.getContext('2d').drawImage(s.img, 0, 0, o.width, o.height);
  }

  /* ---------- 글씨 추출 ---------- */
  let timer = 0;
  function schedule(ms) { clearTimeout(timer); timer = setTimeout(process, ms == null ? 140 : ms); }
  function process() {
    const s = state.src; if (!s) return;
    const p = params(), k = Math.min(1, p.size / Math.max(s.w, s.h));
    const w = Math.max(1, Math.round(s.w * k)), h = Math.max(1, Math.round(s.h * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const cx = c.getContext('2d', { willReadFrequently: true });
    cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h); cx.drawImage(s.img, 0, 0, w, h);
    const data = cx.getImageData(0, 0, w, h).data;
    const res = Ink.extractInk(data, w, h, { sens: p.sens });
    if (res.empty) {
      state.res = null; sctx.clearRect(0, 0, stage.width, stage.height);
      say('saveMsg', '글씨를 찾지 못했습니다. "글씨 잡는 정도"를 올려 보세요.'); disableSave(true); return;
    }
    say('saveMsg', ''); disableSave(false);
    state.res = res; state.tl = Ink.buildTimeline(res, p.mode);
    stage.width = res.w; stage.height = res.h; state.buf = new ImageData(res.w, res.h);
    restart();
  }
  function disableSave(v) { ['saveGif', 'saveVideo', 'savePng', 'replay'].forEach(i => { $(i).disabled = v; }); }

  /* ---------- 미리보기 ---------- */
  function paint(p) {
    const r = state.res; if (!r) return;
    Ink.renderRGBA(r, state.tl, p, style(false), state.buf.data);
    sctx.putImageData(state.buf, 0, 0);
    drawPen(sctx, r, state.tl, p, style(false).ink);
  }
  function drawPen(ctx, r, tl, p, ink) {
    if (p <= 0 || p >= 1) return;
    const pen = Ink.penAt(r, tl, p); if (!pen) return;
    ctx.fillStyle = `rgb(${ink[0]},${ink[1]},${ink[2]})`;
    ctx.beginPath(); ctx.arc(pen.x, pen.y, Math.max(3, r.h * 0.018), 0, 6.2832); ctx.fill();
  }
  // 기본은 한 번만 재생하고 완성된 글씨에서 멈춘다. "반복 재생"을 켜면 계속 돈다.
  function restart() { cancelAnimationFrame(state.raf); state.t0 = performance.now(); loop(); }
  function loop() {
    const dur = params().dur * 1000, hold = 1200, el = performance.now() - state.t0;
    if ($('repeat').checked) {
      paint(Math.min(1, (el % (dur + hold)) / dur));
      state.raf = requestAnimationFrame(loop);
    } else if (el < dur) {
      paint(el / dur);
      state.raf = requestAnimationFrame(loop);
    } else {
      paint(1); state.raf = 0; // 끝: 더 그리지 않는다
    }
  }
  // 멈춰 있을 때 색·배경만 바뀐 경우: 다시 재생하지 않고 완성 장면만 다시 그린다
  function refresh() { if (state.raf) return; paint(1); }

  /* ---------- 저장: GIF ---------- */
  const tick = () => new Promise(r => setTimeout(r, 0));
  function progress(v) { $('prog').hidden = v == null; $('progBar').style.width = ((v || 0) * 100) + '%'; }
  function showResult(kind, url, name, extra) {
    const box = document.createElement('div'); box.className = 'out';
    box.innerHTML = kind === 'video' ? `<video src="${url}" controls loop muted playsinline></video>` : `<img src="${url}" alt="결과">`;
    const a = document.createElement('a'); a.href = url; a.download = name; a.textContent = `⬇ ${name} 내려받기${extra ? ' (' + extra + ')' : ''}`;
    box.appendChild(a); $('result').prepend(box);
  }
  const mb = n => (n / 1048576 >= 1 ? (n / 1048576).toFixed(1) + 'MB' : Math.round(n / 1024) + 'KB');

  async function saveGif() {
    if (!state.res || state.busy) return; state.busy = true; disableSave(true);
    try {
      const r = state.res, tl = state.tl, p = params(), st = style(false), transparent = !st.bg;
      const fps = 25, n = Math.max(2, Math.round(p.dur * fps));
      const pal = Ink.makePalette(st), g = new Gif.GifWriter(r.w, r.h, pal, 0), idx = new Uint8Array(r.w * r.h);
      const rad = Math.max(3, Math.round(r.h * 0.018)), penIdx = transparent ? 1 : 15;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        Ink.renderIndexed(r, tl, t, transparent, idx);
        const pen = t > 0 && t < 1 ? Ink.penAt(r, tl, t) : null;
        if (pen) for (let y = -rad; y <= rad; y++) for (let x = -rad; x <= rad; x++) {
          if (x * x + y * y > rad * rad) continue;
          const px = Math.round(pen.x) + x, py = Math.round(pen.y) + y;
          if (px >= 0 && py >= 0 && px < r.w && py < r.h) idx[py * r.w + px] = penIdx;
        }
        g.addFrame(idx, i === n - 1 ? 150 : 4); // 4 = 0.04초(25장/초), 마지막 장은 1.5초 멈춤
        progress((i + 1) / n); if (i % 3 === 0) await tick();
      }
      const bytes = g.finish(), blob = new Blob([bytes], { type: 'image/gif' });
      showResult('img', track(blob), 'handwriting.gif', mb(blob.size) + (transparent ? ', 투명 배경' : ''));
      say('saveMsg', `GIF 완성 (${r.w}×${r.h}, ${n}장, ${mb(blob.size)})`);
    } catch (e) { say('saveMsg', 'GIF 를 만들지 못했습니다: ' + e.message); }
    progress(null); state.busy = false; disableSave(false);
  }

  /* ---------- 저장: 영상 ---------- */
  function pickMime() {
    if (typeof MediaRecorder === 'undefined') return null;
    return ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m)) || null;
  }
  async function saveVideo() {
    if (!state.res || state.busy) return;
    const mime = pickMime();
    if (!mime) { say('saveMsg', '이 브라우저는 영상 저장을 지원하지 않습니다. GIF 를 이용해 주세요.'); return; }
    state.busy = true; disableSave(true);
    const r = state.res, tl = state.tl, p = params(), st = style(true);
    const cv = document.createElement('canvas'); cv.width = r.w + (r.w % 2); cv.height = r.h + (r.h % 2);
    const cx = cv.getContext('2d'), buf = new ImageData(r.w, r.h);
    const paintRec = t => {
      cx.fillStyle = `rgb(${st.bg})`; cx.fillRect(0, 0, cv.width, cv.height);
      Ink.renderRGBA(r, tl, t, st, buf.data);
      const tmp = paintRec.tmp || (paintRec.tmp = document.createElement('canvas'));
      tmp.width = r.w; tmp.height = r.h; tmp.getContext('2d').putImageData(buf, 0, 0);
      cx.drawImage(tmp, 0, 0); drawPen(cx, r, tl, t, st.ink);
    };
    paintRec(0);
    const rec = new MediaRecorder(cv.captureStream(30), { mimeType: mime, videoBitsPerSecond: 4000000 }), chunks = [];
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    const done = new Promise(res => { rec.onstop = res; });
    rec.start(200);
    const dur = p.dur * 1000, total = dur + 1000, t0 = performance.now();
    await new Promise(res => {
      const step = () => {
        const el = performance.now() - t0; paintRec(Math.min(1, el / dur)); progress(Math.min(1, el / total));
        if (el >= total) res(); else requestAnimationFrame(step);
      }; step();
    });
    rec.stop(); await done;
    const type = mime.split(';')[0], ext = type === 'video/mp4' ? 'mp4' : 'webm';
    const blob = new Blob(chunks, { type });
    showResult('video', track(blob), 'handwriting.' + ext, mb(blob.size) + (!style(false).bg ? ', 투명 배경은 흰색으로 저장' : ''));
    say('saveMsg', `영상 완성 (${ext}, ${mb(blob.size)})`);
    progress(null); state.busy = false; disableSave(false);
  }

  /* ---------- 저장: PNG(글씨만, 투명) ---------- */
  function savePng() {
    if (!state.res) return;
    const r = state.res, c = document.createElement('canvas'); c.width = r.w; c.height = r.h;
    const d = new ImageData(r.w, r.h); Ink.renderRGBA(r, Ink.buildTimeline(r, 'fade'), 1, { ink: style(false).ink, bg: null }, d.data);
    c.getContext('2d').putImageData(d, 0, 0);
    c.toBlob(b => { showResult('img', track(b), 'handwriting.png', mb(b.size) + ', 투명 배경'); say('saveMsg', '글씨만 남긴 PNG 완성'); }, 'image/png');
  }

  /* ---------- 샘플(사진이 없을 때) ---------- */
  function makeSample() {
    const w = 1200, h = 800, c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#f4efe1'); g.addColorStop(1, '#cfc9b8');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.strokeStyle = 'rgba(120,150,210,.35)'; x.lineWidth = 2;
    for (let y = 120; y < h; y += 90) { x.beginPath(); x.moveTo(0, y); x.lineTo(w, y); x.stroke(); }
    x.save(); x.translate(80, 250); x.rotate(-0.03);
    x.fillStyle = '#1b2a6b'; x.font = '110px "Nanum Pen Script","Segoe Script","Malgun Gothic",cursive';
    x.fillText('안녕하세요!', 0, 0); x.fillText('손글씨 Hello', 20, 150); x.fillText('2026 ✿', 40, 300);
    x.restore();
    const im = x.getImageData(0, 0, w, h), d = im.data; let s = 11;
    for (let i = 0; i < d.length; i += 4) { s = (s * 1103515245 + 12345) & 0x7fffffff; const n = (s / 0x7fffffff - 0.5) * 14; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    x.putImageData(im, 0, 0);
    const v = x.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, w * 0.7); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.35)');
    x.fillStyle = v; x.fillRect(0, 0, w, h);
    useSource(c, w, h); say('msg', '샘플 사진(가짜)으로 시험 중입니다.');
  }

  /* ---------- 연결 ---------- */
  function bind() {
    $('oSens').textContent = $('sens').value; $('oDur').textContent = $('dur').value + '초';
    $('file').addEventListener('change', e => loadFile(e.target.files[0]));
    const drop = $('drop');
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', e => loadFile(e.dataTransfer.files[0]));
    $('sample').addEventListener('click', makeSample);
    $('sens').addEventListener('input', () => { $('oSens').textContent = $('sens').value; schedule(); });
    $('size').addEventListener('change', () => schedule(0));
    $('mode').addEventListener('change', () => { if (state.res) { state.tl = Ink.buildTimeline(state.res, params().mode); restart(); } });
    $('dur').addEventListener('input', () => { $('oDur').textContent = $('dur').value + '초'; restart(); });
    $('ink').addEventListener('input', refresh);
    $('bgMode').addEventListener('change', () => { $('bg').hidden = $('bgMode').value !== 'custom'; refresh(); });
    $('bg').addEventListener('input', refresh);
    $('repeat').addEventListener('change', () => { if ($('repeat').checked) restart(); });
    $('replay').addEventListener('click', restart);
    $('showOrig').addEventListener('change', e => { $('orig').hidden = !e.target.checked; });
    $('saveGif').addEventListener('click', saveGif);
    $('saveVideo').addEventListener('click', saveVideo);
    $('savePng').addEventListener('click', savePng);
    window.addEventListener('beforeunload', revokeAll);
    // 작은 시험용 연결: 개발 중 화면 시험에서 사용
    window.__app = { state, process, saveGif };
  }
  bind();
})();
