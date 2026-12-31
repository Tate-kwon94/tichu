#!/usr/bin/env node
/* 파트너 약속 검사 — 파트너가 티츄를 부르고 아직 살아 있으면, 선에서 개는 반드시 파트너에게 넘긴다(6단).
 * 실행: node test/dog-promise.js */
'use strict';
var assert = require('assert'), R = require('path').join(__dirname, '..'), C = require(R + '/shared/tichu-core.js'), B = require(R + '/shared/bots.js');
assert.strictEqual(typeof B.guardPartnerDog, 'function', 'guardPartnerDog가 없다');
function lead(seed, edit) {                                    // 개를 든 좌석이 선인 실제 국면
  for (;; seed++) {
    var g = new C.Game({ seed: seed, targetScore: 500 });
    for (var k = 0; g.phase !== 'play' && k < 50; k++) { var s = g.waitingOn()[0]; assert(g.apply(B.botDecide(g, s, 'normal')).ok); }
    for (k = 0; k < 200 && g.phase === 'play'; k++) {
      var t = g.turnSeat;
      if (!g.currentCombo && g.hands[t].indexOf('DG') >= 0 && g.hands[t].length > 3 && !g.finished.length && !g.wish) {
        g.tichu = [0, 0, 0, 0]; if (edit) edit(g, t);
        var low = g.hands[t].filter(function (c) { return !C.isSpecial(c); })[0];
        return { g: g, s: t, m: (t + 2) % 4, other: { type: 'play_cards', seat: t, cards: [low] } };
      }
      var a = B.botDecide(g, t, 'normal'); if (a.cards && a.cards[0] === 'DG') break; assert(g.apply(a).ok);
    }
  }
}
function same(p, msg) { assert.strictEqual(B.guardPartnerDog(p.g, p.s, p.other), p.other, msg); }
var p = lead(1, function (g, t) { g.tichu[(t + 2) % 4] = 100; }), a = B.guardPartnerDog(p.g, p.s, p.other);
assert.deepStrictEqual(a.cards, ['DG'], '파트너가 티츄인데 개를 넘기지 않았다'); assert(p.g.apply(a).ok, '엔진이 거부했다'); assert.strictEqual(p.g.turnSeat, p.m, '선이 파트너에게 가지 않았다');
p = lead(50, function (g, t) { g.tichu[(t + 2) % 4] = 200; }); assert.deepStrictEqual(B.guardPartnerDog(p.g, p.s, p.other).cards, ['DG'], '라지 티츄에도 넘겨야 한다');
same(lead(100), '선언이 없으면 그대로 둔다');
same(lead(150, function (g, t) { g.tichu[(t + 1) % 4] = 100; }), '상대만 선언했으면 그대로 둔다');
same(lead(200, function (g, t) { g.tichu[(t + 2) % 4] = 100; g.tichu[t] = 100; }), '나도 선언했으면 그대로 둔다');
same(lead(250, function (g, t) { g.tichu[(t + 2) % 4] = 100; g.finished = [(t + 1) % 4]; g.firstOutSeat = (t + 1) % 4; }), '1등이 이미 나왔으면(티츄 끝) 그대로 둔다');
p = lead(300, function (g, t) { g.tichu[(t + 2) % 4] = 100; g.wish = C.rankOf(g.hands[t].filter(function (c) { return !C.isSpecial(c); })[0]); }); same(p, '소원 때문에 개를 낼 수 없으면 그대로 둔다');
p = lead(350, function (g, t) { g.tichu[(t + 2) % 4] = 100; }); assert(p.g.apply(p.other).ok); var s2 = p.g.turnSeat, ps = { type: 'pass_turn', seat: s2 }; assert.strictEqual(B.guardPartnerDog(p.g, s2, ps), ps, '받는 차례에는 관여하지 않는다');
// 무작위 진행: 좌석마다 선언을 강제하고 끝까지 — 약속 위반 0, 거부된 수 0
var seen = 0;
for (var sd = 1000; sd < 1400; sd++) {
  var g = new C.Game({ seed: sd, targetScore: 500 }), k = 0;
  while (g.phase !== 'roundEnd' && g.phase !== 'gameEnd' && ++k < 800) {
    if (g.phase === 'play' && k < 40 && !g.finished.length) g.tichu[sd % 4] = 100;
    var s = g.waitingOn()[0], m = (s + 2) % 4, x = B.guardPartnerDog(g, s, B.botDecide(g, s, 'normal'));
    if (g.phase === 'play' && g.turnSeat === s && !g.currentCombo && g.tichu[m] > 0 && !g.tichu[s] && !g.finished.length && g.hands[s].indexOf('DG') >= 0 && !C.genMoves(g.hands[s], null, g.wish).forced) { seen++; assert.strictEqual(x.cards && x.cards[0], 'DG', '약속 위반: 시드 ' + sd); }
    assert(g.apply(x).ok, '거부된 수: 시드 ' + sd);
  }
}
assert(seen >= 20, '검사한 국면이 너무 적다: ' + seen);
console.log('개 약속 정상: 위반 0회 (해당 국면 ' + seen + '회), 거부된 수 0');
