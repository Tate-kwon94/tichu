#!/usr/bin/env node
/* 플레이아웃 망 증류 데이터 — (0/1 특징, super3 로짓). 특징은 shared/playout-net.js 단일 소스.
 * 자가대전: node ml/gen-playout.js self <라운드수> <시드시작> <출력접두사>
 * 사람기보: node ml/gen-playout.js log  <기보.jsonl> <0=학습|1=검증> <출력접두사>   (라벨은 super3, 사람이 둔 수는 .pick에 별도 기록)
 * 출력: .s(u16 상태색인) .sn(u8) .k(u8 후보수) .a(u8 행동색인) .an(u8) .y(f32 로짓) .pick(u8, 255=없음) .hum(u8) */
'use strict';
var path = require('path'), fs = require('fs'), R = path.join(__dirname, '..');
var C = require(R + '/shared/tichu-core.js'), B = require(R + '/shared/bots.js'), P = require(R + '/shared/playout-net.js');
var F = require('./fast-net.js').load(R + '/shared/weights-super3.json');
var mode = process.argv[2], out = process.argv[5];
var fd = {}; ['s', 'sn', 'k', 'a', 'an', 'y', 'pick', 'hum'].forEach(function (e) { fd[e] = fs.openSync(out + '.' + e, 'w'); });
var buf = { s: [], sn: [], k: [], a: [], an: [], y: [], pick: [], hum: [] }, total = 0;
var TY = { s: Uint16Array, y: Float32Array };
function flush() { Object.keys(buf).forEach(function (e) { var t = (TY[e] || Uint8Array).from(buf[e]); fs.writeSync(fd[e], Buffer.from(t.buffer)); buf[e].length = 0; }); }
var si = new Uint16Array(160), ai = new Uint16Array(64), mark = new Uint8Array(56);
function candsOf(g, s) {
  var gm = C.genMoves(g.hands[s], g.currentCombo, g.wish), c = gm.moves.map(function (m) { return { c: m.cards, t: m.combo.type, r: m.combo.rank, l: m.combo.length }; });
  if (g.currentCombo && !gm.forced) c.push({ t: 'pass' }); return c;
}
function emit(g, s, cs, y, pick, hum) {
  var i, n; mark.fill(0); P.aliveInto(g, mark); var c0 = buf.s.length;
  for (i = 0; i < 56; i++) if (mark[i]) buf.s.push(i);
  n = P.encState(g, s, si); for (i = 0; i < n; i++) buf.s.push(si[i]);
  buf.sn.push(buf.s.length - c0); buf.k.push(cs.length);
  for (var k = 0; k < cs.length; k++) { n = P.encAct(g, s, cs[k], ai); for (i = 0; i < n; i++) buf.a.push(ai[i]); buf.an.push(n); buf.y.push(y[k]); }
  buf.pick.push(pick); buf.hum.push(hum); if (++total % 5000 === 0) flush();
}
if (mode === 'self') {
  var N = +process.argv[3], sd0 = +process.argv[4], rng = C.makeRng(sd0 * 7 + 13);
  for (var sd = sd0; sd < sd0 + N; sd++) {
    var g = new C.Game({ seed: sd, targetScore: 500 }), hist = [], k = 0, weak = rng.next() < 0.2;   // 20%는 보통봇 진행(낯선 국면 확보)
    while (g.phase !== 'roundEnd' && g.phase !== 'gameEnd' && ++k < 800) {
      var w = g.waitingOn(); if (!w.length) break; var s = w[0], a = null;
      if (g.phase === 'play' && g.turnSeat === s) {
        var cs = candsOf(g, s), pk = 0;
        if (cs.length > 1 && cs.length < 250) {
          var y = F.logits(F.makeRecord(g, s, cs, hist)); for (var i = 1; i < y.length; i++) if (y[i] > y[pk]) pk = i;
          emit(g, s, cs, y, pk, 0);
          var u = rng.next();
          if (u < 0.03) pk = Math.floor(rng.next() * cs.length);
          else if (u < 0.18) { var mx = y[pk], sm = 0, p = y.map(function (v) { var e = Math.exp(v - mx); sm += e; return e; }), z = rng.next() * sm; for (i = 0; i < p.length; i++) { z -= p[i]; if (z <= 0) { pk = i; break; } } }
        }
        if (!weak) {
          var cd = cs[pk];
          if (cd.t === 'pass') a = { type: 'pass_turn', seat: s };
          else { a = { type: 'play_cards', seat: s, cards: cd.c }; if (cd.c.indexOf('MJ') >= 0) { var wi = B.botWish(g.hands[s].filter(function (x) { return cd.c.indexOf(x) < 0; }), null); if (wi) a.wish = wi; } }
        }
      }
      if (!a) a = B.botDecide(g, s, 'normal'); if (!a) break; if (a.seat == null) a.seat = s; if (!g.apply(a).ok) break;
      if (a.type === 'pass_turn') hist.push({ s: s, t: 'pass', r: 0, l: 0 });
      else if (a.type === 'play_cards') { var la = g.lastAction; if (la && la.combo) hist.push({ s: s, t: la.combo.type, r: la.combo.rank, l: la.combo.length }); }
    }
  }
} else {
  var RP = require('./gamelog-replay.js'), recs = fs.readFileSync(process.argv[3], 'utf8').split('\n').filter(Boolean).map(function (l) { return JSON.parse(l); }), part = +process.argv[4], miss = 0;
  recs.forEach(function (r, idx) {
    if ((idx % 4 === 0 ? 1 : 0) !== part) return;                                   // 라운드 단위 1/4 검증
    var q = [], res = RP.replay(r, function (g, a, i, hist) {
      if (g.phase !== 'play' || g.turnSeat !== a.seat || (a.type !== 'play_cards' && a.type !== 'pass_turn')) return;
      var cs = candsOf(g, a.seat); if (cs.length < 2 || cs.length > 249) return;
      var key = a.type === 'pass_turn' ? 'pass' : a.cards.slice().sort().join(), pk = 255;
      for (var j = 0; j < cs.length; j++) if ((cs[j].t === 'pass' ? 'pass' : cs[j].c.slice().sort().join()) === key) { pk = j; break; }
      if (pk === 255 && a.type === 'play_cards') {                                    // 문양만 다른 같은 수는 같은 수로 본다
        var id = C.identify(a.cards), sp = a.cards.indexOf('PH') >= 0;
        for (j = 0; j < cs.length; j++) if (id && cs[j].t === id.type && cs[j].l === id.length && cs[j].r === id.rank && (cs[j].c.indexOf('PH') >= 0) === sp) { pk = j; break; }
      }
      if (pk === 255) miss++;
      var seat = r.seats && r.seats[a.seat];
      q.push([g.clone(), a.seat, cs, F.logits(F.makeRecord(g, a.seat, cs, hist)), pk, seat && seat.b ? 0 : 1]);
    });
    if (res.ok) q.forEach(function (e) { emit(e[0], e[1], e[2], e[3], e[4], e[5]); });
  });
  console.log('사람이 둔 수를 후보에서 못 찾은 결정', miss);
}
flush(); console.log(out, '결정', total);
