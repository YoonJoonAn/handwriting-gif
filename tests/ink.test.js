'use strict';
// 글씨 추출·시간표 시험: 가짜 사진(어두운 그림자 + 종이 잡티 + 글씨 획)으로 확인한다.
const test = require('node:test');
const assert = require('node:assert/strict');
const Ink = require('../ink.js');

function fakePhoto(w, h, strokes, opt) {
  opt = opt || {};
  const rgba = new Uint8ClampedArray(w * h * 4); let seed = 3;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const shade = 235 - 70 * (x / w) * (opt.shadow == null ? 1 : opt.shadow); // 오른쪽으로 갈수록 어두운 종이(조명 차이)
    const v = shade + (rnd() - 0.5) * 10;
    rgba[i] = v; rgba[i + 1] = v - 4; rgba[i + 2] = v - 14; rgba[i + 3] = 255;
  }
  for (const [x0, y0, x1, y1, t] of strokes) { // 두께 t 의 선
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
    for (let s = 0; s <= steps; s++) {
      const cx = x0 + (x1 - x0) * s / steps, cy = y0 + (y1 - y0) * s / steps;
      for (let dy = -t; dy <= t; dy++) for (let dx = -t; dx <= t; dx++) {
        if (dx * dx + dy * dy > t * t) continue;
        const x = Math.round(cx + dx), y = Math.round(cy + dy);
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const i = (y * w + x) * 4; const f = (rgba[i] / 235); // 종이 밝기에 비례해 어두워지게(조명 아래 같은 잉크)
        rgba[i] = 30 * f; rgba[i + 1] = 40 * f; rgba[i + 2] = 90 * f;
      }
    }
  }
  return rgba;
}

// 두 줄: 윗줄 글자 3개, 아랫줄 글자 2개 (일부러 좌우 위치를 섞어 둠)
const STROKES = [
  [60, 60, 100, 60, 3], [60, 60, 60, 100, 3],       // 윗줄 첫 글자
  [160, 60, 200, 100, 3], [200, 60, 160, 100, 3],   // 윗줄 둘째
  [300, 60, 340, 60, 3], [320, 60, 320, 100, 3],    // 윗줄 셋째
  [80, 190, 120, 190, 3], [80, 190, 80, 230, 3],    // 아랫줄 첫째
  [220, 190, 260, 230, 3]                            // 아랫줄 둘째
];
const W = 400, H = 300;

test('조명 차이가 있어도 글씨만 남고 종이 바탕은 사라진다', () => {
  const r = Ink.extractInk(fakePhoto(W, H, STROKES), W, H, { sens: 55 });
  assert.equal(r.empty, false);
  // 자른 영역은 글씨 범위 + 여백이므로 원본보다 작다
  assert.ok(r.w < W && r.h < H, `자르기 실패 ${r.w}x${r.h}`);
  let ink = 0; for (const a of r.alpha) if (a > 127) ink++;
  const ratio = ink / (r.w * r.h);
  assert.ok(ratio > 0.01 && ratio < 0.25, `글씨 비율 이상: ${ratio}`);
});

test('글자 덩어리 5개를 찾고, 읽는 순서는 윗줄 → 아랫줄, 왼쪽 → 오른쪽', () => {
  const r = Ink.extractInk(fakePhoto(W, H, STROKES), W, H, { sens: 55 });
  assert.equal(r.comps.length, 5);
  assert.equal(r.lines.length, 2);
  assert.equal(r.lines[0].length, 3); assert.equal(r.lines[1].length, 2);
  const byId = {}; r.comps.forEach(c => { byId[c.id] = c; });
  for (const L of r.lines) for (let k = 1; k < L.length; k++) assert.ok(byId[L[k]].minx > byId[L[k - 1]].minx);
});

test('종이 잡티(작은 점)는 지워진다', () => {
  const photo = fakePhoto(W, H, STROKES.concat([[30, 280, 31, 280, 1], [370, 20, 371, 21, 1]]));
  const r = Ink.extractInk(photo, W, H, { sens: 55 });
  assert.equal(r.comps.length, 5);
});

test('감도를 높이면 옅은 글씨도 잡힌다', () => {
  const photo = fakePhoto(W, H, STROKES);
  for (let i = 0; i < W * H; i++) { // 글씨를 연하게 만든다
    const j = i * 4; if (photo[j] < 100) { const v = (235 - 70 * ((i % W) / W)) * 0.72; photo[j] = v; photo[j + 1] = v + 2; photo[j + 2] = v + 18; }
  }
  const lo = Ink.extractInk(photo, W, H, { sens: 10 }), hi = Ink.extractInk(photo, W, H, { sens: 70 });
  assert.ok(hi.comps.length >= lo.comps.length);
  assert.equal(hi.comps.length, 5);
});

test('글씨가 없는 사진은 empty', () => {
  assert.equal(Ink.extractInk(fakePhoto(W, H, []), W, H, { sens: 40 }).empty, true);
});

test('시간표: 모든 방식에서 시각이 0~1 안이고, 펜 방식은 왼쪽 글자가 먼저 나타난다', () => {
  const r = Ink.extractInk(fakePhoto(W, H, STROKES), W, H, { sens: 55 });
  for (const mode of ['pen', 'line', 'fade']) {
    const tl = Ink.buildTimeline(r, mode);
    let mn = 9, mx = -9;
    for (let i = 0; i < r.alpha.length; i++) if (r.alpha[i]) { mn = Math.min(mn, tl.tpix[i]); mx = Math.max(mx, tl.tpix[i]); }
    assert.ok(mn >= 0 && mx <= 1.0001, `${mode}: ${mn}~${mx}`);
  }
  const tl = Ink.buildTimeline(r, 'pen');
  const first = r.comps.find(c => c.id === r.lines[0][0]), second = r.comps.find(c => c.id === r.lines[0][1]);
  const tOf = c => { for (let i = 0; i < r.alpha.length; i++) if (r.labels[i] === c.id && r.alpha[i]) return tl.tpix[i]; };
  assert.ok(tOf(first) < tOf(second));
});

test('장면: 처음엔 글씨가 없고 끝엔 모두 보이며, 투명 배경은 alpha 로 표현된다', () => {
  const r = Ink.extractInk(fakePhoto(W, H, STROKES), W, H, { sens: 55 });
  const tl = Ink.buildTimeline(r, 'pen'), out = new Uint8ClampedArray(r.w * r.h * 4);
  Ink.renderRGBA(r, tl, 0, { ink: [20, 30, 90], bg: [255, 255, 255] }, out);
  assert.ok(out.every((v, i) => i % 4 === 3 || v === 255), '시작 장면은 전부 흰색이어야 함');
  Ink.renderRGBA(r, tl, 1, { ink: [20, 30, 90], bg: null }, out);
  let opaque = 0; for (let i = 3; i < out.length; i += 4) if (out[i] > 200) opaque++;
  assert.ok(opaque > 100);
  const pen = Ink.penAt(r, tl, 0.05);
  assert.ok(pen && pen.x >= 0 && pen.x < r.w);
  assert.equal(Ink.penAt(r, Ink.buildTimeline(r, 'fade'), 0.5), null);
});

test('팔레트: 배경이 있으면 16색, 투명이면 4칸(투명 번호 0)', () => {
  assert.equal(Ink.makePalette({ ink: [0, 0, 0], bg: [255, 255, 255] }).size, 16);
  const t = Ink.makePalette({ ink: [1, 2, 3], bg: null });
  assert.equal(t.transparentIndex, 0); assert.deepEqual(Array.from(t.colors.slice(3, 6)), [1, 2, 3]);
});
