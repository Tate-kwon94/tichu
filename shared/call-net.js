/* 스몰 티츄 선언 망 (UMD) — "지금 부르면 안 부를 때보다 몇 점 나은가"를 바로 답한다(7단).
 * 정답은 ml/gen-call-labels.js: 같은 판을 부른 쪽과 안 부른 쪽으로 갈라 끝까지 둔 점수차. 운은 많은 판에서 평균으로 지워진다.
 * 정보: 내 손패, 내가 주고받은 교환 카드, 공개된 것(나온 카드·장수·선언·바닥)만 쓴다. 남의 손패는 "아직 안 나온 카드 집합"을 셀 때만 본다.
 * 7단은 이 답과 64판 상상(foresee.js)을 섞어 정한다: BLEND[0] + BLEND[1]×망 + BLEND[2]×상상 > 0. 상상 쪽에서 보면 넘어야 할 점수가 패마다 달라지는 것이라 margin()으로 넘긴다.
 * 특징은 전부 0/1. rec()가 만든 36바이트를 feats()가 번호로 편다(학습 쪽 ml/train_call.py와 같은 규칙). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./tichu-core.js'));
  else root.TichuCallNet = factory(root.TichuCore);
}(typeof self !== 'undefined' ? self : this, function (C) {
'use strict';
var DECK = C.makeDeck(), CI = {}, CR = []; DECK.forEach(function (id, i) { CI[id] = i; CR[i] = C.isSpecial(id) ? 0 : C.rankOf(id); });
/* 손패 14 | 준 카드 3 | 받은 카드 3 | 나온 카드 비트 7 | 장수 3 | 선언 3(0·1 스몰·2 라지) | 바닥 주인 1(0 없음, 1~3) | 바닥 숫자 1 | 바닥 장수 1  (모두 다음 자리·파트너·앞 자리 순) + 사람 자리 비트 1 = 37 */
var NB = 37, O_RC = 56, O_GV = 108, O_RV = 276, O_SEEN = 444, O_CNT = 500, O_T = 545, O_OWN = 551, O_CR = 555, O_CL = 571, O_HUM = 586, NF = 589;
var BLEND = [-5.95, 0.70, 0.30], LO = 0.10;   // LO: 1등 확률이 이보다 낮은 손패는 따져 보지도 않는다 (둘 다 측정으로 정해 동결)
function rec(g, seat, hum) {
  var r = new Uint8Array(NB), i, d, s, h = g.hands[seat], gv = g.exchangeGive[seat] || {}, rv = g.exchangeReceived[seat] || [], live = new Uint8Array(56);
  for (i = 0; i < 14; i++) r[i] = i < h.length ? CI[h[i]] : 255;
  for (s = 0; s < 4; s++) for (i = 0; i < g.hands[s].length; i++) live[CI[g.hands[s][i]]] = 1;
  for (d = 1; d < 4; d++) {
    s = (seat + d) & 3; r[13 + d] = gv[s] != null ? CI[gv[s]] : 255; r[16 + d] = 255;
    for (i = 0; i < rv.length; i++) if (rv[i].fromSeat === s) r[16 + d] = CI[rv[i].card];
    r[26 + d] = g.hands[s].length; r[29 + d] = g.tichu[s] >= 200 ? 2 : g.tichu[s] > 0 ? 1 : 0;
    if (hum && hum[s]) r[36] |= 1 << (d - 1);
  }
  for (i = 0; i < 56; i++) if (!live[i]) r[20 + (i >> 3)] |= 1 << (i & 7);
  var c = g.currentCombo; if (c) { r[33] = (g.lastPlayerSeat - seat + 4) & 3; r[34] = Math.max(1, Math.min(15, Math.floor(c.rank))); r[35] = Math.min(14, c.length || (c.cards && c.cards.length) || 1); }
  return r;
}
function feats(r, out) {
  var n = 0, i, d, rc = new Uint8Array(15);
  for (i = 0; i < 14; i++) if (r[i] < 56) { out[n++] = r[i]; if (CR[r[i]]) rc[CR[r[i]]]++; }
  for (i = 2; i < 15; i++) if (rc[i]) out[n++] = O_RC + (i - 2) * 4 + rc[i] - 1;
  for (d = 0; d < 3; d++) {
    if (r[14 + d] < 56) out[n++] = O_GV + d * 56 + r[14 + d]; if (r[17 + d] < 56) out[n++] = O_RV + d * 56 + r[17 + d];
    out[n++] = O_CNT + d * 15 + r[27 + d]; if (r[30 + d]) out[n++] = O_T + d * 2 + r[30 + d] - 1; if (r[36] >> d & 1) out[n++] = O_HUM + d;
  }
  for (i = 0; i < 56; i++) if (r[20 + (i >> 3)] >> (i & 7) & 1) out[n++] = O_SEEN + i;
  out[n++] = O_OWN + r[33]; out[n++] = O_CR + r[34]; out[n++] = O_CL + r[35];
  return n;
}
function f32(b64) {
  if (typeof Buffer !== 'undefined' && Buffer.from) { var u = Buffer.from(b64, 'base64'); return new Float32Array(u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength)); }
  var s = atob(b64), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return new Float32Array(a.buffer);
}
/* w: { H, H2, k: 점수 단위, S: NF×H, b: H, M: H×H2, c: H2, w: H2, o } */
function create(w) {
  var H = w.H, H2 = w.H2, S = f32(w.S.b64), b = f32(w.b.b64), M = f32(w.M.b64), c = f32(w.c.b64), q = f32(w.w.b64), h = new Float32Array(H), y = new Float32Array(H2), ix = new Uint16Array(160);
  function gain(g, seat, hum) {                                     // 부르면 얻는 점수(우리 팀 − 상대 팀 기준)
    var n = feats(rec(g, seat, hum), ix), i, j, p; h.set(b); y.set(c);
    for (i = 0; i < n; i++) for (j = 0, p = ix[i] * H; j < H; j++) h[j] += S[p + j];
    for (i = 0; i < H; i++) if (h[i] > 0) for (j = 0, p = i * H2; j < H2; j++) y[j] += h[i] * M[p + j];
    var s = w.o; for (j = 0; j < H2; j++) if (y[j] > 0) s += y[j] * q[j]; return s * w.k;
  }
  return { gain: gain, margin: function (g, seat, hum) { return -(BLEND[0] + BLEND[1] * gain(g, seat, hum)) / BLEND[2]; } };
}
return { create: create, rec: rec, feats: feats, NB: NB, NF: NF, BLEND: BLEND, LO: LO };
}));
