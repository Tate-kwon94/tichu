#!/usr/bin/env node
/* 6단 교환 망 검사 — 숨은 패를 보지 않는가, 규칙에 맞는 세 장을 주는가, 고르기가 전수 채점과 같은가.
 * 실행: node test/exchange-net.js [망.json] */
'use strict';
var assert = require('assert'), fs = require('fs'), R = require('path').join(__dirname, '..');
var C = require(R + '/shared/tichu-core.js'), XN = require(R + '/shared/exchange-net.js');
var net = XN.create(JSON.parse(fs.readFileSync(process.argv[2] || R + '/shared/weights-exchange6.json', 'utf8')));
function rng(s) { return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
var n = 0, kinds = {};
for (var sd = 1; sd <= 60; sd++) {
  var g = new C.Game({ seed: sd, targetScore: 500 }), s = sd % 4, r = rng(sd);
  for (var q = 0; q < 4; q++) assert(g.apply({ type: 'call_grand', seat: q, call: sd % 5 === 0 && q === (s + 1) % 4 }).ok);
  var before = JSON.stringify(g), a = net.give(g, s); assert.strictEqual(JSON.stringify(g), before, '판단이 실제 판을 건드렸다');
  // 남의 손패를 통째로 뒤섞고, 남이 먼저 낸 교환을 넣어도 같은 답
  var x = g.clone(), o = [1, 2, 3].map(function (d) { return (s + d) % 4; }), pool = [].concat(x.hands[o[0]], x.hands[o[1]], x.hands[o[2]]);
  for (var i = pool.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)), t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
  o.forEach(function (z, k) { x.hands[z] = pool.slice(k * 14, k * 14 + 14); });
  assert.deepStrictEqual(net.give(x, s), a, '숨은 패에 따라 교환이 달라졌다(훔쳐보기)');
  o.forEach(function (z) { var gv = {}; [0, 1, 2, 3].filter(function (w) { return w !== z; }).forEach(function (w, k) { gv[w] = x.hands[z][k]; }); assert(x.apply({ type: 'submit_exchange', seat: z, give: gv }).ok); });
  assert.deepStrictEqual(net.give(x, s), a, '남이 먼저 낸 교환을 보고 달라졌다(훔쳐보기)');
  // 전수 채점의 최고점과 같은 선택인가
  var best = -Infinity, cnt = 0; net.all(g, s, function (l, m, rr, v) { cnt++; if (v > best) best = v; });
  assert.strictEqual(cnt, 14 * 13 * 12, '모든 교환을 따져 보지 않았다'); var got = null; net.all(g, s, function (l, m, rr, v) { if (v === best) got = [l, m, rr]; });
  assert.deepStrictEqual([a[(s + 1) % 4], a[(s + 2) % 4], a[(s + 3) % 4]], got, '최고점이 아닌 교환을 골랐다');
  assert(g.apply({ type: 'submit_exchange', seat: s, give: a }).ok, '엔진이 교환을 거부했다'); kinds[C.isSpecial(got[1]) ? 'S' : C.rankOf(got[1])] = 1; n++;
}
assert(Object.keys(kinds).length >= 4, '손패가 달라도 늘 같은 것만 준다');
console.log('exchange-net: ' + n + '손패 훔쳐보기 0, 모두 규칙에 맞음');
