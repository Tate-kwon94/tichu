#!/usr/bin/env node
/* 사람 대역 만들기 — 망은 그대로, 국면별 보정 11개만 사람 기보에 맞춘다 (docs/DAN6-PARTNER-DESIGN.md 1단계)
 * 사용: node ml/fit-standin.js <기보.jsonl> <h64|super3> <출력 접두사>
 * 기보를 방 단위로 둘(A/B)로 나눠 서로 다른 절반에 맞추고 나머지 절반으로 검증한다.
 * 출력: <접두사>_A.json, _B.json = { base, cal, ... } — 기보 내용은 들어가지 않는다. */
'use strict';
var fs = require('fs'), path = require('path'), R = path.join(__dirname, '..');
var C = require(R + '/shared/tichu-core.js'), P = require(R + '/shared/playout-net.js'), GR = require('./gamelog-replay.js');
var base = process.argv[3], out = process.argv[4], K = P.CAL_NAMES.length;
var net = P.create(JSON.parse(fs.readFileSync(R + '/shared/weights-playout5.json'))), F = base === 'super3' ? require('./fast-net.js').load(R + '/shared/weights-super3.json') : null;
var recs = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map(JSON.parse), D = [], miss = 0;
function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
function sig(a, cs) {                                                                  // 사람이 둔 수 → 후보 번호(문양만 다른 같은 수는 같은 수)
  if (a.type === 'pass_turn') return cs.findIndex(function (c) { return c.t === 'pass'; });
  var key = a.cards.slice().sort().join(), i = cs.findIndex(function (c) { return c.c && c.c.slice().sort().join() === key; }); if (i >= 0) return i;
  var id = C.identify(a.cards), ph = a.cards.indexOf('PH') >= 0;
  return id ? cs.findIndex(function (c) { return c.t === id.type && c.l === id.length && c.r === id.rank && (c.c.indexOf('PH') >= 0) === ph; }) : -1;
}
recs.forEach(function (r) {
  var q = [], half = hash(String(r.room)) % 2, res = GR.replay(r, function (g, a, i, hist) {
    if (g.phase !== 'play' || g.turnSeat !== a.seat || (a.type !== 'play_cards' && a.type !== 'pass_turn') || r.seats[a.seat].b) return;
    var s = a.seat, gm = C.genMoves(g.hands[s], g.currentCombo, g.wish), cs = gm.moves.map(function (m) { return { c: m.cards, t: m.combo.type, r: m.combo.rank, l: m.combo.length }; });
    if (g.currentCombo && !gm.forced) cs.push({ t: 'pass' }); if (cs.length < 2 || cs.length > 249) return;
    var h = sig(a, cs); if (h < 0) { miss++; return; }
    var y = new Float64Array(cs.length), sit = P.calSit(g, s), one = new Float64Array(K), X = new Float64Array(cs.length * K);
    if (F) { var L = F.logits(F.makeRecord(g, s, cs, hist)); for (var j = 0; j < y.length; j++) y[j] = L[j]; } else net.pick(g, s, cs, y);
    for (var k = 0; k < K; k++) { one.fill(0); one[k] = 1; for (j = 0; j < cs.length; j++) X[j * K + k] = P.calOf(one, sit, g, cs[j]); }
    var dog = cs.findIndex(function (c) { return c.t === 'dog'; }), pass = cs.findIndex(function (c) { return c.t === 'pass'; }), rel = sit >= 6 ? dog : pass;
    q.push({ y: y, X: X, h: h, n: cs.length, sit: sit, rel: rel, half: half, early: !g.finished.length });
  });
  if (res.ok) D = D.concat(q);
});
function argmax(d, b, cal) { var bi = 0, bv = -1e99; for (var j = 0; j < d.n; j++) { var v = b * d.y[j]; for (var k = 0; k < K; k++) v += cal[k] * d.X[j * K + k]; if (v > bv) { bv = v; bi = j; } } return bi; }
/* 조건부 로짓 최대우도 — 뉴턴 대신 Adam 전체배치. 맞추는 수는 배율 1 + 보정 11 = 12개 */
function fit(tr) {
  var th = new Float64Array(K + 1), m = new Float64Array(K + 1), v = new Float64Array(K + 1); th[0] = 1;
  for (var it = 1; it <= 500; it++) {
    var gr = new Float64Array(K + 1), ll = 0;
    for (var q = 0; q < tr.length; q++) {
      var d = tr[q], z = new Float64Array(d.n), mx = -1e99, j, k, sm = 0;
      for (j = 0; j < d.n; j++) { z[j] = th[0] * d.y[j]; for (k = 0; k < K; k++) z[j] += th[k + 1] * d.X[j * K + k]; if (z[j] > mx) mx = z[j]; }
      for (j = 0; j < d.n; j++) sm += (z[j] = Math.exp(z[j] - mx));
      ll += Math.log(z[d.h] / sm);
      for (j = 0; j < d.n; j++) { var e = (j === d.h ? 1 : 0) - z[j] / sm; gr[0] += e * d.y[j]; for (k = 0; k < K; k++) gr[k + 1] += e * d.X[j * K + k]; }
    }
    for (k = 0; k <= K; k++) { var g2 = gr[k] / tr.length - 1e-4 * (k ? th[k] : 0); m[k] = 0.9 * m[k] + 0.1 * g2; v[k] = 0.999 * v[k] + 0.001 * g2 * g2; th[k] += 0.03 * (m[k] / (1 - Math.pow(0.9, it))) / (Math.sqrt(v[k] / (1 - Math.pow(0.999, it))) + 1e-9); }
  }
  return { scale: th[0], cal: Array.from(th.slice(1)), ll: ll / tr.length };
}
/* 가장 점수 높은 수를 고를 때의 "비율"이 사람과 같아지도록 국면별 보정(0~7)만 다시 맞춘다 */
function matchRates(tr, cal) {
  cal = cal.slice();
  for (var pass = 0; pass < 3; pass++) for (var k = 0; k <= 7; k++) {
    var S = tr.filter(function (d) { return d.sit === k && d.rel >= 0; }); if (S.length < 15) continue;
    var target = S.filter(function (d) { return d.h === d.rel; }).length, lo = -12, hi = 12;
    for (var it = 0; it < 18; it++) { cal[k] = (lo + hi) / 2; var c = 0; for (var i = 0; i < S.length; i++) if (argmax(S[i], 1, cal) === S[i].rel) c++; if (c < target) lo = cal[k]; else hi = cal[k]; }
  }
  return cal;
}
var zero = new Float64Array(K), R2 = {};
console.log(base, '사람 결정', D.length, 'A', D.filter(function (d) { return !d.half; }).length, 'B', D.filter(function (d) { return d.half; }).length, '못 찾은 수', miss);
[0, 1].forEach(function (h) {
  var tr = D.filter(function (d) { return d.half === h; }), te = D.filter(function (d) { return d.half !== h; }), f = fit(tr), c1 = f.cal.map(function (x) { return x / f.scale; }), c2 = matchRates(tr, c1);
  R2[h] = { f: f, c1: c1, c2: c2, te: te };
  fs.writeFileSync(out + '_' + 'AB'[h] + '.json', JSON.stringify({ base: base, half: 'AB'[h], names: P.CAL_NAMES, cal: c2.map(function (x) { return +x.toFixed(4); }), mle: c1.map(function (x) { return +x.toFixed(4); }), scale: +f.scale.toFixed(4) }));
});
function agree(cal) { var s = 0, n = 0; [0, 1].forEach(function (h) { R2[h].te.forEach(function (d) { n++; if (argmax(d, 1, cal ? R2[h][cal] : zero) === d.h) s++; }); }); return (100 * s / n).toFixed(1) + '%'; }
console.log('처음 보는 절반에서 사람과 완전히 같은 수: 보정 없음 ' + agree(null) + ' | 우도 보정 ' + agree('c1') + ' | 비율 보정 ' + agree('c2'));
for (var k = 0; k < 8; k++) {
  var n = 0, hu = 0, r0 = 0, r1 = 0, r2 = 0, a0 = 0, a2 = 0;
  [0, 1].forEach(function (h) { R2[h].te.forEach(function (d) { if (d.sit !== k || d.rel < 0) return; n++; var H = d.h === d.rel, x0 = argmax(d, 1, zero) === d.rel, x1 = argmax(d, 1, R2[h].c1) === d.rel, x2 = argmax(d, 1, R2[h].c2) === d.rel; hu += H; r0 += x0; r1 += x1; r2 += x2; a0 += H === x0; a2 += H === x2; }); });
  var p = function (x) { return (100 * x / n).toFixed(0) + '%'; };
  if (n) console.log('  ' + P.CAL_NAMES[k] + ' n=' + n + ' | 사람 ' + p(hu) + ' ±' + (100 * Math.sqrt(hu / n * (1 - hu / n) / n)).toFixed(0) + ' | 보정없음 ' + p(r0) + ' 우도 ' + p(r1) + ' 비율 ' + p(r2) + ' | 일치 ' + p(a0) + ' → ' + p(a2) + ' | 보정값 A ' + R2[0].c2[k].toFixed(2) + ' B ' + R2[1].c2[k].toFixed(2));
}
console.log('  폭탄·높은 싱글·장수 보정: A ' + R2[0].c2.slice(8).map(function (x) { return x.toFixed(2); }) + ' | B ' + R2[1].c2.slice(8).map(function (x) { return x.toFixed(2); }) + ' | 배율 ' + R2[0].f.scale.toFixed(2) + ' / ' + R2[1].f.scale.toFixed(2));
