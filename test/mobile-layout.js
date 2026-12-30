#!/usr/bin/env node
/* 모바일 화면 회귀 방지 (v43) — 브라우저 없이 확인할 수 있는 전제만 고정한다.
 * 배치 자체는 휴대폰 크기 브라우저에서 눈으로 봐야 한다. 여기 있는 것은 한 줄만 되돌려도
 * 사용자가 보고했던 증상(화면이 밀림·확대됨·채팅창이 튐)이 그대로 돌아오는 것들이다. */
'use strict';
var fs = require('fs'), path = require('path');
var C = path.join(__dirname, '..', 'client');
var css = fs.readFileSync(path.join(C, 'style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
var html = fs.readFileSync(path.join(C, 'index.html'), 'utf8');
var app = fs.readFileSync(path.join(C, 'app.js'), 'utf8');
var bad = 0;
function ok(name, cond) { console.log((cond ? '  ✓ ' : '  ✗ ') + name); if (!cond) bad++; }

// 아이폰은 16px 미만 입력창에 커서를 두면 화면을 확대한다
['.home input', '.chatInRow input'].forEach(function (sel) {
  var re = new RegExp('(?:^|\\n)' + sel.replace(/\./g, '\\.') + '\\s*\\{([^}]*)\\}');
  var m = css.match(re), f = m && m[1].match(/font-size:\s*(\d+)px/);
  ok(sel + ' 글자 16px 이상', !!f && +f[1] >= 16);
});
ok('키보드가 떠도 게임판을 다시 배치하지 않음 (resizes-visual)', /interactive-widget=resizes-visual/.test(html));
ok('문서 스크롤 잠금은 게임 화면에만', /<html[^>]*class="appPage"/.test(html) && /html\.appPage[^{]*\{[^}]*overflow:\s*hidden/.test(css));
// 문서 스크롤을 잠갔으므로 넘칠 수 있는 화면은 안쪽 스크롤이 있어야 한다 — 없으면 버튼에 닿을 수 없다
['.home', '.lobbyBody', '.sheet', '.table'].forEach(function (sel) {
  var re = new RegExp('(?:^|\\n)' + sel.replace('.', '\\.') + '\\s*\\{([^}]*)\\}', 'g'), m, hit = false;
  while ((m = re.exec(css))) if (/overflow-y:\s*auto/.test(m[1])) hit = true;
  ok(sel + ' 안쪽 스크롤', hit);
});
var lobby = app.slice(app.indexOf('function renderLobby'), app.indexOf('function renderTable'));
ok('시작 버튼은 대기실 스크롤 밖', /'<\/div>' \+\s*(?:\/\/[^\n]*\n\s*)?\(isHost\(\) \? '<button class="btn primary lobbyStart"/.test(lobby));
ok('커서가 채팅 입력칸에 있으면 자동으로 닫지 않음', /state\.chatOpen && !chatFocused/.test(app));
ok('내용이 같으면 다시 그리지 않음', /if \(inner === lastInner\)/.test(app));
if (bad) { console.error('모바일 화면 전제 ' + bad + '건 깨짐'); process.exit(1); }
console.log('모바일 화면 전제 확인 완료');
