#!/usr/bin/env node
/* 상상해서 정하는 교환·스몰 선언(7단 후보) 검사 — 숨은 패를 훔쳐보지 않는지가 핵심이다.
 * 실행: node test/foresee.js */
'use strict';
var assert = require('assert'), fs = require('fs'), R = require('path').join(__dirname, '..');
var C = require(R + '/shared/tichu-core.js'), B = require(R + '/shared/bots.js'), P = require(R + '/shared/playout-net.js'), INF = require(R + '/shared/exchange-infer.js'), FS = require(R + '/shared/foresee.js');
function J(f) { return JSON.parse(fs.readFileSync(R + '/shared/' + f, 'utf8')); }
var ex4 = INF.create(J('weights-exchange4.json')), decl = require(R + '/shared/declare.js').load(R + '/shared/weights-declare.json');
var give = function (g, s) { return ex4.give(g, s) || B.botExchange(g, s, { keepSpecials: true }); };
/* 작은 망은 직전 호출과의 차이만 더해 가므로 같은 입력도 소수점 오차로 드물게 달라진다(236번 중 2번). 판단마다 새 망으로 시작해야 '완전히 같다'로 검사할 수 있다. */
var W5 = J('weights-playout5.json'), F = { exchange: function (g, s, o) { return mk().exchange(g, s, o); }, tichu: function (g, s, o) { return mk().tichu(g, s, o); }, _world: function (g, s, r) { return mk()._world(g, s, r); } };
function mk() { return FS.create({ pol: P.create(W5), decl: decl, give: give }); }
function rng(s) { return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function at(seed, phase) { var g = new C.Game({ seed: seed, targetScore: 500 }), k = 0; while (g.phase !== phase && ++k < 50) { var s = g.waitingOn()[0]; assert(g.apply(g.phase === 'exchange' ? { type: 'submit_exchange', seat: s, give: give(g, s) } : B.botDecide(g, s, 'normal')).ok); } return g; }
/* 숨은 패 바꿔치기: 집합·장수·내가 준 카드는 그대로, 나머지는 딴 자리로. 남이 남에게 준 카드 기록도 바꾼다. */
function swapHidden(g, s, r) {
  var x = g.clone(), o = [1, 2, 3].map(function (d) { return (s + d) % 4; }), pin = {}, pool = [];
  var gv = g.exchangeGive[s]; if (g.phase === 'play' && gv) o.forEach(function (q) { if (x.hands[q].indexOf(gv[q]) >= 0) pin[q] = gv[q]; });
  o.forEach(function (q) { x.hands[q].forEach(function (c) { if (c !== pin[q]) pool.push(c); }); });
  for (var i = pool.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)), t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
  var k = 0; o.forEach(function (q) { var n = x.hands[q].length - (pin[q] ? 1 : 0); x.hands[q] = (pin[q] ? [pin[q]] : []).concat(pool.slice(k, k + n)); k += n; });
  o.forEach(function (q) { if (x.exchangeGive[q]) o.forEach(function (z) { if (z !== q && x.exchangeGive[q][z]) x.exchangeGive[q][z] = pool[Math.floor(r() * pool.length)]; }); });
  return x;
}
var seenT = 0, moved = 0;
for (var sd = 1; sd <= 12; sd++) {
  var g = at(sd, 'exchange'), s = sd % 4, before = JSON.stringify(g), a = F.exchange(g, s, { n1: 6, n2: 8, rnd: rng(sd) });
  assert.strictEqual(JSON.stringify(g), before, '교환 판단이 실제 판을 건드렸다');
  var cs = [1, 2, 3].map(function (d) { return a.give[(s + d) % 4]; }); assert.strictEqual(new Set(cs).size, 3); cs.forEach(function (c) { assert(g.hands[s].indexOf(c) >= 0, '손에 없는 카드'); });
  for (var v = 0; v < 4; v++) assert.deepStrictEqual(F.exchange(swapHidden(g, s, rng(900 + sd * 10 + v)), s, { n1: 6, n2: 8, rnd: rng(sd) }), a, '숨은 패에 따라 교환이 달라졌다(훔쳐보기)');
  var h = g.clone(); [1, 2, 3].forEach(function (d) { var q = (s + d) % 4; h.apply({ type: 'submit_exchange', seat: q, give: give(h, q) }); });
  assert.deepStrictEqual(F.exchange(h, s, { n1: 6, n2: 8, rnd: rng(sd) }), a, '남이 먼저 낸 교환 카드를 보고 달라졌다(훔쳐보기)');
  if (JSON.stringify(a.give) !== JSON.stringify(give(g, s))) moved++;
  assert(h.apply({ type: 'submit_exchange', seat: s, give: a.give }).ok, '엔진이 교환을 거부했다');
  // 선언: 첫 차례
  for (var k = 0; k < 12 && h.phase === 'play'; k++) {
    var t = h.turnSeat;
    if (!h.playedFirst[t] && !h.tichu[t]) {
      var b2 = JSON.stringify(h), d = F.tichu(h, t, { n: 16, lo: 0, rnd: rng(sd + k) }); assert.strictEqual(JSON.stringify(h), b2, '선언 판단이 실제 판을 건드렸다'); assert.strictEqual(typeof d.call, 'boolean'); seenT++;
      for (v = 0; v < 3; v++) assert.deepStrictEqual(F.tichu(swapHidden(h, t, rng(700 + sd * 10 + v)), t, { n: 16, lo: 0, rnd: rng(sd + k) }), d, '숨은 패에 따라 선언이 달라졌다(훔쳐보기)');
      var w = F._world(h, t, rng(sd)); for (var q2 = 0; q2 < 4; q2++) assert.strictEqual(w.hands[q2].length, h.hands[q2].length); assert.deepStrictEqual(w.hands[t], h.hands[t]);
      assert.deepStrictEqual([].concat.apply([], w.hands).sort(), [].concat.apply([], h.hands).sort(), '카드가 사라지거나 늘었다');
      [1, 2, 3].forEach(function (d2) { var z = (t + d2) % 4, c = h.exchangeGive[t][z]; if (h.hands[z].indexOf(c) >= 0) assert(w.hands[z].indexOf(c) >= 0, '내가 준 카드가 딴 자리로 갔다'); });
    }
    assert(h.apply(B.botDecide(h, h.waitingOn()[0], 'normal')).ok);
  }
}
assert(moved > 0, '교환이 한 번도 바뀌지 않았다(기능이 안 켜짐)'); assert(seenT > 20);
console.log('foresee: 훔쳐보기 0, 교환 12판 중 ' + moved + '판에서 다른 카드, 선언 판단 ' + seenT + '회 통과');
