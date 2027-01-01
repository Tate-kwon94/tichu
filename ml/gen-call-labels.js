#!/usr/bin/env node
/* 스몰 티츄 선언 망의 정답 — 봇이 부를지 정하는 순간마다 같은 판을 둘로 갈라(부름/이번엔 안 부름) 끝까지 둔 점수차를 적는다.
 * 카드는 탐색 없이 작은 망으로 둔다(한 판 0.5ms). 자리 구성은 실제 쓰임을 섞는다: 봇 넷, 사람+봇 대 사람+봇, 사람 셋+봇 하나, 무작위.
 * 사용: node ml/gen-call-labels.js <작은 망.json> <시드> <초> <out.bin> [선언 망.json: 있으면 봇은 모두 이 망으로 부르고, 안 부른 쪽도 다음 차례부터 다시 부를 수 있다]
 * 여섯째 인자(쉼표): sup = 사람 자리를 시합과 같은 대역(super3)으로 둔다, mix = 그 순간을 상상으로도 재서 함께 적는다(방법 비교용)
 * 레코드: call-net rec 37바이트 | 점수차 int16 [| mix: 상상 64·256·1,024판 평균, "다음 차례에 다시 부를 수 있는" 상상 64·256판 평균 int16(×10) | 사람 자리 수 u8] */
'use strict';
var fs = require('fs'), path = require('path'), R = path.join(__dirname, '..'), A = process.argv.slice(2);
var C = require(R + '/shared/tichu-core.js'), B = require(R + '/shared/bots.js'), P = require(R + '/shared/playout-net.js'), INF = require(R + '/shared/exchange-infer.js'), CN = require(R + '/shared/call-net.js');
function J(f) { return JSON.parse(fs.readFileSync(path.resolve(R, f), 'utf8')); }
var ex4 = INF.create(J('shared/weights-exchange4.json')), ex3 = INF.create(J('shared/weights-exchange3.json')), D = require(R + '/shared/declare.js').load(R + '/shared/weights-declare.json'), XN = require(R + '/shared/exchange-net.js').create(J('ml/nets6/x12.json'));
var bot = P.create(J(A[0])), st = J('ml/standin/h64_A.json'), man = P.create(Object.assign({}, J('shared/weights-playout5.json'), { cal: st.cal })), net = A[4] ? CN.create(J(A[4])) : null, LO = 0.10, FL = (A[5] || '').split(','), MIX = FL.indexOf('mix') >= 0;
var SUP = FL.indexOf('sup') >= 0 ? require('./fast-net.js').load(R + '/shared/weights-super3.json') : null, SC = SUP && J('ml/standin/super3_A.json').cal;
var fore = MIX ? require(R + '/shared/foresee.js').create({ pol: bot, decl: D, give: function (g, s) { return ex4.give(g, s) || ex3.give(g, s) || B.botExchange(g, s, { keepSpecials: true }); } }) : null;
function supPick(g, s, cs, h) { var y = SUP.logits(SUP.makeRecord(g, s, cs, h)), sit = P.calSit(g, s), bv = -Infinity, i = 0; for (var j = 0; j < cs.length; j++) { var z = y[j] + P.calOf(SC, sit, g, cs[j]); if (z > bv) { bv = z; i = j; } } return i; }
function note(g, a, h) {                                                       // 대역 망이 보는 진행 기록(match-partner.js의 round()와 같은 꼴)
  if (a.type === 'pass_turn') h.push({ s: a.seat, t: 'pass', r: 0, l: 0 });
  else if (a.type === 'play_cards') { var la = g.lastAction; if (la && la.combo) h.push({ s: a.seat, t: la.combo.type, r: la.combo.rank, l: la.combo.length }); else if (la && la.kind === 'dog') h.push({ s: a.seat, t: 'dog', r: 0, l: 1 }); }
}
function mean(d, n) { var u = 0, k = Math.min(n, d.length); for (var i = 0; i < k; i++) u += d[i] / k; return Math.round(10 * u); }
function can(g, s) { return g.phase === 'play' && g.turnSeat === s && !g.playedFirst[s] && !g.tichu[s] && !(g.tichu[(s + 2) % 4] > 0) && g.finished.indexOf(s) < 0; }
function wants(g, s, hum) { return hum[s] || !net ? D.tichu(g.hands[s]) : D.pFirst14(g.hands[s]) >= LO && net.gain(g, s, hum) > 0; }
function card(g, s, hum, h) {
  var gm = C.genMoves(g.hands[s], g.currentCombo, g.wish), cs = gm.moves.map(function (m) { return { c: m.cards, t: m.combo.type, r: m.combo.rank, l: m.combo.length }; }); if (g.currentCombo && !gm.forced) cs.push({ t: 'pass' });
  var d = cs[cs.length === 1 ? 0 : hum[s] && SUP ? supPick(g, s, cs, h) : (hum[s] ? man : bot).pick(g, s, cs)], a = d.t === 'pass' ? { type: 'pass_turn', seat: s } : { type: 'play_cards', seat: s, cards: d.c };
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
function finish(g, hum, skip, team, h) {
  h = h.slice();
  for (var k = 0; !over(g); k++) {
    var w = g.waitingOn(); if (!w.length || k > 900) return null; var s = w[0], a = pre(g, s, hum);
    if (!a) { if (s !== skip && can(g, s) && wants(g, s, hum)) a = { type: 'call_tichu', seat: s }; else { a = card(g, s, hum, h); if (net && s === skip) skip = -1; } }
    if (!g.apply(a).ok) return null; note(g, a, h);
  }
  var d = g.roundSummary && g.roundSummary.deltas; return d ? (team ? d.teamB - d.teamA : d.teamA - d.teamB) : null;
}
var fd = fs.openSync(A[3], 'w'), end = Date.now() + 1000 * A[2], n = 0, bad = 0, rounds = 0, buf = [], sum = 0, sq = 0;
for (var i = 0; Date.now() < end; i++) {
  var sd = +A[1] + i, g = new C.Game({ seed: sd, targetScore: 500 }), u = sd % 20, o = (sd >> 5) & 3, hum = [0, 0, 0, 0], h = []; rounds++; if (MIX) u = [0, 5, 6, 7, 8, 9, 10, 11, 12, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16][u];   // 비교용은 2대2를 70%로
  if (u < 6) ; else if (u < 13) { hum[o] = 1; hum[(o + (sd >> 7 & 1 ? 1 : 3)) % 4] = 1; } else if (u < 18) { hum = [1, 1, 1, 1]; hum[o] = 0; } else hum = hum.map(function (_, q) { return sd >> (9 + q) & 1; });
  for (var k = 0; !over(g) && k < 900; k++) {
    var w = g.waitingOn(); if (!w.length) break; var s = w[0], a = pre(g, s, hum);
    if (!a && can(g, s)) {
      var call = wants(g, s, hum);
      if (!hum[s] && D.pFirst14(g.hands[s]) >= LO) {
        var yes = g.clone(), no = g.clone(); yes.apply({ type: 'call_tichu', seat: s }); var x = finish(yes, hum, -1, s % 2, h), y = finish(no, hum, s, s % 2, h);
        if (x == null || y == null) bad++; else { var b = Buffer.alloc(CN.NB + (MIX ? 13 : 2)); b.set(CN.rec(g, s, hum)); b.writeInt16LE(x - y, CN.NB);
          if (MIX) {
            var d1 = fore.tichu(g, s, { n: 1024, lo: 0, all: true }), d2 = fore.tichu(g, s, { n: 256, lo: 0, all: true, later: function (q, z) { return D.pFirst14(q.hands[z]) >= LO && net.gain(q, z, hum) > 0; } });
            [mean(d1, 64), mean(d1, 256), mean(d1, 1024), mean(d2, 64), mean(d2, 256)].forEach(function (v, z) { b.writeInt16LE(v, CN.NB + 2 + 2 * z); }); b[CN.NB + 12] = hum[0] + hum[1] + hum[2] + hum[3];
          }
          buf.push(b); n++; sum += x - y; sq += (x - y) * (x - y); }
        if (i * 2654435761 >>> 31) call = false;                               // 절반은 부를 만해도 안 부르고 넘어가, 나중 차례의 강한 패도 배운다
      }
      if (call) a = { type: 'call_tichu', seat: s };
    }
    if (!a) a = card(g, s, hum, h); if (!g.apply(a).ok) { bad++; break; } note(g, a, h);
  }
  if (buf.length > (MIX ? 200 : 5000)) { fs.writeSync(fd, Buffer.concat(buf)); buf = []; }
}
if (buf.length) fs.writeSync(fd, Buffer.concat(buf));
console.log(path.basename(A[3]) + ': 판 ' + rounds + ', 정답 ' + n + ', 불량 ' + bad + ', 평균 ' + (sum / n).toFixed(1) + ', 표준편차 ' + Math.sqrt(sq / n - sum * sum / n / n).toFixed(0));
