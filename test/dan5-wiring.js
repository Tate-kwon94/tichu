#!/usr/bin/env node
/* 5단 연결 검사 — 서버(rooms.js)와 혼자 연습(offline.js)이 같은 5단을 두는가.
 *
 * 왜: 새 단을 넣을 때 목록·분기 한 곳을 빠뜨리면 에러 없이 하위 단으로 두어 왔다(3단 배포,
 * 4단 교환 가중치). 5단은 "4단 + 플레이아웃 망"이 승단전에서 측정된 구성이므로, 탐색 옵션이
 * fastPol 하나만 빼고 4단과 완전히 같은지, 그 망이 실제로 호출되는지를 직접 확인한다.
 * 실행: node test/dan5-wiring.js */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module'), assert = require('assert');
var R = path.join(__dirname, '..'), os = require('os');
process.env.TICHU_STATS_FILE = path.join(os.tmpdir(), 'tichu-dan5-stats.json');
process.env.TICHU_GAMELOG_FILE = path.join(os.tmpdir(), 'tichu-dan5-gamelog.jsonl');
var C = require(R + '/shared/tichu-core.js'), B = require(R + '/shared/bots.js'), HY = require(R + '/shared/hybrid-bot.js'), PN = require(R + '/shared/playout-net.js');
var WF = R + '/shared/weights-playout5.json';

// 1) 망 동결 — 승단전에서 측정한 그 파일인가 (바꾸려면 파일명도 바꾸고 다시 승단전)
var sha = require('crypto').createHash('sha256').update(fs.readFileSync(WF)).digest('hex');
assert.strictEqual(sha, 'f7b816af103b6481841958084b53d3467c26ae98378458e604ed40129f672ea4', '5단 망 파일이 승단전에서 측정한 것과 다르다');

// 탐색을 가로채 옵션만 기록한다(실제 탐색 3.8초를 기다리지 않는다)
var calls = [], realCreate = HY.create;
function spy(g, s, h, o) { calls.push(o); return B.botDecide(g, s, 'normal'); }
HY.create = function () { return { decidePuct: spy }; };
function playState() {                              // 봇 좌석(1~3)이 플레이 차례인 국면 — 0번은 혼자 연습의 사람 자리
  for (var seed = 11, g; !g || g.turnSeat === 0; seed++) {
    g = new C.Game({ seed: seed, targetScore: 500 });
    for (var k = 0; g.phase !== 'play' && k < 50; k++) { var s = g.waitingOn()[0]; assert(g.apply(B.botDecide(g, s, 'normal')).ok); }
  }
  g.tichu[g.turnSeat] = 1;                          // 선언 분기로 새지 않게(이미 선언한 상태)
  return g;
}
function strip(o) { var r = {}; Object.keys(o).forEach(function (k) { if (k !== 'fastPol') r[k] = o[k]; }); return JSON.stringify(r); }

// 2) 서버
var f = R + '/server/rooms.js', m = new Module(f, null); m.filename = f; m.paths = Module._nodeModulePaths(path.dirname(f));
m._compile(fs.readFileSync(f, 'utf8') + '\nmodule.exports.__botAct = botAct;', f);
function server(lv) {
  var g = playState(), room = { code: 'T', botLevel: lv, game: g, playHist: [], version: 0, gver: 0, spectators: [],
    seats: [0, 1, 2, 3].map(function () { return { isBot: true, name: 'b' }; }) };
  calls = []; m.exports.__botAct(room, g.turnSeat); clearTimeout(room.botTimer);
  assert.strictEqual(calls.length, 1, lv + ': 서버가 탐색을 부르지 않았다'); return calls[0];
}
var s4 = server('super4'), s5 = server('super5');
assert(!s4.fastPol, '서버 4단에 5단 망이 섞였다(4단은 동결)');
assert(s5.fastPol && typeof s5.fastPol.pick === 'function', '서버 5단에 플레이아웃 망이 없다');
assert.strictEqual(strip(s5), strip(s4), '서버 5단의 탐색 설정이 4단과 다르다');

// 3) 혼자 연습
function offline(lv, net, done) {
  var g = playState(), box = { TichuCore: C, TichuBots: B, TichuEndgame: null, console: console, setTimeout: function (fn) { setImmediate(fn); return 1; }, clearTimeout: function () {},
    localStorage: { getItem: function () { return JSON.stringify(g.toJSON()); }, setItem: function () {}, removeItem: function () {} } };
  vm.createContext(box); vm.runInContext(fs.readFileSync(R + '/client/offline.js', 'utf8') + '\nthis.S = OfflineSession;', box);
  var got = null, ses = box.S.create({ onState: function () {} }, true, lv, { decidePuct: function (a, b, c, o) { got = got || o; return B.botDecide(a, b, 'normal'); } }, null, null, null, net);
  var n = 0; (function wait() { if (got || ++n > 400) { ses.destroy(); return done(got); } setImmediate(wait); })();
}
var net = PN.create(JSON.parse(fs.readFileSync(WF, 'utf8')));
offline('super4', net, function (o4) { offline('super5', net, function (o5) { offline('super5', null, function (ox) {
  assert(o4 && o5 && ox, '혼자 연습이 탐색을 부르지 않았다');
  assert(!o4.fastPol, '혼자 연습 4단에 5단 망이 섞였다');
  assert.strictEqual(o5.fastPol, net, '혼자 연습 5단에 플레이아웃 망이 없다');
  assert.strictEqual(strip(o5), strip(o4), '혼자 연습 5단의 탐색 설정이 4단과 다르다');
  assert(!ox.fastPol && ox.budgetMs === o4.budgetMs, '망이 없을 때 4단으로 내려가지 않는다');
  ['budgetMs', 'c', 'repCap'].forEach(function (k) { assert.strictEqual(o5[k], s5[k], '서버와 혼자 연습의 ' + k + '가 다르다'); });

  // 4) 실제 탐색에서 망이 정말 쓰이는가
  var picks = 0, g = playState();
  realCreate(R + '/shared/weights-super3.json').decidePuct(g, g.turnSeat, [], { budgetMs: 1e9, c: 1, repCap: 40,
    fastPol: { pick: function (a, b, c) { picks++; return net.pick(a, b, c); } } });
  assert(picks > 0, '탐색이 플레이아웃 망을 부르지 않는다');

  // 5) 화면 — 스크립트·설치 캐시·선택지·이름표
  var rd = function (p) { return fs.readFileSync(R + '/client/' + p, 'utf8'); };
  assert(/shared\/playout-net\.js/.test(rd('index.html')) && /shared\/playout-net\.js/.test(rd('sw.js')) && /weights-playout5\.json/.test(rd('sw.js')), 'index.html/sw.js에 5단 파일이 빠졌다');
  assert(/\['super5', STR\.botDan5\]/.test(rd('app.js')) && /super5: '5단'/.test(rd('replay.js')), '선택지/기보 이름표에 5단이 없다');
  console.log('5단 연결 정상: 서버·혼자 연습 모두 4단 설정 + 플레이아웃 망 (탐색 40회에 망 호출 ' + picks + '번)');
  process.exit(0);
}); }); });
