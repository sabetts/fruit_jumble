(function (global) {
  'use strict';

  const FJ = (global.FruitJumble = global.FruitJumble || {});

  /**
   * Zero-asset synth blips. AudioContext is created lazily and only after a user
   * gesture unlocks it, so the game never trips autoplay policies.
   */
  function createAudio() {
    let ctx = null;
    let master = null;
    let muted = false;

    function ensureContext() {
      if (ctx) return ctx;
      const AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return null;
      try {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.3;
        master.connect(ctx.destination);
      } catch {
        ctx = null;
        master = null;
      }
      return ctx;
    }

    function unlock() {
      const c = ensureContext();
      if (!c) return;
      if (c.state === 'suspended') {
        try {
          const p = c.resume();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {
          /* audio is optional */
        }
      }
    }

    function tone(freq, at, duration, type, level, endFreq) {
      if (!ctx || !master) return;
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type || 'sine';
        osc.frequency.setValueAtTime(Math.max(20, freq), at);
        if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), at + duration);
        const peak = Math.max(0.0002, level || 0.2);
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(peak, at + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
        osc.connect(gain);
        gain.connect(master);
        osc.start(at);
        osc.stop(at + duration + 0.03);
      } catch {
        /* a failed blip must never break the game */
      }
    }

    function play(name, options) {
      if (muted) return;
      const c = ensureContext();
      if (!c) return;
      if (c.state === 'suspended') unlock();
      const t = c.currentTime + 0.006;
      const opts = options || {};
      switch (name) {
        case 'start':
          tone(349.2, t, 0.11, 'triangle', 0.22);
          tone(523.25, t + 0.09, 0.16, 'triangle', 0.24);
          break;
        case 'batch':
          tone(150, t, 0.18, 'sine', 0.24, 82);
          tone(310, t + 0.02, 0.09, 'triangle', 0.12, 240);
          break;
        case 'merge': {
          const tier = Math.max(0, Math.min(10, opts.tier || 0));
          const base = Math.max(190, 560 - tier * 31);
          tone(base, t, 0.16, 'triangle', 0.26, base * 1.28);
          tone(base * 1.5, t + 0.03, 0.13, 'sine', 0.14);
          if ((opts.combo || 1) > 1) {
            const ping = 760 + Math.min(opts.combo, 5) * 70;
            tone(ping, t + 0.075, 0.12, 'sine', 0.15);
          }
          break;
        }
        case 'deny':
          tone(175, t, 0.06, 'triangle', 0.1, 140);
          break;
        case 'boss':
          tone(130.81, t, 0.22, 'triangle', 0.26, 110);
          tone(196, t + 0.14, 0.22, 'triangle', 0.22, 174.61);
          tone(261.63, t + 0.28, 0.28, 'sawtooth', 0.1, 246.94);
          break;
        case 'annihilate':
          tone(190, t, 0.2, 'triangle', 0.3, 55);
          tone(95, t + 0.02, 0.24, 'sawtooth', 0.12, 38);
          break;
        case 'boss-clear':
          [392, 523.25, 659.25, 783.99].forEach((f, i) => {
            tone(f, t + i * 0.09, 0.18, 'triangle', 0.2);
          });
          break;
        case 'pause':
          tone(420, t, 0.07, 'sine', 0.14, 340);
          break;
        case 'resume':
          tone(340, t, 0.08, 'sine', 0.14, 460);
          break;
        case 'gameover':
          [392, 329.63, 261.63, 196].forEach((f, i) => {
            tone(f, t + i * 0.14, 0.2, 'triangle', 0.2, f * 0.94);
          });
          break;
        default:
          break;
      }
    }

    return {
      unlock,
      play,
      setMuted(value) {
        muted = !!value;
        if (ctx && master) {
          try {
            master.gain.setTargetAtTime(muted ? 0 : 0.3, ctx.currentTime, 0.01);
          } catch {
            /* optional */
          }
        }
      },
      isMuted: () => muted
    };
  }

  FJ.audio = Object.freeze({ createAudio });
})(globalThis);
