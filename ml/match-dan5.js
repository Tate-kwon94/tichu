#!/usr/bin/env node
/* 5단 승단전 — 양쪽 모두 배포된 4단(server/rooms.js botAct의 super4 경로) 그대로, 후보만 플레이아웃 정책이 소형망.
 *
 * 왜 eval-hybrid를 안 쓰나: 그 도구는 상대측 PUCT에 repCap을 넘기지 않아 기본 2000에 묶인다(2026-12-30 발견).
 * 배포 4단은 repCap 1e9 + 시간배분 + MLP 교환 + 가드라서, 그 "동결 4단"은 실제 배포본보다 약했다.
 *
 * 사용: node ml/match-dan5.js <소형망.json|none> <예산ms> <시드시작> <쌍수> <최대초> <out.jsonl>   (none = 대조군: 양쪽 동일)
 * 집계: node ml/match-playout.js agg <dir> */
'use strict';
var path = require('path'), fs = require('fs'), R = path.join(__dirname, '..'), A = process.argv.slice(2);
var C = require(R + '/shared/tichu-core.js'), B = require(R + '/shared/bots.js'), HY = require(R + '/shared/hybrid-bot.js'), P = require(R + '/shared/playout-net.js');
var J = function (f) { return JSON.parse(fs.readFileSync(path.join(R, 'shared', f), 'utf8')); };
var hy = HY.create(path.join(R, 'shared', 'weights-super3.json')), INF = require(R + '/shared/exchange-infer.js');
var ex4 = INF.create(J('weights-exchange4.json')), ex3 = INF.create(J('weights-exchange3.json')), decl = require(R + '/shared/declare.js').load(path.join(R, 'shared', 'weights-declare.json'));
var pol = A[0] === 'none' ? null : P.create(JSON.parse(fs.readFileSync(A[0], 'utf8')));
var ms = +A[1], sd0 = +A[2], np = +A[3], end = Date.now() + 1000 * A[4], out = A[5];
var T = { msN: 0, simN: 0, cN: 0, msH: 0, simH: 0, cH: 0 };
function dan4(g, s, hist, bank, fp, q) {
  var mate = g.tichu[(s + 2) % 4] > 0;
  if (g.phase === 'play' && g.turnSeat === s && !g.playedFirst[s] && !g.tichu[s] && !mate && decl.tichu(g.hands[s])) return { type: 'call_tichu', seat: s };
  if (g.phase === 'grand' && !g.grandAnswered[s]) return { type: 'call_grand', seat: s, call: !mate && decl.grand(g.hands[s]) };
  if (g.phase === 'exchange' && !g.exchangeGive[s]) return { type: 'submit_exchange', seat: s, give: ex4.give(g, s) || ex3.give(g, s) || B.botExchange(g, s, { keepSpecials: true }) };
  if (g.phase === 'play' && g.turnSeat === s && g.finished.indexOf(s) < 0) {
    var st = globalThis.__TICHU_STAT = { sims: 0, dec: 0 }, t = Date.now();
    var a = hy.decidePuct(g, s, hist, { budgetMs: ms, c: 1.0, repCap: 1e9, fastPol: fp,
      tm: { bank: bank, checkAt: 0.35, stopShare: 0.90, stopMargin: 0.55, maxExtra: 0, hardCap: Math.round(ms * 5000 / 3800) } });
    if (st.dec) { T['ms' + q] += Date.now() - t; T['sim' + q] += st.sims; T['c' + q]++; }
    return B.guardPhoenixSingle(g, s, B.guardDragonSingle(g, s, B.guardPartnerTichu(g, s, a)));
  }
  return B.botDecide(g, s, 'super4');
}
function round(seed, side) {
  var g = new C.Game({ seed: seed, targetScore: 500 }), h = [], k = 0, bank = [{ ms: 0 }, { ms: 0 }];
  while (g.phase !== 'roundEnd' && g.phase !== 'gameEnd' && ++k < 900) {
    var w = g.waitingOn(); if (!w.length) return null; var s = w[0], me = (s % 2) === side;
    var a = dan4(g, s, h, bank[s % 2], me ? pol : null, me ? 'N' : 'H'); if (!a || !g.apply(a).ok) return null;
    if (a.type === 'pass_turn') h.push({ s: s, t: 'pass', r: 0, l: 0 });
    else if (a.type === 'play_cards') { var la = g.lastAction; if (la && la.combo) h.push({ s: s, t: la.combo.type, r: la.combo.rank, l: la.combo.length }); else if (la && la.kind === 'dog') h.push({ s: s, t: 'dog', r: 0, l: 1 }); }
  }
  if (!g.roundSummary) return null; var d = g.roundSummary.deltas; return side ? d.teamB - d.teamA : d.teamA - d.teamB;
}
for (var i = 0; i < np && Date.now() < end; i++) {
  var x = round(sd0 + i, 0), y = round(sd0 + i, 1);
  fs.appendFileSync(out, JSON.stringify(x == null || y == null ? { sd: sd0 + i, bad: 1 } : { sd: sd0 + i, v: (x + y) / 2, msN: T.msN / T.cN, simN: T.simN / T.cN, msH: T.msH / T.cH, simH: T.simH / T.cH }) + '\n');
}
