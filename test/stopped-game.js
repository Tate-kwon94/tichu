#!/usr/bin/env node
/* 중간에 멈춘 게임 검사 — 4라운드 이상 치고 점수가 상대의 1.5배 이상이면 앞선 팀의 승리로 센다.
 *
 * 왜: 실제 게임의 절반 가까이가 목표 점수 전에 끝나 레이팅에 들어가지 않았다(2026-12-31 기보 641판).
 * 멈추는 길은 넷이다 — 모두 나가기, 대기실로, 새 게임, 서버 종료. 한 게임은 한 번만 세야 하고,
 * 먼저 나간 사람도 마지막으로 끝난 라운드에 앉아 있었으면 들어가야 한다(나간 자리는 봇으로 바뀐다).
 * 실행: node test/stopped-game.js */
'use strict';
var fs = require('fs'), path = require('path'), os = require('os'), Module = require('module'), assert = require('assert'), R = path.join(__dirname, '..');
process.env.TICHU_STATS_FILE = path.join(os.tmpdir(), 'tichu-stop-' + process.pid + '.json');
process.env.TICHU_GAMELOG_FILE = path.join(os.tmpdir(), 'tichu-stop-' + process.pid + '.jsonl');
var C = require(R + '/shared/tichu-core.js'), S = require(R + '/server/stats.js');

// 1) 규칙 — 경계와 음수 점수
[[300, 200, 4, 'A'], [200, 300, 4, 'B'], [299, 200, 4, null], [300, 200, 3, null], [900, 100, 3, null], [150, 0, 4, 'A'], [100, -50, 5, 'A'],
  [0, -100, 5, null], [-20, -100, 5, null], [0, 0, 6, null], [250, 250, 6, null]].forEach(function (x) {
  assert.strictEqual(S.stoppedWinner({ teamA: x[0], teamB: x[1] }, x[2]), x[3], x[0] + ' 대 ' + x[1] + ', ' + x[2] + '라운드');
});

// 2) 방 — 진짜 rooms.js를 열어 멈추는 길마다 한 번씩만 세는지
var f = R + '/server/rooms.js', m = new Module(f, null); m.filename = f; m.paths = Module._nodeModulePaths(R + '/server');
m._compile(fs.readFileSync(f, 'utf8') + '\nmodule.exports._t = { rooms: rooms, players: players, recordStats: recordStats, leaveRoom: leaveRoom, destroyRoom: destroyRoom, processAction: processAction, makeBot: makeBot };', f);
var X = m.exports._t, got = [], real = S.recordGame, seq = 0;
S.recordGame = function (n, w, b) { got.push({ n: n.slice(), w: w, b: b.slice() }); };
function room(names) {
  var code = 'T' + (++seq), r = { code: code, version: 1, gver: 1, hostSeat: 0, spectators: [], playHist: [], botLevel: 'super6', targetScore: 1000, lastActivity: Date.now(), seats: [] };
  names.forEach(function (n, s) {
    if (!n) { r.seats[s] = X.makeBot(s, r); return; }
    var p = { token: code + s, name: n, ip: '', seat: s, roomCode: code, isBot: false, conn: { send: function () {}, close: function () {} }, lastSeen: Date.now(), disconnectedAt: null, recentActions: [], outbox: [], pollWaiter: null, lobbyTimer: null };
    r.seats[s] = p; X.players.set(p.token, p);
  });
  r.game = new C.Game({ seed: seq, targetScore: 1000 }); X.rooms.set(code, r); got = []; r.people = r.seats.slice(); return r;
}
function round(r, n, a, b, over) {
  var g = r.game; g.phase = over ? 'gameEnd' : 'roundEnd'; g.round = n; g.scores = [a, b];
  g.roundSummary = { round: n, oneTwoTeam: null, bonuses: [], deltas: { teamA: 0, teamB: 0 }, totals: { teamA: a, teamB: b }, gameOver: !!over, winnerTeam: over ? (a > b ? 'A' : 'B') : null };
  X.recordStats(r, g);
}
function leaveAll(r) { r.people.forEach(function (p) { if (!p.isBot) X.leaveRoom(p, 'left', false); }); assert(!X.rooms.has(r.code), '모두 나갔는데 방이 남았다'); }
var four = ['가', '나', '다', '라'], r;

r = room(four); round(r, 4, 300, 200); assert.strictEqual(got.length, 0, '아직 치는 중인데 셌다'); leaveAll(r);
assert.strictEqual(got.length, 1, '모두 나간 게임을 세지 않았다'); assert.strictEqual(got[0].w, 'A'); assert.deepStrictEqual(got[0].n, four, '먼저 나간 사람이 빠졌다');
r = room(four); round(r, 3, 400, 100); leaveAll(r); assert.strictEqual(got.length, 0, '3라운드인데 셌다');
r = room(four); round(r, 6, 440, 310); leaveAll(r); assert.strictEqual(got.length, 0, '1.5배가 안 되는데 셌다');
r = room(four); round(r, 5, 600, 200); round(r, 6, 610, 590); leaveAll(r); assert.strictEqual(got.length, 0, '따라잡혔는데 옛 점수로 셌다');
r = room(four); round(r, 8, 900, 300); round(r, 9, 1010, 400, true); leaveAll(r); assert.strictEqual(got.length, 1, '끝난 게임을 두 번 셌다');
r = room(four); round(r, 5, 200, 500); assert(X.processAction(r.people[0], { type: 'to_lobby' }).ok); assert.strictEqual(got.length, 1, '대기실로 돌아간 게임을 세지 않았다'); assert.strictEqual(got[0].w, 'B'); leaveAll(r); assert.strictEqual(got.length, 1, '대기실로 간 뒤 또 셌다');
r = room(four); round(r, 5, 700, 100); assert(X.processAction(r.people[0], { type: 'restart_game' }).ok); assert.strictEqual(got.length, 1, '새 게임으로 바꿀 때 세지 않았다'); round(r, 1, 30, 70); leaveAll(r); assert.strictEqual(got.length, 1, '새 게임으로 바꾼 게임은 한 번만 세야 한다');
r = room(['가', null, '다', null]); round(r, 4, 100, 400); leaveAll(r); assert.deepStrictEqual(got, [{ n: ['가', null, '다', null], w: 'B', b: [null, 'super6', null, 'super6'] }], '봇 자리가 틀렸다');
r = room(['가', '나', '가', '라']); round(r, 5, 500, 100); leaveAll(r); assert.strictEqual(got.length, 0, '같은 닉네임이 겹친 판을 셌다');
r = room(four); round(r, 4, 600, 100); X.destroyRoom(r, 'room_closed'); assert.strictEqual(got.length, 1, '오래 비어 닫힌 방을 세지 않았다');

// 3) 서버 종료 — 살아 있는 방을 모두 세고, 전적 저장보다 먼저 해야 한다
r = room(four); round(r, 5, 500, 100); var r2 = room(['마', '바', '사', '아']); round(r2, 7, 300, 280); m.exports.settleAll(); m.exports.settleAll();
assert.strictEqual(got.length, 1, '서버가 꺼질 때 멈춘 게임을 한 번 세지 않았다');
var srv = fs.readFileSync(R + '/server.js', 'utf8'); assert(srv.indexOf('settleAll()') > 0 && srv.indexOf('settleAll()') < srv.indexOf('stats.flush()'), '종료 때 저장한 뒤에 센다');

// 4) 진짜 전적에 들어가는가, 그리고 화면의 안내가 규칙과 같은 숫자인가
S.recordGame = real; r = room(four); round(r, 4, 300, 200); leaveAll(r);
assert.strictEqual(S.detail('가').games, 1); assert.strictEqual(S.detail('가').elo, 1020); assert.strictEqual(S.detail('라').elo, 980);
var STR = fs.readFileSync(R + '/client/strings.js', 'utf8').match(/stoppedNote: '([^']+)'/); assert(STR && STR[1].indexOf(S.STOP_ROUNDS + '라운드') >= 0 && STR[1].indexOf(S.STOP_RATIO + '배') >= 0, '화면 안내의 숫자가 규칙과 다르다');
console.log('멈춘 게임 정상: ' + S.STOP_ROUNDS + '라운드 이상·' + S.STOP_RATIO + '배 이상이면 앞선 팀 승, 멈추는 길 넷 모두 한 번씩만'); process.exit(0);
