#!/usr/bin/env node
/* 6단 연결 검사 — 서버(rooms.js)와 혼자 연습(offline.js)이 승단전에서 잰 6단을 그대로 두는가.
 *
 * 왜: 새 단을 넣을 때 한 곳을 빠뜨리면 에러 없이 하위 단으로 두어 왔다. 6단은 5단과 네 가지가 다르다 —
 * 새 플레이아웃 망, 첫 추천도 그 망, 공통 상상 패(crn), 탐색 상수 c=2. 여기에 개 약속 가드가 붙고,
 * 교환은 새 교환 망이, 스몰 티츄는 상상 대국(foresee.js)이 정한다.
 * 실행: node test/dan6-wiring.js */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module'), assert = require('assert');
var R = path.join(__dirname, '..'), os = require('os');
process.env.TICHU_STATS_FILE = path.join(os.tmpdir(), 'tichu-dan6-stats.json');
process.env.TICHU_GAMELOG_FILE = path.join(os.tmpdir(), 'tichu-dan6-gamelog.jsonl');
var C = require(R + '/shared/tichu-core.js'), B = require(R + '/shared/bots.js'), HY = require(R + '/shared/hybrid-bot.js'), PN = require(R + '/shared/playout-net.js');
var WF = R + '/shared/weights-playout6.json';

// 1) 망 동결 — 승단전에서 측정한 그 파일인가 (바꾸려면 파일명도 바꾸고 다시 승단전)
var sha = require('crypto').createHash('sha256').update(fs.readFileSync(WF)).digest('hex');
assert.strictEqual(sha, '397610701df64fa383f2e6cbca0529b3b386540b4c7b5f0c078362ebeeb5a6f6', '6단 망 파일이 승단전에서 측정한 것과 다르다');
assert.strictEqual(require('crypto').createHash('sha256').update(fs.readFileSync(R + '/shared/weights-exchange6.json')).digest('hex'), '871b06728266ba058851e665ab641655f6e8e1266ce30b99af4c90751c84672d', '6단 교환 망 파일이 승단전에서 측정한 것과 다르다');

// 탐색을 가로채 옵션만 기록한다. 둔 수는 "가장 낮은 카드" — 개를 넘길 자리에서 가드가 고치는지 보려고
// 스몰 티츄 판단을 가로챈다 — 6단만 이 답을 따라야 한다
var FS = require(R + '/shared/foresee.js'), realFore = FS.create, fore = { n: 0, say: false, boom: false };
FS.create = function (o) { assert(o.pol && o.decl, '상상 판단에 망이 없다'); return { tichu: function () { fore.n++; if (fore.boom) throw new Error('일부러 낸 오류'); return { call: fore.say }; } }; };
var calls = [], realCreate = HY.create;
function low(g, s) { return { type: 'play_cards', seat: s, cards: [g.hands[s].filter(function (c) { return !C.isSpecial(c); })[0]] }; }
function spy(g, s, h, o) { calls.push(o); return low(g, s); }
HY.create = function () { return { decidePuct: spy }; };
/* 개를 든 봇 좌석(1~3)이 선인 국면. mate=파트너가 티츄를 불렀는가 */
function lead(mate) {
  for (var seed = 1; ; seed++) {
    var g = new C.Game({ seed: seed, targetScore: 500 }), k, s, a;
    for (k = 0; g.phase !== 'play' && k < 50; k++) { s = g.waitingOn()[0]; assert(g.apply(B.botDecide(g, s, 'normal')).ok); }
    for (k = 0; k < 200 && g.phase === 'play'; k++) {
      s = g.turnSeat;
      if (s && !g.currentCombo && g.hands[s].indexOf('DG') >= 0 && g.hands[s].length > 3 && !g.finished.length && !g.wish) {
        g.tichu = [0, 0, 0, 0]; if (mate) g.tichu[(s + 2) % 4] = 100;
        g.playedFirst = [true, true, true, true];     // 선언 분기로 새지 않게
        return g;
      }
      a = B.botDecide(g, s, 'normal'); if (a.cards && a.cards[0] === 'DG') break; assert(g.apply(a).ok);
    }
  }
}
function wentDog(g) { return !!(g.lastAction && g.lastAction.kind === 'dog'); }
function opts(o) { var r = {}; Object.keys(o).sort().forEach(function (k) { if (k !== 'fastPol' && k !== 'priorPol') r[k] = o[k]; }); return JSON.stringify(r); }

// 2) 서버
var f = R + '/server/rooms.js', m = new Module(f, null); m.filename = f; m.paths = Module._nodeModulePaths(path.dirname(f));
m._compile(fs.readFileSync(f, 'utf8') + '\nmodule.exports.__botAct = botAct;', f);
function server(lv, mate) {
  var g = lead(mate), room = { code: 'T', botLevel: lv, game: g, playHist: [], version: 0, gver: 0, spectators: [],
    seats: [0, 1, 2, 3].map(function () { return { isBot: true, name: 'b' }; }) };
  calls = []; m.exports.__botAct(room, g.turnSeat); clearTimeout(room.botTimer);
  assert.strictEqual(calls.length, 1, lv + ': 서버가 탐색을 부르지 않았다');
  return { o: calls[0], dog: wentDog(g) };
}
function isSix(o, who) {
  assert(o.fastPol && typeof o.fastPol.pick === 'function', who + ': 플레이아웃 망이 없다');
  assert(o.priorPol && o.priorPol.pol === o.fastPol && o.priorPol.w === 1, who + ': 첫 추천을 새 망에 맡기지 않는다');
  assert.strictEqual(o.crn, true, who + ': 공통 상상 패가 꺼져 있다');
  assert.strictEqual(o.c, 2, who + ': 탐색 상수가 2가 아니다');
}
var s5 = server('super5'), s6 = server('super6');
isSix(s6.o, '서버 6단');
assert(!s5.o.crn && !s5.o.priorPol && s5.o.c === 1, '서버 5단에 6단 설정이 섞였다(5단은 동결)');
assert.notStrictEqual(s5.o.fastPol, s6.o.fastPol, '5단과 6단이 같은 망을 쓴다');
['budgetMs', 'repCap'].forEach(function (k) { assert.strictEqual(s6.o[k], s5.o[k], '6단의 ' + k + '가 5단과 다르다'); });
assert.strictEqual(JSON.stringify(s6.o.tm), JSON.stringify(s5.o.tm), '6단의 시간 규칙이 5단과 다르다');
assert(server('super6', true).dog, '서버 6단이 티츄한 파트너에게 개를 넘기지 않았다');
assert(!s6.dog, '서버 6단이 선언이 없는데 개를 억지로 냈다');
assert(!server('super5', true).dog, '서버 5단에 개 약속이 섞였다(5단은 동결)');

// 2-1) 교환과 스몰 티츄 — 6단만 새 방식, 고장 나면 원래 방식
var J = function (f) { return JSON.parse(fs.readFileSync(R + '/shared/' + f, 'utf8')); }, E6 = require(R + '/shared/exchange-net.js').create(J('weights-exchange6.json')), E4 = require(R + '/shared/exchange-infer.js').create(J('weights-exchange4.json')), DN = require(R + '/shared/declare.js').load(R + '/shared/weights-declare.json');
function room(lv, g) { return { code: 'T', botLevel: lv, game: g, playHist: [], version: 0, gver: 0, spectators: [], seats: [0, 1, 2, 3].map(function () { return { isBot: true, name: 'b' }; }) }; }
function toExchange(seed) { var g = new C.Game({ seed: seed, targetScore: 500 }); for (var s = 0; s < 4; s++) g.apply({ type: 'call_grand', seat: s, call: false }); return g; }
function gaveBy(lv, seed) { var g = toExchange(seed), r = room(lv, g); m.exports.__botAct(r, 1); clearTimeout(r.botTimer); return g.exchangeGive[1]; }
var differ = 0;
for (var sd = 1; sd <= 12; sd++) {
  var ge = toExchange(sd), w6 = E6.give(ge, 1), w4 = E4.give(ge, 1); if (JSON.stringify(gaveBy('super6', sd)) !== JSON.stringify(gaveBy('super5', sd))) differ++;
  assert.deepStrictEqual(Object.assign({}, gaveBy('super6', sd)), Object.assign({}, w6), '서버 6단이 교환 망대로 주지 않는다');
  if (w4) assert.deepStrictEqual(Object.assign({}, gaveBy('super5', sd)), Object.assign({}, w4), '서버 5단의 교환이 달라졌다(5단은 동결)');
}
assert(differ > 0, '6단과 5단의 교환이 한 번도 다르지 않다');
/* 첫 차례 국면. strong: 선언 망이 부르는 손패인가 */
function first(strong) { for (var seed = 1; ; seed++) { var g = toExchange(seed); for (var s = 0; s < 4; s++) g.apply({ type: 'submit_exchange', seat: s, give: E4.give(g, s) || B.botExchange(g, s, {}) }); if (g.turnSeat && DN.tichu(g.hands[g.turnSeat]) === strong) return g; } }
function called(lv, strong, say, boom) { var g = first(strong), s = g.turnSeat, r = room(lv, g); fore.say = say; fore.boom = !!boom; fore.n = 0; m.exports.__botAct(r, s); clearTimeout(r.botTimer); return { y: g.tichu[s] === 100, n: fore.n }; }
var x; x = called('super6', false, true); assert(x.y && x.n === 1, '서버 6단이 상상 판단(부른다)을 따르지 않았다');
x = called('super6', true, false); assert(!x.y && x.n === 1, '서버 6단이 상상 판단(안 부른다)을 따르지 않았다');
x = called('super6', true, false, true); assert(x.y, '상상 판단이 고장 나면 선언 망을 따라야 한다');
x = called('super5', false, true); assert(!x.y && x.n === 0, '서버 5단이 상상 판단을 쓴다(5단은 동결)');

// 3) 혼자 연습
function offline(lv, net, mate, done, g0, ex) {
  var g = g0 || lead(mate), log = [], box = { TichuCore: C, TichuBots: B, TichuForesee: FS, TichuEndgame: null, console: console, setTimeout: function (fn) { setImmediate(fn); return 1; }, clearTimeout: function () {},
    localStorage: { getItem: function () { return JSON.stringify(g.toJSON()); }, setItem: function (k, v) { log.push(JSON.parse(v)); }, removeItem: function () {} } };
  vm.createContext(box); vm.runInContext(fs.readFileSync(R + '/client/offline.js', 'utf8') + '\nthis.S = OfflineSession;', box);
  var got = null, ses = box.S.create({ onState: function () {} }, true, lv, { decidePuct: function (a, b, c, o) { got = got || o; return low(a, b); } }, g0 ? DN : null, null, g0 ? E4 : null, net, ex);
  var n = 0; (function wait() { if (((got || g0) && log.length) || ++n > 400) { ses.destroy(); return done({ g: log[0], o: got, dog: !!(log[0] && log[0].lastAction && log[0].lastAction.kind === 'dog') }); } setImmediate(wait); })();
}
var net = PN.create(JSON.parse(fs.readFileSync(WF, 'utf8')));
offline('super6', net, false, function (o6) { offline('super6', net, true, function (od) { offline('super6', null, false, function (ox) { offline('super5', net, true, function (o5) {
  isSix(o6.o, '혼자 연습 6단');
  assert.strictEqual(o6.o.fastPol, net, '혼자 연습 6단이 받은 망을 쓰지 않는다');
  assert.strictEqual(opts(o6.o), opts(s6.o), '서버와 혼자 연습의 6단 설정이 다르다');
  assert(od.dog && !o6.dog, '혼자 연습 6단의 개 약속이 서버와 다르다');
  assert(ox.o && !ox.o.fastPol && !ox.o.crn && !ox.o.priorPol && ox.o.c === 1, '망이 없을 때 4단으로 내려가지 않는다');
  assert(!o5.dog && !o5.o.crn && !o5.o.priorPol && o5.o.c === 1, '혼자 연습 5단에 6단 설정이 섞였다');

  // 3-1) 혼자 연습의 교환·스몰 티츄가 서버와 같은가
  function solo(lv, g, ex, k) { offline(lv, net, false, k, g, ex); }
  function firstGive(o) { for (var s = 1; s < 4; s++) if (o.g.exchangeGive[s]) return { s: s, v: o.g.exchangeGive[s] }; }
  solo('super6', toExchange(3), E6, function (a6) { solo('super6', toExchange(3), null, function (a4) { solo('super5', toExchange(3), E6, function (b5) {
  fore.boom = false; fore.say = true; var gw = first(false), gs = first(true); solo('super6', gw, E6, function (t6) { fore.say = false; solo('super6', gs, E6, function (n6) { fore.say = true; solo('super5', first(false), E6, function (t5) {
  var q = firstGive(a6); assert.deepStrictEqual(JSON.parse(JSON.stringify(q.v)), JSON.parse(JSON.stringify(E6.give(toExchange(3), q.s))), '혼자 연습 6단이 교환 망대로 주지 않는다');
  [a4, b5].forEach(function (z) { var y = firstGive(z); assert.deepStrictEqual(JSON.parse(JSON.stringify(y.v)), JSON.parse(JSON.stringify(E4.give(toExchange(3), y.s))), '교환 망이 없거나 5단이면 4단 교환이어야 한다'); });
  assert(t6.g.tichu[gw.turnSeat] === 100, '혼자 연습 6단이 상상 판단(부른다)을 따르지 않았다');
  assert(n6.g.tichu[gs.turnSeat] === 0, '혼자 연습 6단이 상상 판단(안 부른다)을 따르지 않았다');
  assert(t5.g.tichu[gw.turnSeat] === 0, '혼자 연습 5단이 상상 판단을 쓴다(5단은 동결)');

  // 4) 실제 탐색에서 네 재료가 모두 끝까지 도는가 — 횟수를 고정하고 망 호출만 센다
  var roll = 0, prior = 0, g = lead(false), six = Object.assign({}, s6.o, { budgetMs: 1e9, repCap: 60, tm: null,
    fastPol: { pick: function (a, b, c) { roll++; return net.pick(a, b, c); } },
    priorPol: { w: 1, pol: { pick: function (a, b, c, so) { prior++; assert(so && so.length === c.length, '첫 추천이 점수를 받지 않는다'); return net.pick(a, b, c, so); } } } });
  var act = realCreate(R + '/shared/weights-super3.json').decidePuct(g, g.turnSeat, [], six);
  assert(roll > 0 && prior === 1, '탐색이 새 망을 쓰지 않는다: 플레이아웃 ' + roll + ', 첫 추천 ' + prior);
  assert(g.apply(act).ok, '6단이 둔 수를 엔진이 거부했다');

  // 5) 화면·전적 — 설치 캐시, 선택지, 이름표, 서버 허용 목록, 레이팅
  var rd = function (p) { return fs.readFileSync(R + '/' + p, 'utf8'); };
  assert(/weights-playout6\.json/.test(rd('client/sw.js')) && /weights-playout6\.json/.test(rd('client/app.js')), 'sw.js/app.js에 6단 망이 빠졌다');
  ['exchange-net\\.js', 'foresee\\.js', 'weights-exchange6\\.json'].forEach(function (f) { assert(new RegExp(f).test(rd('client/sw.js')), 'sw.js에 빠졌다: ' + f); });
  ['exchange-net\\.js', 'foresee\\.js'].forEach(function (f) { assert(new RegExp(f).test(rd('client/index.html')), 'index.html에 빠졌다: ' + f); });
  assert(/\['super6', STR\.botDan6\]/.test(rd('client/app.js')) && /super6: '6단'/.test(rd('client/replay.js')), '선택지/기보 이름표에 6단이 없다');
  assert(/botDan6:/.test(rd('client/strings.js')) && /botHintDan6:/.test(rd('client/strings.js')), '6단 글귀가 없다');
  ['server/rooms.js', 'client/app.js', 'client/offline.js'].forEach(function (p) {
    (rd(p).match(/\[[^\[\]]*'super5'[^\[\]]*\]/g) || []).forEach(function (l) { if (!/STR\./.test(l)) assert(/'super6'/.test(l), p + ' 목록에 6단이 빠졌다: ' + l); });
  });
  assert(/super6: \d+/.test(rd('server/stats.js')), '레이팅 기준에 6단이 없다');
  console.log('6단 연결 정상: 서버·혼자 연습 설정 일치, 개 약속, 교환 망·상상 선언(고장 시 원래 방식), 새 망(플레이아웃 ' + roll + '번·첫 추천 ' + prior + '번)');
  process.exit(0);
  }); }); }); }); }); });
}); }); }); });
