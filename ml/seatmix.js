/* 사람 자리를 섞은 판을 탐색 없이 빠르게 두는 도구 (7단 재료 7차: 교환 망·카드 망을 사람 대역과 섞어 가르치기)
 * 자리 종류: 0 봇 | 1 시합용 대역(super3 + 기보로 맞춘 보정) | 2 작은 대역(h64 + 보정) | 3 강한 대역(5세대 작은 망을 그대로)
 *   — 기보에서 사람은 1번 대역보다 라운드당 28.6점 강했다. 한 대역의 약점만 배우지 않게 셋을 섞는다.
 * 대역은 모두 5단 교환(파트너에게 높은 카드)과 옛 선언 망을 쓴다. 봇은 교환 망 + 선언 망 k4.
 * 사용: require('./seatmix.js')({ bot: 망.json, xn: 교환 망.json, call: 선언 망.json }) */
'use strict';
var fs = require('fs'), path = require('path'), R = path.join(__dirname, '..');
var C = require(R + '/shared/tichu-core.js'), B = require(R + '/shared/bots.js'), P = require(R + '/shared/playout-net.js'), INF = require(R + '/shared/exchange-infer.js');
function J(f) { return JSON.parse(fs.readFileSync(path.resolve(R, f), 'utf8')); }
module.exports = function (o) {
  var ex4 = INF.create(J('shared/weights-exchange4.json')), ex3 = INF.create(J('shared/weights-exchange3.json')), D = require(R + '/shared/declare.js').load(R + '/shared/weights-declare.json');
  var XN = require(R + '/shared/exchange-net.js').create(J(o.xn)), CN = require(R + '/shared/call-net.js').create(J(o.call)), LO = 0.10;
  var SUP = require('./fast-net.js').load(R + '/shared/weights-super3.json'), SC = J('ml/standin/super3_A.json').cal;
  var bot = P.create(J(o.bot)), man = P.create(Object.assign({}, J('shared/weights-playout5.json'), { cal: J('ml/standin/h64_A.json').cal })), strong = P.create(J('ml/nets6/g5_2k.json'));
  function hash(a, b) { var x = Math.imul(a ^ (b * 0x9E3779B1), 0x85EBCA6B); x ^= x >>> 13; x = Math.imul(x, 0xC2B2AE35); return (x ^ (x >>> 16)) >>> 0; }
  function seats(sd) {                                                         // 봇 넷 20% · 2대2 45% · 사람 셋+봇 25% · 무작위 10%
    var u = hash(sd, 1) % 20, q = hash(sd, 2) & 3, hum = [0, 0, 0, 0], t = [0, 1, 2, 3].map(function (s) { return [1, 1, 2, 3][hash(sd, 10 + s) & 3]; });
    if (u < 4) ; else if (u < 13) { hum[q] = 1; hum[(q + (hash(sd, 3) & 1 ? 1 : 3)) & 3] = 1; } else if (u < 18) { hum = [1, 1, 1, 1]; hum[q] = 0; } else { hum = hum.map(function (_, s) { return hash(sd, 20 + s) & 1; }); hum[q] = 0; }
    return hum.map(function (x, s) { return x ? t[s] : 0; });
  }
  function supPick(g, s, cs, h) { var y = SUP.logits(SUP.makeRecord(g, s, cs, h)), sit = P.calSit(g, s), bv = -Infinity, i = 0; for (var j = 0; j < cs.length; j++) { var z = y[j] + P.calOf(SC, sit, g, cs[j]); if (z > bv) { bv = z; i = j; } } return i; }
  function note(g, a, h) {
    if (a.type === 'pass_turn') h.push({ s: a.seat, t: 'pass', r: 0, l: 0 });
    else if (a.type === 'play_cards') { var la = g.lastAction; if (la && la.combo) h.push({ s: a.seat, t: la.combo.type, r: la.combo.rank, l: la.combo.length }); else if (la && la.kind === 'dog') h.push({ s: a.seat, t: 'dog', r: 0, l: 1 }); }
  }
  function old(g, s) { return ex4.give(g, s) || ex3.give(g, s) || B.botExchange(g, s, { keepSpecials: true }); }
  function give(g, s, hum) { return hum[s] ? old(g, s) : XN.give(g, s, { hum: hum }); }
  function can(g, s) { return g.phase === 'play' && g.turnSeat === s && !g.playedFirst[s] && !g.tichu[s] && !(g.tichu[(s + 2) % 4] > 0) && g.finished.indexOf(s) < 0; }
  function pre(g, s, hum) {                                                    // 카드 전의 결정. null이면 카드를 낼 차례
    if (g.phase === 'grand' && !g.grandAnswered[s]) return { type: 'call_grand', seat: s, call: !(g.tichu[(s + 2) % 4] > 0) && D.grand(g.hands[s]) };
    if (g.phase === 'exchange' && !g.exchangeGive[s]) return { type: 'submit_exchange', seat: s, give: give(g, s, hum) };
    if (can(g, s) && (hum[s] ? D.tichu(g.hands[s]) : D.pFirst14(g.hands[s]) >= LO && CN.gain(g, s, hum) > 0)) return { type: 'call_tichu', seat: s };
    return g.phase === 'play' && g.turnSeat === s && g.finished.indexOf(s) < 0 ? null : B.botDecide(g, s, 'normal');
  }
  function card(g, s, hum, h) {
    var gm = C.genMoves(g.hands[s], g.currentCombo, g.wish), cs = gm.moves.map(function (m) { return { c: m.cards, t: m.combo.type, r: m.combo.rank, l: m.combo.length }; }); if (g.currentCombo && !gm.forced) cs.push({ t: 'pass' });
    var t = hum[s], d = cs[cs.length === 1 ? 0 : t === 1 ? supPick(g, s, cs, h) : (t === 2 ? man : t === 3 ? strong : bot).pick(g, s, cs)], a = d.t === 'pass' ? { type: 'pass_turn', seat: s } : { type: 'play_cards', seat: s, cards: d.c };
    if (d.c && d.c.indexOf('MJ') >= 0) { var w = B.botWish(g.hands[s].filter(function (x) { return d.c.indexOf(x) < 0; }), null); if (w) a.wish = w; }
    return t ? a : B.guardPartnerDog(g, s, B.guardPhoenixSingle(g, s, B.guardDragonSingle(g, s, B.guardPartnerTichu(g, s, a))));
  }
  function over(g) { return g.phase === 'roundEnd' || g.phase === 'gameEnd'; }
  function finish(g, hum, team, h) {                                           // 끝까지 두고 우리 팀 − 상대 팀. 실패하면 null
    h = h ? h.slice() : [];
    for (var k = 0; !over(g); k++) { var w = g.waitingOn(); if (!w.length || k > 900) return null; var s = w[0], a = pre(g, s, hum) || card(g, s, hum, h); if (!a || !g.apply(a).ok) return null; note(g, a, h); }
    var d = g.roundSummary && g.roundSummary.deltas; return d ? (team ? d.teamB - d.teamA : d.teamA - d.teamB) : null;
  }
  return { C: C, B: B, D: D, XN: XN, CN: CN, old: old, give: give, seats: seats, pre: pre, card: card, note: note, finish: finish, over: over, hash: hash };
};
