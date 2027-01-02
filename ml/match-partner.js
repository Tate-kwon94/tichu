#!/usr/bin/env node
/* 6단 승단전 — 사람 대역 옆에 앉힌 봇끼리 비교 (docs/DAN6-PARTNER-DESIGN.md)
 *   2v2: (봇+대역) 대 (봇+대역). 같은 딜·같은 자리에서 후보와 5단이 자리를 바꿔 두 번. v = 후보 팀 점수차의 평균
 *   3v1: 대역 3 + 봇 1. 같은 딜·같은 자리에 후보와 5단을 번갈아 앉힌다. v = 후보 팀 점수차 − 5단 팀 점수차
 *   bots: 봇 4. 후보 둘 대 5단 둘, 자리를 바꿔 두 번(사람이 없으니 후보와 5단의 차이는 개 약속뿐)
 * 봇은 양쪽 모두 배포된 5단 경로 그대로. 후보만 상상 속 사람 자리를 <상상 대역>으로 둔다.
 * 사용: node ml/match-partner.js <2v2|3v1|bots> <실제 대역.json> <상상 대역.json|none> <예산ms> <시드시작> <쌍수> <최대초> <out.jsonl> [dog,crn,net=<망.json>,c=<탐색 상수>,cH=<상대 탐색 상수>,prior=<작은 망 추천 비중>,priorH=<상대 추천 비중>,netH=<상대 망.json>,same,fx,ft]
 *       (none = 대조군: 양쪽 모두 5단, dog = 후보에 파트너 개 약속, crn = 후보 탐색이 공통 상상 패 사용, fx/ft = 후보만 교환/스몰 선언을 상상해서 정함, fxn=<망.json> = 후보만 교환 망,
 *        7단 재료: both = 양쪽 모두 6단(아래 것만 후보가 다름), msH=<상대 예산ms>, db=<티츄 부른 사람은 패가 좋다고 상상하는 세기 0~1>, pin=<남의 패를 이 확률로 훔쳐본다 — 상한 측정용>, ftn/ftm = 후보 선언의 상상 판 수/여유, raw = 카드는 탐색 없이 작은 망으로,
 *        ctn=<망.json>/ctm=<여유> = 후보의 스몰 선언을 선언 망(shared/call-net.js)이 정함, ctb=<a:b:c> = a + b×망 + c×상상(ftn판) > 0이면 부름. 상상의 여유를 망이 패마다 정하는 것과 같다)
 *        7차: sym = 상대도 7단 후보(ctn/ctb/db를 양쪽에), fxnH=<상대 교환 망.json>, tnet=<망.json> = 사람 자리를 이 작은 망으로(보정 없음 — 강한 대역)
 * 집계: node ml/match-partner.js agg <dir> */
'use strict';
var path = require('path'), fs = require('fs'), R = path.join(__dirname, '..'), A = process.argv.slice(2);
if (A[0] === 'agg') {
  var v = [], bad = 0, t = {};
  fs.readdirSync(A[1]).filter(function (f) { return /\.jsonl$/.test(f); }).forEach(function (f) { var l = null; fs.readFileSync(path.join(A[1], f), 'utf8').split('\n').filter(Boolean).forEach(function (x) { x = JSON.parse(x); if (x.bad) bad++; else v.push(x.v); l = x.t || l; }); if (l) Object.keys(l).forEach(function (k) { t[k] = (t[k] || 0) + l[k]; }); });
  var n = v.length, m = v.reduce(function (a, b) { return a + b; }, 0) / n, sd = Math.sqrt(v.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / (n - 1)), se = sd / Math.sqrt(n), f = function (x) { return (x >= 0 ? '+' : '') + x.toFixed(2); };
  console.log(path.basename(A[1]) + ': ' + n + '쌍(불량 ' + bad + ') 후보 − 5단 = ' + f(m) + ' ± ' + se.toFixed(2) + ' 점/라운드, 95% CI [' + f(m - 1.96 * se) + ', ' + f(m + 1.96 * se) + '], 쌍당 표준편차 ' + sd.toFixed(0));
  ['N', 'H'].forEach(function (q) { console.log('  ' + (q === 'N' ? '후보' : '5단') + ': 탐색한 결정 ' + t['c' + q] + '회, 결정당 ' + (t['ms' + q] / t['c' + q]).toFixed(0) + 'ms / ' + (t['sim' + q] / t['c' + q]).toFixed(0) + '시뮬 | 파트너 선언 중 개를 들고 선 ' + t['dog' + q] + '회, 넘기지 않음 ' + t['nodog' + q] + '회'); });
  if (t.fxC || t.ftC) console.log('  상상: 교환 ' + (t.fxC || 0) + '회 ' + (t.fxMs / (t.fxC || 1)).toFixed(0) + 'ms, 선언 판단 ' + (t.ftC || 0) + '회 ' + (t.ftMs / (t.ftC || 1)).toFixed(0) + 'ms 중 부름 ' + (t.ftY || 0) + '회');
  if (t.callN != null) console.log('  스몰 티츄 성공: 후보 ' + t.okN + '/' + t.callN + ', 상대 봇 ' + t.okH + '/' + t.callH + ', 사람 대역 ' + t.okS + '/' + t.callS);
  process.exit(0);
}
var C = require(R + '/shared/tichu-core.js'), B = require(R + '/shared/bots.js'), HY = require(R + '/shared/hybrid-bot.js'), P = require(R + '/shared/playout-net.js');
var J = function (f) { return JSON.parse(fs.readFileSync(f, 'utf8')); }, sh = function (f) { return path.join(R, 'shared', f); };
var hy = HY.create(sh('weights-super3.json')), INF = require(R + '/shared/exchange-infer.js'), W5 = J(sh('weights-playout5.json'));
var ex4 = INF.create(J(sh('weights-exchange4.json'))), ex3 = INF.create(J(sh('weights-exchange3.json'))), decl = require(R + '/shared/declare.js').load(sh('weights-declare.json'));
function small(st) { return P.create(Object.assign({}, W5, st ? { cal: st.cal } : {})); }
var mode = A[0], tab = J(A[1]), img = A[2] === 'none' ? null : J(A[2]), ms = +A[3], sd0 = +A[4], np = +A[5], end = Date.now() + 1000 * A[6], out = A[7], OPT = (A[8] || '').split(','), dog = OPT.indexOf('dog') >= 0, crn = OPT.indexOf('crn') >= 0;
if (img && img.base !== 'h64') throw new Error('상상 대역은 작은 망(h64)이어야 한다');
var nw = OPT.filter(function (o) { return o.slice(0, 4) === 'net='; })[0];                 // net=<파일>: 후보의 플레이아웃 망(대역 보정은 h64에 맞춘 값이라 사람 자리는 h64 그대로)
var same = OPT.indexOf('same') >= 0, cc = OPT.filter(function (o) { return o.slice(0, 2) === 'c='; })[0], cN = cc ? +cc.slice(2) : 1.0, num = function (k, d) { var o = OPT.filter(function (x) { return x.slice(0, k.length + 1) === k + '='; })[0]; return o ? +o.slice(k.length + 1) : d; }, cH = num('cH', 1.0), prN = num('prior', 0), prH = num('priorH', 0), both = OPT.indexOf('both') >= 0, raw = OPT.indexOf('raw') >= 0, msH = num('msH', ms), pin = num('pin', 0), db = num('db', 0), fo = { n: num('ftn', 64), margin: num('ftm', 15) }; if (both) { same = true; cH = num('cH', cN); prH = num('priorH', prN); }   // same: 상대도 후보와 같은 봇(탐색 상수 c만 다름)
var five = small(null), fiveN = nw ? P.create(J(path.resolve(R, nw.slice(4)))) : five, nh = OPT.filter(function (o) { return o.slice(0, 5) === 'netH='; })[0], fiveH = nh ? P.create(J(path.resolve(R, nh.slice(5)))) : same ? fiveN : five, human = img ? five.withCal(img.cal) : fiveN, table = tab.base === 'h64' ? small(tab) : null, F = table ? null : require('./fast-net.js').load(sh('weights-super3.json'));
var xn = OPT.filter(function (o) { return o.slice(0, 4) === 'fxn='; })[0], XN = xn ? require(R + '/shared/exchange-net.js').create(J(path.resolve(R, xn.slice(4)))) : null;
var FX = OPT.indexOf('fx') >= 0, FT = OPT.indexOf('ft') >= 0, fore = FX || FT ? require(R + '/shared/foresee.js').create({ pol: P.create(J(path.resolve(R, nw.slice(4)))), decl: decl, give: function (g, s) { return ex4.give(g, s) || ex3.give(g, s) || B.botExchange(g, s, { keepSpecials: true }); } }) : null;
var cn = OPT.filter(function (o) { return o.slice(0, 4) === 'ctn='; })[0], CT = cn ? require(R + '/shared/call-net.js').create(J(path.resolve(R, cn.slice(4)))) : null, ctm = num('ctm', 0), HUM = [0, 0, 0, 0], cb = OPT.filter(function (o) { return o.slice(0, 4) === 'ctb='; })[0], CB = cb ? cb.slice(4).split(':').map(Number) : null;
if (CB && !(CT && CB.length === 3 && CB[2] > 0)) throw new Error('ctb는 ctn과 함께, 숫자 셋(c > 0)');
var SYM = OPT.indexOf('sym') >= 0, file = function (k) { var o = OPT.filter(function (x) { return x.slice(0, k.length + 1) === k + '='; })[0]; return o ? J(path.resolve(R, o.slice(k.length + 1))) : null; }, xh = file('fxnH'), XNH = xh ? require(R + '/shared/exchange-net.js').create(xh) : XN, tn = file('tnet'); if (tn) table = P.create(tn);
var T = { msN: 0, simN: 0, cN: 0, dogN: 0, nodogN: 0, msH: 0, simH: 0, cH: 0, dogH: 0, nodogH: 0, fxC: 0, fxMs: 0, ftC: 0, ftMs: 0, ftY: 0, callN: 0, okN: 0, callH: 0, okH: 0, callS: 0, okS: 0 };
function other(g, s) {                                                                  // 선언·교환은 봇과 대역이 같은 방식(카드 결정만 다르다)
  var mate = g.tichu[(s + 2) % 4] > 0;
  if (g.phase === 'play' && g.turnSeat === s && !g.playedFirst[s] && !g.tichu[s] && !mate && decl.tichu(g.hands[s])) return { type: 'call_tichu', seat: s };
  if (g.phase === 'grand' && !g.grandAnswered[s]) return { type: 'call_grand', seat: s, call: !mate && decl.grand(g.hands[s]) };
  if (g.phase === 'exchange' && !g.exchangeGive[s]) return { type: 'submit_exchange', seat: s, give: ex4.give(g, s) || ex3.give(g, s) || B.botExchange(g, s, { keepSpecials: true }) };
  return null;
}
function ahead(g, s, q) {                                                                  // 7단: 행동이면 그대로 둔다, true면 "이번 차례엔 부르지 않기로 정함", null이면 원래 방식
  var t0 = Date.now(), r;
  if (XN && g.phase === 'exchange' && !g.exchangeGive[s]) { r = (q === 'N' ? XN : XNH).give(g, s, { kind: OPT.indexOf('kind') >= 0, hum: HUM }); T.fxC++; T.fxMs += Date.now() - t0; return { type: 'submit_exchange', seat: s, give: r }; }
  if (FX && g.phase === 'exchange' && !g.exchangeGive[s]) { r = fore.exchange(g, s); T.fxC++; T.fxMs += Date.now() - t0; return { type: 'submit_exchange', seat: s, give: r.give }; }
  if (FT && g.phase === 'play' && g.turnSeat === s && !g.playedFirst[s] && !g.tichu[s] && !(g.tichu[(s + 2) % 4] > 0)) { r = CB && (SYM || q === 'N') ? fore.tichu(g, s, { n: fo.n, lo: 0.10, margin: -(CB[0] + CB[1] * CT.gain(g, s, HUM)) / CB[2] }) : CT && (SYM || q === 'N') ? { call: decl.pFirst14(g.hands[s]) >= 0.10 && CT.gain(g, s, HUM) > ctm } : fore.tichu(g, s, SYM || q === 'N' ? fo : {}); T.ftC++; T.ftMs += Date.now() - t0; if (r.call) { T.ftY++; return { type: 'call_tichu', seat: s }; } return true; }
  return null;
}
function quick(g, s, pol) {                                                             // 탐색 없이 작은 망이 고른 수(값싼 비교용)
  var gm = C.genMoves(g.hands[s], g.currentCombo, g.wish), cs = gm.moves.map(function (m) { return { c: m.cards, t: m.combo.type, r: m.combo.rank, l: m.combo.length }; });
  if (g.currentCombo && !gm.forced) cs.push({ t: 'pass' });
  var d = cs[cs.length === 1 ? 0 : (pol.pick ? pol : pol[s]).pick(g, s, cs)]; if (d.t === 'pass') return { type: 'pass_turn', seat: s };
  var a = { type: 'play_cards', seat: s, cards: d.c }; if (d.c.indexOf('MJ') >= 0) { var w = B.botWish(g.hands[s].filter(function (x) { return d.c.indexOf(x) < 0; }), null); if (w) a.wish = w; }
  return a;
}
function bot(g, s, h, bank, fp, q) {
  var a = ((fore || XN) && (both || q === 'N') && ahead(g, s, q)) || null; if (a && a.type) return a;
  if (!a) { a = other(g, s); if (a) return a; }
  if (!(g.phase === 'play' && g.turnSeat === s && g.finished.indexOf(s) < 0)) return B.botDecide(g, s, 'super4');
  var st = globalThis.__TICHU_STAT = { sims: 0, dec: 0 }, t0 = Date.now(), m = (s + 2) % 4;
  if (raw) { a = quick(g, s, fp); } else {
  var bms = q === 'N' ? ms : msH; globalThis.__TICHU_PIN = q === 'N' ? pin : 0;
  a = hy.decidePuct(g, s, h, { budgetMs: bms, declBias: SYM || q === 'N' ? db : 0, c: q === 'N' ? cN : cH, priorPol: (q === 'N' ? prN : prH) ? { pol: q === 'N' ? fiveN : fiveH, w: q === 'N' ? prN : prH } : null, repCap: 1e9, fastPol: fp, crn: crn && (same || q === 'N'), tm: { bank: bank, checkAt: 0.35, stopShare: 0.90, stopMargin: 0.55, maxExtra: 0, hardCap: Math.round(bms * 5000 / 3800) } }); globalThis.__TICHU_PIN = 0; }
  if (st.dec) { T['ms' + q] += Date.now() - t0; T['sim' + q] += st.sims; T['c' + q]++; }
  a = B.guardPhoenixSingle(g, s, B.guardDragonSingle(g, s, B.guardPartnerTichu(g, s, a)));
  if (dog && (same || q === 'N')) a = B.guardPartnerDog(g, s, a);
  if (!g.currentCombo && g.tichu[m] > 0 && !g.tichu[s] && g.finished.length === 0 && g.hands[s].indexOf('DG') >= 0 && !C.genMoves(g.hands[s], null, g.wish).forced) { T['dog' + q]++; if (!a.cards || a.cards[0] !== 'DG') T['nodog' + q]++; }
  return a;
}
function standin(g, s, h) {
  var a = other(g, s); if (a) return a;
  if (!(g.phase === 'play' && g.turnSeat === s && g.finished.indexOf(s) < 0)) return B.botDecide(g, s, 'normal');
  var gm = C.genMoves(g.hands[s], g.currentCombo, g.wish), cs = gm.moves.map(function (m) { return { c: m.cards, t: m.combo.type, r: m.combo.rank, l: m.combo.length }; }), i = 0;
  if (g.currentCombo && !gm.forced) cs.push({ t: 'pass' });
  if (cs.length > 1) {
    if (table) i = table.pick(g, s, cs);
    else { var y = F.logits(F.makeRecord(g, s, cs, h)), sit = P.calSit(g, s), bv = -Infinity; for (var j = 0; j < cs.length; j++) { var z = y[j] + P.calOf(tab.cal, sit, g, cs[j]); if (z > bv) { bv = z; i = j; } } }
  }
  var d = cs[i]; if (d.t === 'pass') return { type: 'pass_turn', seat: s };
  a = { type: 'play_cards', seat: s, cards: d.c };
  if (d.c.indexOf('MJ') >= 0) { var w = B.botWish(g.hands[s].filter(function (x) { return d.c.indexOf(x) < 0; }), null); if (w) a.wish = w; }
  return a;
}
/* who: 좌석별 'N'(후보) | 'H'(5단) | null(대역). 반환은 team 기준 점수차 */
function round(seed, who, team) {
  var g = new C.Game({ seed: seed, targetScore: 500 }), h = [], k = 0, bank = [0, 1, 2, 3].map(function () { return { ms: 0 }; }); HUM = who.map(function (w) { return w ? 0 : 1; });
  var fp = { N: [0, 1, 2, 3].map(function (s) { return who[s] ? fiveN : human; }), H: nh || !same ? fiveH : null }; if (!fp.H) fp.H = fp.N;
  while (g.phase !== 'roundEnd' && g.phase !== 'gameEnd' && ++k < 900) {
    var w = g.waitingOn(); if (!w.length) return null; var s = w[0], a = who[s] ? bot(g, s, h, bank[s], fp[who[s]], who[s]) : standin(g, s, h);
    if (!a || !g.apply(a).ok) return null;
    if (a.type === 'pass_turn') h.push({ s: s, t: 'pass', r: 0, l: 0 });
    else if (a.type === 'play_cards') { var la = g.lastAction; if (la && la.combo) h.push({ s: s, t: la.combo.type, r: la.combo.rank, l: la.combo.length }); else if (la && la.kind === 'dog') h.push({ s: s, t: 'dog', r: 0, l: 1 }); }
  }
  if (!g.roundSummary) return null;
  for (var i = 0; i < 4; i++) if (g.tichu[i] === 100) { var q = who[i] || 'S'; T['call' + q]++; if (g.finished[0] === i) T['ok' + q]++; }
  var d = g.roundSummary.deltas; return team ? d.teamB - d.teamA : d.teamA - d.teamB;
}
for (var i = 0; i < np && Date.now() < end; i++) {
  var sd = sd0 + i, b = sd % 4, c = (b + 1) % 4, x, y, W1 = [null, null, null, null], W2 = [null, null, null, null];
  if (mode === '2v2') { W1[b] = 'N'; W1[c] = 'H'; W2[b] = 'H'; W2[c] = 'N'; x = round(sd, W1, b % 2); y = round(sd, W2, c % 2); }
  else if (mode === 'bots') { W1[b] = W1[(b + 2) % 4] = W2[c] = W2[(c + 2) % 4] = 'N'; W2[b] = W2[(b + 2) % 4] = W1[c] = W1[(c + 2) % 4] = 'H'; x = round(sd, W1, b % 2); y = round(sd, W2, c % 2); }
  else { W1[b] = 'N'; W2[b] = 'H'; x = round(sd, W1, b % 2); y = round(sd, W2, b % 2); }
  fs.appendFileSync(out, JSON.stringify(x == null || y == null ? { sd: sd, bad: 1, t: T } : { sd: sd, v: mode === '3v1' ? x - y : (x + y) / 2, t: T }) + '\n');
}
