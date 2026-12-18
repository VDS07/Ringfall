/* Ringfall — ui.js
   Screen switching, HUD, live board, results, hall of fame, confetti.
   No game rules live here; it only reads what the sim produced. */
(function (w) {
  'use strict';
  var RF = w.RF;
  var esc = RF.esc;

  var UI = {};
  RF.UI = UI;

  var $ = function (id) { return document.getElementById(id); };
  UI.$ = $;

  /* ---------------- screens ---------------- */
  var current = 's-menu';
  UI.show = function (id) {
    var all = document.querySelectorAll('.screen');
    for (var i = 0; i < all.length; i++) all[i].classList.toggle('is-on', all[i].id === id);
    current = id;
    if (id !== 's-game') RF.keys.clear();
  };
  UI.current = function () { return current; };

  /* ---------------- toast ---------------- */
  var toastTimer = null;
  UI.toast = function (msg, ms) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('on'); }, ms || 2400);
  };

  /* ---------------- modals ---------------- */
  UI.openModal = function (id) {
    var m = $(id);
    if (!m) return;
    m.hidden = false;
    var f = m.querySelector('button, [href], input');
    if (f) setTimeout(function () { f.focus(); }, 40);
  };
  UI.closeModal = function (id) {
    var m = $(id);
    if (m) m.hidden = true;
  };
  UI.closeAllModals = function () {
    var ms = document.querySelectorAll('.modal');
    for (var i = 0; i < ms.length; i++) ms[i].hidden = true;
  };

  /* ---------------- HUD ---------------- */
  UI.setHud = function (data) {
    var ph = $('hud-phase');
    if (ph) ph.textContent = data.phase;
    var tgt = $('hud-target');
    if (tgt) tgt.textContent = data.target;

    var tm = $('hud-timer');
    if (tm) {
      var left = data.overtime ? 0 : Math.max(0, RF.CFG.MATCH_TIME - data.t);
      if (data.overtime) {
        tm.textContent = 'SUDDEN';
        tm.classList.add('is-low');
      } else {
        tm.textContent = RF.clock(left);
        tm.classList.toggle('is-low', left <= 20);
      }
    }

    var dz = $('hud-dashes');
    if (dz && data.players) {
      var html = '';
      for (var i = 0; i < data.players.length; i++) {
        var p = data.players[i];
        if (!p.local) continue;
        var ready = p.dashCd <= 0;
        html += '<span class="dash-pip' + (ready ? ' ready' : '') + '"><i></i>' +
          (ready ? 'DASH READY' : 'DASH ' + p.dashCd.toFixed(1) + 's') + '</span>';
      }
      if (dz.innerHTML !== html) dz.innerHTML = html;
    }
  };

  var bannerTimer = null;
  UI.banner = function (text, ms) {
    var b = $('hud-banner');
    if (!b) return;
    b.textContent = text;
    b.classList.add('on');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () { b.classList.remove('on'); }, ms || 1400);
  };

  /* ---------------- countdown ---------------- */
  var countdownTimer = null;
  UI.cancelCountdown = function () {
    clearTimeout(countdownTimer);
    countdownTimer = null;
    var el = $('countdown');
    if (el) {
      el.classList.remove('on');
      el.innerHTML = '<span>3</span>';
    }
  };
  UI.countdown = function (from, done) {
    UI.cancelCountdown();
    var el = $('countdown');
    if (!el) { done(); return; }
    var n = from;
    el.classList.add('on');
    function tick() {
      el.innerHTML = '<span>' + (n > 0 ? n : 'GO') + '</span>';
      RF.fx.count(n === 0);
      if (n <= 0) {
        countdownTimer = setTimeout(function () {
          countdownTimer = null;
          el.classList.remove('on');
          el.innerHTML = '<span>3</span>';
          done();
        }, 560);
        return;
      }
      n--;
      countdownTimer = setTimeout(tick, 720);
    }
    tick();
  };

  /* ---------------- live board ---------------- */
  UI.setBoard = function (sim, myIds) {
    var list = $('board-list');
    if (!list) return;
    var rank = sim.ranking();
    var lead = rank.length ? rank[0].score : 0;
    var html = '';
    for (var i = 0; i < rank.length; i++) {
      var p = rank[i];
      /* only tag a single owned player: in a local duel both sides are human
         on one keyboard, so "you" on both rows is just noise */
      var mine = myIds && myIds.length === 1 && myIds.indexOf(p.id) >= 0;
      html += '<li class="board-row' + (mine ? ' is-you' : '') + (p.score === lead && lead > 0 ? ' lead' : '') + '">' +
        '<span class="board-pos">' + (i + 1) + '</span>' +
        '<span class="board-name"><i class="dot" style="background:' + p.color + ';color:' + p.color + '"></i><span>' + esc(p.name) + (mine ? ' <em class="you">you</em>' : '') + '</span></span>' +
        '<span class="board-score" style="color:' + p.color + '">' + p.score + '</span>' +
        '</li>';
    }
    if (list.innerHTML !== html) list.innerHTML = html;

    /* race-to-target bars */
    var tt = $('bt-target');
    if (tt) tt.textContent = sim.target;
    var leadEl = $('bt-lead');
    if (leadEl) {
      if (rank.length > 1) {
        var gap = rank[0].score - rank[1].score;
        leadEl.textContent = gap === 0 ? 'all square' : rank[0].name + ' +' + gap;
      } else leadEl.textContent = '';
    }
    var track = $('bt-track');
    if (track) {
      var h = '';
      for (var j = 0; j < rank.length && j < 4; j++) {
        var q = rank[j];
        var pct = Math.max(0, Math.min(100, (q.score / sim.target) * 100));
        h += '<div class="bt-row" title="' + esc(q.name) + '">' +
          '<div class="bt-top"><span class="bt-nm"><i style="background:' + q.color + '"></i>' + esc(q.name) + '</span>' +
          '<b>' + q.score + '</b></div>' +
          '<div class="bt-bar"><span style="width:' + pct.toFixed(1) + '%;background:' + q.color + '"></span></div></div>';
      }
      if (track.innerHTML !== h) track.innerHTML = h;
    }
  };

  UI.setInfo = function (mode, code) {
    var el = $('board-info');
    if (!el) return;
    var h = '';
    if (mode === 'party' && code) {
      h += '<span class="bi-tag">Room code</span>' +
        '<div class="bi-row"><b class="bi-code">' + esc(code) + '</b></div>' +
        '<div class="bi-row"><span>Invite friends</span><b>up to 10</b></div>';
    } else if (mode === 'local') {
      h += '<span class="bi-tag">Controls</span>' +
        '<div class="bi-row"><span>Player 1</span><span class="bi-keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span></div>' +
        '<div class="bi-row"><span>Player 2</span><span class="bi-keys"><kbd>&larr;</kbd><kbd>&uarr;</kbd><kbd>&darr;</kbd><kbd>&rarr;</kbd></span></div>' +
        '<div class="bi-row"><span>Dash P1</span><span class="bi-keys"><kbd>SPACE</kbd></span></div>' +
        '<div class="bi-row"><span>Dash P2</span><span class="bi-keys"><kbd>ENTER</kbd></span></div>';
    } else {
      h += '<span class="bi-tag">Controls</span>' +
        '<div class="bi-row"><span>Move</span><span class="bi-keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span></div>' +
        '<div class="bi-row"><span>Dash</span><span class="bi-keys"><kbd>SPACE</kbd></span></div>' +
        '<div class="bi-row"><span>Difficulty</span><b id="bi-bot">Rising</b></div>';
    }
    el.innerHTML = h;
  };

  /* ---------------- match feed ---------------- */
  UI.feed = [];
  UI.feedReset = function () { UI.feed = []; };
  UI.pushFeed = function (html, color) {
    UI.feed.unshift({ html: html, color: color || '#7d828f', t: Date.now() });
    if (UI.feed.length > 24) UI.feed.pop();
    var el = $('board-feed');
    if (!el) return;
    var h = '';
    for (var i = 0; i < UI.feed.length; i++) {
      var f = UI.feed[i];
      h += '<div class="feed-row' + (i === 0 ? ' is-fresh' : '') + '">' +
        '<i style="background:' + f.color + '"></i><span>' + f.html + '</span></div>';
    }
    el.innerHTML = h;
  };
  UI.clearFeed = function () {
    UI.feed = [];
    var el = $('board-feed');
    if (el) el.innerHTML = '<div class="feed-empty">Waiting for the first pickup…</div>';
  };

  /* ---------------- results ---------------- */
  UI.renderResults = function (data) {
    var rank = data.ranking;
    var me = data.meId;
    var winner = rank[0];

    $('over-eyebrow').textContent = data.draw ? 'Dead heat' : data.reason === 'target' ? 'Target reached' : 'Time called';
    $('over-title').textContent = data.draw ? 'Draw' : winner.name + ' wins';
    $('over-title').style.background = data.draw
      ? 'linear-gradient(180deg,#fff,#8d94a3)'
      : 'linear-gradient(180deg,#fff,' + winner.color + ' 130%)';
    $('over-title').style.webkitBackgroundClip = 'text';

    var sub = '';
    if (data.draw) sub = 'Same score when the clock ran out. Run it back.';
    else if (data.reason === 'target') sub = 'First to ' + data.target + ' points. Nobody was catching that.';
    else sub = 'Highest score when the clock hit zero.';
    var subHtml = sub;
    if (me) {
      var myRank = 0;
      for (var i = 0; i < rank.length; i++) if (rank[i].id === me) myRank = i + 1;
      /* keep the closing clause on one line so "#1." is never orphaned */
      if (!data.draw) subHtml += ' <span class="nowrap">You finished #' + myRank + '.</span>';
    }
    $('over-sub').innerHTML = subHtml;

    /* podium: three or more players use the classic 2-1-3 order; a
       two-player duel reads left-to-right: winner first, runner-up second */
    var pod = $('podium');
    pod.innerHTML = '';
    var order = rank.length >= 3 ? [1, 0, 2] : rank.length === 2 ? [0, 1] : [0];
    for (var k = 0; k < order.length; k++) {
      var idx = order[k];
      var p = rank[idx];
      if (!p) continue;
      var place = idx + 1;
      var d = document.createElement('div');
      d.className = 'pod pod-' + place;
      d.innerHTML =
        '<span class="pod-avatar" style="background:' + p.color + '">' + esc(RF.initials(p.name)) + '</span>' +
        '<span class="pod-name">' + esc(p.name) + '</span>' +
        '<span class="pod-score">' + p.score + ' pts</span>' +
        '<span class="pod-block">' + place + '</span>';
      pod.appendChild(d);
    }
    /* a two-player duel must not leave an empty third column hanging off
       the right: switch to two centred columns */
    pod.classList.toggle('is-duo', order.length < 3);

    /* full ranking */
    var rk = $('ranking');
    rk.innerHTML = '';
    for (var j = 0; j < rank.length; j++) {
      var q = rank[j];
      var row = document.createElement('div');
      row.className = 'rank-row' + (q.id === me ? ' is-you' : '');
      row.style.animationDelay = (j * 0.05) + 's';
      row.innerHTML =
        '<span class="rank-n">' + (j + 1) + '</span>' +
        '<span class="rank-name"><i class="dot" style="background:' + q.color + '"></i><span>' + esc(q.name) + '</span></span>' +
        '<span class="rank-km">' + (q.isBot ? 'bot' : q.burns ? q.burns + ' burns' : 'clean') + '</span>' +
        '<span class="rank-score" style="color:' + q.color + '">' + q.score + '</span>';
      rk.appendChild(row);
    }

    $('over-hint').textContent = data.hint || '';
    var rematch = $('btn-rematch');
    if (rematch) {
      rematch.textContent = data.rematchLabel || 'Rematch';
      rematch.hidden = !!data.noRematch;
    }
  };

  UI.copyText = function (text) {
    return new Promise(function (resolve) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { resolve(true); }, function () { resolve(fallback(text)); });
      } else resolve(fallback(text));
    });
    function fallback(t) {
      try {
        var ta = document.createElement('textarea');
        ta.value = t;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
      } catch (e) { return false; }
    }
  };

  /* ---------------- hall of fame ---------------- */
  UI.renderHall = function () {
    var body = $('hall-body');
    if (!body) return;
    var rows = RF.store.get('scores', []);
    if (!rows || !rows.length) {
      body.innerHTML = '<div class="hall-empty">No scores yet. Win a match and it lands here.</div>';
      return;
    }
    var html = '';
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      html += '<div class="hall-row">' +
        '<span class="rank-n">' + (i + 1) + '</span>' +
        '<span>' + esc(r.name) + ' <span class="hm">' + esc(r.mode) + '</span></span>' +
        '<b>' + r.score + '</b>' +
        '</div>';
    }
    body.innerHTML = html;
  };

  UI.addScore = function (entry) {
    var rows = RF.store.get('scores', []) || [];
    rows.push({ name: entry.name, score: entry.score, mode: entry.mode, at: Date.now() });
    rows.sort(function (a, b) { return b.score - a.score; });
    rows = rows.slice(0, 12);
    RF.store.set('scores', rows);
    return rows;
  };

  UI.best = function () {
    var rows = RF.store.get('scores', []) || [];
    if (!rows.length) return null;
    return rows.reduce(function (a, b) { return b.score > a.score ? b : a; });
  };

  /* ---------------- confetti ---------------- */
  UI.confetti = function (colors) {
    var cv = $('confetti-canvas');
    if (!cv) return;
    var ctx = cv.getContext('2d');
    var parts = [];
    var W = 0, H = 0, dpr = Math.min(w.devicePixelRatio || 1, 2);
    function size() {
      var r = cv.getBoundingClientRect();
      W = Math.round(r.width); H = Math.round(r.height);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    size();
    w.addEventListener('resize', size);

    var cols = colors && colors.length ? colors : ['#c9f24d', '#4fd6e8', '#ff5c39', '#ffc94a', '#a98bff'];
    for (var i = 0; i < 170; i++) {
      parts.push({
        x: Math.random() * W,
        y: -20 - Math.random() * H * 0.6,
        w: RF.rand(4, 9),
        h: RF.rand(7, 15),
        vy: RF.rand(90, 300),
        vx: RF.rand(-50, 50),
        rot: Math.random() * Math.PI,
        vr: RF.rand(-6, 6),
        col: cols[(Math.random() * cols.length) | 0],
        life: RF.rand(3.4, 6.4)
      });
    }
    var t0 = performance.now(), last = t0;
    var stopped = false;
    function frame(now) {
      if (stopped) return;
      var dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      var el = (now - t0) / 1000;
      ctx.clearRect(0, 0, W, H);
      var alive = 0;
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        if (el > p.life) continue;
        alive++;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 120 * dt;
        p.vx *= 0.995;
        p.rot += p.vr * dt;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.col;
        ctx.globalAlpha = Math.max(0, Math.min(1, (p.life - el) / 0.9));
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (alive > 0) requestAnimationFrame(frame);
      else { ctx.clearRect(0, 0, W, H); stopped = true; }
    }
    requestAnimationFrame(frame);
    UI.stopConfetti = function () {
      stopped = true;
      try { ctx.clearRect(0, 0, W, H); } catch (e) {}
    };
  };

  /* ---------------- party roster ---------------- */
  UI.renderRoster = function (players, hostId, myId) {
    var list = $('party-players');
    if (!list) return;
    var html = '';
    for (var i = 0; i < players.length; i++) {
      var p = players[i];
      html += '<li>' +
        '<i class="dot" style="background:' + p.color + '"></i>' +
        '<span>' + esc(p.name) + '</span>' +
        (p.id === myId ? ' <em class="you">you</em>' : '') +
        '<span class="tag">' + (p.id === hostId ? 'host' : 'ready') + '</span>' +
        '</li>';
    }
    list.innerHTML = html;
    var c = $('room-count');
    if (c) c.textContent = players.length + ' / ' + RF.Net.MAX_PLAYERS;
  };

  UI.setPartyState = function (state) {
    var wrap = document.querySelector('#s-party .party-wrap');
    if (wrap) wrap.dataset.state = state;
  };
})(window);
