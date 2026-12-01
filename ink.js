'use strict';
/* 손글씨 추출·애니메이션 계산 (화면과 무관한 순수 계산. 브라우저와 Node 에서 모두 동작)
 *
 * 흐름: 사진(RGBA) → 밝기 → 조명 보정(종이 얼룩·그림자 제거) → 잉크 진하기(alpha)
 *       → 잡티 제거 → 글씨 영역 자르기 → 글자 덩어리(components) 찾기 → 읽는 순서로 "나타나는 시각" 계산
 */
(function (root) {
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function grayOf(rgba, n) {
    const g = new Float32Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
    return g;
  }

  // 상자 흐림(가로·세로 분리, 가장자리는 끝 값 반복)
  function boxBlur(src, w, h, r) {
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h), d = 2 * r + 1;
    for (let y = 0; y < h; y++) {
      const o = y * w; let s = 0;
      for (let x = -r; x <= r; x++) s += src[o + clamp(x, 0, w - 1)];
      for (let x = 0; x < w; x++) {
        tmp[o + x] = s / d;
        s += src[o + clamp(x + r + 1, 0, w - 1)] - src[o + clamp(x - r, 0, w - 1)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let y = -r; y <= r; y++) s += tmp[clamp(y, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = s / d;
        s += tmp[clamp(y + r + 1, 0, h - 1) * w + x] - tmp[clamp(y - r, 0, h - 1) * w + x];
      }
    }
    return out;
  }

  /* 잉크 진하기(0~255). 종이 밝기를 큰 흐림으로 추정해 나눠 조명 차이를 없앤다. */
  function darkness(rgba, w, h) {
    const n = w * h, g = grayOf(rgba, n);
    const r = Math.max(6, Math.round(Math.min(w, h) / 14));
    const bg = boxBlur(g, w, h, r);
    const d = new Float32Array(n);
    for (let i = 0; i < n; i++) d[i] = clamp(1 - g[i] / Math.max(bg[i], 40), 0, 1);
    return d;
  }

  /* sens(0~100): 클수록 옅은 글씨도 잡는다. */
  function thresholdOf(sens) { return 0.45 * (1 - sens / 100) + 0.05; }

  /* 8방향 연결 덩어리 찾기. 반환: labels(Int32Array, 0=없음), comps[{id,minx,maxx,miny,maxy,area}] */
  function label(mask, w, h) {
    const labels = new Int32Array(w * h), comps = [], stack = new Int32Array(w * h);
    let id = 0;
    for (let s = 0; s < w * h; s++) {
      if (!mask[s] || labels[s]) continue;
      id++;
      const c = { id, minx: w, maxx: 0, miny: h, maxy: 0, area: 0 };
      let sp = 0; stack[sp++] = s; labels[s] = id;
      while (sp) {
        const p = stack[--sp], x = p % w, y = (p - x) / w;
        c.area++;
        if (x < c.minx) c.minx = x; if (x > c.maxx) c.maxx = x;
        if (y < c.miny) c.miny = y; if (y > c.maxy) c.maxy = y;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= w) continue;
            const q = yy * w + xx;
            if (mask[q] && !labels[q]) { labels[q] = id; stack[sp++] = q; }
          }
        }
      }
      comps.push(c);
    }
    return { labels, comps };
  }

  // 마스크를 r 만큼 부풀림(떨어진 획 묶기용)
  function dilate(mask, w, h, r) {
    const f = new Float32Array(w * h);
    for (let i = 0; i < f.length; i++) f[i] = mask[i] ? 1 : 0;
    const b = boxBlur(f, w, h, r), out = new Uint8Array(w * h);
    for (let i = 0; i < out.length; i++) out[i] = b[i] > 0 ? 1 : 0;
    return out;
  }

  /* 사진 → 글씨만 남긴 결과
   * opts: sens(0~100, 기본 55), minArea(잡티 기준 픽셀, 기본 자동), pad(여백 비율, 기본 0.06), joinGap(획 묶기 거리, 기본 자동)
   * 반환: { w, h, alpha(Uint8Array 0~255), labels(Int32Array), comps, lines, empty } */
  function extractInk(rgba, w, h, opts) {
    opts = opts || {};
    const sens = opts.sens == null ? 55 : opts.sens;
    const thr = thresholdOf(sens);
    const d = darkness(rgba, w, h), n = w * h;
    const lo = thr * 0.6, span = thr * 0.8;
    const alpha = new Uint8Array(n), mask = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const a = clamp((d[i] - lo) / span, 0, 1);
      alpha[i] = Math.round(a * 255);
      mask[i] = a >= 0.5 ? 1 : 0;
    }
    // 이력 문턱(hysteresis): 옅은 획 조각은 "확실한 잉크"와 이어져 있을 때만 살린다 → 연한 글씨가 끊겨 사라지지 않음
    const weak = new Uint8Array(n);
    for (let i = 0; i < n; i++) weak[i] = alpha[i] > 0 ? 1 : 0;
    const wl = label(weak, w, h), strong = new Uint8Array(wl.comps.length + 1);
    for (let i = 0; i < n; i++) if (mask[i]) strong[wl.labels[i]] = 1;
    for (let i = 0; i < n; i++) {
      if (weak[i] && strong[wl.labels[i]]) mask[i] = 1; else { mask[i] = 0; alpha[i] = 0; }
    }
    // 글씨 획 묶기: 부풀린 마스크로 덩어리를 찾고, 실제 글씨 픽셀에 그 번호를 붙인다
    const gap = opts.joinGap == null ? Math.max(2, Math.round(Math.min(w, h) / 260)) : opts.joinGap;
    const big = dilate(mask, w, h, gap);
    const lab = label(big, w, h);
    const minArea = opts.minArea == null ? Math.max(10, Math.round(n / 40000)) : opts.minArea;
    const stat = lab.comps.map(c => ({ id: c.id, minx: w, maxx: 0, miny: h, maxy: 0, area: 0 }));
    for (let i = 0; i < n; i++) {
      if (!mask[i]) continue;
      const s = stat[lab.labels[i] - 1], x = i % w, y = (i - x) / w;
      s.area++;
      if (x < s.minx) s.minx = x; if (x > s.maxx) s.maxx = x;
      if (y < s.miny) s.miny = y; if (y > s.maxy) s.maxy = y;
    }
    const keep = new Uint8Array(stat.length + 1);
    for (const s of stat) {
      if (s.area < minArea) continue; // 잡티
      const bw = s.maxx - s.minx + 1, bh = s.maxy - s.miny + 1;
      if ((bw > 0.9 * w || bh > 0.9 * h) && s.area / (bw * bh) < 0.08) continue; // 종이 테두리·긴 선
      keep[s.id] = 1;
    }
    // 남긴 덩어리의 범위
    let minx = w, maxx = -1, miny = h, maxy = -1;
    for (let i = 0; i < n; i++) {
      if (alpha[i] === 0) continue;
      const k = lab.labels[i];
      if (!k || !keep[k]) { alpha[i] = 0; continue; }
      const x = i % w, y = (i - x) / w;
      if (x < minx) minx = x; if (x > maxx) maxx = x;
      if (y < miny) miny = y; if (y > maxy) maxy = y;
    }
    if (maxx < 0) return { w: 1, h: 1, alpha: new Uint8Array(1), labels: new Int32Array(1), comps: [], lines: [], empty: true };
    const pad = Math.round(Math.max(maxx - minx, maxy - miny) * (opts.pad == null ? 0.06 : opts.pad)) + 2;
    const x0 = Math.max(0, minx - pad), y0 = Math.max(0, miny - pad);
    const x1 = Math.min(w - 1, maxx + pad), y1 = Math.min(h - 1, maxy + pad);
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
    const oa = new Uint8Array(cw * ch), ol = new Int32Array(cw * ch);
    const remap = new Int32Array(stat.length + 1);
    const comps = [];
    for (const s of stat) {
      if (!keep[s.id]) continue;
      comps.push({ id: comps.length + 1, minx: s.minx - x0, maxx: s.maxx - x0, miny: s.miny - y0, maxy: s.maxy - y0, area: s.area });
      remap[s.id] = comps.length;
    }
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const si = (y + y0) * w + (x + x0), di = y * cw + x;
        if (alpha[si]) { oa[di] = alpha[si]; ol[di] = remap[lab.labels[si]]; }
      }
    }
    return { w: cw, h: ch, alpha: oa, labels: ol, comps, lines: orderComps(comps), empty: false };
  }

  /* 읽는 순서(줄 위→아래, 줄 안에서 왼→오). 반환: lines = [[comp 번호...], ...] (comp.id 기준) */
  function orderComps(comps) {
    if (!comps.length) return [];
    const hs = comps.map(c => c.maxy - c.miny + 1).sort((a, b) => a - b);
    const med = hs[Math.floor(hs.length / 2)];
    const byY = comps.slice().sort((a, b) => (a.miny + a.maxy) - (b.miny + b.maxy));
    const lines = [];
    for (const c of byY) {
      const cy = (c.miny + c.maxy) / 2;
      let hit = null;
      for (const L of lines) if (Math.abs(cy - L.cy) <= med * 0.7) { hit = L; break; }
      if (!hit) { hit = { cy, items: [] }; lines.push(hit); }
      hit.items.push(c);
      hit.cy = hit.items.reduce((s, q) => s + (q.miny + q.maxy) / 2, 0) / hit.items.length;
    }
    lines.sort((a, b) => a.cy - b.cy);
    return lines.map(L => L.items.sort((a, b) => a.minx - b.minx).map(c => c.id));
  }

  /* 애니메이션 시간표.
   * mode: 'pen'(글자 덩어리를 차례로 쓰듯) | 'line'(한 줄씩 쓸어 나타남) | 'fade'(차례로 번지듯)
   * 반환: tpix(Float32Array: 각 픽셀이 나타나는 시각 0~1), soft(번지는 폭), segs(펜 위치 계산용) */
  function buildTimeline(res, mode) {
    const { w, h, alpha, labels, comps, lines } = res;
    const tpix = new Float32Array(w * h), segs = [];
    const byId = {}; comps.forEach(c => { byId[c.id] = c; });
    if (mode === 'line') {
      const widths = lines.map(L => {
        const a = Math.min(...L.map(i => byId[i].minx)), b = Math.max(...L.map(i => byId[i].maxx));
        return { a, b, w: b - a + 1 };
      });
      const total = widths.reduce((s, q) => s + q.w + 20, 0);
      let t = 0; const lineStart = [];
      lines.forEach((L, k) => {
        const dur = widths[k].w / total; lineStart.push({ t0: t, dur, a: widths[k].a, w: widths[k].w, ids: new Set(L) });
        t += (widths[k].w + 20) / total;
      });
      const idLine = {}; lineStart.forEach((q, k) => q.ids.forEach(i => { idLine[i] = k; }));
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x; if (!alpha[i]) continue;
        const q = lineStart[idLine[labels[i]]];
        tpix[i] = q.t0 + q.dur * ((x - q.a) / q.w);
      }
      lineStart.forEach(q => segs.push({ t0: q.t0, dur: q.dur, minx: q.a, w: q.w, ids: q.ids }));
      return { tpix, soft: 0.004, segs, mode };
    }
    const order = []; lines.forEach(L => L.forEach(i => order.push(byId[i])));
    const wt = order.map(c => (mode === 'fade' ? 1 : Math.max(c.maxx - c.minx + 1, 6)) + (mode === 'fade' ? 0 : 4));
    const total = wt.reduce((s, v) => s + v, 0);
    let t = 0; const start = {};
    order.forEach((c, k) => {
      const dur = (mode === 'fade' ? wt[k] : wt[k] - 4) / total;
      start[c.id] = { t0: t, dur, minx: c.minx, w: c.maxx - c.minx + 1 };
      segs.push({ t0: t, dur, minx: c.minx, w: c.maxx - c.minx + 1, ids: new Set([c.id]) });
      t += wt[k] / total;
    });
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!alpha[i]) continue;
      const s = start[labels[i]];
      tpix[i] = mode === 'fade' ? s.t0 : s.t0 + s.dur * ((x - s.minx) / s.w);
    }
    return { tpix, soft: mode === 'fade' ? 0.12 : 0.004, segs, mode };
  }

  // 시각 p(0~1)에서의 펜 끝 위치(없으면 null). 'fade' 는 펜이 없다.
  function penAt(res, tl, p) {
    if (tl.mode === 'fade') return null;
    const seg = tl.segs.find(s => p >= s.t0 && p < s.t0 + s.dur);
    if (!seg) return null;
    const x = Math.round(seg.minx + clamp((p - seg.t0) / seg.dur, 0, 1) * (seg.w - 1));
    if (x < 0 || x >= res.w) return null;
    let sum = 0, cnt = 0;
    for (let y = 0; y < res.h; y++) {
      const i = y * res.w + x;
      if (res.alpha[i] > 127 && seg.ids.has(res.labels[i])) { sum += y; cnt++; }
    }
    return cnt ? { x, y: sum / cnt } : null;
  }

  /* 한 장면을 RGBA 로 그린다.
   * style: { ink:[r,g,b], bg:[r,g,b] 또는 null(투명) }, out: Uint8ClampedArray(w*h*4) */
  function renderRGBA(res, tl, p, style, out) {
    const { w, h, alpha } = res, n = w * h, ink = style.ink, bg = style.bg;
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      let a = 0;
      if (alpha[i]) a = (alpha[i] / 255) * clamp((p - tl.tpix[i]) / tl.soft, 0, 1);
      if (bg) {
        out[j] = bg[0] + (ink[0] - bg[0]) * a; out[j + 1] = bg[1] + (ink[1] - bg[1]) * a;
        out[j + 2] = bg[2] + (ink[2] - bg[2]) * a; out[j + 3] = 255;
      } else {
        out[j] = ink[0]; out[j + 1] = ink[1]; out[j + 2] = ink[2]; out[j + 3] = Math.round(a * 255);
      }
    }
  }

  /* GIF 용 색 번호 장면. 배경이 있으면 16단계 번짐 색(0=배경 … 15=잉크), 투명이면 0=투명·1=잉크. */
  function renderIndexed(res, tl, p, transparent, out) {
    const { w, h, alpha } = res, n = w * h;
    for (let i = 0; i < n; i++) {
      let a = 0;
      if (alpha[i]) a = (alpha[i] / 255) * clamp((p - tl.tpix[i]) / tl.soft, 0, 1);
      out[i] = transparent ? (a >= 0.5 ? 1 : 0) : Math.round(a * 15);
    }
  }
  function makePalette(style) {
    const ink = style.ink;
    if (!style.bg) return { colors: Uint8Array.from([0, 0, 0, ink[0], ink[1], ink[2], 0, 0, 0, 0, 0, 0]), transparentIndex: 0, size: 4 };
    const c = new Uint8Array(16 * 3);
    for (let k = 0; k < 16; k++) for (let m = 0; m < 3; m++) c[k * 3 + m] = Math.round(style.bg[m] + (ink[m] - style.bg[m]) * (k / 15));
    return { colors: c, transparentIndex: -1, size: 16 };
  }

  const api = { grayOf, boxBlur, darkness, thresholdOf, label, dilate, extractInk, orderComps, buildTimeline, penAt, renderRGBA, renderIndexed, makePalette };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Ink = api;
})(typeof self !== 'undefined' ? self : this);
