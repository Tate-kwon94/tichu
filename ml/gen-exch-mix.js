#!/usr/bin/env node
/* 교환 망의 정답, 사람 대역을 섞은 판 — gen-exch-labels.js와 같은 방식이되 사람 자리는 대역이 교환하고 둔다(seatmix.js).
 * 봇 자리마다 교환 후보 K개를 같은 상상 패 W판에서 끝까지 둬 보고 평균 점수를 적는다.
 * 사용: node ml/gen-exch-mix.js <망.json> <교환 망.json> <선언 망.json> <시드> <초> <out.bin> [K=14] [W=12]
 * 레코드(바이트): 손패 14 | 라지 선언(나·다음·파트너·앞) 4 | 사람 자리 비트(다음·파트너·앞) 1 | 후보 K×3 | 점수 K×float32(후보 평균을 뺀 값) */
'use strict';
var fs = require('fs'), path = require('path'), R = path.join(__dirname, '..'), A = process.argv.slice(2);
var M = require('./seatmix.js')({ bot: A[0], xn: A[1], call: A[2] }), C = M.C, W0 = require(R + '/shared/foresee.js').create({ pol: null, decl: M.D, give: null })._world;
var K = +A[6] || 14, W = +A[7] || 12, end = Date.now() + 1000 * A[4], CI = {}; C.makeDeck().forEach(function (c, i) { CI[c] = i; });
function pw(id) { return id === 'DR' ? 21 : id === 'PH' ? 20 : id === 'DG' ? 1.5 : id === 'MJ' ? 1 : C.rankOf(id); }
function ri(n) { return Math.floor(Math.random() * n); }
function gok(h8) { return M.D.grand(h8); }
function score(g, s, hum, cs, q) {
  var sum = cs.map(function () { return 0; });
  for (var i = 0; i < W; i++) {
    var w = W0(g, s, Math.random, gok); for (var t = 0; t < 4; t++) if (t !== s && !w.apply({ type: 'submit_exchange', seat: t, give: M.give(w, t, hum) }).ok) return null;
    for (var j = 0; j < cs.length; j++) { var x = w.clone(), y = {}; y[q[0]] = cs[j][0]; y[q[1]] = cs[j][1]; y[q[2]] = cs[j][2]; var v = x.apply({ type: 'submit_exchange', seat: s, give: y }).ok ? M.finish(x, hum, s % 2) : null; if (v == null) return null; sum[j] += v / W; }
  }
  return sum;
}
var fd = fs.openSync(A[5], 'w'), n = 0, bad = 0, games = 0;
for (var i = 0; Date.now() < end; i++) {
  var sd = +A[3] + i, g = new C.Game({ seed: sd, targetScore: 500 }), hum = M.seats(sd); games++;
  while (g.phase === 'grand') { var w = g.waitingOn()[0]; g.apply(M.pre(g, w, hum)); }
  for (var s = 0; s < 4 && Date.now() < end; s++) if (!hum[s]) {
    var h = g.hands[s].slice().sort(function (a, b) { return pw(a) - pw(b); }), q = [(s + 1) % 4, (s + 2) % 4, (s + 3) % 4], b = M.give(g, s, hum), cs = [], have = {};
    var add = function (l, m, r) { var k = l + m + r; if (l === m || m === r || l === r || have[k]) return; have[k] = 1; cs.push([l, m, r]); };
    add(b[q[0]], b[q[1]], b[q[2]]); var o4 = M.old(g, s); add(o4[q[0]], o4[q[1]], o4[q[2]]); M.XN.top(g, s, 5, hum).forEach(function (x) { add(x[0], x[1], x[2]); });
    for (var z = 0; cs.length < K && z < 200; z++) {
      var u = z % 3, c = cs[0].slice();
      if (u === 0) { c[ri(3)] = h[ri(14)]; add(c[0], c[1], c[2]); } else if (u === 1) add(h[ri(6)], h[13 - ri(6)], h[ri(6)]); else add(h[ri(14)], h[ri(14)], h[ri(14)]);
    }
    if (cs.length < K) { bad++; continue; }
    cs.length = K; var v = score(g, s, hum, cs, q); if (!v) { bad++; continue; }
    var m = v.reduce(function (a, x) { return a + x; }, 0) / K, buf = Buffer.alloc(19 + K * 7);
    g.hands[s].forEach(function (x, j) { buf[j] = CI[x]; }); [0, 1, 2, 3].forEach(function (d) { buf[14 + d] = g.tichu[(s + d) % 4] >= 200 ? 1 : 0; }); q.forEach(function (t, d) { if (hum[t]) buf[18] |= 1 << d; });
    cs.forEach(function (x, j) { for (var e = 0; e < 3; e++) buf[19 + j * 3 + e] = CI[x[e]]; buf.writeFloatLE(v[j] - m, 19 + K * 3 + j * 4); });
    fs.writeSync(fd, buf); n++;
  }
}
console.log(path.basename(A[5]) + ': 판 ' + games + ', 손패 ' + n + ', 불량 ' + bad);
