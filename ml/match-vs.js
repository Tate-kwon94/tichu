#!/usr/bin/env node
/* 제3의 상대로 비교 — 4단과 5단 후보가 각각 같은 딜에서 같은 상대(탐색 없는 정책)를 상대한다.
 * 왜: 승단전은 "4단을 이기는가"만 본다. 4단의 버릇만 파고든 것인지, 다른 상대에게도 강해졌는지는 따로 재야 한다.
 * 사용: node ml/match-vs.js <후보 소형망> <상대 정책.json|normal> <예산ms> <시드시작> <쌍수> <최대초> <out.jsonl>
 * 출력 v = (후보의 성적) − (4단의 성적), a4/a5 = 각자의 라운드당 점수차 */
'use strict';
var path = require('path'), fs = require('fs'), R = path.join(__dirname, '..'), A = process.argv.slice(2);
var C = require(R + '/shared/tichu-core.js'), B = require(R + '/shared/bots.js'), HY = require(R + '/shared/hybrid-bot.js'), P = require(R + '/shared/playout-net.js');
var J = function (p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }, sh = function (f) { return path.join(R, 'shared', f); };
var hy = HY.create(sh('weights-super3.json')), INF = require(R + '/shared/exchange-infer.js'), ex4 = INF.create(J(sh('weights-exchange4.json'))), decl = require(R + '/shared/declare.js').load(sh('weights-declare.json'));
var pol = P.create(J(A[0])), opp = A[1] === 'normal' ? null : P.create(J(A[1])), ms = +A[2], sd0 = +A[3], np = +A[4], end = Date.now() + 1000 * A[5], out = A[6];
function bot(g, s, h, bank, fp) {
  var mate = g.tichu[(s + 2) % 4] > 0;
  if (g.phase === 'play' && g.turnSeat === s && !g.playedFirst[s] && !g.tichu[s] && !mate && decl.tichu(g.hands[s])) return { type: 'call_tichu', seat: s };
  if (g.phase === 'grand' && !g.grandAnswered[s]) return { type: 'call_grand', seat: s, call: !mate && decl.grand(g.hands[s]) };
  if (g.phase === 'exchange' && !g.exchangeGive[s]) return { type: 'submit_exchange', seat: s, give: ex4.give(g, s) || B.botExchange(g, s, { keepSpecials: true }) };
  if (g.phase === 'play' && g.turnSeat === s) {
    var a = hy.decidePuct(g, s, h, { budgetMs: ms, c: 1.0, repCap: 1e9, fastPol: fp, tm: { bank: bank, checkAt: 0.35, stopShare: 0.90, stopMargin: 0.55, maxExtra: 0, hardCap: Math.round(ms * 5000 / 3800) } });
    return B.guardPhoenixSingle(g, s, B.guardDragonSingle(g, s, B.guardPartnerTichu(g, s, a)));
  }
  return B.botDecide(g, s, 'super4');
}
function foe(g, s) {
  if (opp && g.phase === 'play' && g.turnSeat === s) {
    var gm = C.genMoves(g.hands[s], g.currentCombo, g.wish), c = gm.moves.map(function (m) { return { c: m.cards, t: m.combo.type, r: m.combo.rank, l: m.combo.length }; });
    if (!g.playedFirst[s] && !g.tichu[s] && !(g.tichu[(s + 2) % 4] > 0) && decl.tichu(g.hands[s])) return { type: 'call_tichu', seat: s };
    if (g.currentCombo && !gm.forced) c.push({ t: 'pass' });
    var d = c[c.length === 1 ? 0 : opp.pick(g, s, c)]; if (d.t === 'pass') return { type: 'pass_turn', seat: s };
    var a = { type: 'play_cards', seat: s, cards: d.c }; if (d.c.indexOf('MJ') >= 0) { var w = B.botWish(g.hands[s].filter(function (x) { return d.c.indexOf(x) < 0; }), null); if (w) a.wish = w; } return a;
  }
  return B.botDecide(g, s, 'normal');
}
function round(seed, side, fp) {
  var g = new C.Game({ seed: seed, targetScore: 500 }), h = [], k = 0, bank = { ms: 0 };
  while (g.phase !== 'roundEnd' && g.phase !== 'gameEnd' && ++k < 900) {
    var w = g.waitingOn(); if (!w.length) return null; var s = w[0], a = (s % 2) === side ? bot(g, s, h, bank, fp) : foe(g, s);
    if (!a || !g.apply(a).ok) return null;
    if (a.type === 'pass_turn') h.push({ s: s, t: 'pass', r: 0, l: 0 }); else if (a.type === 'play_cards') { var la = g.lastAction; if (la && la.combo) h.push({ s: s, t: la.combo.type, r: la.combo.rank, l: la.combo.length }); }
  }
  if (!g.roundSummary) return null; var d = g.roundSummary.deltas; return side ? d.teamB - d.teamA : d.teamA - d.teamB;
}
for (var i = 0; i < np && Date.now() < end; i++) {
  var a5 = (round(sd0 + i, 0, pol) + round(sd0 + i, 1, pol)) / 2, a4 = (round(sd0 + i, 0, null) + round(sd0 + i, 1, null)) / 2;
  fs.appendFileSync(out, JSON.stringify({ sd: sd0 + i, v: a5 - a4, a4: a4, a5: a5 }) + '\n');
}
