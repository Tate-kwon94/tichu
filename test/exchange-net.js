#!/usr/bin/env node
/* 6·7단 교환 망 검사 — 숨은 패를 보지 않는가, 규칙에 맞는 세 장을 주는가, 고르기가 전수 채점과 같은가.
 * 실행: node test/exchange-net.js [망.json] */
'use strict';
var assert = require('assert'), fs = require('fs'), R = require('path').join(__dirname, '..');
var C = require(R + '/shared/tichu-core.js'), XN = require(R + '/shared/exchange-net.js');
function rng(s) { return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
(process.argv[2] ? [process.argv[2]] : ['6', '7'].map(function (d) { return R + '/shared/weights-exchange' + d + '.json'; })).forEach(function (file) {
var net = XN.create(JSON.parse(fs.readFileSync(file, 'utf8'))), n = 0, kinds = {};
for (var sd = 1; sd <= 60; sd++) {
  var g = new C.Game({ seed: sd, targetScore: 500 }), s = sd % 4, r = rng(sd);
  for (var q = 0; q < 4; q++) assert(g.apply({ type: 'call_grand', seat: q, call: sd % 5 === 0 && q === (s + 1) % 4 }).ok);
  var hum = [0, 1, 2, 3].map(function (z) { return (sd >> z) & 1; });   // 사람 자리를 여러 모양으로
  var before = JSON.stringify(g), a = net.give(g, s, hum); assert.strictEqual(JSON.stringify(g), before, '판단이 실제 판을 건드렸다');
  // 남의 손패를 통째로 뒤섞고, 남이 먼저 낸 교환을 넣어도 같은 답
  var x = g.clone(), o = [1, 2, 3].map(function (d) { return (s + d) % 4; }), pool = [].concat(x.hands[o[0]], x.hands[o[1]], x.hands[o[2]]);
  for (var i = pool.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)), t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
  o.forEach(function (z, k) { x.hands[z] = pool.slice(k * 14, k * 14 + 14); });
  assert.deepStrictEqual(net.give(x, s, hum), a, '숨은 패에 따라 교환이 달라졌다(훔쳐보기)');
  o.forEach(function (z) { var gv = {}; [0, 1, 2, 3].filter(function (w) { return w !== z; }).forEach(function (w, k) { gv[w] = x.hands[z][k]; }); assert(x.apply({ type: 'submit_exchange', seat: z, give: gv }).ok); });
  assert.deepStrictEqual(net.give(x, s, hum), a, '남이 먼저 낸 교환을 보고 달라졌다(훔쳐보기)');
  // 전수 채점의 최고점과 같은 선택인가
  var best = -Infinity, cnt = 0; net.all(g, s, function (l, m, rr, v) { cnt++; if (v > best) best = v; }, hum);
  assert.strictEqual(cnt, 14 * 13 * 12, '모든 교환을 따져 보지 않았다'); var got = null; net.all(g, s, function (l, m, rr, v) { if (v === best) got = [l, m, rr]; }, hum);
  assert.deepStrictEqual([a[(s + 1) % 4], a[(s + 2) % 4], a[(s + 3) % 4]], got, '최고점이 아닌 교환을 골랐다');
  assert(g.apply({ type: 'submit_exchange', seat: s, give: a }).ok, '엔진이 교환을 거부했다'); kinds[C.isSpecial(got[1]) ? 'S' : C.rankOf(got[1])] = 1; n++;
}
assert(Object.keys(kinds).length >= 4, '손패가 달라도 늘 같은 것만 준다');
console.log('exchange-net(' + require('path').basename(file) + '): ' + n + '손패 훔쳐보기 0, 모두 규칙에 맞음');
});
