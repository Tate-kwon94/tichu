#!/usr/bin/env node
/* 폭탄 버튼 검사 — 한 번 누르면 바로 나가는가, 그리고 잘못 나가지 않는가.
 * 확인 단계가 없으므로 고르는 폭탄·두 번 두드림·판이 끝난 순간을 직접 확인한다.
 * 실행: node test/bomb-button.js */
'use strict';
var assert = require('assert'), fs = require('fs'), path = require('path'), os = require('os'), Module = require('module'), R = path.join(__dirname, '..');
process.env.TICHU_STATS_FILE = path.join(os.tmpdir(), 'tichu-bomb-stats.json');
process.env.TICHU_GAMELOG_FILE = path.join(os.tmpdir(), 'tichu-bomb-gamelog.jsonl');
var stub = require('./client-stub.js'), C = require(R + '/shared/tichu-core.js'), click = stub.appEl._listeners.click[0], sent = [];

/* me의 손패를 바꾼 플레이 국면. cur = 깔린 카드(from이 냈다), turn = 차례 */
function table(hand, cur, from, turn) {
  var g = new C.Game({ seed: 7, targetScore: 500 }); g.phase = 'play'; g.finished = []; g.tichu = [0, 0, 0, 0];
  g.hands = [hand.slice(), ['S2', 'H3'], ['D2', 'H4'], ['C2', 'H5']]; g.turnSeat = turn; g.leaderSeat = from; g.wish = null;
  g.exchangeReceived = [null, null, null, null]; g.playedFirst = [true, true, true, true];
  if (cur) { g.currentCombo = C.identify(cur); g.trick = [{ seat: from, cards: cur }]; g.trickPile = cur.slice(); g.lastPlayerSeat = from; } else { g.currentCombo = null; g.trick = []; g.trickPile = []; g.lastPlayerSeat = -1; }
  return g;
}
function show(g) {
  global.__app.state.snap = { mode: 'online', code: 'TEST', phase: g.phase, hostSeat: 0, youSeat: 0, game: g.viewFor(0), botTimer: null,
    roomSeats: ['나', '왼쪽', '짝', '오른쪽'].map(function (n, i) { return { seat: i, name: n, isBot: false, connected: true, occupied: true }; }) };
}
function fresh(g) { sent = []; global.__app.state.bombAt = 0; global.__app.state.sel = {}; global.__app.state.screen = 'game'; global.__app.state.session = { mode: 'online', send: function (a) { sent.push(a); } }; show(g); }
function tap() {
  var el = new stub.El('button'); el.setAttribute('data-act', 'bomb'); el._closest = function (q) { return q === '[data-act]' ? el : null; };
  click({ target: el, preventDefault: function () {}, stopPropagation: function () {}, currentTarget: stub.appEl });
}
var NINES = ['S9', 'H9', 'D9', 'C9'], FLUSH = ['S3', 'S4', 'S5', 'S6', 'S7'], sorted = function (a) { return a.slice().sort().join(); };
function plays(cards, msg) { assert.strictEqual(sent.length, 1, msg + ' — 보낸 횟수 ' + sent.length); assert.strictEqual(sent[0].type, 'play_cards'); assert.strictEqual(sorted(sent[0].cards), sorted(cards), msg); }

// 1) 한 번 누르면 나간다
var g = table(NINES.concat(['H2']), ['HA'], 1, 2); fresh(g); tap();
plays(NINES, '한 번 눌렀는데 폭탄이 나가지 않았다'); assert.deepStrictEqual(global.__app.state.sel, {}, '선택이 남아 있다');
assert(g.apply(Object.assign({ seat: 0 }, sent[0])).ok, '엔진이 거부했다');
// 2) 버튼이 무엇을 낼지 알려 준다
fresh(table(NINES.concat(['H2']), ['HA'], 1, 2)); assert(/data-act="bomb"[^>]*>[^<]*폭탄 9/.test(global.__app.renderMeArea()), '버튼에 어떤 폭탄인지 없다');
// 3) 여러 개면 가장 약한 것 — 스트레이트 플러시(숫자는 작다)가 아니라 네 장
fresh(table(NINES.concat(FLUSH), ['HA'], 1, 2)); tap(); plays(NINES, '약한 폭탄부터 나가야 한다');
// 4) 깔린 폭탄을 이길 수 있는 것만
fresh(table(NINES.concat(FLUSH), ['S10', 'H10', 'D10', 'C10'].map(function (c) { return c.replace('10', 'T'); }), 1, 2)); tap(); plays(FLUSH, '깔린 폭탄을 이기는 것으로 나가야 한다');
// 5) 두 번 두드려도 둘째 폭탄은 나가지 않는다(첫 폭탄이 반영된 화면에서도)
g = table(NINES.concat(FLUSH), ['HA'], 1, 2); fresh(g); tap(); g.apply(Object.assign({ seat: 0 }, sent[0])); show(g); assert(global.__app.availableBomb(), '전제: 둘째 폭탄도 낼 수 있는 국면'); tap();
assert.strictEqual(sent.length, 1, '두 번 두드리자 폭탄이 두 개 나갔다');
global.__app.state.bombAt = Date.now() - 5000; tap(); assert.strictEqual(sent.length, 2, '시간이 지나면 다시 낼 수 있어야 한다');
// 6) 내 차례로 바뀌어도 버튼이 남아 있다. 단 소원을 어기는 폭탄은 안 된다
fresh(table(NINES.concat(['HK']), ['HQ'], 3, 0)); tap(); plays(NINES, '내 차례에도 한 번에 나가야 한다');
g = table(NINES.concat(['HK']), ['HQ'], 3, 0); g.wish = 13; fresh(g); assert.strictEqual(global.__app.availableBomb(), null, '소원을 지켜야 하는데 폭탄 버튼이 떴다');
// 7) 바닥이 비었거나 폭탄이 없으면 버튼이 없다
fresh(table(NINES.concat(['HK']), null, 0, 0)); assert.strictEqual(global.__app.availableBomb(), null, '선일 때 버튼이 떴다'); tap(); assert.strictEqual(sent.length, 0);
fresh(table(['S9', 'H9', 'D9', 'HK'], ['HA'], 1, 2)); assert.strictEqual(global.__app.availableBomb(), null, '폭탄이 아닌데 버튼이 떴다');

// 8) 서버: 끼어들기는 늦게 도착해도 받지만, 그 사이 판이 끝나 내가 선이 됐으면 첫 수로 내보내지 않는다
var f = R + '/server/rooms.js', m = new Module(f, null); m.filename = f; m.paths = Module._nodeModulePaths(path.dirname(f));
m._compile(fs.readFileSync(f, 'utf8') + '\nmodule.exports.__handle = handle; module.exports.__rooms = rooms;', f);
function serve(game, gver) {
  var ps = [0, 1, 2, 3].map(function (s) { return { name: 'p' + s, seat: s, roomCode: 'BOMB', token: 't' + s, recentActions: [], isBot: false }; });
  var room = { code: 'BOMB', version: 9, gver: 5, game: game, hostSeat: 0, seats: ps, spectators: [], playHist: [], botLevel: 'normal', lastActivity: 0 };
  m.exports.__rooms.set('BOMB', room); var a = m.exports.__handle(ps[0], { type: 'play_cards', cards: NINES, gver: gver }); clearTimeout(room.botTimer); m.exports.__rooms.delete('BOMB'); return a;
}
assert(serve(table(NINES.concat(['H2']), ['HA'], 1, 2), 4).ok, '늦게 도착한 끼어들기를 거절했다');
var late = serve(table(NINES.concat(['H2']), null, 0, 0), 4); assert(!late.ok && late.error.code === 'STALE_VERSION', '판이 끝난 뒤 도착한 폭탄이 새 판 첫 수로 나갔다');
assert(serve(table(NINES.concat(['H2']), null, 0, 0), 5).ok, '선에서 일부러 내는 폭탄은 막지 않아야 한다');
console.log('폭탄 버튼 정상: 한 번에 나감, 약한 것부터, 두 번 두드림·소원·판 끝난 순간 안전');
process.exit(0);
