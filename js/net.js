/* Ringfall — net.js
   Rooms with no server of our own and no database: the host's browser *is*
   the server. PeerJS gives us WebRTC data channels, the host keeps the
   authoritative simulation, and clients stream their input to it.

   Room code -> peer id is a fixed prefix plus the code, so anyone holding
   the code can find the host without a lookup service. */
(function (w) {
  'use strict';
  var RF = w.RF;

  var PREFIX = 'ringfall-v1-';
  var MAX_PLAYERS = 10;
  var SNAP_HZ = 20;
  var PEER_OPTS = {
    debug: 0,
    config: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' },
        { urls: 'stun:stun.cloudflare.com:3478' },
        {
          urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'],
          username: 'peerjs',
          credential: 'peerjsp'
        }
      ],
      sdpSemantics: 'unified-plan'
    }
  };

  function hasPeer() { return typeof w.Peer === 'function'; }

  function Net() {
    this.role = null;          // 'host' | 'client'
    this.peer = null;
    this.code = null;
    this.myId = null;
    this.name = '';
    this.conns = [];           // host: [{conn, id, name, color}]
    this.conn = null;          // client: connection to host
    this.onEvent = null;       // fn(type, payload)
    this.closed = false;
    this.snapTimer = null;
    this.lastSnap = null;
    this.ping = 0;
  }

  Net.prototype.emit = function (type, payload) {
    if (this.onEvent && !this.closed) {
      try { this.onEvent(type, payload); } catch (e) { console.error(e); }
    }
  };

  /* ---------------- host ---------------- */
  Net.prototype.host = function (name, customCode, cb) {
    if (typeof customCode === 'function') { cb = customCode; customCode = ''; }
    var fixedCode = RF.cleanCode(customCode || '');
    var self = this;
    if (!hasPeer()) { cb(new Error('no-peerjs')); return; }
    this.role = 'host';
    this.name = name;
    this.myId = 'h';

    var attempt = 0;
    var netRetries = 0;
    var done = false;
    var lastErr = null;
    var activePeer = null;
    var openTimer = setTimeout(function () {
      if (done || self.closed) return;
      done = true;
      try { if (activePeer) activePeer.destroy(); } catch (e) {}
      cb(new Error('timeout'));
    }, 14000);

    function finish(err, res) {
      if (done) return;
      done = true;
      clearTimeout(openTimer);
      cb(err, res);
    }

    function tryCode() {
      if (self.closed || done) return;
      if (attempt++ > 6) { finish(lastErr || new Error('no-code')); return; }
      var code = fixedCode || RF.makeCode(5);
      var peer = new w.Peer(PREFIX + code, PEER_OPTS);
      activePeer = peer;
      var settled = false;

      peer.on('open', function (id) {
        if (settled || done || self.closed) { try { peer.destroy(); } catch (e) {} return; }
        settled = true;
        self.peer = peer;
        self.code = code;
        self.emit('open', { code: code, id: id });
        finish(null, { code: code });
      });

      peer.on('error', function (err) {
        var t = err && err.type;
        lastErr = err || lastErr;
        if (!settled && t === 'unavailable-id') {
          settled = true;
          try { peer.destroy(); } catch (e) {}
          if (fixedCode) { finish(new Error('taken')); return; }
          setTimeout(tryCode, 120);
          return;
        }
        if (!settled && (t === 'network' || t === 'server-error') && netRetries++ < 2) {
          settled = true;
          try { peer.destroy(); } catch (e) {}
          setTimeout(tryCode, 350);
          return;
        }
        if (!settled) {
          settled = true;
          try { peer.destroy(); } catch (e) {}
          finish(err || new Error('peer-error'));
          return;
        }
        self.emit('error', err);
      });

      peer.on('connection', function (conn) { self._accept(conn); });

      peer.on('disconnected', function () {
        if (!self.closed && !peer.destroyed) { try { peer.reconnect(); } catch (e) {} }
      });
    }
    tryCode();
  };

  Net.prototype._accept = function (conn) {
    var self = this;
    if (this.closed) { try { conn.close(); } catch (e) {} return; }

    conn.on('open', function () {
      /* wait for the hello before adding to the roster */
    });

    conn.on('data', function (raw) {
      var m = raw;
      if (!m || typeof m !== 'object') return;

      if (m.t === 'hi') {
        if (self.conns.length >= MAX_PLAYERS - 1) {
          try { conn.send({ t: 'full' }); } catch (e) {}
          setTimeout(function () { try { conn.close(); } catch (e) {} }, 200);
          return;
        }
        var id = 'p' + Math.random().toString(36).slice(2, 7);
        var name = String(m.name || 'Player').slice(0, 14).trim() || 'Player';
        var entry = {
          conn: conn,
          id: id,
          name: name,
          color: RF.colorFrom(id),
          last: 0
        };
        self.conns.push(entry);
        try { conn.send({ t: 'welcome', id: id, code: self.code, hostId: self.myId }); } catch (e) {}
        self.emit('join', { id: id, name: name, color: entry.color });
        return;
      }

      if (m.t === 'in') {
        var c = self._byConn(conn);
        if (c) {
          c.last = performance.now();
          self.emit('input', { id: c.id, x: +m.x || 0, y: +m.y || 0, d: !!m.d });
        }
        return;
      }

      if (m.t === 'ping') {
        try { conn.send({ t: 'pong', s: m.s }); } catch (e) {}
        return;
      }

      if (m.t === 'bye') {
        self._drop(conn);
      }
    });

    conn.on('close', function () { self._drop(conn); });
    conn.on('error', function () { self._drop(conn); });
  };

  Net.prototype._byConn = function (conn) {
    for (var i = 0; i < this.conns.length; i++) if (this.conns[i].conn === conn) return this.conns[i];
    return null;
  };

  Net.prototype._drop = function (conn) {
    for (var i = 0; i < this.conns.length; i++) {
      if (this.conns[i].conn === conn) {
        var gone = this.conns[i];
        this.conns.splice(i, 1);
        this.emit('leave', { id: gone.id, name: gone.name });
        break;
      }
    }
  };

  /* Send to one specific connection (used to deliver private match-start
     info: a client must only ever be told about its own player). */
  Net.prototype.sendTo = function (id, msg) {
    if (this.role !== 'host') return false;
    for (var i = 0; i < this.conns.length; i++) {
      if (this.conns[i].id === id) {
        try { this.conns[i].conn.send(msg); return true; } catch (e) { return false; }
      }
    }
    return false;
  };

  Net.prototype.broadcast = function (msg, exceptId) {
    for (var i = 0; i < this.conns.length; i++) {
      var c = this.conns[i];
      if (exceptId && c.id === exceptId) continue;
      try { c.conn.send(msg); } catch (e) {}
    }
  };

  Net.prototype.send = function (id, msg) {
    if (this.role === 'host') {
      for (var i = 0; i < this.conns.length; i++) {
        if (this.conns[i].id === id) { try { this.conns[i].conn.send(msg); } catch (e) {} return; }
      }
    } else if (this.conn) {
      try { this.conn.send(msg); } catch (e) {}
    }
  };

  Net.prototype.kickAll = function (msg) {
    this.broadcast(msg || { t: 'hostleft' });
    var self = this;
    setTimeout(function () {
      for (var i = 0; i < self.conns.length; i++) { try { self.conns[i].conn.close(); } catch (e) {} }
      self.conns = [];
    }, 120);
  };

  /* ---------------- client ---------------- */
  Net.prototype.join = function (code, name, cb) {
    var self = this;
    if (!hasPeer()) { cb(new Error('no-peerjs')); return; }
    this.role = 'client';
    this.name = name;
    this.code = code;

    var done = false, timer = null, hiRetry = null;
    var peer = new w.Peer(null, PEER_OPTS);
    this.peer = peer;

    function fail(err) {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      if (hiRetry) clearTimeout(hiRetry);
      try { peer.destroy(); } catch (e) {}
      cb(err || new Error('join-failed'));
    }

    timer = setTimeout(function () { fail(new Error('timeout')); }, 16000);

    peer.on('open', function () {
      if (self.closed || done) return;
      var conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
      self.conn = conn;

      function sendHi() {
        if (done || self.closed) return;
        try { conn.send({ t: 'hi', name: name }); } catch (e) {}
      }

      if (conn.open) {
        sendHi();
      } else {
        conn.on('open', function () {
          sendHi();
          hiRetry = setTimeout(function () {
            if (!done && conn.open) sendHi();
          }, 900);
        });
      }

      conn.on('data', function (m) {
        if (!m || typeof m !== 'object') return;
        if (m.t === 'welcome') {
          if (done) return;
          done = true;
          if (timer) clearTimeout(timer);
          if (hiRetry) clearTimeout(hiRetry);
          self.myId = m.id;
          self.emit('open', { code: code, id: m.id });
          cb(null, { id: m.id });
          return;
        }
        if (m.t === 'full') { fail(new Error('full')); return; }
        if (m.t === 'hostleft') {
          self.emit('hostleft', {});
          self.close(true);
          return;
        }
        if (m.t === 'pong') {
          self.ping = Math.max(0, Math.round(performance.now() - m.s));
          self.emit('ping', self.ping);
          return;
        }
        self.emit(m.t, m);
      });

      conn.on('close', function () {
        if (!done) { fail(new Error('closed')); return; }
        self.emit('hostleft', {});
        self.close(true);
      });
      conn.on('error', function () {
        if (!done) fail(new Error('conn-error'));
      });
    });

    peer.on('error', function (err) {
      var t = err && err.type;
      if (t === 'peer-unavailable') { fail(new Error('not-found')); return; }
      if (!done) fail(err || new Error('peer-error'));
      else self.emit('error', err);
    });

    peer.on('disconnected', function () {
      if (!self.closed && !done && !peer.destroyed) { try { peer.reconnect(); } catch (e) {} }
    });
  };

  /* client -> host input */
  Net.prototype.sendInput = function (x, y, dash) {
    if (this.role !== 'client' || !this.conn) return;
    try { this.conn.send({ t: 'in', x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, d: !!dash }); } catch (e) {}
  };

  Net.prototype.pingHost = function () {
    if (this.role !== 'client' || !this.conn) return;
    try { this.conn.send({ t: 'ping', s: performance.now() }); } catch (e) {}
  };

  Net.prototype.close = function (quiet) {
    this.closed = true;
    if (this.role === 'host') {
      if (!quiet) this.kickAll({ t: 'hostleft' });
    } else if (this.conn) {
      try { this.conn.send({ t: 'bye' }); } catch (e) {}
      try { this.conn.close(); } catch (e) {}
    }
    var peer = this.peer;
    setTimeout(function () {
      try { if (peer) peer.destroy(); } catch (e) {}
    }, quiet ? 0 : 200);
    this.peer = null;
    this.conn = null;
    this.conns = [];
  };

  Net.MAX_PLAYERS = MAX_PLAYERS;
  RF.Net = Net;
  RF.hasPeer = hasPeer;
})(window);
