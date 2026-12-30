/* 플레이아웃 전용 소형 정책망 (UMD) — 5단 후보.
 *
 * 왜: 신경망 플레이아웃은 같은 시뮬 수에서 휴리스틱보다 라운드당 +11.24±3.22 강한데(docs §1-9)
 * super3 원본은 한 판이 41배 비싸 쓸 수 없다. 그래서 super3를 작은 망으로 증류한다.
 *
 * 구조(NNUE식): 특징은 전부 0/1 → 은닉층 입력은 "해당 행 더하기"만으로 끝난다.
 *   h = relu(Σ S[상태특징] + Σ A[행동특징] + b)  →  (선택) relu(M·h)  →  점수
 * 상태 합은 결정당 1회, ALIVE(아직 손에 있는 카드) 블록은 좌석과 무관하므로 직전 호출과의 차이만 갱신한다.
 *
 * 정보: 남의 손패는 "아직 안 나온 카드 집합"과 장수로만 쓴다(좌석별 소유는 안 본다).
 * 특징 추출은 이 파일이 단일 소스다 — 학습 데이터도 여기 encState/encAct로 뽑는다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./tichu-core.js'));
  else root.TichuPlayoutNet = factory(root.TichuCore);
}(typeof self !== 'undefined' ? self : this, function (C) {
'use strict';
var TYPES = ['none', 'single', 'pair', 'triple', 'fullhouse', 'straight', 'pairseq', 'bomb4', 'bombstraight', 'dog', 'pass'];
var T_IDX = {}; TYPES.forEach(function (t, i) { T_IDX[t] = i; });
var DECK = C.makeDeck(), CI = {}, CR = new Uint8Array(56);        // CR: 2~14, 특수는 0
DECK.forEach(function (id, i) { CI[id] = i; CR[i] = C.isSpecial(id) ? 0 : C.rankOf(id); });
var I_PH = CI.PH, I_DR = CI.DR;
// 상태 블록
var O_HAND = 56, O_RC = 112, O_GAVE = 164, O_CNT = 332, O_TI = 392, O_FO = 400, O_CT = 405, O_CR = 416,
    O_CL = 434, O_WIN = 449, O_TP = 454, O_WISH = 462, NS = 477;
// 행동 블록
var A_CARD = 1, A_TYPE = 57, A_RANK = 68, A_LEN = 85, A_REM = 100, A_LEFT = 115, A_DIFF = 119, A_WIN = 134,
    A_RES = 144, A_SING = 159, A_CTL = 168, NA = 175;

var rc = new Uint8Array(15), hCtl = 0, hRanks = 0, hSing = 0;     // 직전 encState의 손패 요약(encAct가 이어 쓴다)
var stamp = new Uint8Array(56);

/* ALIVE 블록(0~55)은 aliveInto가 따로 낸다. 나머지 상태 특징을 out에 쓰고 개수를 반환. */
function encState(g, seat, out) {
  var n = 0, i, r, h = g.hands[seat], hn = h.length;
  rc.fill(0); hCtl = 0; hRanks = 0; hSing = 0;
  for (i = 0; i < hn; i++) {
    var ci = CI[h[i]]; out[n++] = O_HAND + ci; stamp[ci] = 1;
    r = CR[ci]; if (r) { rc[r]++; if (r === 14) hCtl++; } else if (ci === I_PH || ci === I_DR) hCtl++;
  }
  for (r = 2; r <= 14; r++) if (rc[r]) { hRanks++; if (rc[r] === 1 && r <= 10) hSing++; out[n++] = O_RC + (r - 2) * 4 + rc[r] - 1; }
  for (i = 0; i < hn; i++) stamp[CI[h[i]]] = 0;
  var gv = g.exchangeGive && g.exchangeGive[seat];
  if (gv) for (var d = 1; d <= 3; d++) {
    var q = (seat + d) & 3, c = gv[q];
    if (c && g.hands[q].indexOf(c) >= 0) out[n++] = O_GAVE + (d - 1) * 56 + CI[c];   // 내가 준 카드가 아직 그 손에 있음(공개 정보)
  }
  for (i = 0; i < 4; i++) {
    var s = (seat + i) & 3; out[n++] = O_CNT + i * 15 + g.hands[s].length;
    if (g.tichu[s] === 100) out[n++] = O_TI + i; else if (g.tichu[s] === 200) out[n++] = O_TI + 4 + i;
  }
  out[n++] = O_FO + (g.firstOutSeat == null ? 0 : 1 + ((g.firstOutSeat - seat + 4) & 3));
  var cur = g.currentCombo;
  if (cur) {
    out[n++] = O_CT + T_IDX[cur.type]; r = cur.rank | 0; out[n++] = O_CR + r;
    if (cur.rank !== r) out[n++] = O_CR + 17;
    out[n++] = O_CL + cur.length;
  } else out[n++] = O_CT;
  var w = g.lastPlayerSeat; out[n++] = O_WIN + (w >= 0 ? 1 + ((w - seat + 4) & 3) : 0);
  var tp = C.sumPoints(g.trickPile); out[n++] = O_TP + (tp < 0 ? 0 : tp === 0 ? 1 : tp >= 30 ? 7 : 1 + Math.min(5, Math.ceil(tp / 5)));
  out[n++] = O_WISH + (g.wish || 0);
  return n;
}
/* encState 직후에만 부를 것(손패 요약을 재사용한다). */
function encAct(g, seat, cd, out) {
  var n = 0, w = g.lastPlayerSeat, wr = w >= 0 ? 1 + ((w - seat + 4) & 3) : 0, hn = g.hands[seat].length;
  if (cd.t === 'pass') {
    out[n++] = 0; out[n++] = A_TYPE + 10; out[n++] = A_REM + hn; out[n++] = A_WIN + 5 + wr;
    out[n++] = A_RES + hRanks; out[n++] = A_SING + (hSing > 8 ? 8 : hSing); out[n++] = A_CTL + (hCtl > 6 ? 6 : hCtl);
    return n;
  }
  var cs = cd.c, l = cs.length, i, r, ranks = hRanks, sing = hSing, ctl = hCtl, rk = (cd.r === 'PH') ? 1 : (cd.r | 0);
  for (i = 0; i < l; i++) {
    var ci = CI[cs[i]]; out[n++] = A_CARD + ci; r = CR[ci];
    if (r) {
      if (r === 14) ctl--;
      if (rc[r] === 1) { ranks--; if (r <= 10) sing--; } else if (rc[r] === 2 && r <= 10) sing++;
      rc[r]--;
    } else if (ci === I_PH || ci === I_DR) ctl--;
  }
  out[n++] = A_TYPE + T_IDX[cd.t]; out[n++] = A_RANK + rk; out[n++] = A_LEN + l; out[n++] = A_REM + hn - l;
  if (l <= 3 && rk >= 2 && rk <= 14) out[n++] = A_LEFT + (rc[rk] > 3 ? 3 : rc[rk]);
  var cur = g.currentCombo;
  if (cur && cur.type === cd.t) { var df = Math.ceil(cd.r - cur.rank); if (df >= 1) out[n++] = A_DIFF + (df > 14 ? 14 : df); }
  out[n++] = A_WIN + wr;
  out[n++] = A_RES + ranks; out[n++] = A_SING + (sing > 8 ? 8 : sing); out[n++] = A_CTL + (ctl > 6 ? 6 : ctl);
  for (i = 0; i < l; i++) { r = CR[CI[cs[i]]]; if (r) rc[r]++; }                      // 원복
  return n;
}
function aliveInto(g, mark) { for (var s = 0; s < 4; s++) { var h = g.hands[s]; for (var i = 0; i < h.length; i++) mark[CI[h[i]]] = 1; } }

function f32(o) {
  if (o instanceof Float32Array) return o;
  if (typeof Buffer !== 'undefined' && Buffer.from) { var b = Buffer.from(o.b64, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }
  var bin = atob(o.b64), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Float32Array(u.buffer);
}
/* 사람 성향 보정(6단) — 망은 그대로 두고 국면별 가산점 몇 개만 더한다.
 * 사람 기보 638판으로 망 전체를 가르치면 외워 버린다(배운 판 95% → 새 판 64~75% 일치). 숫자 11개는 외울 자리가 없다.
 * calSit: 결정당 1회, 국면 번호. calOf: 후보 하나의 가산점. cal 배열의 뜻은 CAL_NAMES 순서. */
var CAL_NAMES = ['패스|상대가 이김·무선언', '패스|선언한 상대가 이김', '패스|파트너 선언·상대가 이김', '패스|파트너가 이김·무선언',
  '패스|파트너가 이김·파트너 선언', '패스|그 밖', '개|파트너 선언 아님', '개|파트너 선언', '폭탄', 'A·용·봉황 싱글로 받기', '선에서 낸 장수'];
function calSit(g, seat) {
  if (!g.currentCombo) { var p = (seat + 2) & 3; return (g.tichu[p] > 0 && g.finished.indexOf(p) < 0) ? 7 : 6; }
  var m = (seat + 2) & 3, w = g.lastPlayerSeat, live = function (s) { return g.tichu[s] > 0 && g.finished.indexOf(s) < 0; };
  var mt = live(m), ot = live((seat + 1) & 3) || live((seat + 3) & 3), my = g.tichu[seat] > 0;
  if (w === m) return mt ? 4 : (ot || my) ? 5 : 3;
  if (w >= 0 && live(w)) return 1;
  return (mt && !ot) ? 2 : (mt || ot || my) ? 5 : 0;
}
function calOf(cal, sit, g, cd) {
  if (cd.t === 'pass') return cal[sit];
  if (cd.t === 'dog') return cal[sit];
  var v = (cd.t === 'bomb4' || cd.t === 'bombstraight') ? cal[8] : 0;
  if (sit >= 6) return v + cal[10] * cd.c.length;
  if (cd.t === 'single' && (cd.r >= 14 || cd.c[0] === 'PH' || cd.c[0] === 'DR')) v += cal[9];
  return v;
}
/* raw: { S:[NS,H], A:[NA,H], b:[H], (M:[H2,H], mb:[H2],) w:[H|H2] } — 행 우선 float32(base64) */
function create(raw) {
  var S = f32(raw.S), A = f32(raw.A), b = f32(raw.b), w = f32(raw.w), M = raw.M ? f32(raw.M) : null, mb = raw.M ? f32(raw.mb) : null;
  var H = b.length, H2 = M ? mb.length : 0;
  var base = new Float32Array(H), acc = new Float32Array(H), h = new Float32Array(H), alive = new Uint8Array(56), mark = new Uint8Array(56);
  var si = new Uint16Array(160), ai = new Uint16Array(64), since = 0, i;
  var cal0 = raw.cal || null;
  base.set(b);
  /* scoresOut을 주면 후보별 점수(보정 전)를 채운다 — 보정값 맞추기·측정용 */
  function pick(g, seat, cands, scoresOut, calNow) {
    var cal = calNow || cal0;
    var i, j, k, o, K = cands.length; if (K === 1) return 0;
    var sit = cal ? calSit(g, seat) : 0;
    mark.fill(0); aliveInto(g, mark);
    if (++since > 4096) { base.set(b); alive.fill(0); since = 0; }                    // float 누적 오차 청소
    for (i = 0; i < 56; i++) if (mark[i] !== alive[i]) {
      o = i * H; if (mark[i]) for (j = 0; j < H; j++) base[j] += S[o + j]; else for (j = 0; j < H; j++) base[j] -= S[o + j];
      alive[i] = mark[i];
    }
    acc.set(base);
    var n = encState(g, seat, si);
    for (i = 0; i < n; i++) { o = si[i] * H; for (j = 0; j < H; j++) acc[j] += S[o + j]; }
    var best = 0, bv = -Infinity;
    for (k = 0; k < K; k++) {
      var m = encAct(g, seat, cands[k], ai), s = 0;
      h.set(acc);
      for (i = 0; i < m; i++) { o = ai[i] * H; for (j = 0; j < H; j++) h[j] += A[o + j]; }
      if (!M) { for (j = 0; j < H; j++) if (h[j] > 0) s += w[j] * h[j]; }
      else {
        for (j = 0; j < H; j++) if (h[j] < 0) h[j] = 0;
        for (i = 0, o = 0; i < H2; i++) { var t = mb[i]; for (j = 0; j < H; j++) t += M[o++] * h[j]; if (t > 0) s += w[i] * t; }
      }
      if (scoresOut) scoresOut[k] = s;
      if (cal) s += calOf(cal, sit, g, cands[k]);
      if (s > bv) { bv = s; best = k; }
    }
    return best;
  }
  /* 같은 망에 보정만 얹은 짝 — 누적 합(base)을 공유해 좌석마다 번갈아 불러도 다시 계산하지 않는다 */
  function withCal(c) { return { pick: function (g, seat, cands, so) { return pick(g, seat, cands, so, c); }, H: H, H2: H2 }; }
  return { pick: pick, withCal: withCal, H: H, H2: H2 };
}
return { NS: NS, NA: NA, encState: encState, encAct: encAct, aliveInto: aliveInto, create: create,
  CAL_NAMES: CAL_NAMES, calSit: calSit, calOf: calOf };
}));
