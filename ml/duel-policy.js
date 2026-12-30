#!/usr/bin/env node
/* 정책끼리 직접 대결(탐색 없음) — 딜마다 좌석을 바꿔 두 번. 한 판이 수 ms라 1만 딜로 SE ~1점까지 잰다.
 * 사용: node ml/duel-policy.js <A.json|normal> <B.json|normal> <딜수> <시드시작> */
'use strict';
var path = require('path'), fs = require('fs'), R = path.join(__dirname, '..');
var C = require(R + '/shared/tichu-core.js'), B = require(R + '/shared/bots.js'), P = require(R + '/shared/playout-net.js');
function L(p) { return p === 'normal' ? null : P.create(JSON.parse(fs.readFileSync(p, 'utf8'))); }
var a0 = L(process.argv[2]), b0 = L(process.argv[3]), N = +process.argv[4], sd0 = +process.argv[5] || 30000000;
function act(g, s, pol) {
  if (!pol || g.phase !== 'play' || g.turnSeat !== s) return B.botDecide(g, s, 'normal');
  var gm = C.genMoves(g.hands[s], g.currentCombo, g.wish), c = gm.moves.map(function (m) { return { c: m.cards, t: m.combo.type, r: m.combo.rank, l: m.combo.length }; });
  if (g.currentCombo && !gm.forced) c.push({ t: 'pass' });
  var d = c[c.length === 1 ? 0 : pol.pick(g, s, c)]; if (d.t === 'pass') return { type: 'pass_turn', seat: s };
  var a = { type: 'play_cards', seat: s, cards: d.c };
  if (d.c.indexOf('MJ') >= 0) { var w = B.botWish(g.hands[s].filter(function (x) { return d.c.indexOf(x) < 0; }), null); if (w) a.wish = w; }
  return a;
}
function round(sd, side) { var g = new C.Game({ seed: sd, targetScore: 500 }), k = 0; while (g.phase !== 'roundEnd' && g.phase !== 'gameEnd' && ++k < 800) { var w = g.waitingOn(); if (!w.length) return null; var a = act(g, w[0], (w[0] % 2) === side ? a0 : b0); if (!a || !g.apply(a).ok) return null; } if (!g.roundSummary) return null; var d = g.roundSummary.deltas; return side ? d.teamB - d.teamA : d.teamA - d.teamB; }
var v = [], bad = 0; for (var i = 0; i < N; i++) { var x = round(sd0 + i, 0), y = round(sd0 + i, 1); if (x == null || y == null) bad++; else v.push((x + y) / 2); }
var m = v.reduce(function (p, q) { return p + q; }, 0) / v.length, se = Math.sqrt(v.reduce(function (p, q) { return p + (q - m) * (q - m); }, 0) / (v.length - 1) / v.length);
console.log(path.basename(process.argv[2]) + ' vs ' + path.basename(process.argv[3]) + ': ' + (m >= 0 ? '+' : '') + m.toFixed(2) + ' ± ' + se.toFixed(2) + ' 점/라운드 (' + v.length + '딜, 불량 ' + bad + ')');
