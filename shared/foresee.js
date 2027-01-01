/* 상상해서 정하기 (UMD) — 7단 후보. 카드를 내기 전의 두 결정, 교환과 스몰 티츄를 "여러 판을 상상해 끝까지 둬 보고" 정한다.
 *
 * 왜: 카드 플레이는 탐색이 정하지만 이 둘은 옛 봇의 판으로 배운 고정 망이 바로 정한다. 같은 판을 갈라 둬 보면
 * 교환 한 번에 +4.4 ± 0.7, 스몰 선언 판단 한 번에 +2.4 ± 0.6점이 남아 있었다(docs/DAN6-PARTNER-DESIGN.md §9).
 *
 * 정보: 남의 손패는 "아직 안 나온 카드 집합"과 장수로만 쓴다. 섞기 전에 정렬하므로 실제 배치가 결과에 닿지 않는다.
 * 남이 남에게 준 카드와, 남이 이미 낸 교환 카드도 지운다. test/foresee.js가 강제한다. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./tichu-core.js'), require('./bots.js'));
  else root.TichuForesee = factory(root.TichuCore, root.TichuBots);
}(typeof self !== 'undefined' ? self : this, function (C, B) {
'use strict';
var ORD = {}; C.makeDeck().slice().sort().forEach(function (id, i) { ORD[id] = i; });
function power(id) { return id === 'DR' ? 21 : id === 'PH' ? 20 : id === 'DG' ? 1.5 : id === 'MJ' ? 1 : C.rankOf(id); }

/* 내가 아는 것만으로 만든 가상의 판. exchange 단계면 남의 교환도 비운다.
 * grandOk(8장): 교환 단계에서 라지를 부른 자리의 첫 8장은 부를 만한 패로 뽑는다(선언은 공개 정보). */
function world(game, seat, rnd, grandOk) {
  var g = game.clone(), pool = [], pin = {}, s, i, j, t, k = 0, gave = g.phase === 'play' && g.exchangeGive[seat];
  for (s = 0; s < 4; s++) if (s !== seat) {
    if (gave && g.hands[s].indexOf(gave[s]) >= 0) pin[s] = gave[s];
    for (i = 0; i < g.hands[s].length; i++) if (g.hands[s][i] !== pin[s]) pool.push(g.hands[s][i]);
  }
  pool.sort(function (a, b) { return ORD[a] - ORD[b]; });
  function mix(from) { for (i = pool.length - 1; i > from; i--) { j = from + Math.floor(rnd() * (i - from + 1)); t = pool[i]; pool[i] = pool[j]; pool[j] = t; } }
  mix(0);
  if (grandOk && g.phase === 'exchange') for (s = 0, j = 0; s < 4; s++) if (s !== seat) {
    var at = j; j += g.hands[s].length; if (!(g.tichu[s] >= 200)) continue;
    for (var z = 0, keep = j; z < 300 && !grandOk(pool.slice(at, at + 8)); z++) mix(at); j = keep;   // 앞 자리는 그대로 두고 이 자리부터 다시 섞는다
  }
  for (s = 0; s < 4; s++) if (s !== seat) {
    var n = g.hands[s].length - (pin[s] ? 1 : 0);
    g.hands[s] = (pin[s] ? [pin[s]] : []).concat(pool.slice(k, k + n)); k += n;
    if (g.phase === 'exchange') g.exchangeGive[s] = null;
    else {
      var mine = g.exchangeGive[s] && g.exchangeGive[s][seat]; g.exchangeGive[s] = {}; if (mine) g.exchangeGive[s][seat] = mine;
      if (g.exchangeReceived && g.exchangeReceived[s]) g.exchangeReceived[s] = g.exchangeReceived[s].filter(function (e) { return e.fromSeat === seat; });
    }
  }
  if (g.phase === 'exchange') g.exchangeGive[seat] = null;
  return g;
}

/* o: { pol: 플레이아웃 망, decl: 선언 망, give: function(g, s) 기본 교환 } */
function create(o) {
  var grandOk = o.decl.grand ? function (h8) { return o.decl.grand(h8); } : null;
  function dealt(g, seat, rnd) {                                    // 남의 교환은 내 교환과 무관하므로 상상 패마다 한 번만 정한다
    var w = world(g, seat, rnd, grandOk); for (var s = 0; s < 4; s++) if (s !== seat && !w.apply({ type: 'submit_exchange', seat: s, give: o.give(w, s) }).ok) return null;
    return w;
  }
  function act(g, s, mute, later, me) {
    var mate = g.tichu[(s + 2) % 4] > 0;
    if (g.phase === 'exchange' && !g.exchangeGive[s]) return { type: 'submit_exchange', seat: s, give: o.give(g, s) };
    if (g.phase !== 'play' || g.turnSeat !== s) return B.botDecide(g, s, 'normal');
    if (s !== mute && !g.playedFirst[s] && !g.tichu[s] && !mate && (later && s === me ? later(g, s) : o.decl.tichu(g.hands[s]))) return { type: 'call_tichu', seat: s };
    var gm = C.genMoves(g.hands[s], g.currentCombo, g.wish), cs = gm.moves.map(function (m) { return { c: m.cards, t: m.combo.type, r: m.combo.rank, l: m.combo.length }; });
    if (g.currentCombo && !gm.forced) cs.push({ t: 'pass' });
    var d = cs[cs.length === 1 ? 0 : o.pol.pick(g, s, cs)]; if (d.t === 'pass') return { type: 'pass_turn', seat: s };
    var a = { type: 'play_cards', seat: s, cards: d.c };
    if (d.c.indexOf('MJ') >= 0) { var w = B.botWish(g.hands[s].filter(function (x) { return d.c.indexOf(x) < 0; }), null); if (w) a.wish = w; }
    return a;
  }
  function finish(g, seat, mute, later) {                           // 우리 팀 − 상대 팀, 실패하면 null. later: 이번 차례만 안 부르고 다음부터는 이 함수로 다시 정한다
    for (var k = 0; g.phase !== 'roundEnd' && g.phase !== 'gameEnd'; k++) {
      var w = g.waitingOn(); if (!w.length || k > 900) return null;
      var a = act(g, w[0], mute, later, seat); if (!a || !g.apply(a).ok) return null; if (later && w[0] === mute) mute = -1;
    }
    var d = g.roundSummary && g.roundSummary.deltas; return d ? (seat % 2 ? d.teamB - d.teamA : d.teamA - d.teamB) : null;
  }
  function stat(a) { var n = a.length, m = 0, v = 0, i; for (i = 0; i < n; i++) m += a[i] / n; for (i = 0; i < n; i++) v += (a[i] - m) * (a[i] - m); return { m: m, se: n > 1 ? Math.sqrt(v / (n - 1) / n) : Infinity }; }

  /* 스몰 티츄: 부른 판 − 안 부른 판의 평균이 margin을 넘으면 부른다. margin은 상상이 실제보다 후한 만큼의 여유다. */
  function tichu(game, seat, opt) {
    opt = opt || {}; var n = opt.n || 64, margin = opt.margin != null ? opt.margin : 15, rnd = opt.rnd || Math.random, end = opt.ms ? Date.now() + opt.ms : 0, d = [];
    if (o.decl.pFirst14(game.hands[seat]) < (opt.lo != null ? opt.lo : 0.15)) return { call: false, n: 0 };
    for (var i = 0; i < n && !(end && i >= 16 && Date.now() > end); i++) {
      var no = world(game, seat, rnd), yes = no.clone(); if (!yes.apply({ type: 'call_tichu', seat: seat }).ok) return { call: false, n: 0 };
      var a = finish(yes, seat, seat), b = finish(no, seat, seat, opt.later); if (a != null && b != null) d.push(a - b);
      if (!opt.all && i % 16 === 15 && d.length > 8) { var q = stat(d); if (Math.abs(q.m - margin) > 3 * q.se) break; }   // 이미 뚜렷하면 그만 본다
    }
    if (opt.all) return d; var z = stat(d); return { call: d.length > 8 && z.m > margin, n: d.length, gain: z.m };
  }

  /* 교환: 기본 교환에서 한 장만 바꾼 후보 → 1차로 거르고 → 좋은 것끼리 합쳐 → 새 상상 패로 결선. */
  function exchange(game, seat, opt) {
    opt = opt || {}; var n1 = opt.n1 || 32, n2 = opt.n2 || 64, z = opt.z != null ? opt.z : 1, rnd = opt.rnd || Math.random, end = opt.ms ? Date.now() + opt.ms : 0;
    var clean = game.clone(), base = o.give(clean, seat), L = (seat + 1) % 4, M = (seat + 2) % 4, R = (seat + 3) % 4;
    function mk(l, m, r) { var x = {}; x[L] = l; x[M] = m; x[R] = r; return x; }
    var rest = game.hands[seat].filter(function (c) { return c !== base[L] && c !== base[M] && c !== base[R]; }).sort(function (a, b) { return power(a) - power(b) || ORD[a] - ORD[b]; });
    var cs = [{ g: mk(base[L], base[M], base[R]) }, { g: mk(base[R], base[M], base[L]) }];
    rest.slice(0, 3).forEach(function (c) { cs.push({ g: mk(c, base[M], base[R]), k: 'l' }, { g: mk(base[L], base[M], c), k: 'r' }); });
    rest.slice(-5).forEach(function (c) { cs.push({ g: mk(base[L], c, base[R]), k: 'm' }); });
    function run(list, n) {                                         // 모든 후보가 같은 상상 패를 쓴다
      list.forEach(function (c) { c.v = []; });
      for (var i = 0; i < n && !(end && i >= 8 && Date.now() > end); i++) {
        var w = dealt(clean, seat, rnd); if (!w) continue; var v = list.map(function (c) { var x = w.clone(); return x.apply({ type: 'submit_exchange', seat: seat, give: c.g }).ok ? finish(x, seat, -1) : null; });
        if (v.every(function (y) { return y != null; })) v.forEach(function (y, q) { list[q].v.push(y - v[0]); });
      }
      list.forEach(function (c) { c.s = stat(c.v); });
    }
    run(cs, n1); if (!cs[0].v.length) return { give: cs[0].g, n: 0 };
    var by = function (a, b) { return b.s.m - a.s.m; }, top = cs.slice(1).sort(by), best = {}; top.forEach(function (c) { if (c.k && !best[c.k] && c.s.m > 0) best[c.k] = c; });
    var fin = [cs[0]].concat(top.slice(0, 3)), have = {}; fin.forEach(function (c) { have[JSON.stringify(c.g)] = 1; });
    [['l', 'm'], ['m', 'r'], ['l', 'r'], ['l', 'm', 'r']].forEach(function (ks) {
      if (!ks.every(function (k) { return best[k]; })) return;
      var x = mk(ks.indexOf('l') >= 0 ? best.l.g[L] : base[L], ks.indexOf('m') >= 0 ? best.m.g[M] : base[M], ks.indexOf('r') >= 0 ? best.r.g[R] : base[R]);
      if (x[L] !== x[M] && x[M] !== x[R] && x[L] !== x[R] && !have[JSON.stringify(x)]) { have[JSON.stringify(x)] = 1; fin.push({ g: x }); }
    });
    run(fin, n2); var win = fin[0]; fin.slice(1).forEach(function (c) { if (c.s.m > z * c.s.se && c.s.m > (win.s.m || 0)) win = c; });
    return { give: win.g, n: cs[0].v.length, gain: win.s.m || 0 };
  }
  /* 측정용: 주어진 교환들을 같은 상상 패 n판으로 채점한 평균 */
  function score(game, seat, gives, n, rnd) {
    var clean = game.clone(), sum = gives.map(function () { return 0; });
    for (var i = 0; i < n; i++) { var w = dealt(clean, seat, rnd || Math.random); if (!w) return null; for (var q = 0; q < gives.length; q++) { var x = w.clone(), y = x.apply({ type: 'submit_exchange', seat: seat, give: gives[q] }).ok ? finish(x, seat, -1) : null; if (y == null) return null; sum[q] += y / n; } }
    return sum;
  }
  return { tichu: tichu, exchange: exchange, _world: world, _score: score };
}
return { create: create };
}));
