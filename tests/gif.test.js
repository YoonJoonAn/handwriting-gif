'use strict';
// GIF 인코더 시험: 만든 파일을 따로 작성한 해독기로 풀어, 넣은 그림과 같은지 확인한다.
const test = require('node:test');
const assert = require('node:assert/strict');
const { GifWriter } = require('../gif.js');

function decodeLzw(minCode, data, npix) {
  const clear = 1 << minCode, eoi = clear + 1;
  let size = minCode + 1, next = eoi + 1, bitpos = 0, prev = null;
  let table = [];
  const reset = () => { table = []; for (let i = 0; i < clear; i++) table[i] = [i]; table[clear] = []; table[eoi] = []; size = minCode + 1; next = eoi + 1; prev = null; };
  reset();
  const out = [];
  while (out.length < npix) {
    let code = 0;
    for (let i = 0; i < size; i++, bitpos++) code |= ((data[bitpos >> 3] >> (bitpos & 7)) & 1) << i;
    if (code === clear) { reset(); continue; }
    if (code === eoi) break;
    let entry;
    if (prev === null) entry = table[code];
    else {
      entry = table[code] !== undefined ? table[code] : prev.concat(prev[0]);
      table[next++] = prev.concat(entry[0]);
      if (next === (1 << size) && size < 12) size++;
    }
    for (const v of entry) out.push(v);
    prev = entry;
  }
  return out;
}

function parse(bytes) {
  let p = 6;
  const w = bytes[p] | bytes[p + 1] << 8, h = bytes[p + 2] | bytes[p + 3] << 8; p += 4;
  const packed = bytes[p]; p += 3;
  if (packed & 0x80) p += 3 * (1 << ((packed & 7) + 1));
  const frames = []; let delay = 0, trans = -1;
  while (bytes[p] !== 0x3b) {
    if (bytes[p] === 0x21) {
      const label = bytes[p + 1]; p += 2;
      if (label === 0xf9) { const pk = bytes[p + 1]; delay = bytes[p + 2] | bytes[p + 3] << 8; trans = (pk & 1) ? bytes[p + 4] : -1; }
      while (bytes[p] !== 0) p += bytes[p] + 1; p++;
    } else if (bytes[p] === 0x2c) {
      p += 10; const minCode = bytes[p++]; const data = [];
      while (bytes[p] !== 0) { for (let i = 1; i <= bytes[p]; i++) data.push(bytes[p + i]); p += bytes[p] + 1; } p++;
      frames.push({ pix: decodeLzw(minCode, data, w * h), delay, trans });
    } else throw new Error('알 수 없는 블록 ' + bytes[p]);
  }
  return { w, h, frames };
}

function makePalette(n) { const c = new Uint8Array(n * 3); for (let i = 0; i < n; i++) c.set([i * 16 % 256, 255 - i * 16 % 256, i], i * 3); return { colors: c, transparentIndex: -1, size: n }; }

test('무작위에 가까운 그림도 되돌려진다(사전이 가득 차는 크기)', () => {
  const w = 160, h = 120; let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const frames = [0, 1, 2].map(() => Uint8Array.from({ length: w * h }, () => Math.floor(rnd() * 16)));
  const g = new GifWriter(w, h, makePalette(16));
  frames.forEach((f, i) => g.addFrame(f, 4 + i));
  const r = parse(g.finish());
  assert.equal(r.w, w); assert.equal(r.h, h); assert.equal(r.frames.length, 3);
  r.frames.forEach((fr, i) => { assert.deepEqual(Uint8Array.from(fr.pix), frames[i]); assert.equal(fr.delay, 4 + i); });
});

test('단순한 그림(대부분 같은 값)과 2색 투명 팔레트', () => {
  const w = 300, h = 200;
  const f = new Uint8Array(w * h); for (let i = 0; i < 5000; i++) f[i * 11 % (w * h)] = 1;
  const g = new GifWriter(w, h, { colors: Uint8Array.from([0, 0, 0, 20, 30, 90, 0, 0, 0, 0, 0, 0]), transparentIndex: 0, size: 4 });
  g.addFrame(f, 3);
  const r = parse(g.finish());
  assert.deepEqual(Uint8Array.from(r.frames[0].pix), f);
  assert.equal(r.frames[0].trans, 0);
});

test('1x1 같은 아주 작은 그림', () => {
  const g = new GifWriter(1, 1, makePalette(4));
  g.addFrame(Uint8Array.from([2]), 5);
  assert.deepEqual(parse(g.finish()).frames[0].pix, [2]);
});
