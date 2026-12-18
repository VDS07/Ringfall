/* Ringfall — main.js
   The conductor: menus, match lifecycle, local input, party networking,
   results. All the rules live in game.js; this file only orchestrates. */
(function (w) {
  'use strict';
  var RF = w.RF, UI = RF.UI, $ = UI.$, esc = RF.esc;

  var PALETTE = ['#c9f24d', '#4fd6e8', '#ff5c39', '#ffc94a', '#a98bff',
    '#5eead4', '#f472b6', '#fb923c', '#93c5fd', '#bef264'];

  var S = {
    name: '',
    mode: null,          // 'solo' | 'local' | 'party'
    role: null,          // 'host' | 'client'
    sim: null,
    renderer: null,
    net: null,
    running: false,
    phase: 'idle',       // idle | countdown | play | over | paused
    last: 0,
    raf: 0,
    myIds: [],
    party: { code: '', players: [], hostId: 'h' },
    dashLatch: {},
    touchDash: false,
    pendingClientDash: false,
    boardT: 0,
    netInT: 0,
    pingT: 0,
    remoteInputs: {},
    art: null
  };
  RF.S = S;

  /* =========================================================
     boot
     ========================================================= */
  function boot() {
    RF.attachInput();

    var savedName = RF.store.get('name', '');
    S.name = savedName || '';
    if (savedName) $('inp-name').value = savedName;

    var muted = RF.store.get('muted', false);
    $('btn-sound').setAttribute('aria-pressed', muted ? 'false' : 'true');
    RF.fx.setMuted(!!muted);

    refreshBest();
    wireMenu();
    wireParty();
    wireGame();
    wireResults();
    wireModals();

    /* menu art */
    try { S.art = new RF.ArtLoop($('art-canvas')); } catch (e) {}

    /* invite link ?room=CODE */
    var params = new URLSearchParams(location.search);
    var room = RF.cleanCode(params.get('room') || '');
    if (room) {
      UI.show('s-party');
      $('inp-code').value = room;
      setTimeout(function () { $('btn-join').focus(); }, 220);
    }

    /* a canvas that resizes with the window */
    if (w.ResizeObserver) {
      var ro = new ResizeObserver(function () {
        if (S.renderer) S.renderer.resize();
      });
      ro.observe($('game-main'));
    }
    w.addEventListener('resize', function () { if (S.renderer) S.renderer.resize(); });
  }

  function refreshBest() {
    var best = UI.best();
    var strip = $('best-strip');
    if (!best) { strip.hidden = true; return; }
    strip.hidden = false;
    $('best-score').textContent = best.score;
    $('best-mode').textContent = best.mode + ' · ' + new Date(best.at).toLocaleDateString();
  }

  /* =========================================================
     menu wiring
     ========================================================= */
  function wireMenu() {
    var modes = document.querySelectorAll('.mode');
    for (var i = 0; i < modes.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          RF.fx.unlock(); RF.fx.ui();
          var mode = btn.dataset.mode;
          commitName();
          if (mode === 'party') { hostError(''); joinError(''); UI.show('s-party'); UI.setPartyState('choose'); return; }
          startMatch(mode);
        });
      })(modes[i]);
    }

    $('inp-name').addEventListener('input', function () {
      S.name = this.value;
      RF.store.set('name', this.value);
    });
    $('inp-name').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { this.blur(); commitName(); }
    });

    $('btn-sound').addEventListener('click', function () {
      var now = !RF.fx.isMuted();
      RF.fx.setMuted(now);
      this.setAttribute('aria-pressed', now ? 'false' : 'true');
      if (!now) RF.fx.ui();
    });

    $('btn-help').addEventListener('click', function () { RF.fx.ui(); UI.openModal('overlay-help'); });
    $('btn-hall').addEventListener('click', function () { RF.fx.ui(); UI.renderHall(); UI.openModal('overlay-hall'); });
  }

  function commitName() {
    var v = ($('inp-name').value || '').trim().slice(0, 14);
    S.name = v || 'Player';
    RF.store.set('name', v);
    return S.name;
  }

  /* =========================================================
     party screen
     ========================================================= */
  function wireParty() {
    $('btn-party-back').addEventListener('click', function () {
      if (S.net || S.role) { leaveRoom(); return; }
      RF.fx.ui();
      UI.setPartyState('choose');
      UI.show('s-menu');
    });

    $('inp-host-code').addEventListener('input', function () {
      var v = RF.cleanCode(this.value);
      if (this.value !== v) this.value = v;
      hostError('');
    });
    $('inp-host-code').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); doHost(); }
    });
    $('btn-gen-code').addEventListener('click', function () {
      RF.fx.ui();
      $('inp-host-code').value = RF.makeCode(5);
      hostError('');
    });

    $('inp-code').addEventListener('input', function () {
      var v = RF.cleanCode(this.value);
      if (this.value !== v) this.value = v;
      joinError('');
    });
    $('inp-code').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); doJoin(); }
    });

    $('btn-host').addEventListener('click', doHost);
    $('btn-join').addEventListener('click', doJoin);
    $('btn-copy-code').addEventListener('click', function () {
      UI.copyText(S.party.code).then(function (ok) {
        UI.toast(ok ? 'Room code copied' : 'Code: ' + S.party.code);
      });
    });
    $('btn-share').addEventListener('click', function () {
      var url = location.origin + location.pathname + '?room=' + S.party.code;
      UI.copyText(url).then(function (ok) {
        UI.toast(ok ? 'Invite link copied' : url, 3200);
      });
    });
    $('btn-start').addEventListener('click', function () {
      if (S.role === 'host') hostStartMatch();
    });
    $('btn-leave-room').addEventListener('click', leaveRoom);
  }

  function hostError(msg) {
    var el = $('host-error');
    if (el) el.textContent = msg || '';
    if (msg) RF.fx.err();
  }

  function joinError(msg) {
    var el = $('join-error');
    if (el) el.textContent = msg || '';
    if (msg) RF.fx.err();
  }

  function doHost() {
    RF.fx.unlock();
    commitName();
    var customCode = RF.cleanCode($('inp-host-code').value);
    if (customCode.length > 0 && customCode.length < 3) {
      hostError('Use at least 3 characters (or leave blank for random).');
      return;
    }
    hostError('');
    joinError('');
    var btn = $('btn-host');
    btn.disabled = true;
    btn.textContent = 'Creating…';

    var net = new RF.Net();
    S.net = net;
    net.onEvent = onNetEvent;

    net.host(S.name, customCode, function (err, res) {
      btn.disabled = false;
      btn.textContent = 'Create room';
      if (err) {
        if (err.message === 'taken') hostError('That room code is already taken. Try another.');
        else if (err.message === 'timeout') hostError('Room server timed out. Check your connection.');
        else hostError('Could not create a room. Check your connection.');
        try { net.close(true); } catch (e) {}
        S.net = null;
        S.role = null;
        return;
      }
      S.role = 'host';
      S.mode = 'party';
      S.party = { code: res.code, players: [], hostId: 'h' };
      S.party.players = [{ id: 'h', name: S.name, color: PALETTE[0], isBot: false }];
      enterRoom();
    });
  }

  function doJoin() {
    RF.fx.unlock();
    commitName();
    var code = RF.cleanCode($('inp-code').value);
    if (code.length < 3) { joinError('Enter a room code (3–12 characters).'); return; }
    hostError('');
    joinError('');
    var btn = $('btn-join');
    btn.disabled = true;
    btn.textContent = 'Connecting…';

    var net = new RF.Net();
    S.net = net;
    net.onEvent = onNetEvent;

    net.join(code, S.name, function (err) {
      btn.disabled = false;
      btn.textContent = 'Join room';
      if (err) {
        var m = err.message;
        if (m === 'not-found') joinError('No room with that code. Check it and try again.');
        else if (m === 'full') joinError('That room is full (10 players max).');
        else if (m === 'timeout') joinError('The host did not answer. Ask them to re-send the code.');
        else joinError('Could not connect. Try again in a moment.');
        try { net.close(true); } catch (e) {}
        S.net = null;
        S.role = null;
        return;
      }
      S.role = 'client';
      S.mode = 'party';
      S.party = { code: code, players: [], hostId: 'h' };
      enterRoom();
      UI.toast('Connected — waiting for the host');
    });
  }

  function enterRoom() {
    RF.fx.join();
    UI.setPartyState('room');
    $('room-code').textContent = S.party.code;
    $('room-role-label').textContent = S.role === 'host' ? 'Your room code — send this' : 'You joined room';
    $('btn-start').hidden = S.role !== 'host';
    $('btn-copy-code').hidden = false;
    $('btn-share').hidden = false;
    $('party-status').textContent = S.role === 'host'
      ? 'Share the code. Press start when everyone is in.'
      : 'Waiting for the host to start…';
    UI.renderRoster(S.party.players, S.party.hostId, S.net && S.net.myId);
    if (S.role === 'host') broadcastRoster();
  }

  function leaveRoom() {
    RF.fx.ui();
    if (S.net) { S.net.close(); S.net = null; }
    S.role = null;
    S.party = { code: '', players: [], hostId: 'h' };
    UI.setPartyState('choose');
    UI.show('s-menu');
  }

  function broadcastRoster() {
    if (S.role !== 'host' || !S.net) return;
    S.net.broadcast({
      t: 'roster',
      p: S.party.players.map(function (p) {
        return { id: p.id, name: p.name, color: p.color, isBot: !!p.isBot };
      })
    });
  }

  function onNetEvent(type, payload) {
    if (type === 'join') {
      if (S.party.players.length >= RF.Net.MAX_PLAYERS) return;
      var idx = S.party.players.length % PALETTE.length;
      var joined = { id: payload.id, name: payload.name, color: PALETTE[idx], isBot: false };
      S.party.players.push(joined);
      RF.fx.join();
      UI.toast(payload.name + ' joined');
      UI.renderRoster(S.party.players, S.party.hostId, 'h');
      broadcastRoster();
      if ((S.phase === 'play' || S.phase === 'countdown') && S.sim) {
        /* mid-match joiner drops straight into the arena */
        var added = S.sim.addPlayer(joined);
        if (S.net) {
          S.net.broadcast({
            t: 'add',
            p: { id: added.id, name: added.name, color: added.color, x: added.x, y: added.y }
          }, payload.id);
          S.net.sendTo(payload.id, {
            t: 'start',
            p: S.sim.players.map(function (q) {
              return { id: q.id, name: q.name, color: q.color, local: q.id === payload.id };
            }),
            target: S.sim.target,
            live: S.phase === 'play',
            snap: S.sim.snapshot()
          });
        }
        UI.toast(payload.name + ' is in the arena');
      } else if (S.phase === 'idle') {
        $('party-status').textContent = S.party.players.length + ' in the room.';
      }
      return;
    }

    if (type === 'leave') {
      for (var i = 0; i < S.party.players.length; i++) {
        if (S.party.players[i].id === payload.id) { S.party.players.splice(i, 1); break; }
      }
      delete S.remoteInputs[payload.id];
      UI.toast(payload.name + ' left');
      UI.renderRoster(S.party.players, S.party.hostId, 'h');
      broadcastRoster();
      return;
    }

    if (type === 'input') {
      var ix = +payload.x || 0, iy = +payload.y || 0;
      var mag = Math.hypot(ix, iy);
      if (mag > 1) { ix /= mag; iy /= mag; }
      var prev = S.remoteInputs[payload.id];
      S.remoteInputs[payload.id] = {
        x: ix,
        y: iy,
        dash: (prev && prev.dash) || !!payload.d
      };
      return;
    }

    if (type === 'roster') {
      S.party.players = payload.p || [];
      S.party.hostId = 'h';
      UI.renderRoster(S.party.players, S.party.hostId, S.net && S.net.myId);
      return;
    }

    if (type === 'start') {
      clientStartMatch(payload);
      return;
    }

    if (type === 'add') {
      if (S.sim && payload.p) S.sim.addPlayer(payload.p);
      return;
    }

    if (type === 'ev') {
      if (payload.e && S.sim) handleEvents(payload.e);
      return;
    }

    if (type === 'snap') {
      if (!S.sim) return;
      S.sim.applySnapshot(payload.s);
      if (S.sim.done && S.phase === 'play') finishMatch();
      return;
    }

    if (type === 'over') {
      if (S.sim) {
        S.sim.done = true;
        S.sim.winnerId = payload.winnerId || null;
        S.sim.draw = !!payload.draw;
        if (payload.rank) {
          for (var k = 0; k < payload.rank.length; k++) {
            var q = S.sim.player(payload.rank[k].id);
            if (q) q.score = payload.rank[k].score;
          }
        }
      }
      if (S.phase !== 'over') finishMatch(payload.reason);
      return;
    }

    if (type === 'hostleft') {
      UI.toast('The host left the room', 3200);
      if (S.net) { S.net.close(true); S.net = null; }
      S.role = null;
      S.phase = 'idle';
      S.party = { code: '', players: [], hostId: 'h' };
      stopLoop();
      if (UI.stopConfetti) UI.stopConfetti();
      UI.closeAllModals();
      UI.setPartyState('choose');
      UI.show('s-menu');
      return;
    }

    if (type === 'ping') {
      var dot = $('board-net');
      if (dot) dot.title = payload + ' ms';
      return;
    }

    if (type === 'error') {
      UI.toast('Room connection interrupted. Reconnecting…');
      return;
    }
  }

  /* =========================================================
     match lifecycle
     ========================================================= */
  function makePlayers(mode) {
    if (mode === 'solo') {
      return [
        { id: 'h', name: S.name, color: PALETTE[0], isBot: false, local: true },
        { id: 'b1', name: 'Vex', color: PALETTE[2], isBot: true, local: false }
      ];
    }
    if (mode === 'local') {
      return [
        { id: 'h', name: S.name, color: PALETTE[0], isBot: false, local: true },
        { id: 'p2', name: 'Player two', color: PALETTE[1], isBot: false, local: true }
      ];
    }
    return S.party.players.map(function (p) {
      return { id: p.id, name: p.name, color: p.color, isBot: false, local: p.id === 'h' };
    });
  }

  function startMatch(mode) {
    S.mode = mode;
    S.role = mode === 'party' ? S.role : null;
    var players = makePlayers(mode);
    beginMatch(players);
  }

  function prepareArena(modeText, isClient) {
    UI.show('s-game');
    S.phase = 'countdown';
    S.dashLatch = {};
    S.remoteInputs = {};
    S.touchDash = false;
    S.pendingClientDash = false;

    if (!S.renderer) S.renderer = new RF.Renderer($('game-canvas'));
    S.renderer.resize();
    S.renderer.parts.length = 0;
    S.renderer.rings.length = 0;
    S.renderer.ghosts = {};
    S.renderer.floaters.length = 0;
    UI.feedReset();
    UI.clearFeed();

    $('board-mode').textContent = modeText;
    $('board-net').hidden = !isClient;
    UI.setInfo(S.mode, S.party ? S.party.code : null);
    $('hud-banner').classList.remove('on');
    $('pause-card').hidden = true;
  }

  function beginMatch(players) {
    var sim = new RF.Sim(players, { botLevel: 3 });
    S.sim = sim;
    S.myIds = sim.players.filter(function (p) { return p.local; }).map(function (p) { return p.id; });

    prepareArena(
      S.mode === 'solo' ? 'Solo vs bot' :
      S.mode === 'local' ? 'Local duel' : 'Party · ' + S.party.code,
      S.role === 'client'
    );

    UI.setHud({ phase: sim.phase, t: 0, target: sim.target, players: sim.players, overtime: false });
    UI.setBoard(sim, S.myIds);

    startLoop();

    UI.countdown(3, function () {
      if (S.phase !== 'countdown') return;
      S.phase = 'play';
      S.last = performance.now();
      UI.banner(S.mode === 'party' ? 'Fight for the orbs' : 'Collect. Dash. Survive.', 1600);
    });
  }

  /* ---- party: host starts ---- */
  function hostStartMatch() {
    if (!S.net || S.role !== 'host') return;
    if (S.phase === 'countdown') return;
    if (S.party.players.length < 1) return;
    var players = makePlayers('party');
    var sim = new RF.Sim(players, { botLevel: 3 });
    S.sim = sim;
    S.mode = 'party';
    S.myIds = ['h'];

    /* Each guest receives a private payload marking only their own player
       as local so nobody believes they control the host or another guest. */
    for (var ci = 0; ci < S.net.conns.length; ci++) {
      var cid = S.net.conns[ci].id;
      S.net.sendTo(cid, {
        t: 'start',
        p: players.map(function (p) {
          return { id: p.id, name: p.name, color: p.color, local: p.id === cid };
        }),
        target: sim.target
      });
    }

    prepareArena('Party · ' + S.party.code, false);
    UI.setHud({ phase: 1, t: 0, target: sim.target, players: sim.players, overtime: false });
    UI.setBoard(sim, S.myIds);

    startLoop();
    UI.countdown(3, function () {
      if (S.phase !== 'countdown') return;
      S.phase = 'play';
      S.last = performance.now();
      UI.banner('Fight for the orbs', 1600);
    });
  }

  /* ---- party: client receives start ---- */
  function clientStartMatch(payload) {
    S.mode = 'party';
    S.role = 'client';
    var players = (payload.p || []).map(function (p) {
      return { id: p.id, name: p.name, color: p.color, isBot: false, local: !!p.local };
    });
    var sim = new RF.Sim(players, { botLevel: 3 });
    sim.target = payload.target || sim.target;
    if (payload.snap) sim.applySnapshot(payload.snap);
    S.sim = sim;
    S.myIds = sim.players.filter(function (p) { return p.local; }).map(function (p) { return p.id; });

    prepareArena('Party · ' + S.party.code, true);
    UI.setHud({ phase: sim.phase, t: sim.t, target: sim.target, players: sim.players, overtime: sim.overtime });
    UI.setBoard(sim, S.myIds);

    startLoop();
    if (payload.live) {
      S.phase = 'play';
      S.last = performance.now();
      UI.banner('Fight for the orbs', 1400);
      return;
    }
    UI.countdown(3, function () {
      if (S.phase !== 'countdown') return;
      S.phase = 'play';
      S.last = performance.now();
    });
  }

  function finishMatch(overReason) {
    if (S.phase === 'over') return;
    S.phase = 'over';
    stopLoop();

    var sim = S.sim;
    var rank = sim.ranking();
    var reason = overReason || (sim.done ? (sim.t >= RF.CFG.MATCH_TIME ? 'time' : 'target') : 'time');

    var meId = S.myIds.length ? S.myIds[0] : null;
    var me = meId ? sim.player(meId) : null;

    /* save personal best */
    if (me && (S.mode === 'solo' || (S.mode === 'party' && S.role === 'host'))) {
      UI.addScore({ name: me.name, score: me.score, mode: S.mode });
      refreshBest();
    }

    var hint = '';
    if (S.mode === 'solo') {
      hint = rank[0] && rank[0].id === 'h'
        ? 'The bot wants a rematch.'
        : 'The bot got you. One more?';
    } else if (S.mode === 'local') {
      hint = 'Swap seats and prove it was not luck.';
    } else {
      hint = 'The room is still open. Run it back.';
    }

    UI.renderResults({
      ranking: rank,
      meId: meId,
      reason: reason,
      target: sim.target,
      draw: sim.draw,
      hint: hint,
      noRematch: false,
      rematchLabel: 'Rematch'
    });

    UI.show('s-over');

    var winnerIsMe = rank[0] && S.myIds.indexOf(rank[0].id) >= 0;
    if (winnerIsMe) { RF.fx.win(); UI.confetti(rank.map(function (p) { return p.color; })); }
    else RF.fx.lose();

    /* host tells the room the result */
    if (S.role === 'host' && S.net) {
      S.net.broadcast({
        t: 'over',
        winnerId: sim.winnerId,
        draw: sim.draw,
        reason: reason,
        rank: rank.map(function (p) { return { id: p.id, name: p.name, score: p.score }; })
      });
    }
  }

  /* =========================================================
     loop
     ========================================================= */
  function startLoop() {
    if (S.running) return;
    S.running = true;
    S.last = performance.now();
    S.raf = requestAnimationFrame(loop);
  }
  function stopLoop() {
    S.running = false;
    if (S.raf) cancelAnimationFrame(S.raf);
    S.raf = 0;
    UI.cancelCountdown();
  }

  function loop(now) {
    if (!S.running) return;
    var dt = (now - S.last) / 1000;
    S.last = now;
    if (!(dt > 0)) dt = 0.016;
    dt = Math.min(dt, 0.05);

    var sim = S.sim;
    if (!sim) { S.raf = requestAnimationFrame(loop); return; }

    if (S.phase === 'play' && !sim.done) {
      if (S.role === 'client') {
        clientTick(dt);
      } else {
        hostTick(dt);
      }
    } else if (S.role === 'client' && S.phase === 'play') {
      sim.smooth(dt);
    }

    /* Safety net: if the simulation has finished but no 'over' event reached
       us (a snapshot can set done without carrying the event, and the host
       stops stepping once done), end the match here. Without this the game
       keeps rendering a finished round forever. */
    if (S.phase === 'play' && sim.done) finishMatch();

    S.renderer.draw(sim, dt, null);

    if (S.phase === 'play') {
      S.boardT += dt;
      if (S.boardT > 0.12) {
        S.boardT = 0;
        UI.setBoard(sim, S.myIds);
        UI.setHud({
          phase: sim.phase, t: sim.t, target: sim.target,
          players: sim.players, overtime: sim.overtime
        });
      }
    }

    S.raf = requestAnimationFrame(loop);
  }

  /* ---- local / solo / party host ---- */
  function hostTick(dt) {
    var sim = S.sim;
    var inputs = {};

    /* local humans */
    if (S.mode === 'local') {
      inputs['h'] = readInput(RF.KEYS_P1, 'h');
      inputs['p2'] = readInput(RF.KEYS_P2, 'p2');
    } else {
      /* solo and party host both use WASD + space (or arrows / touch) */
      var v = RF.keys.vec(RF.KEYS_P1);
      if (v.x === 0 && v.y === 0) v = RF.keys.vec(RF.KEYS_P2);
      var dash = edgeDash('h', RF.keys.down[' '] || RF.keys.down['enter']) || S.touchDash;
      S.touchDash = false;
      inputs['h'] = { x: v.x, y: v.y, dash: dash };
    }

    /* remote players in a party: keep last move vector between 30 Hz packets,
       consume dash once */
    if (S.mode === 'party') {
      for (var id in S.remoteInputs) {
        if (!Object.prototype.hasOwnProperty.call(S.remoteInputs, id)) continue;
        var ri = S.remoteInputs[id];
        inputs[id] = { x: ri.x, y: ri.y, dash: !!ri.dash };
        ri.dash = false;
      }
    }

    var events = sim.step(dt, inputs);
    handleEvents(events);

    /* push events & snapshots to the room */
    if (S.role === 'host' && S.net) {
      if (events && events.length) {
        var netEv = [];
        for (var ei = 0; ei < events.length; ei++) {
          if (events[ei].type !== 'over') netEv.push(events[ei]);
        }
        if (netEv.length) S.net.broadcast({ t: 'ev', e: netEv });
      }
      S.netInT += dt;
      if (S.netInT >= 1 / 30) {
        S.netInT = 0;
        S.net.broadcast({ t: 'snap', s: sim.snapshot() });
      }
    }
  }

  /* ---- party client ---- */
  function clientTick(dt) {
    var sim = S.sim;
    var v = RF.keys.vec(RF.KEYS_P1);
    if (v.x === 0 && v.y === 0) v = RF.keys.vec(RF.KEYS_P2);
    var dash = edgeDash('h', RF.keys.down[' '] || RF.keys.down['enter']) || S.touchDash;
    if (dash) {
      S.touchDash = false;
      S.pendingClientDash = true;
    }

    S.netInT += dt;
    if (S.netInT >= 1 / 30 || S.pendingClientDash) {
      S.netInT = 0;
      if (S.net) S.net.sendInput(v.x, v.y, S.pendingClientDash);
      S.pendingClientDash = false;
    }

    S.pingT += dt;
    if (S.pingT > 3) { S.pingT = 0; if (S.net) S.net.pingHost(); }

    sim.smooth(dt);
  }

  function readInput(map, id) {
    var v = RF.keys.vec(map);
    var down = RF.keys.down[map.dash];
    /* SHIFT is a shared, forgiving dash key for both sides of a local duel */
    if (map.dashAlt) {
      for (var i = 0; i < map.dashAlt.length; i++) if (RF.keys.down[map.dashAlt[i]]) down = true;
    }
    var d = edgeDash(id, down);
    if (map === RF.KEYS_P1 && S.touchDash) {
      d = true;
      S.touchDash = false;
    }
    return { x: v.x, y: v.y, dash: d };
  }

  /* one dash per key press, not per frame */
  function edgeDash(id, isDown) {
    if (isDown && !S.dashLatch[id]) { S.dashLatch[id] = true; return true; }
    if (!isDown) S.dashLatch[id] = false;
    return false;
  }

  /* ---- events -> juice ---- */
  function handleEvents(events) {
    if (!events) return;
    var sim = S.sim, R = S.renderer;
    for (var i = 0; i < events.length; i++) {
      var e = events[i];
      if (e.type === 'orb') {
        R.burst(e.x, e.y, {
          n: e.gold ? 16 : 8,
          color: e.gold ? '#ffc94a' : '#eef3ff',
          spdMax: e.gold ? 340 : 200,
          rMax: e.gold ? 3.4 : 2.4,
          lifeMax: 0.55
        });
        R.shock(e.x, e.y, e.gold ? 'rgba(255,201,74,.9)' : 'rgba(255,255,255,.7)', 4, e.gold ? 46 : 28, 0.34);
        var who = sim.player(e.id);
        var wcol = who ? who.color : '#fff';
        /* Anchor the popup to the scorer, not the pickup: a far-away orb reads
           as someone else's point otherwise. */
        if (who) R.floater(who.x, who.y, e.gold ? '+3' : '+1', wcol);
        if (e.gold) { RF.fx.gold(); R.flash = Math.max(R.flash, 0.12); }
        else RF.fx.orb();
        var me = S.myIds.indexOf(e.id) >= 0;
        if (me) RF.fx.buzz(8);
        if (who) {
          UI.pushFeed('<b>' + RF.esc(who.name) + '</b> ' + (e.gold ? 'banked a golden orb' : 'picked up an orb') +
            ' <b class="feed-pts" style="color:' + wcol + '">' + (e.gold ? '+3' : '+1') + '</b>', wcol);
        }
      } else if (e.type === 'dash') {
        R.burst(e.x, e.y, { n: 7, color: 'rgba(255,255,255,.7)', spdMax: 130, rMax: 2.2, lifeMax: 0.3 });
        if (S.myIds.indexOf(e.id) >= 0) RF.fx.dash();
      } else if (e.type === 'hit') {
        R.burst(e.x, e.y, { n: 22, color: '#ffffff', spdMax: 420, rMax: 3.6, lifeMax: 0.5 });
        R.shock(e.x, e.y, 'rgba(255,255,255,.85)', 6, 72, 0.4);
        R.addShake(9);
        R.flash = Math.max(R.flash, 0.2);
        RF.fx.hit(1);
        RF.fx.buzz(18);
        if (S.myIds.indexOf(e.on) >= 0) RF.fx.hurt();
        if (S.myIds.indexOf(e.by) >= 0) UI.banner('+1 steal', 700);
        var by = sim.player(e.by), on = sim.player(e.on);
        if (by && on) {
          UI.pushFeed('<b>' + RF.esc(by.name) + '</b> dashed <b>' + RF.esc(on.name) + '</b> and stole a point', by.color);
        }
      } else if (e.type === 'burn') {
        R.burst(e.x, e.y, { n: 10, color: '#ff5c39', spdMax: 160, rMax: 2.6, lifeMax: 0.5, grav: 120 });
        if (S.myIds.indexOf(e.id) >= 0) {
          RF.fx.burn();
          RF.fx.buzz(14);
          UI.banner('−1 · get inside the ring', 1100);
        }
      } else if (e.type === 'phase') {
        if (e.phase <= 6) UI.banner('Phase ' + e.phase + ' · the ring tightens', 1500);
        RF.fx.tick();
      } else if (e.type === 'sudden') {
        UI.banner('SUDDEN DEATH', 2200);
        RF.fx.count(true);
        R.flash = 0.35;
      } else if (e.type === 'over') {
        finishMatch();
      }
    }
  }

  /* =========================================================
     game screen wiring
     ========================================================= */
  function wireGame() {
    $('btn-exit').addEventListener('click', function () {
      if (S.phase === 'over') { goHome(); return; }
      UI.openModal('overlay-confirm');
    });
    $('btn-confirm-no').addEventListener('click', function () { UI.closeModal('overlay-confirm'); });
    $('btn-confirm-yes').addEventListener('click', function () {
      UI.closeModal('overlay-confirm');
      abandonMatch();
    });

    $('btn-pause-resume').addEventListener('click', function () { setPaused(false); });
    $('btn-pause-quit').addEventListener('click', function () { abandonMatch(); });

    w.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (UI.current() !== 's-game') return;
        if (S.mode === 'party') { UI.openModal('overlay-confirm'); return; }
        if (S.phase === 'play') setPaused(true);
        else if (S.phase === 'paused') setPaused(false);
      }
    });

    /* virtual touch joystick + dash */
    var joy = $('joystick');
    var knob = $('joy-knob');
    var joyPid = null;

    function resetJoystick() {
      joyPid = null;
      RF.keys.joy.x = 0;
      RF.keys.joy.y = 0;
      RF.keys.joy.active = false;
      if (joy) joy.classList.remove('is-active');
      if (knob) knob.style.transform = '';
    }
    RF.keys.onClear = resetJoystick;

    if (joy && knob) {
      var updateJoy = function (clientX, clientY) {
        var r = joy.getBoundingClientRect();
        var cx = r.left + r.width / 2;
        var cy = r.top + r.height / 2;
        var maxR = Math.max(16, r.width * 0.36);
        var dx = clientX - cx;
        var dy = clientY - cy;
        var dist = Math.hypot(dx, dy);
        var clamped = Math.min(dist, maxR);
        var kx = dist > 0.001 ? (dx / dist) * clamped : 0;
        var ky = dist > 0.001 ? (dy / dist) * clamped : 0;
        knob.style.transform = 'translate(calc(-50% + ' + kx.toFixed(1) + 'px), calc(-50% + ' + ky.toFixed(1) + 'px))';

        var norm = dist / maxR;
        if (norm <= 0.12 || dist <= 0.001) {
          RF.keys.joy.x = 0;
          RF.keys.joy.y = 0;
          RF.keys.joy.active = false;
        } else {
          var mag = RF.clamp((norm - 0.12) / 0.88, 0, 1);
          RF.keys.joy.x = (dx / dist) * mag;
          RF.keys.joy.y = (dy / dist) * mag;
          RF.keys.joy.active = true;
        }
      };

      joy.addEventListener('pointerdown', function (e) {
        if (joyPid !== null) return;
        e.preventDefault();
        joyPid = e.pointerId;
        joy.classList.add('is-active');
        try { joy.setPointerCapture(e.pointerId); } catch (err) {}
        updateJoy(e.clientX, e.clientY);
      });
      joy.addEventListener('pointermove', function (e) {
        if (e.pointerId !== joyPid) return;
        e.preventDefault();
        updateJoy(e.clientX, e.clientY);
      });
      var endJoy = function (e) {
        if (e.pointerId !== joyPid) return;
        e.preventDefault();
        resetJoystick();
      };
      joy.addEventListener('pointerup', endJoy);
      joy.addEventListener('pointercancel', endJoy);
      joy.addEventListener('lostpointercapture', endJoy);
    }

    var td = $('btn-touch-dash');
    if (td) {
      var dashOff = function () { td.classList.remove('on'); };
      td.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        S.touchDash = true;
        td.classList.add('on');
      });
      td.addEventListener('pointerup', dashOff);
      td.addEventListener('pointercancel', dashOff);
      td.addEventListener('pointerleave', dashOff);
    }
  }

  function setPaused(on) {
    if (S.mode === 'party') return;
    if (on) {
      S.phase = 'paused';
      $('pause-card').hidden = false;
    } else {
      S.phase = 'play';
      $('pause-card').hidden = true;
      S.last = performance.now();
    }
  }

  function abandonMatch() {
    stopLoop();
    S.phase = 'idle';
    S.sim = null;
    if (S.role === 'host' && S.net) {
      S.net.kickAll({ t: 'hostleft' });
      S.net.close(true);
      S.net = null;
      S.role = null;
      UI.setPartyState('choose');
    } else if (S.role === 'client' && S.net) {
      S.net.close();
      S.net = null;
      S.role = null;
      UI.setPartyState('choose');
    }
    goHome();
  }

  function goHome() {
    stopLoop();
    S.phase = 'idle';
    S.sim = null;
    if (UI.stopConfetti) UI.stopConfetti();
    UI.closeAllModals();
    UI.show('s-menu');
    refreshBest();
  }

  /* =========================================================
     results wiring
     ========================================================= */
  function wireResults() {
    $('btn-rematch').addEventListener('click', function () {
      RF.fx.ui();
      if (UI.stopConfetti) UI.stopConfetti();
      if (S.mode === 'party') {
        if (S.role === 'host') { hostStartMatch(); }
        else { UI.toast('Waiting for the host to start…'); }
        return;
      }
      startMatch(S.mode);
    });

    $('btn-home').addEventListener('click', function () {
      RF.fx.ui();
      if (UI.stopConfetti) UI.stopConfetti();
      if (S.mode === 'party') {
        /* staying in the room is more useful than dropping the connection */
        UI.show('s-party');
        UI.setPartyState('room');
        $('party-status').textContent = S.role === 'host'
          ? 'Press start for another round.'
          : 'Waiting for the host to start…';
        $('btn-start').hidden = S.role !== 'host';
        UI.renderRoster(S.party.players, S.party.hostId, S.net && S.net.myId);
        S.phase = 'idle';
        return;
      }
      goHome();
    });

    $('btn-copy').addEventListener('click', function () {
      var rank = S.sim ? S.sim.ranking() : [];
      var lines = ['Ringfall — ' + new Date().toLocaleDateString()];
      for (var i = 0; i < rank.length; i++) {
        lines.push((i + 1) + '. ' + rank[i].name + ' — ' + rank[i].score);
      }
      UI.copyText(lines.join('\n')).then(function (ok) {
        UI.toast(ok ? 'Result copied' : 'Could not copy');
      });
    });
  }

  /* =========================================================
     modals
     ========================================================= */
  function wireModals() {
    var closers = document.querySelectorAll('[data-close]');
    for (var i = 0; i < closers.length; i++) {
      closers[i].addEventListener('click', function () {
        var m = this.closest('.modal');
        if (m) m.hidden = true;
      });
    }
    var mods = document.querySelectorAll('.modal');
    for (i = 0; i < mods.length; i++) {
      (function (m) {
        m.addEventListener('click', function (e) {
          if (e.target === m && m.id !== 'overlay-confirm') m.hidden = true;
        });
      })(mods[i]);
    }
    w.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') UI.closeAllModals();
    });
  }

  /* =========================================================
     go
     ========================================================= */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
