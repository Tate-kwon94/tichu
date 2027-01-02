#!/usr/bin/env node
/* 6단 C — 5단 탐색(+공통 상상 패)이 오래 생각해 내린 결론을 플레이아웃 망의 정답으로 모은다 (docs/DAN6-PARTNER-DESIGN.md).
 * 사용: node ml/gen-dan6-labels.js <예산ms> <시드시작> <판수> <최대초> <출력접두사> [플레이아웃 망.json, 기본 5단 망] [탐색 상수=1] [작은 망 추천 비중=0] [교환 망.json — 있으면 스몰 선언도 상상으로: 합친 6단이 교사] [선언 망.json — 있으면 7단 후보가 교사: 사람 대역을 섞은 판(seatmix.js)에서 봇 자리의 결정만 적는다, 부른 사람 상상 db=1, 선언은 망과 64판 상상을 섞는다]
 * 짝수 시드는 탐색이 고른 수로, 홀수 시드는 지금의 작은 망이 고른 수로 판을 진행한다
 *   — 플레이아웃은 작은 망이 두는 판이라, 탐색이 두는 판의 국면만 배우면 정작 쓰이는 국면을 못 배운다.
 * 출력: gen-playout.js와 같은 특징 파일(.s .sn .k .a .an .y=super3 로짓 .pick=탐색이 고른 수 .hum=0)
 *   + .v(u32 방문수) .q(f32 평균 점수/100, 미방문 0) .rd(u32 결정마다 시드 — 학습·검증을 판 단위로 나누기 위해) */
'use strict';
var path = require('path'), fs = require('fs'), R = path.join(__dirname, '..'), A = process.argv.slice(2);
var C = require(R + '/shared/tichu-core.js'), B = require(R + '/shared/bots.js'), HY = require(R + '/shared/hybrid-bot.js'), P = require(R + '/shared/playout-net.js'), INF = require(R + '/shared/exchange-infer.js');
var J = function (f) { return JSON.parse(fs.readFileSync(path.join(R, 'shared', f), 'utf8')); };
var hy = HY.create(path.join(R, 'shared', 'weights-super3.json')), five = P.create(A[5] ? JSON.parse(fs.readFileSync(path.join(R, A[5]), 'utf8')) : J('weights-playout5.json')), F = require('./fast-net.js').load(path.join(R, 'shared', 'weights-super3.json'));
var ex4 = INF.create(J('weights-exchange4.json')), ex3 = INF.create(J('weights-exchange3.json')), decl = require(R + '/shared/declare.js').load(path.join(R, 'shared', 'weights-declare.json'));
var XN = A[8] ? require(R + '/shared/exchange-net.js').create(JSON.parse(fs.readFileSync(path.join(R, A[8]), 'utf8'))) : null;
var fore = XN ? require(R + '/shared/foresee.js').create({ pol: five, decl: decl }) : null, nCall = 0;
var ms = +A[0], sd0 = +A[1], N = +A[2], end = Date.now() + 1000 * A[3], out = A[4];
var TY = { s: Uint16Array, sn: Uint8Array, k: Uint8Array, a: Uint8Array, an: Uint8Array, y: Float32Array, pick: Uint8Array, hum: Uint8Array, v: Uint32Array, q: Float32Array, rd: Uint32Array };
var buf = {}, fd = {}; Object.keys(TY).forEach(function (e) { buf[e] = []; fd[e] = fs.openSync(out + '.' + e, 'w'); });
var SM = A[9] ? require('./seatmix.js')({ bot: A[5], xn: A[8], call: A[9] }) : null, HUM = [0, 0, 0, 0], CB = [-5.95, 0.70, 0.30];
function call7(g, s) { return fore.tichu(g, s, { n: 64, lo: 0.10, margin: -(CB[0] + CB[1] * SM.CN.gain(g, s, HUM)) / CB[2] }).call; }
function flush() { Object.keys(TY).forEach(function (e) { var t = TY[e].from(buf[e]); fs.writeSync(fd[e], Buffer.from(t.buffer)); buf[e].length = 0; }); }
var si = new Uint16Array(160), ai = new Uint16Array(64), mark = new Uint8Array(56), T = { dec: 0, sims: 0, ms: 0, rounds: 0, bad: 0, same: 0 };
function emit(sd, g, s, r, y) {
  var i, n, c0 = buf.s.length, cs = r.cands; mark.fill(0); P.aliveInto(g, mark);
  for (i = 0; i < 56; i++) if (mark[i]) buf.s.push(i);
  n = P.encState(g, s, si); for (i = 0; i < n; i++) buf.s.push(si[i]);
  buf.sn.push(buf.s.length - c0); buf.k.push(cs.length); buf.pick.push(r.pick); buf.hum.push(0); buf.rd.push(sd);
  for (var k = 0; k < cs.length; k++) {
    n = P.encAct(g, s, cs[k], ai); for (i = 0; i < n; i++) buf.a.push(ai[i]);
    buf.an.push(n); buf.y.push(y[k]); buf.v.push(r.q[k] < -1e8 ? 0 : r.visits[k]); buf.q.push(r.q[k] < -1e8 ? 0 : r.q[k]);
  }
}
function play(g, s, cd) {
  if (cd.t === 'pass') return { type: 'pass_turn', seat: s };
  var a = { type: 'play_cards', seat: s, cards: cd.c };
  if (cd.c.indexOf('MJ') >= 0) { var w = B.botWish(g.hands[s].filter(function (x) { return cd.c.indexOf(x) < 0; }), null); if (w) a.wish = w; }
  return a;
}
function decide(sd, g, s, h, bank) {
  var mate = g.tichu[(s + 2) % 4] > 0;
  if (g.phase === 'play' && g.turnSeat === s && !g.playedFirst[s] && !g.tichu[s] && !mate && (SM ? call7(g, s) && ++nCall : fore ? fore.tichu(g, s).call && ++nCall : decl.tichu(g.hands[s]))) return { type: 'call_tichu', seat: s };
  if (g.phase === 'grand' && !g.grandAnswered[s]) return { type: 'call_grand', seat: s, call: !mate && decl.grand(g.hands[s]) };
  if (g.phase === 'exchange' && !g.exchangeGive[s]) return { type: 'submit_exchange', seat: s, give: (XN && XN.give(g, s, { hum: HUM })) || ex4.give(g, s) || ex3.give(g, s) || B.botExchange(g, s, { keepSpecials: true }) };
  if (!(g.phase === 'play' && g.turnSeat === s && g.finished.indexOf(s) < 0)) return B.botDecide(g, s, 'super4');
  var t0 = Date.now(), r = hy.decidePuct(g, s, h, { wantStats: true, budgetMs: ms, c: +(A[6] || 1), repCap: 1e9, fastPol: five, priorPol: +(A[7] || 0) ? { pol: five, w: +A[7] } : null, crn: true, declBias: SM ? 1 : 0,
    tm: { bank: bank, checkAt: 0.35, stopShare: 0.90, stopMargin: 0.55, maxExtra: 0, hardCap: Math.round(ms * 5000 / 3800) } });
  var a = r.action, K = r.cands.length;
  if (K > 1 && K < 250) {
    T.dec++; T.sims += r.rep; T.ms += Date.now() - t0;
    var j = five.pick(g, s, r.cands); if (j === r.pick) T.same++;
    emit(sd, g, s, r, F.logits(F.makeRecord(g, s, r.cands, h)));
    if (sd % 2) a = play(g, s, r.cands[j]);
  }
  return sd % 2 ? a : B.guardPartnerDog(g, s, B.guardPhoenixSingle(g, s, B.guardDragonSingle(g, s, B.guardPartnerTichu(g, s, a))));
}
for (var sd = sd0; sd < sd0 + N && Date.now() < end; sd++) {
  var g = new C.Game({ seed: sd, targetScore: 500 }), h = [], k = 0, bank = [0, 1, 2, 3].map(function () { return { ms: 0 }; }); if (SM) HUM = SM.seats(sd);
  while (g.phase !== 'roundEnd' && g.phase !== 'gameEnd' && ++k < 900) {
    var w = g.waitingOn(); if (!w.length) break; var s = w[0], a = HUM[s] ? SM.pre(g, s, HUM) || SM.card(g, s, HUM, h) : decide(sd, g, s, h, bank[s]);
    if (!a || !g.apply(a).ok) { T.bad++; break; }
    if (a.type === 'pass_turn') h.push({ s: s, t: 'pass', r: 0, l: 0 });
    else if (a.type === 'play_cards') { var la = g.lastAction; if (la && la.combo) h.push({ s: s, t: la.combo.type, r: la.combo.rank, l: la.combo.length }); else if (la && la.kind === 'dog') h.push({ s: s, t: 'dog', r: 0, l: 1 }); }
  }
  T.rounds++; flush();
}
console.log(out + ' ' + JSON.stringify(T));
