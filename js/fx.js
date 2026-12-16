/* Ringfall — fx.js
   Sound (WebAudio, no files) and haptics. All generated, so there is
   nothing to download and nothing to 404. */
(function (w) {
  'use strict';
  var RF = w.RF;

  var ctx = null, master = null, muted = false;

  function ensure() {
    if (ctx) return ctx;
    var AC = w.AudioContext || w.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
    } catch (e) { ctx = null; }
    return ctx;
  }

  function resume() {
    if (ctx && ctx.state === 'suspended') ctx.resume();
  }

  /* a single shaped blip */
  function tone(opt) {
    if (muted) return;
    var c = ensure();
    if (!c) return;
    resume();
    var t0 = c.currentTime + (opt.delay || 0);
    var o = c.createOscillator();
    var g = c.createGain();
    o.type = opt.type || 'sine';
    o.frequency.setValueAtTime(opt.f0 || 440, t0);
    if (opt.f1 != null) o.frequency.exponentialRampToValueAtTime(Math.max(20, opt.f1), t0 + (opt.dur || 0.15));
    var peak = opt.gain == null ? 0.22 : opt.gain;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + (opt.dur || 0.15));
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + (opt.dur || 0.15) + 0.03);
  }

  function noise(opt) {
    if (muted) return;
    var c = ensure();
    if (!c) return;
    resume();
    var dur = opt.dur || 0.2;
    var buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, opt.decay || 2);
    }
    var src = c.createBufferSource();
    src.buffer = buf;
    var f = c.createBiquadFilter();
    f.type = opt.filter || 'bandpass';
    f.frequency.value = opt.freq || 1200;
    f.Q.value = opt.q || 1;
    var g = c.createGain();
    g.gain.value = opt.gain == null ? 0.16 : opt.gain;
    src.connect(f); f.connect(g); g.connect(master);
    src.start();
  }

  RF.fx = {
    isMuted: function () { return muted; },
    setMuted: function (m) {
      muted = !!m;
      if (master) master.gain.value = muted ? 0 : 0.5;
      RF.store.set('muted', muted);
    },
    unlock: function () { ensure(); resume(); },

    orb: function () {
      tone({ type: 'triangle', f0: 720, f1: 1180, dur: 0.09, gain: 0.12 });
    },
    gold: function () {
      tone({ type: 'triangle', f0: 660, f1: 990, dur: 0.1, gain: 0.15 });
      tone({ type: 'sine', f0: 990, f1: 1480, dur: 0.14, gain: 0.12, delay: 0.07 });
    },
    dash: function () {
      noise({ dur: 0.18, freq: 1800, q: 0.9, gain: 0.1, decay: 2.4 });
      tone({ type: 'sawtooth', f0: 240, f1: 90, dur: 0.16, gain: 0.07 });
    },
    hit: function (strength) {
      var g = 0.16 * (strength || 1);
      tone({ type: 'square', f0: 190, f1: 60, dur: 0.16, gain: g });
      noise({ dur: 0.14, freq: 420, q: 1.4, gain: g * 0.7, filter: 'lowpass' });
    },
    hurt: function () {
      tone({ type: 'sawtooth', f0: 150, f1: 70, dur: 0.28, gain: 0.14 });
    },
    burn: function () {
      noise({ dur: 0.12, freq: 700, q: 0.6, gain: 0.09, filter: 'lowpass' });
    },
    count: function (last) {
      tone({ type: 'sine', f0: last ? 880 : 560, f1: last ? 1320 : 560, dur: last ? 0.22 : 0.1, gain: 0.16 });
    },
    win: function () {
      [0, 0.13, 0.26, 0.42].forEach(function (d, i) {
        var notes = [523.25, 659.25, 783.99, 1046.5];
        tone({ type: 'triangle', f0: notes[i], dur: 0.34, gain: 0.16, delay: d });
      });
    },
    lose: function () {
      [0, 0.12, 0.24].forEach(function (d, i) {
        var notes = [392, 330, 247];
        tone({ type: 'triangle', f0: notes[i], dur: 0.3, gain: 0.13, delay: d });
      });
    },
    tick: function () {
      tone({ type: 'sine', f0: 1200, dur: 0.05, gain: 0.07 });
    },
    ui: function () {
      tone({ type: 'sine', f0: 520, f1: 700, dur: 0.06, gain: 0.07 });
    },
    err: function () {
      tone({ type: 'square', f0: 200, f1: 140, dur: 0.12, gain: 0.1 });
    },
    join: function () {
      tone({ type: 'triangle', f0: 520, f1: 780, dur: 0.1, gain: 0.12 });
      tone({ type: 'triangle', f0: 780, f1: 1040, dur: 0.12, gain: 0.1, delay: 0.08 });
    },
    buzz: function (ms) {
      if (muted) return;
      try { if (navigator.vibrate) navigator.vibrate(ms || 12); } catch (e) {}
    }
  };

  /* Respect a previously saved preference before anything plays. */
  var saved = RF.store.get('muted', null);
  if (saved === true) { muted = true; }
})(window);
