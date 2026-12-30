/* 최소 DOM 스텁 + 클라이언트 모듈 로드 — e2e-clicks.js와 bomb-button.js가 함께 쓴다.
 * require하면 app.js의 전역(state, onClick 등)이 node 전역에 올라온다. */
'use strict';
var fs = require('fs');
var path = require('path');
var ROOT = path.join(__dirname, '..');

// ---------- 최소 DOM 스텁 ----------
function El(tag) {
  this.tagName = (tag || 'div').toUpperCase();
  this.children = []; this.style = {}; this.dataset = {};
  this._attrs = {}; this.classList = {
    _s: {}, add: function (c) { this._s[c] = 1; }, remove: function (c) { delete this._s[c]; },
    contains: function (c) { return !!this._s[c]; }, toggle: function (c) { this._s[c] ? delete this._s[c] : this._s[c] = 1; }
  };
  this.value = ''; this.textContent = ''; this.innerHTML = ''; this.innerText = '';
  this.scrollTop = 0; this.scrollHeight = 0; this.clientHeight = 0; this.offsetWidth = 52;
  this._listeners = {};
}
El.prototype.appendChild = function (c) { this.children.push(c); return c; };
El.prototype.removeChild = function (c) { var i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; };
El.prototype.setAttribute = function (k, v) { this._attrs[k] = String(v); if (k.indexOf('data-') === 0) this.dataset[k.slice(5).replace(/-(.)/g, function (_, c) { return c.toUpperCase(); })] = String(v); };
El.prototype.getAttribute = function (k) { return k in this._attrs ? this._attrs[k] : null; };
El.prototype.hasAttribute = function (k) { return k in this._attrs; };
El.prototype.removeAttribute = function (k) { delete this._attrs[k]; };
El.prototype.addEventListener = function (t, f) { (this._listeners[t] = this._listeners[t] || []).push(f); };
El.prototype.removeEventListener = function () {};
El.prototype.querySelector = function () { return null; };
El.prototype.querySelectorAll = function () { return []; };
El.prototype.closest = function (sel) { return this._closest && this._closest(sel); };
El.prototype.getBoundingClientRect = function () { return { top: 0, left: 0, right: 52, bottom: 74, width: 52, height: 74 }; };
El.prototype.focus = function () {}; El.prototype.blur = function () {};
El.prototype.scrollIntoView = function () {};

var appEl = new El('div');
var doc = {
  readyState: 'complete', title: '', activeElement: null,
  body: new El('body'), documentElement: new El('html'),
  createElement: function (t) { return new El(t); },
  getElementById: function (id) { return id === 'app' ? appEl : new El('div'); },
  querySelector: function (s) { return s === '#app' ? appEl : new El('div'); },
  querySelectorAll: function () { return []; },
  addEventListener: function () {}, removeEventListener: function () {}
};
doc.documentElement.style = { setProperty: function () {}, removeProperty: function () {} };

var store = {};
/* Node 26에서 navigator 등 일부 전역은 getter-only라 대입이 막힌다 — defineProperty로 덮는다 */
function defGlobal(name, val) {
  try { global[name] = val; if (global[name] === val) return; } catch (e) { /* 아래로 */ }
  Object.defineProperty(global, name, { value: val, configurable: true, writable: true });
}
defGlobal('document', doc);
defGlobal('localStorage', {
  getItem: function (k) { return k in store ? store[k] : null; },
  setItem: function (k, v) { store[k] = String(v); },
  removeItem: function (k) { delete store[k]; },
  clear: function () { store = {}; }
});
defGlobal('sessionStorage', global.localStorage);
defGlobal('location', { origin: 'http://localhost', pathname: '/', protocol: 'http:', search: '', href: 'http://localhost/', reload: function () {} });
defGlobal('navigator', { onLine: true, clipboard: { writeText: function () { return Promise.resolve(); } }, userAgent: 'node' });
defGlobal('history', { length: 1, replaceState: function () {}, pushState: function () {} });
defGlobal('matchMedia', function () { return { matches: false, addEventListener: function () {}, addListener: function () {} }; });
defGlobal('getComputedStyle', function () { return { marginLeft: '0px', getPropertyValue: function () { return ''; } }; });
defGlobal('alert', function () {});
defGlobal('confirm', function () { return true; });
defGlobal('prompt', function () { return ''; });
defGlobal('requestAnimationFrame', function (f) { return setTimeout(f, 0); });
defGlobal('cancelAnimationFrame', function (h) { clearTimeout(h); });
function FakeWS() { this.readyState = 0; this.send = function () {}; this.close = function () {}; }
FakeWS.OPEN = 1;
defGlobal('WebSocket', FakeWS);
defGlobal('fetch', function () { return Promise.resolve({ ok: false, status: 503, json: function () { return Promise.resolve({}); } }); });
defGlobal('visualViewport', null);
/* window는 실제 이벤트 타깃이어야 한다 — app.js가 resize/키보드 리스너를 건다 */
var winListeners = {};
global.addEventListener = function (t, f) { (winListeners[t] = winListeners[t] || []).push(f); };
global.removeEventListener = function () {};
global.dispatchEvent = function () { return true; };
global.scrollTo = function () {};
global.scrollY = 0;
global.innerWidth = 375; global.innerHeight = 812;
global.window = global;
global.self = global;

// 스텁 위에 클라이언트 모듈을 순서대로 올린다 (index.html과 같은 순서)
var LOADS = ['shared/tichu-core.js', 'shared/bots.js', 'strings.js', 'transport.js', 'offline.js', 'app.js'];
LOADS.forEach(function (rel) {
  var p = rel.indexOf('shared/') === 0 ? path.join(ROOT, rel) : path.join(ROOT, 'client', rel);
  if (!fs.existsSync(p)) return;
  var src = fs.readFileSync(p, 'utf8');
  // app.js는 IIFE라 안이 안 보인다 — 테스트에서만 상태와 함수 몇 개를 밖으로 꺼낸다
  if (rel === 'app.js') src = src.replace(/\}\)\(\);\s*$/, 'window.__app = { state: state, availableBomb: availableBomb, renderMeArea: renderMeArea };\n})();');
  try {
    /* 간접 eval은 전역 스코프에서 돈다 — var/function 선언이 진짜 전역이 되어
     * 파일끼리 서로를 볼 수 있다(브라우저 <script> 여러 개와 같은 상황).
     * 전역에는 module이 없으므로 UMD는 브라우저 분기를 탄다. */
    (0, eval)(src);
  } catch (e) {
    console.error('★ 로드 실패: ' + rel + ' — ' + e.message);
    process.exit(1);
  }
});

module.exports = { appEl: appEl, El: El, LOADS: LOADS };
