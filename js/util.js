/* Ringfall — util.js
   Small shared helpers. Everything hangs off one global namespace so the
   site runs from file:// or any static host with no build step. */
(function (w) {
  'use strict';

  var RF = (w.RF = w.RF || {});

  RF.clamp = function (v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; };
  RF.lerp = function (a, b, t) { return a + (b - a) * t; };
  RF.rand = function (a, b) { return a + Math.random() * (b - a); };
  RF.randInt = function (a, b) { return Math.floor(a + Math.random() * (b - a + 1)); };
  RF.pick = function (arr) { return arr[(Math.random() * arr.length) | 0]; };
  RF.rf = function (a, b) { return a === b ? a : a + (b - a) * Math.random(); };

  RF.uid = function () {
    return Math.random().toString(36).slice(2, 9);
  };

  /* Room codes: 5 chars, no vowel-looking muddles (no O/0, I/1) so a code
     read aloud over voice chat still works. */
  var CODE_AB = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  RF.makeCode = function (n) {
    var s = '', len = n || 5;
    for (var i = 0; i < len; i++) s += CODE_AB[(Math.random() * CODE_AB.length) | 0];
    return s;
  };
  RF.cleanCode = function (s) {
    return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  };

  RF.esc = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };

  RF.two = function (n) { return n < 10 ? '0' + n : '' + n; };
  RF.clock = function (sec) {
    sec = Math.max(0, Math.floor(sec));
    return Math.floor(sec / 60) + ':' + RF.two(sec % 60);
  };

  RF.dist2 = function (ax, ay, bx, by) {
    var dx = ax - bx, dy = ay - by;
    return dx * dx + dy * dy;
  };
  RF.dist = function (ax, ay, bx, by) {
    return Math.sqrt(RF.dist2(ax, ay, bx, by));
  };
  RF.angDiff = function (a, b) {
    var d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  };

  RF.formatScore = function (n) {
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  };

  RF.initials = function (name) {
    var s = String(name || '').trim();
    if (!s) return 'P';
    var parts = s.split(/\s+/);
    if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase();
    return s[0].toUpperCase();
  };

  /* Deterministic hash -> 0..1 so a name always gets the same colour. */
  RF.hash01 = function (s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 10000) / 10000;
  };
  RF.colorFrom = function (s) {
    var hues = [86, 190, 14, 268, 330, 42, 150, 220];
    var i = Math.floor(RF.hash01(String(s || 'x')) * hues.length) % hues.length;
    return 'hsl(' + hues[i] + ' 85% 64%)';
  };

  /* ---- tiny persisted store (localStorage, never throws, no network) ---- */
  var ns = 'ringfall.';
  RF.store = {
    get: function (k, fallback) {
      try {
        var raw = w.localStorage.getItem(ns + k);
        return raw == null ? fallback : JSON.parse(raw);
      } catch (e) { return fallback; }
    },
    set: function (k, v) {
      try { w.localStorage.setItem(ns + k, JSON.stringify(v)); return true; }
      catch (e) { return false; }
    },
    del: function (k) {
      try { w.localStorage.removeItem(ns + k); } catch (e) {}
    }
  };

  /* ---- input: keyboard + touch, one place ---- */
  RF.keys = {
    down: Object.create(null),
    joy: { x: 0, y: 0, active: false },
    onClear: null,
    /* movement vector for a given key map */
    vec: function (map) {
      var x = 0, y = 0, d = RF.keys.down;
      if (d[map.up]) y -= 1;
      if (d[map.down]) y += 1;
      if (d[map.left]) x -= 1;
      if (d[map.right]) x += 1;
      if (x && y) { x *= 0.7071; y *= 0.7071; }
      if (x === 0 && y === 0 && map === RF.KEYS_P1 && RF.keys.joy.active) {
        x = RF.keys.joy.x;
        y = RF.keys.joy.y;
      }
      return { x: x, y: y };
    },
    /* mutate in place: attachInput holds a reference to this object, so
       replacing it would leave the listeners writing into a stale map and
       the game would stop responding after any window blur */
    clear: function () {
      var d = RF.keys.down;
      for (var k in d) delete d[k];
      RF.keys.joy.x = 0;
      RF.keys.joy.y = 0;
      RF.keys.joy.active = false;
      if (RF.keys.onClear) RF.keys.onClear();
    }
  };

  RF.KEYS_P1 = { up: 'w', down: 's', left: 'a', right: 'd', dash: ' ', dashAlt: ['shift'] };
  RF.KEYS_P2 = { up: 'arrowup', down: 'arrowdown', left: 'arrowleft', right: 'arrowright', dash: 'enter', dashAlt: ['shift'] };

  RF.attachInput = function () {
    var d = RF.keys.down;
    function norm(e) {
      var k = (e.key || '').toLowerCase();
      if (k === 'spacebar' || k === 'space') k = ' ';
      return k;
    }
    w.addEventListener('keydown', function (e) {
      var t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      var k = norm(e);
      d[k] = true;
      if (k === ' ' || k.indexOf('arrow') === 0) e.preventDefault();
    }, { passive: false });
    w.addEventListener('keyup', function (e) {
      d[norm(e)] = false;
    });
    w.addEventListener('blur', function () { RF.keys.clear(); });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) RF.keys.clear();
    });
  };
})(window);
