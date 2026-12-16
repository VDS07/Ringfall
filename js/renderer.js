/* Ringfall — renderer.js
   Canvas painting: arena, ring, orbs, players, particles. Kept apart from
   the rules so the simulation never touches a pixel. */
(function (w) {
  'use strict';
  var RF = w.RF;
  var clamp = RF.clamp, lerp = RF.lerp;

  var TAU = Math.PI * 2;

  function Renderer(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.dpr = 1;
    this.w = 0; this.h = 0;
    this.scale = 1;
    this.cx = 0; this.cy = 0;
    this.parts = [];
    this.rings = [];
    this.floaters = [];
    this.shake = 0;
    this.flash = 0;
    this.trailT = 0;
    this.time = 0;
    this.ghosts = {};
    this.resize();
  }

  Renderer.prototype.resize = function () {
    var cv = this.cv;
    var rect = cv.getBoundingClientRect();
    var dpr = Math.min(w.devicePixelRatio || 1, 2);
    var cw = Math.max(1, Math.round(rect.width));
    var ch = Math.max(1, Math.round(rect.height));
    if (this.w === cw && this.h === ch && this.dpr === dpr) return;
    this.dpr = dpr;
    this.w = cw; this.h = ch;
    cv.width = Math.round(cw * dpr);
    cv.height = Math.round(ch * dpr);
    /* Reserve room for the HUD at the top and the touch pad at the bottom so
       the ring never hides behind an overlay. Labels float above and below
       each token, so the ring is inset by a label allowance as well. */
    var padTop = cw < 640 ? 86 : 74;
    var padBottom = cw < 640 ? 92 : 74;
    /* name plates are clamped to the canvas anyway, so on a phone the label
       allowance can be small: otherwise it eats a quarter of the screen and
       the arena ends up needlessly tiny */
    var padX = cw < 640 ? 12 : 40;
    var labelPad = cw < 640 ? 14 : 40;
    var availW = Math.max(60, cw - padX * 2 - labelPad * 2);
    var availH = Math.max(60, ch - padTop - padBottom - labelPad * 2);
    this.scale = Math.max(0.12, Math.min(availW, availH) / (RF.CFG.ARENA_R * 2));
    this.cx = cw / 2;
    this.cy = padTop + labelPad + availH / 2;
    this.labelPad = labelPad;
  };

  Renderer.prototype.toWorld = function (sx, sy) {
    return { x: (sx - this.cx) / this.scale, y: (sy - this.cy) / this.scale };
  };

  /* ---------------- particles ---------------- */
  Renderer.prototype.burst = function (x, y, opt) {
    opt = opt || {};
    var n = opt.n || 12;
    var col = opt.color || '#fff';
    for (var i = 0; i < n; i++) {
      var a = opt.angle != null ? opt.angle + RF.rand(-opt.spread || -0.9, opt.spread || 0.9) : Math.random() * TAU;
      var sp = RF.rand(opt.spdMin || 60, opt.spdMax || 300);
      this.parts.push({
        x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: RF.rand(opt.lifeMin || 0.3, opt.lifeMax || 0.8),
        max: 0.8,
        r: RF.rand(opt.rMin || 1.4, opt.rMax || 3.4),
        color: col,
        drag: opt.drag || 2.4,
        grav: opt.grav || 0
      });
    }
    if (this.parts.length > 620) this.parts.splice(0, this.parts.length - 620);
  };

  Renderer.prototype.shock = function (x, y, color, r0, r1, life) {
    this.rings.push({ x: x, y: y, color: color, r: r0 || 4, r1: r1 || 60, life: life || 0.45, max: life || 0.45 });
  };

  /* Floating "+1" text that drifts up and fades — the clearest possible
     feedback that a pickup actually landed. Repeated pickups in quick
     succession get staggered so two popups never sit on top of each other. */
  Renderer.prototype.floater = function (x, y, text, color) {
    var stack = 0;
    for (var i = 0; i < this.floaters.length; i++) {
      var o = this.floaters[i];
      if (o.life > 0.45 && Math.abs(o.x - x) < 40 && Math.abs(o.y - y) < 40) stack++;
    }
    this.floaters.push({
      x: x + (stack % 2 === 0 ? -1 : 1) * stack * 9,
      y: y - stack * 15,
      text: text,
      color: color || '#fff',
      life: 0.95,
      max: 0.95
    });
    if (this.floaters.length > 40) this.floaters.shift();
  };

  Renderer.prototype.addShake = function (n) {
    this.shake = Math.min(18, this.shake + n);
  };

  /* ---------------- main draw ---------------- */
  Renderer.prototype.draw = function (sim, dt, ctxInfo) {
    var c = this.ctx, s = this.scale;
    this.time += dt;
    this.resize();

    var w2 = this.w, h2 = this.h;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    /* backdrop */
    c.fillStyle = '#06070a';
    c.fillRect(0, 0, w2, h2);

    this.shake = Math.max(0, this.shake - dt * 46);
    var shx = this.shake ? RF.rand(-this.shake, this.shake) * 0.4 : 0;
    var shy = this.shake ? RF.rand(-this.shake, this.shake) * 0.4 : 0;

    c.save();
    c.translate(this.cx + shx, this.cy + shy);

    /* world background: subtle grid inside the arena */
    this.drawGrid(c, sim);

    /* arena disc */
    c.beginPath();
    c.arc(0, 0, RF.CFG.ARENA_R * s, 0, TAU);
    c.fillStyle = '#0a0d13';
    c.fill();
    c.lineWidth = 1.4;
    c.strokeStyle = 'rgba(255,255,255,.06)';
    c.stroke();

    /* danger zone outside the ring */
    var rr = sim.ringR * s;
    if (sim.ringR < RF.CFG.ARENA_R - 2) {
      c.save();
      c.beginPath();
      c.arc(0, 0, RF.CFG.ARENA_R * s, 0, TAU);
      c.arc(0, 0, rr, 0, TAU, true);
      c.fillStyle = 'rgba(255,92,57,.075)';
      c.fill('evenodd');
      c.restore();
    }

    /* the closing ring */
    this.drawRing(c, sim, rr);

    /* orbs */
    for (var i = 0; i < sim.orbs.length; i++) this.drawOrb(c, sim.orbs[i], s);

    /* particles under players */
    this.drawParts(c, s, dt);

    /* players */
    for (i = 0; i < sim.players.length; i++) this.drawPlayer(c, sim, sim.players[i], s, dt);

    /* score popups */
    this.drawFloaters(c, s, dt);

    /* shock rings on top */
    this.drawShocks(c, s, dt);

    c.restore();

    /* vignette + flash */
    if (this.flash > 0.001) {
      c.fillStyle = 'rgba(255,255,255,' + (this.flash * 0.5) + ')';
      c.fillRect(0, 0, w2, h2);
      this.flash = Math.max(0, this.flash - dt * 3.2);
    }
    var vg = c.createRadialGradient(w2 / 2, h2 / 2, Math.min(w2, h2) * 0.34, w2 / 2, h2 / 2, Math.max(w2, h2) * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,.55)');
    c.fillStyle = vg;
    c.fillRect(0, 0, w2, h2);

    if (ctxInfo && ctxInfo.outside) this.drawOutsideWarning(c, ctxInfo);
  };

  Renderer.prototype.drawGrid = function (c, sim) {
    var s = this.scale;
    var step = 100 * s;
    if (step < 22) step *= 2;
    c.save();
    c.beginPath();
    c.arc(0, 0, RF.CFG.ARENA_R * s, 0, TAU);
    c.clip();
    c.strokeStyle = 'rgba(255,255,255,.032)';
    c.lineWidth = 1;
    var lim = RF.CFG.ARENA_R * s;
    for (var x = -lim; x <= lim; x += step) {
      c.beginPath(); c.moveTo(x, -lim); c.lineTo(x, lim); c.stroke();
    }
    for (var y = -lim; y <= lim; y += step) {
      c.beginPath(); c.moveTo(-lim, y); c.lineTo(lim, y); c.stroke();
    }
    c.restore();
  };

  Renderer.prototype.drawRing = function (c, sim, rr) {
    var closing = sim.ringR < RF.CFG.ARENA_R - 2;
    var pulse = 0.5 + 0.5 * Math.sin(this.time * 2.4);

    c.save();
    if (closing) {
      var g = c.createRadialGradient(0, 0, rr * 0.72, 0, 0, rr * 1.06);
      g.addColorStop(0, 'rgba(255,92,57,0)');
      g.addColorStop(0.86, 'rgba(255,92,57,' + (0.05 + pulse * 0.05) + ')');
      g.addColorStop(1, 'rgba(255,92,57,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(0, 0, rr * 1.06, 0, TAU);
      c.fill();
    }

    c.beginPath();
    c.arc(0, 0, rr, 0, TAU);
    c.lineWidth = Math.max(2, 3.4 * this.scale * 1.6);
    c.strokeStyle = closing
      ? 'rgba(255,92,57,' + (0.72 + pulse * 0.28) + ')'
      : 'rgba(201,242,77,.5)';
    c.shadowColor = closing ? 'rgba(255,92,57,.85)' : 'rgba(201,242,77,.6)';
    c.shadowBlur = 22;
    c.stroke();
    c.shadowBlur = 0;

    /* tick marks around the ring */
    var ticks = 72;
    for (var i = 0; i < ticks; i++) {
      var a = (i / ticks) * TAU + this.time * 0.12;
      var long = i % 6 === 0;
      var r0 = rr - (long ? 11 : 6);
      c.beginPath();
      c.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      c.strokeStyle = closing ? 'rgba(255,92,57,.4)' : 'rgba(201,242,77,.22)';
      c.lineWidth = long ? 1.6 : 1;
      c.stroke();
    }
    c.restore();
  };

  Renderer.prototype.drawOrb = function (c, o, s) {
    var bob = Math.sin(this.time * 3 + o.bob) * 1.6;
    var x = o.x * s, y = o.y * s + bob;
    var r = RF.CFG.ORB_R * s * (o.gold ? 1.2 : 1);
    var col = o.gold ? '#ffc94a' : '#eef3ff';

    c.save();
    var g = c.createRadialGradient(x, y, 0, x, y, r * 3.4);
    g.addColorStop(0, o.gold ? 'rgba(255,201,74,.5)' : 'rgba(238,243,255,.34)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.beginPath(); c.arc(x, y, r * 3.4, 0, TAU); c.fill();

    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fillStyle = col;
    c.shadowColor = col;
    c.shadowBlur = o.gold ? 18 : 10;
    c.fill();
    c.shadowBlur = 0;

    c.beginPath();
    c.arc(x - r * 0.3, y - r * 0.34, r * 0.34, 0, TAU);
    c.fillStyle = 'rgba(255,255,255,.85)';
    c.fill();

    if (o.gold) {
      c.beginPath();
      c.arc(x, y, r * 1.9, 0, TAU);
      c.strokeStyle = 'rgba(255,201,74,.4)';
      c.lineWidth = 1.2;
      c.stroke();
    }
    c.restore();
  };

  Renderer.prototype.drawPlayer = function (c, sim, p, s, dt) {
    var x = p.x * s, y = p.y * s;
    var r = RF.CFG.PLAYER_R * s;
    var col = p.color;
    var moving = Math.hypot(p.vx, p.vy) > 20;

    /* motion trail */
    var gh = this.ghosts[p.id];
    if (!gh) gh = this.ghosts[p.id] = [];
    this.trailT += dt;
    if (moving && this.trailT > 0.026) {
      gh.push({ x: x, y: y, life: 0.34 });
      if (gh.length > 9) gh.shift();
    }
    for (var i = 0; i < gh.length; i++) {
      var g = gh[i];
      g.life -= dt;
      if (g.life <= 0) { gh.splice(i, 1); i--; continue; }
      var a = (g.life / 0.34) * 0.26;
      c.beginPath();
      c.arc(g.x, g.y, r * (0.4 + 0.5 * (g.life / 0.34)), 0, TAU);
      c.fillStyle = col;
      c.globalAlpha = a;
      c.fill();
      c.globalAlpha = 1;
    }

    /* dash aura */
    if (p.dashT > 0) {
      c.beginPath();
      c.arc(x, y, r * 2.1, 0, TAU);
      c.strokeStyle = col;
      c.globalAlpha = 0.5;
      c.lineWidth = 2.4;
      c.stroke();
      c.globalAlpha = 1;
    }

    /* body */
    c.save();
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fillStyle = col;
    c.shadowColor = col;
    c.shadowBlur = p.dashT > 0 ? 30 : 16;
    c.fill();
    c.shadowBlur = 0;

    /* dark inner disc keeps the token readable on any background */
    c.beginPath();
    c.arc(x, y, r * 0.72, 0, TAU);
    c.fillStyle = 'rgba(7,9,12,.88)';
    c.fill();

    /* facing nub */
    var ang = Math.atan2(p.vy || 0, p.vx || 0);
    if (!moving) ang = -Math.PI / 2;
    c.beginPath();
    c.arc(x + Math.cos(ang) * r * 0.66, y + Math.sin(ang) * r * 0.66, r * 0.3, 0, TAU);
    c.fillStyle = col;
    c.fill();

    /* initials in the player colour on the dark disc: high contrast, and it
       still reads if someone cannot tell lime from coral */
    if (r > 7) {
      c.font = '800 ' + Math.max(9, Math.round(r * 0.7)) + 'px "Space Grotesk", sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = col;
      c.fillText(RF.initials(p.name), x, y + 0.5);
    }
    c.restore();

    /* dash cooldown ring */
    if (p.dashCd > 0) {
      var frac = p.dashCd / RF.CFG.DASH_CD;
      c.beginPath();
      c.arc(x, y, r * 1.42, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - frac));
      c.strokeStyle = 'rgba(255,255,255,.3)';
      c.lineWidth = Math.max(1.4, r * 0.16);
      c.stroke();
    } else {
      c.beginPath();
      c.arc(x, y, r * 1.42, 0, TAU);
      c.strokeStyle = col;
      c.globalAlpha = 0.34 + 0.2 * Math.sin(this.time * 4);
      c.lineWidth = Math.max(1.2, r * 0.1);
      c.stroke();
      c.globalAlpha = 1;
    }

    /* One attached plate: score chip on the left, name on the right, hanging
       just under the token. Keeping them in a single block means the label can
       never drift away from the body it belongs to. */
    var fs = Math.max(10, Math.round(r * 0.7));
    var scoreFont = Math.max(10, Math.round(r * 0.76));
    var st = String(p.score);
    c.font = '700 ' + scoreFont + 'px "JetBrains Mono", monospace';
    var chipW = c.measureText(st).width + 13;
    c.font = '600 ' + fs + 'px "Space Grotesk", sans-serif';
    var nameW = c.measureText(p.name).width;

    var plateH = Math.max(fs + 11, 19);
    var plateW = chipW + nameW + 22;
    var plateY = y + r * 1.42 + 7;
    /* drawPlayer runs inside a context translated to the arena centre, so the
       canvas edges live at -cx and w-cx here — not 0 and w. Clamping against
       0/w silently shoved every plate to the right of its token. */
    var localMaxY = this.h - this.cy - 3;
    if (plateY + plateH > localMaxY) plateY = y - r * 1.42 - plateH - 7;
    var localMinX = -this.cx + 3;
    var localMaxX = this.w - this.cx - plateW - 3;
    if (localMaxX < localMinX) localMaxX = localMinX;
    var plateX = clamp(x - plateW / 2, localMinX, localMaxX);

    c.fillStyle = 'rgba(7,9,12,.9)';
    roundRect(c, plateX, plateY, plateW, plateH, plateH / 2);
    c.fill();
    c.strokeStyle = col;
    c.globalAlpha = 0.5;
    c.lineWidth = 1.2;
    c.stroke();
    c.globalAlpha = 1;

    /* score pill inside the plate */
    var chipX = plateX + 4;
    var chipY = plateY + (plateH - (plateH - 6)) / 2;
    c.fillStyle = col;
    roundRect(c, chipX, plateY + 3, chipW, plateH - 6, (plateH - 6) / 2);
    c.fill();
    c.font = '700 ' + scoreFont + 'px "JetBrains Mono", monospace';
    c.fillStyle = '#080b0e';
    c.fillText(st, chipX + chipW / 2, plateY + plateH / 2 + 0.5);

    c.font = '600 ' + fs + 'px "Space Grotesk", sans-serif';
    c.fillStyle = 'rgba(255,255,255,.96)';
    c.fillText(p.name, chipX + chipW + 7 + nameW / 2, plateY + plateH / 2 + 0.5);
  };

  Renderer.prototype.drawParts = function (c, s, dt) {
    for (var i = 0; i < this.parts.length; i++) {
      var p = this.parts[i];
      p.life -= dt;
      if (p.life <= 0) { this.parts.splice(i, 1); i--; continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx -= p.vx * p.drag * dt;
      p.vy -= p.vy * p.drag * dt;
      p.vy += p.grav * dt;
      var a = Math.min(1, p.life / 0.4);
      c.globalAlpha = a;
      c.beginPath();
      c.arc(p.x * s, p.y * s, p.r * s * 1.3, 0, TAU);
      c.fillStyle = p.color;
      c.fill();
    }
    c.globalAlpha = 1;
  };

  Renderer.prototype.drawShocks = function (c, s, dt) {
    for (var i = 0; i < this.rings.length; i++) {
      var r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) { this.rings.splice(i, 1); i--; continue; }
      var t = 1 - r.life / r.max;
      var rad = lerp(r.r, r.r1, t) * s;
      c.beginPath();
      c.arc(r.x * s, r.y * s, rad, 0, TAU);
      c.strokeStyle = r.color;
      c.globalAlpha = (1 - t) * 0.8;
      c.lineWidth = Math.max(1, 3 * (1 - t));
      c.stroke();
      c.globalAlpha = 1;
    }
  };

  Renderer.prototype.drawFloaters = function (c, s, dt) {
    for (var i = 0; i < this.floaters.length; i++) {
      var f = this.floaters[i];
      f.life -= dt;
      if (f.life <= 0) { this.floaters.splice(i, 1); i--; continue; }
      var t = 1 - f.life / f.max;
      var y = (f.y - 34 - t * 46) * s;
      var x = f.x * s;
      var a = Math.min(1, f.life / 0.35);
      c.save();
      c.globalAlpha = a;
      c.font = '700 ' + Math.max(13, Math.round(15 * s + 8)) + 'px "JetBrains Mono", monospace';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineWidth = Math.max(3, 4 * s);
      c.strokeStyle = 'rgba(6,8,11,.9)';
      c.strokeText(f.text, x, y);
      c.fillStyle = f.color;
      c.fillText(f.text, x, y);
      c.restore();
    }
  };

  Renderer.prototype.drawOutsideWarning = function (c, info) {
    var w2 = this.w, h2 = this.h;
    var a = 0.18 + 0.12 * Math.sin(this.time * 8);
    c.save();
    var g = c.createLinearGradient(0, 0, 0, h2);
    g.addColorStop(0, 'rgba(255,92,57,' + a + ')');
    g.addColorStop(0.22, 'rgba(255,92,57,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, w2, h2);
    c.restore();
  };

  function roundRect(c, x, y, w2, h2, r) {
    r = Math.min(r, w2 / 2, h2 / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w2, y, x + w2, y + h2, r);
    c.arcTo(x + w2, y + h2, x, y + h2, r);
    c.arcTo(x, y + h2, x, y, r);
    c.arcTo(x, y, x + w2, y, r);
    c.closePath();
  }

  RF.Renderer = Renderer;
  RF.roundRect = roundRect;

  /* ---------------- menu art: an idle demo arena ---------------- */
  function ArtLoop(canvas) {
    var ctx = canvas.getContext('2d');
    var self = this;
    this.cv = canvas; this.ctx = ctx;
    this.t = 0;
    this.dots = [];
    for (var i = 0; i < 5; i++) {
      this.dots.push({
        a: (i / 5) * Math.PI * 2,
        r: 150 + Math.random() * 80,
        sp: RF.rand(0.22, 0.55) * (Math.random() < 0.5 ? 1 : -1),
        size: RF.rand(7, 13),
        col: i === 0 ? '#c9f24d' : i === 1 ? '#4fd6e8' : i === 2 ? '#ff5c39' : i === 3 ? '#ffc94a' : '#a98bff'
      });
    }
    this.orbs = [];
    for (i = 0; i < 7; i++) this.orbs.push({ a: Math.random() * Math.PI * 2, r: 40 + Math.random() * 150, g: i === 2 });
    this.raf = null;
    this.run();
  }
  ArtLoop.prototype.run = function () {
    var self = this;
    var last = performance.now();
    function frame(now) {
      var dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      self.t += dt;
      self.draw(dt);
      self.raf = requestAnimationFrame(frame);
    }
    this.raf = requestAnimationFrame(frame);
  };
  ArtLoop.prototype.draw = function (dt) {
    var c = this.ctx, cv = this.cv;
    var rect = cv.getBoundingClientRect();
    var dpr = Math.min(w.devicePixelRatio || 1, 2);
    var W = Math.max(1, Math.round(rect.width)), H = Math.max(1, Math.round(rect.height));
    /* the menu canvas measures 0x0 while its screen is hidden; drawing then
       produces negative radii and throws, so skip the frame entirely */
    if (rect.width < 4 || rect.height < 4) return;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = '#080a0f';
    c.fillRect(0, 0, W, H);

    var cx = W / 2, cy = H / 2;
    var base = Math.max(8, Math.min(W, H) / 2 - 18);

    /* grid */
    c.save();
    c.beginPath(); c.arc(cx, cy, base, 0, Math.PI * 2); c.clip();
    c.strokeStyle = 'rgba(255,255,255,.04)';
    var step = base / 4.5;
    for (var gx = cx - base; gx < cx + base; gx += step) { c.beginPath(); c.moveTo(gx, cy - base); c.lineTo(gx, cy + base); c.stroke(); }
    for (var gy = cy - base; gy < cy + base; gy += step) { c.beginPath(); c.moveTo(cx - base, gy); c.lineTo(cx + base, gy); c.stroke(); }
    c.restore();

    /* closing ring */
    var cyc = (this.t % 7) / 7;
    var ringR = base * (1 - 0.42 * (cyc * cyc));
    c.beginPath(); c.arc(cx, cy, ringR, 0, Math.PI * 2);
    c.strokeStyle = 'rgba(255,92,57,.5)';
    c.lineWidth = 2;
    c.shadowColor = 'rgba(255,92,57,.6)'; c.shadowBlur = 16;
    c.stroke(); c.shadowBlur = 0;

    /* orbs */
    for (var i = 0; i < this.orbs.length; i++) {
      var o = this.orbs[i];
      var a = o.a + this.t * 0.24;
      var ox = cx + Math.cos(a) * o.r * (base / 190) * 0.92;
      var oy = cy + Math.sin(a) * o.r * (base / 190) * 0.92;
      var bob = Math.sin(this.t * 3 + i) * 1.6;
      c.beginPath(); c.arc(ox, oy + bob, o.g ? 5 : 3.4, 0, Math.PI * 2);
      c.fillStyle = o.g ? '#ffc94a' : '#eef3ff';
      c.shadowColor = c.fillStyle; c.shadowBlur = 10; c.fill(); c.shadowBlur = 0;
    }

    /* players */
    for (i = 0; i < this.dots.length; i++) {
      var d = this.dots[i];
      d.a += d.sp * dt;
      var rr = d.r * (base / 190) * (0.62 + 0.34 * Math.sin(this.t * 0.7 + i));
      var px = cx + Math.cos(d.a) * rr, py = cy + Math.sin(d.a) * rr;
      c.beginPath(); c.arc(px, py, d.size * (base / 190), 0, Math.PI * 2);
      c.fillStyle = d.col; c.shadowColor = d.col; c.shadowBlur = 14; c.fill(); c.shadowBlur = 0;
      c.beginPath(); c.arc(px, py, d.size * (base / 190) * 0.55, 0, Math.PI * 2);
      c.fillStyle = 'rgba(6,8,11,.55)'; c.fill();
    }
  };

  RF.ArtLoop = ArtLoop;
})(window);
