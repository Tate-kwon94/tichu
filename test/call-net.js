#!/usr/bin/env node
/* 7단 선언 망 검사 — 숨은 패를 훔쳐보지 않는가, 공개된 것(교환·선언·나온 카드·누가 사람인가)은 실제로 보는가.
 * 실행: node test/call-net.js */
'use strict';
var assert = require('assert'), fs = require('fs'), R = require('path').join(__dirname, '..');
var C = require(R + '/shared/tichu-core.js'), B = require(R + '/shared/bots.js'), CN = require(R + '/shared/call-net.js');
var net = CN.create(JSON.parse(fs.readFileSync(R + '/shared/weights-call7.json', 'utf8')));
function rng(s) { return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
/* 숨은 패 바꿔치기: 남의 손패를 장수만 지켜 뒤섞고, 남끼리 주고받은 카드 기록도 바꾼다 */
function swapHidden(g, s, r) {
  var x = g.clone(), o = [1, 2, 3].map(function (d) { return (s + d) % 4; }), pool = [].concat(x.hands[o[0]], x.hands[o[1]], x.hands[o[2]]), k = 0;
  for (var i = pool.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)), t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
  o.forEach(function (q) { var n = x.hands[q].length; x.hands[q] = pool.slice(k, k + n); k += n; });
  o.forEach(function (q) { if (x.exchangeGive[q]) o.forEach(function (z) { if (z !== q && x.exchangeGive[q][z]) x.exchangeGive[q][z] = pool[Math.floor(r() * pool.length)]; }); if (x.exchangeReceived[q]) x.exchangeReceived[q] = []; });
  return x;
}
var n = 0, moved = { hum: 0, call: 0, got: 0 }, lo = Infinity, hi = -Infinity;
for (var sd = 1; sd <= 40; sd++) {
  var g = new C.Game({ seed: sd, targetScore: 500 }), k = 0, s; while (g.phase !== 'play' && ++k < 50) { s = g.waitingOn()[0]; assert(g.apply(B.botDecide(g, s, 'normal')).ok); }
  for (k = 0; k < 10 && g.phase === 'play'; k++) {
    s = g.turnSeat;
    if (!g.playedFirst[s] && !g.tichu[s]) {
      var hum = [0, 1, 2, 3].map(function (z) { return (sd >> z) & 1; }), before = JSON.stringify(g), v = net.gain(g, s, hum); assert.strictEqual(JSON.stringify(g), before, '판단이 실제 판을 건드렸다'); assert(isFinite(v)); n++; lo = Math.min(lo, v); hi = Math.max(hi, v);
      for (var q = 0; q < 4; q++) assert.strictEqual(net.gain(swapHidden(g, s, rng(sd * 100 + q)), s, hum), v, '숨은 패에 따라 선언 판단이 달라졌다(훔쳐보기)');
      assert(Math.abs(net.margin(g, s, hum) - (5.95 - 0.70 * v) / 0.30) < 1e-9, '문턱 계산이 시험과 다르다');
      if (net.gain(g, s, hum.map(function (h) { return 1 - h; })) !== v) moved.hum++;
      var x = g.clone(); x.tichu[(s + 1) % 4] = x.tichu[(s + 1) % 4] ? 0 : 100; if (net.gain(x, s, hum) !== v) moved.call++;
      x = g.clone(); x.exchangeReceived[s] = []; if (net.gain(x, s, hum) !== v) moved.got++;
    }
    assert(g.apply(B.botDecide(g, g.waitingOn()[0], 'normal')).ok);
  }
}
assert(n > 60, '선언할 국면이 너무 적다: ' + n); Object.keys(moved).forEach(function (m) { assert(moved[m] > n / 2, '공개된 정보를 보지 않는다: ' + m + ' ' + moved[m] + '/' + n); }); assert(lo < -20 && hi > 0, '패가 달라도 답이 거의 같다: ' + lo + '~' + hi);
console.log('call-net: ' + n + '국면 훔쳐보기 0, 부르면 얻는 점수 ' + lo.toFixed(0) + '~' + hi.toFixed(0));
