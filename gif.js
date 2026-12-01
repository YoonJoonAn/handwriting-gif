'use strict';
/* 아주 작은 GIF 인코더(외부 라이브러리 없음). 모든 장면이 같은 색 표(팔레트)를 쓴다.
 * 사용: const g = new GifWriter(w, h, palette); g.addFrame(indices, delayCs, {transparent:true}); const bytes = g.finish(); */
(function (root) {
  function lzw(minCode, px) {
    const clear = 1 << minCode, eoi = clear + 1;
    let codeSize = minCode + 1, next = eoi + 1;
    const out = []; let cur = 0, bits = 0;
    const emit = code => { cur |= code << bits; bits += codeSize; while (bits >= 8) { out.push(cur & 255); cur >>>= 8; bits -= 8; } };
    const bump = () => { if (codeSize < 12 && next > (1 << codeSize) - 1) codeSize++; };
    let dict = new Map();
    emit(clear);
    let prefix = px[0];
    for (let i = 1; i < px.length; i++) {
      const k = px[i], key = prefix * 256 + k, v = dict.get(key);
      if (v !== undefined) { prefix = v; continue; }
      emit(prefix);
      bump();
      if (next < 4096) dict.set(key, next++);
      else { emit(clear); codeSize = minCode + 1; next = eoi + 1; dict = new Map(); }
      prefix = k;
    }
    emit(prefix); bump(); emit(eoi);
    if (bits > 0) out.push(cur & 255);
    return out;
  }

  class GifWriter {
    constructor(w, h, palette, loop) {
      this.w = w; this.h = h; this.bytes = [];
      let size = 2; while (size < palette.size) size <<= 1;
      this.bits = Math.log2(size);
      const b = this.bytes, u16 = v => b.push(v & 255, (v >> 8) & 255);
      for (const ch of 'GIF89a') b.push(ch.charCodeAt(0));
      u16(w); u16(h);
      b.push(0x80 | 0x70 | (this.bits - 1), 0, 0);
      for (let i = 0; i < size * 3; i++) b.push(palette.colors[i] || 0);
      this.transparentIndex = palette.transparentIndex;
      // 반복 재생(0 = 무한)
      b.push(0x21, 0xff, 11); for (const ch of 'NETSCAPE2.0') b.push(ch.charCodeAt(0));
      b.push(3, 1); u16(loop == null ? 0 : loop); b.push(0);
    }
    addFrame(indices, delayCs) {
      const b = this.bytes, u16 = v => b.push(v & 255, (v >> 8) & 255);
      const t = this.transparentIndex >= 0;
      // 처리방식: 투명이면 2("배경으로 되돌림"), 아니면 1("그대로 둠")
      b.push(0x21, 0xf9, 4, ((t ? 2 : 1) << 2) | (t ? 1 : 0));
      u16(Math.max(2, delayCs | 0));
      b.push(t ? this.transparentIndex : 0, 0);
      b.push(0x2c); u16(0); u16(0); u16(this.w); u16(this.h); b.push(0);
      const minCode = Math.max(2, this.bits);
      b.push(minCode);
      const data = lzw(minCode, indices);
      for (let i = 0; i < data.length; i += 255) { const n = Math.min(255, data.length - i); b.push(n); for (let k = 0; k < n; k++) b.push(data[i + k]); }
      b.push(0);
    }
    finish() { this.bytes.push(0x3b); return Uint8Array.from(this.bytes); }
  }

  const api = { GifWriter, lzw };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Gif = api;
})(typeof self !== 'undefined' ? self : this);
