/* Ringfall — game.js
   The whole ruleset, in one deterministic-ish simulation. Runs locally for
   solo / local duel and authoritatively on the host in a party room.

   World space is a fixed arena of radius 500 centred on (0,0); the renderer
   scales it to whatever canvas it gets, so gameplay is identical on a phone
   and on a 4K monitor. */
(function (w) {
  'use strict';
  var RF = w.RF;
  var clamp = RF.clamp;

  var CFG = {
    ARENA_R: 430,
    PLAYER_R: 19,
    ORB_R: 10.5,
    BASE_SPEED: 252,
    DASH_SPEED: 880,
    DASH_TIME: 0.155,
    DASH_CD: 2.0,
    MATCH_TIME: 180,
    MIN_RING: 150,
    BURN_EVERY: 1.15,
    GOLD_CHANCE: 0.16,
    SUDDEN_TIME: 20
  };
  RF.CFG = CFG;

  function easeInOut(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  /* ---------------------------------------------------------------
     Sim
     --------------------------------------------------------------- */
  function Sim(players, opts) {
    this.opts = opts || {};
    var n = Math.max(1, players.length);
    /* Fewer players share more orbs, so the target scales down as the room
       fills: 2 players -> 38 points, 10 players -> 16. */
    this.target = clamp(Math.round(55 / Math.pow(n, 0.55)), 10, 40);
    this.reset(players);
  }

  function makePlayer(p, i) {
    return {
      id: p.id,
      name: p.name || ('Player ' + (i + 1)),
      color: p.color || RF.colorFrom(p.id || String(i)),
      isBot: !!p.isBot,
      local: !!p.local,
      x: 0, y: 0, vx: 0, vy: 0,
      score: 0,
      burns: 0,
      burnAcc: 0,
      dashCd: 0,
      dashT: 0,
      dashDirX: 0, dashDirY: 0,
      hitSet: null,
      kbT: 0, kbX: 0, kbY: 0,
      spawnFlash: 0,
      bot: null
    };
  }

  Sim.prototype.reset = function (players) {
    this.t = 0;
    this.ringR = CFG.ARENA_R;
    this.phase = 1;
    this.done = false;
    this.overtime = false;
    this.winnerId = null;
    this.draw = false;
    this.spawnAcc = 0;
    this._snapped = false;
    this.orbs = [];
    this.events = [];
    this.players = players.map(makePlayer);

    /* spawn everyone evenly on a ring, facing the centre */
    var n = this.players.length;
    for (var i = 0; i < n; i++) {
      var a = (i / n) * Math.PI * 2 - Math.PI / 2;
      var r = n === 1 ? 0 : 230;
      this.players[i].x = Math.cos(a) * r;
      this.players[i].y = Math.sin(a) * r;
    }

    this.seedOrbs();
    return this;
  };

  Sim.prototype.addPlayer = function (p) {
    var existing = this.player(p.id);
    if (existing) return existing;
    var pl = makePlayer(p, this.players.length);
    var a = Math.random() * Math.PI * 2;
    var r = Math.min(180, this.ringR * 0.65);
    pl.x = p.x != null ? p.x : Math.cos(a) * r;
    pl.y = p.y != null ? p.y : Math.sin(a) * r;
    this.players.push(pl);
    return pl;
  };

  Sim.prototype.orbTarget = function () {
    return clamp(8 + this.players.length * 2, 10, 24);
  };

  Sim.prototype.spawnOrb = function (gold) {
    var tries = 0, r = this.ringR * 0.9, x = 0, y = 0;
    while (tries++ < 24) {
      var a = Math.random() * Math.PI * 2;
      var rad = Math.sqrt(Math.random()) * r;
      x = Math.cos(a) * rad;
      y = Math.sin(a) * rad;
      var ok = true;
      for (var i = 0; i < this.players.length; i++) {
        if (RF.dist2(x, y, this.players[i].x, this.players[i].y) < 3600) { ok = false; break; }
      }
      if (ok) break;
    }
    this.orbs.push({
      x: x, y: y,
      gold: !!gold,
      born: this.t,
      bob: Math.random() * Math.PI * 2
    });
  };

  Sim.prototype.seedOrbs = function () {
    this.orbs.length = 0;
    var want = this.orbTarget();
    for (var i = 0; i < want; i++) this.spawnOrb(Math.random() < CFG.GOLD_CHANCE);
  };

  Sim.prototype.speedNow = function () {
    return CFG.BASE_SPEED * (1 + (this.phase - 1) * 0.028);
  };

  Sim.prototype.step = function (dt, inputs) {
    var ev = this.events = [];
    if (this.done) return ev;

    this.t += dt;

    /* ---- the ring ---- */
    var span = this.overtime ? CFG.SUDDEN_TIME : CFG.MATCH_TIME;
    var p = clamp(this.t / span, 0, 1);
    var to = this.overtime ? CFG.MIN_RING : CFG.MIN_RING;
    this.ringR = CFG.ARENA_R - (CFG.ARENA_R - to) * easeInOut(p);

    var newPhase = this.overtime ? 7 : Math.min(6, Math.floor(this.t / 30) + 1);
    if (newPhase !== this.phase) {
      this.phase = newPhase;
      ev.push({ type: 'phase', phase: newPhase });
    }

    var speed = this.speedNow();
    var i, j, pl;

    /* ---- players ---- */
    for (i = 0; i < this.players.length; i++) {
      pl = this.players[i];
      if (!pl.alive && pl.alive !== undefined) { /* never eliminated; keep playing */ }

      var inp = (inputs && inputs[pl.id]) || null;
      if (pl.isBot && !inp) inp = botInput(this, pl, dt, this.opts.botLevel || 1);
      if (!inp) inp = { x: 0, y: 0, dash: false };

      pl.dashCd = Math.max(0, pl.dashCd - dt);
      pl.kbT = Math.max(0, pl.kbT - dt);

      if (inp.dash && pl.dashCd <= 0) {
        var dl = Math.hypot(inp.x, inp.y);
        if (dl > 0.05) {
          pl.dashDirX = inp.x / dl;
          pl.dashDirY = inp.y / dl;
        } else {
          var pl2 = Math.hypot(pl.vx, pl.vy) || 1;
          pl.dashDirX = pl.vx / pl2;
          pl.dashDirY = pl.vy / pl2;
        }
        pl.dashT = CFG.DASH_TIME;
        pl.dashCd = CFG.DASH_CD;
        pl.hitSet = {};
        ev.push({ type: 'dash', id: pl.id, x: pl.x, y: pl.y, dx: pl.dashDirX, dy: pl.dashDirY });
      }

      if (pl.dashT > 0) {
        pl.dashT -= dt;
        pl.vx = pl.dashDirX * CFG.DASH_SPEED;
        pl.vy = pl.dashDirY * CFG.DASH_SPEED;
      } else if (pl.kbT > 0) {
        /* knockback wins over steering for a beat, then fades out */
        var kbFade = pl.kbT / 0.28;
        pl.vx = inp.x * speed * (1 - kbFade) + pl.kbX * kbFade;
        pl.vy = inp.y * speed * (1 - kbFade) + pl.kbY * kbFade;
      } else {
        pl.vx = inp.x * speed;
        pl.vy = inp.y * speed;
      }

      pl.x += pl.vx * dt;
      pl.y += pl.vy * dt;

      /* outer wall: hard bounce so nobody leaves the world */
      var rad = Math.hypot(pl.x, pl.y);
      var maxR = CFG.ARENA_R - CFG.PLAYER_R;
      if (rad > maxR) {
        var nx = pl.x / rad, ny = pl.y / rad;
        pl.x = nx * maxR;
        pl.y = ny * maxR;
        if (pl.dashT > 0) { pl.dashT = 0; pl.vx *= -0.28; pl.vy *= -0.28; }
      }

      /* outside the ring: burn */
      pl.burnAcc = 0;
      if (rad > this.ringR) {
        var over = rad - this.ringR;
        pl.burnAcc += dt;
        pl.burnTimer = (pl.burnTimer || 0) + dt;
        /* a soft pull back toward safety, so the ring pushes rather than traps */
        var pull = clamp(over / 90, 0, 1) * 150 * dt;
        pl.x -= (pl.x / rad) * pull;
        pl.y -= (pl.y / rad) * pull;
        if (pl.burnTimer >= CFG.BURN_EVERY) {
          pl.burnTimer = 0;
          if (pl.score > 0) {
            pl.score -= 1;
            pl.burns++;
            ev.push({ type: 'burn', id: pl.id, x: pl.x, y: pl.y });
          }
        }
      } else {
        pl.burnTimer = 0;
      }
    }

    /* ---- player vs player ---- */
    for (i = 0; i < this.players.length; i++) {
      for (j = i + 1; j < this.players.length; j++) {
        var a = this.players[i], b = this.players[j];
        var dx = b.x - a.x, dy = b.y - a.y;
        var d = Math.hypot(dx, dy);
        var minD = CFG.PLAYER_R * 2;
        if (d > 0.0001 && d < minD) {
          var ox = dx / d, oy = dy / d;
          var push = (minD - d) / 2;
          a.x -= ox * push; a.y -= oy * push;
          b.x += ox * push; b.y += oy * push;

          /* dash hit: the dasher steals a point */
          var dasher = null, victim = null, nx = 0, ny = 0;
          if (a.dashT > 0 && !(a.hitSet && a.hitSet[b.id])) { dasher = a; victim = b; nx = ox; ny = oy; }
          else if (b.dashT > 0 && !(b.hitSet && b.hitSet[a.id])) { dasher = b; victim = a; nx = -ox; ny = -oy; }

          if (dasher) {
            dasher.hitSet = dasher.hitSet || {};
            dasher.hitSet[victim.id] = 1;
            if (victim.score > 0) {
              victim.score -= 1;
              dasher.score += 1;
            }
            victim.vx = nx * 620;
            victim.vy = ny * 620;
            victim.kbX = nx * 520;
            victim.kbY = ny * 520;
            victim.kbT = 0.28;
            victim.dashT = 0;
            victim.x += nx * 6;
            victim.y += ny * 6;
            dasher.dashT = 0;
            dasher.vx *= 0.2;
            dasher.vy *= 0.2;
            ev.push({
              type: 'hit', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
              by: dasher.id, on: victim.id, nx: nx, ny: ny
            });
          }
        }
      }
    }

    /* ---- orbs ---- */
    var grabR = (CFG.PLAYER_R + CFG.ORB_R) * 1.28;
    for (i = this.orbs.length - 1; i >= 0; i--) {
      var o = this.orbs[i];
      if (Math.hypot(o.x, o.y) > this.ringR + 40) { this.orbs.splice(i, 1); continue; }
      for (j = 0; j < this.players.length; j++) {
        pl = this.players[j];
        if (RF.dist2(o.x, o.y, pl.x, pl.y) < grabR * grabR) {
          pl.score += o.gold ? 3 : 1;
          ev.push({ type: 'orb', x: o.x, y: o.y, gold: o.gold, id: pl.id });
          this.orbs.splice(i, 1);
          break;
        }
      }
    }

    /* ---- keep the arena stocked ---- */
    var want = this.orbTarget();
    this.spawnAcc = (this.spawnAcc || 0) + dt;
    var interval = Math.max(0.35, 1.5 - (this.phase - 1) * 0.18);
    if (this.orbs.length < want && this.spawnAcc >= interval) {
      this.spawnAcc = 0;
      this.spawnOrb(Math.random() < CFG.GOLD_CHANCE + (this.phase - 1) * 0.02);
    }

    /* ---- win conditions ---- */
    var top = this.players[0];
    for (i = 1; i < this.players.length; i++) {
      if (this.players[i].score > top.score) top = this.players[i];
    }
    if (top.score >= this.target) {
      this.done = true;
      this.winnerId = top.id;
      ev.push({ type: 'over', reason: 'target' });
    } else if (!this.overtime && this.t >= CFG.MATCH_TIME) {
      var tied = this.players.filter(function (q) { return q.score === top.score; });
      if (tied.length > 1) {
        this.overtime = true;
        ev.push({ type: 'sudden' });
      } else {
        this.done = true;
        this.winnerId = top.id;
        ev.push({ type: 'over', reason: 'time' });
      }
    } else if (this.overtime && this.t >= CFG.MATCH_TIME + CFG.SUDDEN_TIME) {
      this.done = true;
      var tie2 = this.players.filter(function (q) { return q.score === top.score; });
      if (tie2.length > 1) { this.draw = true; this.winnerId = null; }
      else this.winnerId = top.id;
      ev.push({ type: 'over', reason: 'sudden' });
    }

    return ev;
  };

  Sim.prototype.ranking = function () {
    return this.players.slice().sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      if (a.burns !== b.burns) return a.burns - b.burns;
      return a.name.localeCompare(b.name);
    });
  };

  Sim.prototype.player = function (id) {
    for (var i = 0; i < this.players.length; i++) if (this.players[i].id === id) return this.players[i];
    return null;
  };

  /* ---- compact wire format ---- */
  Sim.prototype.snapshot = function () {
    return {
      t: Math.round(this.t * 100) / 100,
      r: Math.round(this.ringR * 10) / 10,
      ph: this.phase,
      ot: this.overtime ? 1 : 0,
      dn: this.done ? 1 : 0,
      w: this.winnerId || '',
      dr: this.draw ? 1 : 0,
      p: this.players.map(function (q) {
        return [
          q.id, Math.round(q.x * 10) / 10, Math.round(q.y * 10) / 10,
          q.score, Math.round(q.dashCd * 100) / 100, Math.round(q.dashT * 100) / 100
        ];
      }),
      o: this.orbs.map(function (q) {
        return [Math.round(q.x * 10) / 10, Math.round(q.y * 10) / 10, q.gold ? 1 : 0];
      })
    };
  };

  Sim.prototype.applySnapshot = function (s) {
    if (!s) return;
    this.t = s.t; this.ringR = s.r; this.phase = s.ph;
    this.overtime = !!s.ot; this.done = !!s.dn; this.winnerId = s.w || null; this.draw = !!s.dr;
    var byId = {};
    for (var i = 0; i < this.players.length; i++) byId[this.players[i].id] = this.players[i];
    for (i = 0; i < s.p.length; i++) {
      var row = s.p[i], q = byId[row[0]];
      if (!q) continue;
      q.tx = row[1]; q.ty = row[2];
      if (!this._snapped) { q.x = row[1]; q.y = row[2]; }
      q.score = row[3]; q.dashCd = row[4]; q.dashT = row[5];
    }
    this.orbs = s.o.map(function (row) {
      return { x: row[0], y: row[1], gold: !!row[2], born: 0, bob: 0 };
    });
    this._snapped = true;
  };

  /* Client-side smoothing: ease drawn positions toward the last authoritative
     snapshot so 20 Hz network updates look like 60 fps motion. */
  Sim.prototype.smooth = function (dt) {
    var k = 1 - Math.pow(0.0012, dt);
    for (var i = 0; i < this.players.length; i++) {
      var q = this.players[i];
      if (q.tx == null) continue;
      q.x += (q.tx - q.x) * k;
      q.y += (q.ty - q.y) * k;
    }
  };

  /* ---------------------------------------------------------------
     Bot
     --------------------------------------------------------------- */
  function botInput(sim, p, dt, level) {
    var s = p.bot;
    if (!s) {
      s = p.bot = { think: 0, tx: 0, ty: 0, dash: false, err: 0 };
    }
    s.think -= dt;

    var ring = sim.ringR;

    if (s.think <= 0) {
      s.think = Math.max(0.1, 0.3 - level * 0.028);

      var best = null, bestV = -1e9, i;
      for (i = 0; i < sim.orbs.length; i++) {
        var o = sim.orbs[i];
        if (Math.hypot(o.x, o.y) > ring - 24) continue;
        var d = RF.dist(p.x, p.y, o.x, o.y);
        var v = (o.gold ? 3 : 1) * 900 / (d + 90);
        if (v > bestV) { bestV = v; best = o; }
      }
      if (best) { s.tx = best.x; s.ty = best.y; }
      else { s.tx = 0; s.ty = 0; }

      /* if we are close to the edge, aim back inside */
      var pr = Math.hypot(p.x, p.y);
      if (pr > ring * 0.8) { s.tx = p.x * 0.35; s.ty = p.y * 0.35; }

      var err = (1 - Math.min(level, 6) / 7) * 52;
      s.tx += RF.rand(-err, err);
      s.ty += RF.rand(-err, err);

      s.dash = false;
      if (p.dashCd <= 0) {
        var foe = null, fd = 1e9;
        for (i = 0; i < sim.players.length; i++) {
          var q = sim.players[i];
          if (q.id === p.id) continue;
          var dd = RF.dist(p.x, p.y, q.x, q.y);
          if (dd < fd) { fd = dd; foe = q; }
        }
        var range = 90 + level * 20;
        if (foe && fd < range && Math.random() < 0.22 + level * 0.12) {
          s.tx = foe.x; s.ty = foe.y;
          s.dash = true;
          s.think = 0.13;
        }
      }
    }

    var dx = s.tx - p.x, dy = s.ty - p.y;
    var m = Math.hypot(dx, dy);
    var out = { x: m > 1 ? dx / m : 0, y: m > 1 ? dy / m : 0, dash: s.dash };
    s.dash = false;
    return out;
  }

  RF.Sim = Sim;
  RF.botInput = botInput;
})(window);
