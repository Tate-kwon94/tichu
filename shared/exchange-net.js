/* 교환 망 (UMD) — 손패 전체를 보고 세 장을 한꺼번에 고른다(7단 재료). 정답은 ml/gen-exch-labels.js의 상상 대국.
 *
 * 특징은 전부 0/1이라 은닉층 입력은 "해당 행 더하기"로 끝난다. 후보는 14·13·12 = 2,184가지를 모두 본다.
 *   남는 손패 56 | 남는 손패의 숫자별 장수 13×4 | 다음 자리에게 준 카드 56 | 파트너 56 | 앞 자리 56 | 라지 선언 4
 * 무늬는 서로 바꿔도 같은 패라서 학습 때 무늬를 섞는다. 정보: 내 손패와 공개된 라지 선언만 쓴다. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./tichu-core.js'));
  else root.TichuExchangeNet = factory(root.TichuCore);
}(typeof self !== 'undefined' ? self : this, function (C) {
'use strict';
var DECK = C.makeDeck(), CI = {}, CR = []; DECK.forEach(function (id, i) { CI[id] = i; CR[i] = C.isSpecial(id) ? 0 : C.rankOf(id); });
var O_RC = 56, O_L = 108, O_M = 164, O_R = 220, O_G = 276, O_HUM = 280, NF = 280;   // 사람 자리 표시(7단) 세 칸은 그 칸까지 배운 망에만 있다
function f32(b64) {
  if (typeof Buffer !== 'undefined' && Buffer.from) { var u = Buffer.from(b64, 'base64'); return new Float32Array(u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength)); }
  var s = atob(b64), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return new Float32Array(a.buffer);
}
/* w: { H, H2, S: NF×H, b: H, M: H×H2, c: H2, w: H2 } (b64 float32) */
function create(w) {
  var H = w.H, H2 = w.H2, S = f32(w.S.b64), b = f32(w.b.b64), M = f32(w.M.b64), c = f32(w.c.b64), o = f32(w.w.b64);
  var HF = S.length / H > O_HUM;
  var base = new Float32Array(H), a1 = new Float32Array(H), a2 = new Float32Array(H), a3 = new Float32Array(H), y = new Float32Array(H2);
  function row(d, f, k) { for (var i = 0, p = f * H; i < H; i++) d[i] += k * S[p + i]; }
  function drop(d, ci, rc, at) {                                    // 손에서 카드 하나를 빼서 at 자리에 준다
    row(d, ci, -1); row(d, at + ci, 1); var r = CR[ci];
    if (r) { row(d, O_RC + (r - 2) * 4 + rc[r] - 1, -1); rc[r]--; if (rc[r]) row(d, O_RC + (r - 2) * 4 + rc[r] - 1, 1); }
  }
  function out(h) {
    y.set(c); for (var i = 0; i < H; i++) if (h[i] > 0) for (var j = 0, p = i * H2, v = h[i]; j < H2; j++) y[j] += v * M[p + j];
    for (var j2 = 0, s = 0; j2 < H2; j2++) if (y[j2] > 0) s += y[j2] * o[j2]; return s;
  }
  function all(g, seat, each, hum) {                                   // 모든 교환을 훑는다: each(다음 자리, 파트너, 앞 자리, 점수)
    var h = g.hands[seat], n = h.length, rc = new Array(15).fill(0), i, j, k, cs = h.map(function (x) { return CI[x]; });
    base.set(b); cs.forEach(function (x) { row(base, x, 1); if (CR[x]) rc[CR[x]]++; });
    for (i = 2; i < 15; i++) if (rc[i]) row(base, O_RC + (i - 2) * 4 + rc[i] - 1, 1);
    for (i = 0; i < 4; i++) if (g.tichu[(seat + i) & 3] >= 200) row(base, O_G + i, 1);
    if (HF && hum) for (i = 1; i < 4; i++) if (hum[(seat + i) & 3]) row(base, O_HUM + i - 1, 1);
    for (i = 0; i < n; i++) {
      var r1 = rc.slice(); a1.set(base); drop(a1, cs[i], r1, O_M);
      for (j = 0; j < n; j++) if (j !== i) {
        var r2 = r1.slice(); a2.set(a1); drop(a2, cs[j], r2, O_L);
        for (k = 0; k < n; k++) if (k !== i && k !== j) { a3.set(a2); drop(a3, cs[k], r2.slice(), O_R); each(h[j], h[i], h[k], out(a3)); }
      }
    }
  }
  /* 파트너 약속(kind): 파트너에게는 손의 높은 일반 카드 세 장 중 하나, 또는 봉황·용만 준다.
   * 사람들의 실제 교환 습관이 그렇다. 상대에게 줄 두 장은 망이 자유롭게 고른다. */
  function kindSet(hand) {
    var h = hand.filter(function (c) { return !C.isSpecial(c); }).sort(function (a, b) { return C.rankOf(b) - C.rankOf(a); }), low = h.length ? C.rankOf(h[Math.min(2, h.length - 1)]) : 0, ok = { PH: 1, DR: 1 };
    h.forEach(function (c) { if (C.rankOf(c) >= low) ok[c] = 1; }); return ok;
  }
  function give(g, seat, opt) {
    var ok = opt && opt.kind ? kindSet(g.hands[seat]) : null;
    var bv = -Infinity, x = {}; all(g, seat, function (l, m, r, v) { if (v > bv && (!ok || ok[m])) { bv = v; x[(seat + 1) % 4] = l; x[(seat + 2) % 4] = m; x[(seat + 3) % 4] = r; } }, opt && opt.hum); return x;
  }
  function top(g, seat, n, hum) { var a = []; all(g, seat, function (l, m, r, v) { a.push([l, m, r, v]); }, hum); a.sort(function (p, q) { return q[3] - p[3]; }); return a.slice(0, n); }
  return { give: give, top: top, all: all };
}
return { create: create, NF: NF };
}));
