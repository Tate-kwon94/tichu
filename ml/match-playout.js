#!/usr/bin/env node
/* 플레이아웃 정책 대결 — 같은 PUCT·프라이어(super3), 플레이아웃만 다르다. 딜마다 좌석을 바꿔 두 번 둔다.
 * 사용: node ml/match-playout.js <소형망.json> <s:시뮬|m:밀리초 (소형망)> <s:|m: (휴리스틱)> <시드시작> <쌍수> <최대초> <out.jsonl>
 *   s: 시뮬 수 고정(CPU 경합 무관) / m: 시간 고정(같은 프로세스에서 번갈아 두므로 경합은 양쪽에 같다)
 * node ml/match-playout.js cost <소형망.json>   → 시뮬 1회 비용비
 * node ml/match-playout.js agg <dir>            → 합산 */
'use strict';
var path = require('path'), fs = require('fs'), R = path.join(__dirname, '..');
var C = require(R + '/shared/tichu-core.js'), B = require(R + '/shared/bots.js'), HY = require(R + '/shared/hybrid-bot.js'), P = require(R + '/shared/playout-net.js');
var A = process.argv.slice(2);
if (A[0] === 'agg') {
  var v = [], bad = 0, st = [];
  fs.readdirSync(A[1]).filter(function (f) { return /\.jsonl$/.test(f); }).forEach(function (f) { var l; fs.readFileSync(path.join(A[1], f), 'utf8').split('\n').filter(Boolean).forEach(function (x) { x = JSON.parse(x); if (x.bad) bad++; else { v.push(x.v); l = x; } }); if (l) st.push(l); });
  var n = v.length, m = v.reduce(function (a, b) { return a + b; }, 0) / n, se = Math.sqrt(v.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / (n - 1) / n);
  var av = function (k) { return (st.reduce(function (a, x) { return a + x[k]; }, 0) / st.length).toFixed(0); }, f = function (x) { return (x >= 0 ? '+' : '') + x.toFixed(2); };
  console.log(path.basename(A[1]) + ': ' + n + '쌍(불량 ' + bad + ') 소형망 ' + f(m) + ' ± ' + se.toFixed(2) + ' 점/라운드, 95% CI [' + f(m - 1.96 * se) + ', ' + f(m + 1.96 * se) + '] | 결정당 소형망 ' + av('msN') + 'ms/' + av('simN') + '시뮬, 휴리스틱 ' + av('msH') + 'ms/' + av('simH') + '시뮬');
  process.exit(0);
}
var F = require('./fast-net.js').load(R + '/shared/weights-super3.json'), hy = HY.create(F);
var pol = P.create(JSON.parse(fs.readFileSync(A[0] === 'cost' ? A[1] : A[0], 'utf8')));
if (A[0] === 'cost') {
  var pos = []; for (var sd = 1; pos.length < 40; sd++) { var g = new C.Game({ seed: sd, targetScore: 500 }), k = 0, n2 = 0; while (g.phase !== 'roundEnd' && ++k < 800 && pos.length < 40) { var w = g.waitingOn(); if (!w.length) break; if (g.phase === 'play' && C.genMoves(g.hands[w[0]], g.currentCombo, g.wish).moves.length > 1 && (n2++ % 9) === 0) pos.push([g.clone(), w[0]]); var a = B.botDecide(g, w[0], 'normal'); if (!a || !g.apply(a).ok) break; } }
  var t = function (o, N) { var t0 = process.hrtime.bigint(); pos.forEach(function (p) { hy.decidePuct(p[0].clone(), p[1], [], Object.assign({ budgetMs: 1e9, c: 1, repCap: N }, o)); }); return Number(process.hrtime.bigint() - t0) / 1e6 / pos.length / N; };
  t({}, 200); t({ fastPol: pol }, 200); var a1 = t({}, 600), b1 = t({ fastPol: pol }, 600), a2 = t({}, 600), b2 = t({ fastPol: pol }, 600);
  console.log(path.basename(A[1]) + ' H=' + pol.H + ' H2=' + pol.H2 + ' 시뮬 1회: 휴리스틱 ' + ((a1 + a2) / 2).toFixed(3) + 'ms, 소형망 ' + ((b1 + b2) / 2).toFixed(3) + 'ms → ' + ((b1 + b2) / (a1 + a2)).toFixed(2) + '배'); process.exit(0);
}
function lim(x) { return x[0] === 's' ? { budgetMs: 1e9, repCap: +x.slice(2) } : { budgetMs: +x.slice(2), repCap: 1e9 }; }
var oN = Object.assign({ c: 1, fastPol: pol }, lim(A[1])), oH = Object.assign({ c: 1 }, lim(A[2])), sd1 = +A[3], np = +A[4], end = Date.now() + 1000 * A[5], out = A[6];
var T = { msN: 0, simN: 0, cN: 0, msH: 0, simH: 0, cH: 0 };
function round(seed, side) {
  var g = new C.Game({ seed: seed, targetScore: 500 }), h = [], k = 0;
  while (g.phase !== 'roundEnd' && g.phase !== 'gameEnd' && ++k < 800) {
    var w = g.waitingOn(); if (!w.length) return null; var s = w[0], a;
    if (g.phase === 'play' && g.turnSeat === s && g.finished.indexOf(s) < 0) {
      var q = (s % 2) === side ? 'N' : 'H', st = globalThis.__TICHU_STAT = { sims: 0, dec: 0 }, t = Date.now();
      a = hy.decidePuct(g, s, h, q === 'N' ? oN : oH);
      if (st.dec) { T['ms' + q] += Date.now() - t; T['sim' + q] += st.sims; T['c' + q]++; }
    } else a = B.botDecide(g, s, 'normal');
    if (!a) return null; if (a.seat == null) a.seat = s; if (!g.apply(a).ok) return null;
    if (a.type === 'pass_turn') h.push({ s: s, t: 'pass', r: 0, l: 0 }); else if (a.type === 'play_cards') { var la = g.lastAction; if (la && la.combo) h.push({ s: s, t: la.combo.type, r: la.combo.rank, l: la.combo.length }); }
  }
  if (!g.roundSummary) return null; var d = g.roundSummary.deltas; return side === 0 ? d.teamA - d.teamB : d.teamB - d.teamA;
}
for (var i = 0; i < np && Date.now() < end; i++) {
  var x = round(sd1 + i, 0), y = round(sd1 + i, 1);
  fs.appendFileSync(out, JSON.stringify(x == null || y == null ? { sd: sd1 + i, bad: 1 } : { sd: sd1 + i, v: (x + y) / 2, msN: T.msN / T.cN, simN: T.simN / T.cN, msH: T.msH / T.cH, simH: T.simH / T.cH }) + '\n');
}
