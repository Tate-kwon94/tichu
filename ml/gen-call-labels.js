#!/usr/bin/env node
/* 스몰 티츄 선언 망의 정답 — 봇이 부를지 정하는 순간마다 같은 판을 둘로 갈라(부름/이번엔 안 부름) 끝까지 둔 점수차를 적는다.
 * 카드는 탐색 없이 작은 망으로 둔다(한 판 0.5ms). 자리 구성은 실제 쓰임을 섞는다: 봇 넷, 사람+봇 대 사람+봇, 사람 셋+봇 하나, 무작위.
 * 사용: node ml/gen-call-labels.js <작은 망.json> <시드> <초> <out.bin> [선언 망.json: 있으면 봇은 모두 이 망으로 부르고, 안 부른 쪽도 다음 차례부터 다시 부를 수 있다]
 * 레코드: call-net rec 37바이트 | 점수차 int16 */
'use strict';
var fs = require('fs'), path = require('path'), R = path.join(__dirname, '..'), A = process.argv.slice(2);
var C = require(R + '/shared/tichu-core.js'), B = require(R + '/shared/bots.js'), P = require(R + '/shared/playout-net.js'), INF = require(R + '/shared/exchange-infer.js'), CN = require(R + '/shared/call-net.js');
function J(f) { return JSON.parse(fs.readFileSync(path.resolve(R, f), 'utf8')); }
var ex4 = INF.create(J('shared/weights-exchange4.json')), ex3 = INF.create(J('shared/weights-exchange3.json')), D = require(R + '/shared/declare.js').load(R + '/shared/weights-declare.json'), XN = require(R + '/shared/exchange-net.js').create(J('ml/nets6/x12.json'));
var bot = P.create(J(A[0])), st = J('ml/standin/h64_A.json'), man = P.create(Object.assign({}, J('shared/weights-playout5.json'), { cal: st.cal })), net = A[4] ? CN.create(J(A[4])) : null, LO = 0.10;
function can(g, s) { return g.phase === 'play' && g.turnSeat === s && !g.playedFirst[s] && !g.tichu[s] && !(g.tichu[(s + 2) % 4] > 0) && g.finished.indexOf(s) < 0; }
function wants(g, s, hum) { return hum[s] || !net ? D.tichu(g.hands[s]) : D.pFirst14(g.hands[s]) >= LO && net.gain(g, s, hum) > 0; }
function card(g, s, hum) {
  var gm = C.genMoves(g.hands[s], g.currentCombo, g.wish), cs = gm.moves.map(function (m) { return { c: m.cards, t: m.combo.type, r: m.combo.rank, l: m.combo.length }; }); if (g.currentCombo && !gm.forced) cs.push({ t: 'pass' });
  var d = cs[cs.length === 1 ? 0 : (hum[s] ? man : bot).pick(g, s, cs)], a = d.t === 'pass' ? { type: 'pass_turn', seat: s } : { type: 'play_cards', seat: s, cards: d.c };
  if (d.c && d.c.indexOf('MJ') >= 0) { var w = B.botWish(g.hands[s].filter(function (x) { return d.c.indexOf(x) < 0; }), null); if (w) a.wish = w; }
  return hum[s] ? a : B.guardPartnerDog(g, s, B.guardPhoenixSingle(g, s, B.guardDragonSingle(g, s, B.guardPartnerTichu(g, s, a))));
}
function pre(g, s, hum) {                                                      // 카드 전의 결정
  if (g.phase === 'grand' && !g.grandAnswered[s]) return { type: 'call_grand', seat: s, call: !(g.tichu[(s + 2) % 4] > 0) && D.grand(g.hands[s]) };
  if (g.phase === 'exchange' && !g.exchangeGive[s]) return { type: 'submit_exchange', seat: s, give: hum[s] ? ex4.give(g, s) || ex3.give(g, s) || B.botExchange(g, s, { keepSpecials: true }) : XN.give(g, s) };
  return g.phase === 'play' && g.turnSeat === s && g.finished.indexOf(s) < 0 ? null : B.botDecide(g, s, 'normal');
}
function over(g) { return g.phase === 'roundEnd' || g.phase === 'gameEnd'; }
/* skip: 이번 차례엔 부르지 않는 자리. 선언 망이 없으면(1차) 끝까지 부르지 않는다 */
function finish(g, hum, skip, team) {
  for (var k = 0; !over(g); k++) {
    var w = g.waitingOn(); if (!w.length || k > 900) return null; var s = w[0], a = pre(g, s, hum);
    if (!a) { if (s !== skip && can(g, s) && wants(g, s, hum)) a = { type: 'call_tichu', seat: s }; else { a = card(g, s, hum); if (net && s === skip) skip = -1; } }
    if (!g.apply(a).ok) return null;
  }
  var d = g.roundSummary && g.roundSummary.deltas; return d ? (team ? d.teamB - d.teamA : d.teamA - d.teamB) : null;
}
var fd = fs.openSync(A[3], 'w'), end = Date.now() + 1000 * A[2], n = 0, bad = 0, rounds = 0, buf = [], sum = 0, sq = 0;
for (var i = 0; Date.now() < end; i++) {
  var sd = +A[1] + i, g = new C.Game({ seed: sd, targetScore: 500 }), u = sd % 20, o = (sd >> 5) & 3, hum = [0, 0, 0, 0]; rounds++;
  if (u < 6) ; else if (u < 13) { hum[o] = 1; hum[(o + (sd >> 7 & 1 ? 1 : 3)) % 4] = 1; } else if (u < 18) { hum = [1, 1, 1, 1]; hum[o] = 0; } else hum = hum.map(function (_, q) { return sd >> (9 + q) & 1; });
  for (var k = 0; !over(g) && k < 900; k++) {
    var w = g.waitingOn(); if (!w.length) break; var s = w[0], a = pre(g, s, hum);
    if (!a && can(g, s)) {
      var call = wants(g, s, hum);
      if (!hum[s] && D.pFirst14(g.hands[s]) >= LO) {
        var yes = g.clone(), no = g.clone(); yes.apply({ type: 'call_tichu', seat: s }); var x = finish(yes, hum, -1, s % 2), y = finish(no, hum, s, s % 2);
        if (x == null || y == null) bad++; else { var b = Buffer.alloc(CN.NB + 2); b.set(CN.rec(g, s, hum)); b.writeInt16LE(x - y, CN.NB); buf.push(b); n++; sum += x - y; sq += (x - y) * (x - y); }
        if (i * 2654435761 >>> 31) call = false;                               // 절반은 부를 만해도 안 부르고 넘어가, 나중 차례의 강한 패도 배운다
      }
      if (call) a = { type: 'call_tichu', seat: s };
    }
    if (!a) a = card(g, s, hum); if (!g.apply(a).ok) { bad++; break; }
  }
  if (buf.length > 5000) { fs.writeSync(fd, Buffer.concat(buf)); buf = []; }
}
if (buf.length) fs.writeSync(fd, Buffer.concat(buf));
console.log(path.basename(A[3]) + ': 판 ' + rounds + ', 정답 ' + n + ', 불량 ' + bad + ', 평균 ' + (sum / n).toFixed(1) + ', 표준편차 ' + Math.sqrt(sq / n - sum * sum / n / n).toFixed(0));
