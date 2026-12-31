/* 시험용 포트가 비어 있는지 확인한다. 이전 시험이 남긴 서버가 포트를 쥐고 있으면, 새 코드가 아니라
 * 그 옛 서버를 상대로 시험이 통과해 버린다(2026-12-30 재접속 시험에서 실제로 겪음). */
'use strict';
module.exports = function (port) {
  return new Promise(function (ok, no) {
    var c = require('net').connect(port, '127.0.0.1');
    c.on('connect', function () { c.destroy(); no(new Error('포트 ' + port + '를 다른 프로그램이 쓰고 있다 — 남은 시험 서버를 끄고 다시 실행')); });
    c.on('error', function () { ok(); });
  });
};
