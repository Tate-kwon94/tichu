#!/usr/bin/env node
/* 7단 연결 검사 — 서버(rooms.js)와 혼자 연습(offline.js)이 시험에서 잰 7단을 그대로 두는가.
 *
 * 왜: 새 단을 넣을 때 한 곳을 빠뜨리면 에러 없이 하위 단으로 두어 왔다. 7단은 6단과 다섯 가지가 다르다 —
 * 카드 망, 교환 망, 누가 사람인지 보기, 티츄 부른 사람은 패가 좋다고 상상하기(declBias), 선언 망과 섞은 스몰 티츄.
 * 이 다섯 말고는 6단과 같아야 하고, 6단에는 하나도 섞이면 안 된다(레이팅 기준이라 동결).
 * 실행: node test/dan7-wiring.js */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module'), assert = require('assert'), os = require('os'), R = path.join(__dirname, '..');
process.env.TICHU_STATS_FILE = path.join(os.tmpdir(), 'tichu-dan7-stats.json');
process.env.TICHU_GAMELOG_FILE = path.join(os.tmpdir(), 'tichu-dan7-gamelog.jsonl');
var C = require(R + '/shared/tichu-core.js'), B = require(R + '/shared/bots.js'), HY = require(R + '/shared/hybrid-bot.js'), PN = require(R + '/shared/playout-net.js'), XN = require(R + '/shared/exchange-net.js'), CN = require(R + '/shared/call-net.js');
var rd = function (p) { return fs.readFileSync(R + '/' + p, 'utf8'); }, J = function (f) { return JSON.parse(rd('shared/' + f)); }, plain = function (o) { return JSON.parse(JSON.stringify(o)); };

// 1) 망 동결 — 시험에서 잰 그 파일인가 (바꾸려면 파일명도 바꾸고 다시 시험)
var SHA = { playout: '0e73cfdea01bf084512fca4ea68a96b6da007e907fee280c056ade2aee8b25c3', exchange: '086c5ef138ef3d8799aa0ba445911ae9dcea9add923b8470e81308266592a9b4', call: '1fd38b62a77f7b983884133caa9b09f845e26108cc6d57452a7937bcc61586c3' };
Object.keys(SHA).forEach(function (k) { assert.strictEqual(require('crypto').createHash('sha256').update(fs.readFileSync(R + '/shared/weights-' + k + '7.json')).digest('hex'), SHA[k], '7단 ' + k + ' 망 파일이 시험에서 잰 것과 다르다'); });
assert.deepStrictEqual(CN.BLEND, [-5.95, 0.70, 0.30], '선언을 섞는 식이 시험과 다르다'); assert.strictEqual(CN.LO, 0.10);

var E4 = require(R + '/shared/exchange-infer.js').create(J('weights-exchange4.json')), E6 = XN.create(J('weights-exchange6.json')), E7 = XN.create(J('weights-exchange7.json')), K7 = CN.create(J('weights-call7.json')), DN = require(R + '/shared/declare.js').load(R + '/shared/weights-declare.json');
// 상상 판단과 탐색을 가로채 무엇을 넘겼는지만 본다
var FS = require(R + '/shared/foresee.js'), fore = { say: false, boom: false, got: [] };
FS.create = function (o) { assert(o.pol && o.decl, '상상 판단에 망이 없다'); return { tichu: function (g, s, op) { fore.got.push({ pol: o.pol, op: op }); if (fore.boom) throw new Error('일부러 낸 오류'); return { call: fore.say }; } }; };
var calls = [], realCreate = HY.create;
function low(g, s) { return { type: 'play_cards', seat: s, cards: [g.hands[s].filter(function (c) { return !C.isSpecial(c); })[0]] }; }
HY.create = function () { return { decidePuct: function (g, s, h, o) { calls.push(o); return low(g, s); } }; };
function toExchange(seed) { var g = new C.Game({ seed: seed, targetScore: 500 }); for (var s = 0; s < 4; s++) g.apply({ type: 'call_grand', seat: s, call: false }); return g; }
function toPlay(seed) { var g = toExchange(seed); for (var s = 0; s < 4; s++) g.apply({ type: 'submit_exchange', seat: s, give: E4.give(g, s) || B.botExchange(g, s, {}) }); return g; }
/* 개를 든 봇 좌석(1~3)이 선인 국면. mate = 파트너가 티츄를 불렀는가 */
function lead(mate) {
  for (var seed = 1; ; seed++) {
    var g = toPlay(seed), k, s, a;
    for (k = 0; k < 200 && g.phase === 'play'; k++) {
      s = g.turnSeat;
      if (s && !g.currentCombo && g.hands[s].indexOf('DG') >= 0 && g.hands[s].length > 3 && !g.finished.length && !g.wish) { g.tichu = [0, 0, 0, 0]; if (mate) g.tichu[(s + 2) % 4] = 100; g.playedFirst = [true, true, true, true]; return g; }
      a = B.botDecide(g, s, 'normal'); if (a.cards && a.cards[0] === 'DG') break; assert(g.apply(a).ok);
    }
  }
}
function wentDog(g) { return !!(g.lastAction && g.lastAction.kind === 'dog'); }
function bare(o, skip) { var r = {}; Object.keys(o).sort().forEach(function (k) { if (['fastPol', 'priorPol'].concat(skip || []).indexOf(k) < 0) r[k] = o[k]; }); return JSON.stringify(r); }

// 2) 서버. lost: 읽기에 실패한 척할 파일 이름
function load(lost) {
  var f = R + '/server/rooms.js', m = new Module(f, null), rf = fs.readFileSync; m.filename = f; m.paths = Module._nodeModulePaths(path.dirname(f));
  m._compile(rf(f, 'utf8') + '\nmodule.exports.__botAct = botAct;', f);
  return function (r, s) { var e = console.error; if (lost) { fs.readFileSync = function (p) { if (String(p).indexOf(lost) >= 0) throw new Error('일부러 못 읽음'); return rf.apply(fs, arguments); }; console.error = function () {}; } try { m.exports.__botAct(r, s); } finally { fs.readFileSync = rf; console.error = e; clearTimeout(r.botTimer); } };
}
var act = load();
function room(lv, g, hum) { return { code: 'T', botLevel: lv, game: g, playHist: [], version: 0, gver: 0, spectators: [], seats: [0, 1, 2, 3].map(function (i) { return { isBot: !(hum && hum[i]), name: 'b', connected: true }; }) }; }
function play(lv, mate, go) { var g = lead(mate); calls = []; (go || act)(room(lv, g), g.turnSeat); assert.strictEqual(calls.length, 1, lv + ': 서버가 탐색을 부르지 않았다'); return { o: calls[0], dog: wentDog(g) }; }
var s5 = play('super5'), s6 = play('super6'), s7 = play('super7');
function isSeven(o, who) { assert(o.fastPol && o.priorPol && o.priorPol.pol === o.fastPol && o.priorPol.w === 1, who + ': 새 망이 플레이아웃과 첫 추천을 맡지 않는다'); assert(o.crn === true && o.c === 2, who + ': 6단에서 이어받은 설정이 빠졌다'); assert.strictEqual(o.declBias, 1, who + ': 부른 사람 상상이 꺼져 있다'); }
isSeven(s7.o, '서버 7단'); assert(!s6.o.declBias && !s5.o.declBias, '5·6단에 부른 사람 상상이 섞였다(동결)');
assert(s7.o.fastPol !== s6.o.fastPol && s7.o.fastPol !== s5.o.fastPol, '7단이 아래 단의 망을 쓴다');
assert.strictEqual(bare(s7.o, ['declBias']), bare(s6.o, ['declBias']), '7단의 나머지 설정이 6단과 다르다');
assert(play('super7', true).dog && !s7.dog, '서버 7단의 개 약속이 깨졌다');

// 2-1) 교환 — 누가 사람인지에 따라 달라지고, 6단은 그대로다
var HUMS = [[0, 0, 0, 0], [1, 0, 0, 0], [0, 0, 0, 1], [1, 0, 1, 0], [1, 0, 1, 1]], seen = 0, ne6 = 0;
function gave(lv, sd, hum, go) { var g = toExchange(sd); (go || act)(room(lv, g, hum), 1); return plain(g.exchangeGive[1]); }
for (var sd = 1; sd <= 10; sd++) { var all = HUMS.map(function (h) { var v = gave('super7', sd, h); assert.deepStrictEqual(v, plain(E7.give(toExchange(sd), 1, h)), '서버 7단이 교환 망대로 주지 않는다: 사람 ' + h); assert.deepStrictEqual(gave('super6', sd, h), plain(E6.give(toExchange(sd), 1)), '서버 6단의 교환이 달라졌다(동결)'); return JSON.stringify(v); });
  if (all.some(function (v) { return v !== all[0]; })) seen++; if (all[0] !== JSON.stringify(gave('super6', sd))) ne6++; }
assert(seen > 0, '7단 교환이 누가 사람인지 보지 않는다'); assert(ne6 > 0, '7단과 6단의 교환이 한 번도 다르지 않다');

// 2-2) 스몰 티츄 — 선언 망이 정한 문턱을 상상에 넘기고, 그 답을 따른다
function first(strong) { for (var seed = 1; ; seed++) { var g = toPlay(seed); if (g.turnSeat && DN.tichu(g.hands[g.turnSeat]) === strong) return g; } }
function called(lv, strong, hum, say, boom, go) { var g = first(strong), s = g.turnSeat, want = K7.margin(g, s, hum); fore.say = say; fore.boom = !!boom; fore.got = []; (go || act)(room(lv, g, hum), s); return { y: g.tichu[s] === 100, op: fore.got[0] && fore.got[0].op, pol: fore.got[0] && fore.got[0].pol, want: want }; }
function humFor(g) { return [0, 1, 2, 3].map(function (i) { return i === (g.turnSeat + 2) % 4 ? 1 : 0; }); }
var hw = humFor(first(false)), hs = humFor(first(true)), x = called('super7', false, hw, true);
assert(x.y && x.pol === s7.o.fastPol, '서버 7단이 상상 판단(부른다)을 따르지 않았다'); assert.deepStrictEqual(x.op, { ms: 2500, lo: CN.LO, margin: x.want }, '서버 7단의 선언 문턱이 시험과 다르다');
assert.notStrictEqual(called('super7', false, [0, 0, 0, 0], true).op.margin, x.op.margin, '선언 문턱이 누가 사람인지 보지 않는다');
assert(!called('super7', true, hs, false).y, '서버 7단이 상상 판단(안 부른다)을 따르지 않았다'); assert(called('super7', true, hs, false, true).y, '상상이 고장 나면 옛 선언 망을 따라야 한다');
assert.deepStrictEqual(called('super6', false, hw, true).op, { ms: 2500 }, '6단 선언에 7단 문턱이 섞였다(동결)');

// 2-3) 파일을 하나씩 잃어도 방이 멈추지 않고 한 단 아래 방식으로 둔다
var noP = play('super7', false, load('weights-playout7')); assert(noP.o.crn && !noP.o.declBias && noP.o.fastPol, '카드 망이 없으면 6단으로 내려가야 한다');
assert.deepStrictEqual(gave('super7', 2, [1, 0, 0, 0], load('weights-playout7')), plain(E6.give(toExchange(2), 1)), '6단으로 내려갔는데 교환이 6단이 아니다');
assert.deepStrictEqual(gave('super7', 2, [1, 0, 0, 0], load('weights-exchange7')), plain(E6.give(toExchange(2), 1)), '교환 망이 없으면 6단 교환이어야 한다');
assert.deepStrictEqual(called('super7', false, hw, true, false, load('weights-call7')).op, { ms: 2500 }, '선언 망이 없으면 6단 방식(상상만)이어야 한다');
assert(!play('super7', false, load('weights-playout')).o.crn, '망이 모두 없으면 4단까지 내려가야 한다');

// 3) 혼자 연습 — 좌석 0만 사람
var NET = PN.create(J('weights-playout7.json')), SOLO = [1, 0, 0, 0];
function offline(o, done) {
  var g = o.g || lead(o.mate), log = [], got = null, n = 0, box = { TichuCore: C, TichuBots: B, TichuForesee: FS, TichuCallNet: CN, TichuEndgame: null, console: console, setTimeout: function (fn) { setImmediate(fn); return 1; }, clearTimeout: function () {},
    localStorage: { getItem: function () { return JSON.stringify(g.toJSON()); }, setItem: function (k, v) { log.push(JSON.parse(v)); }, removeItem: function () {} } };
  vm.createContext(box); vm.runInContext(rd('client/offline.js') + '\nthis.S = OfflineSession;', box);
  var ses = box.S.create({ onState: function () {} }, true, o.lv || 'super7', { decidePuct: function (a, b, c, op) { got = got || op; return low(a, b); } }, o.g ? DN : null, null, o.g ? E4 : null, 'net' in o ? o.net : NET, 'ex' in o ? o.ex : E7, 'cn' in o ? o.cn : K7);
  (function wait() { if (((got || o.g) && log.length) || ++n > 400) { ses.destroy(); return done({ g: log[0], o: got, dog: !!(log[0] && log[0].lastAction && log[0].lastAction.kind === 'dog') }); } setImmediate(wait); })();
}
function run(o) { return new Promise(function (ok) { offline(o, ok); }); }
function given(r) { for (var s = 1; s < 4; s++) if (r.g.exchangeGive[s]) return { s: s, v: r.g.exchangeGive[s] }; }
async function solo() {
  var a = await run({}), b = await run({ mate: true }), c = await run({ net: null }), d = await run({ lv: 'super6' }), q, g, s;
  isSeven(a.o, '혼자 연습 7단'); assert.strictEqual(a.o.fastPol, NET, '혼자 연습 7단이 받은 망을 쓰지 않는다'); assert.strictEqual(bare(a.o), bare(s7.o), '서버와 혼자 연습의 7단 설정이 다르다');
  assert(b.dog && !a.dog, '혼자 연습 7단의 개 약속이 서버와 다르다'); assert(c.o && !c.o.fastPol && !c.o.crn && !c.o.declBias, '망이 없을 때 4단으로 내려가지 않는다'); assert(!d.o.declBias, '혼자 연습 6단에 7단 설정이 섞였다');
  q = given(await run({ g: toExchange(3) })); assert.deepStrictEqual(plain(q.v), plain(E7.give(toExchange(3), q.s, SOLO)), '혼자 연습 7단이 교환 망대로 주지 않는다');
  q = given(await run({ g: toExchange(3), ex: undefined })); assert.deepStrictEqual(plain(q.v), plain(E4.give(toExchange(3), q.s)), '교환 망이 없으면 4단 교환이어야 한다');
  fore.boom = false; fore.say = true; fore.got = []; g = first(false); s = g.turnSeat; var t = await run({ g: first(false) });
  assert(t.g.tichu[s] === 100, '혼자 연습 7단이 상상 판단(부른다)을 따르지 않았다'); assert.deepStrictEqual(plain(fore.got[0].op), { ms: 2500, lo: CN.LO, margin: K7.margin(g, s, SOLO) }, '혼자 연습 7단의 선언 문턱이 서버와 다르다');
  fore.got = []; await run({ g: first(false), cn: undefined }); assert.deepStrictEqual(plain(fore.got[0].op), { ms: 2500 }, '선언 망이 없으면 6단 방식(상상만)이어야 한다');

  // 4) 실제 탐색 — 망이 불리고, 부른 사람 상상이 켜졌다가 반드시 꺼지는가(안 꺼지면 같은 서버의 다른 방까지 바뀐다)
  var roll = 0, on = 0, L = lead(false), det = B.determinize; L.tichu[(L.turnSeat + 1) % 4] = 100;
  B.determinize = function () { if (globalThis.__TICHU_DECLBIAS === 1) on++; return det.apply(B, arguments); };
  var mv = realCreate(R + '/shared/weights-super3.json').decidePuct(L, L.turnSeat, [], Object.assign({}, s7.o, { budgetMs: 1e9, repCap: 60, tm: null, fastPol: { pick: function (p, r, v) { roll++; return NET.pick(p, r, v); } } })); B.determinize = det;
  assert(roll > 0 && on > 0, '탐색이 새 망이나 부른 사람 상상을 쓰지 않는다: ' + roll + ', ' + on); assert(!globalThis.__TICHU_DECLBIAS, '부른 사람 상상이 꺼지지 않았다 — 다른 방의 아래 단이 달라진다'); assert(L.apply(mv).ok, '7단이 둔 수를 엔진이 거부했다');

  // 5) 화면·전적 — 설치 캐시, 선택지, 이름표, 서버 허용 목록, 레이팅
  ['call-net\\.js', 'weights-playout7\\.json', 'weights-exchange7\\.json', 'weights-call7\\.json'].forEach(function (f) { assert(new RegExp(f).test(rd('client/sw.js')), 'sw.js에 빠졌다: ' + f); if (/json/.test(f)) assert(new RegExp(f).test(rd('client/app.js')), 'app.js에 빠졌다: ' + f); });
  assert(/call-net\.js/.test(rd('client/index.html')), 'index.html에 call-net.js가 빠졌다'); assert(/\['super7', STR\.botDan7\]/.test(rd('client/app.js')) && /super7: '7단'/.test(rd('client/replay.js')), '선택지/기보 이름표에 7단이 없다');
  assert(/botDan7:/.test(rd('client/strings.js')) && /botHintDan7:/.test(rd('client/strings.js')), '7단 글귀가 없다'); assert(/super7: \d+/.test(rd('server/stats.js')), '레이팅 기준에 7단이 없다');
  ['server/rooms.js', 'client/app.js', 'client/offline.js'].forEach(function (p) { (rd(p).match(/\[[^\[\]]*'super6'[^\[\]]*\]/g) || []).forEach(function (l) { if (!/STR\./.test(l)) assert(/'super7'/.test(l), p + ' 목록에 7단이 빠졌다: ' + l); }); });
  console.log('7단 연결 정상: 서버·혼자 연습 설정 일치, 6단 동결, 사람 자리 보기(교환 10패 중 ' + seen + '패에서 달라짐), 선언 문턱, 파일 4가지 유실 시 한 단씩 하강, 상상 켜고 끔');
  process.exit(0);
}
solo().catch(function (e) { console.error(e); process.exit(1); });
