#!/usr/bin/env node
/* 등급 검사 — 새로 온 사람은 실버에서 시작하고, 경계가 순서대로이며, 화면이 서버의 기준값을 그대로 쓰는가.
 * 실행: node test/tier.js */
'use strict';
var fs = require('fs'), path = require('path'), assert = require('assert'), R = path.join(__dirname, '..');
process.env.TICHU_STATS_FILE = path.join(require('os').tmpdir(), 'tichu-tier-' + process.pid + '.json');
var S = require(R + '/server/stats.js'), T = S.TIERS;
assert.strictEqual(S.tierOf(1000), 'silver', '시작 점수가 실버가 아니다');
assert(T.silver < T.gold && T.gold < T.diamond, '경계 순서가 뒤집혔다');
['silver', 'gold', 'diamond'].forEach(function (k, i) { assert.strictEqual(S.tierOf(T[k]), k); assert.strictEqual(S.tierOf(T[k] - 0.1), ['bronze', 'silver', 'gold'][i]); });
S.recordGame(['가', '나', '다', '라'], 'A', []);
assert.strictEqual(S.detail('가').elo, 1020, '비슷한 상대를 처음 이기면 +20이어야 한다'); assert.strictEqual(S.detail('나').elo, 980);
assert([0, 19, 20, 59, 60, 500].map(S.kFactor).join() === '40,40,24,24,14,14', '반영 폭 경계가 달라졌다');
var d = S.detail('가'); assert.deepStrictEqual(d.tiers, T, '화면에 경계를 보내지 않는다'); assert(d.anchors && d.anchors.dan1, '옛 화면이 쓰는 값이 사라졌다'); assert.strictEqual(d.tier, S.tierOf(d.elo));
var app = fs.readFileSync(R + '/client/app.js', 'utf8'); assert(/me\.tiers/.test(app) && !/2단 격파권|1단 아래/.test(app), '화면이 옛 등급 설명을 쓴다');
assert(JSON.stringify(T) === JSON.stringify(eval('(' + app.match(/me\.tiers \|\| (\{[^}]*\})/)[1] + ')')), '화면의 예비 기준값이 서버와 다르다');
console.log('등급 정상: 실버 ' + T.silver + ' · 골드 ' + T.gold + ' · 다이아 ' + T.diamond); process.exit(0);
