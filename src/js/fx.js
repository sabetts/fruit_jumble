(function (global) {
  'use strict';

  const FJ = (global.FruitJumble = global.FruitJumble || {});
  const tiers = FJ.tiers;
  const TAU = Math.PI * 2;
  const FONT = '"Arial Rounded MT Bold", "Trebuchet MS", "DejaVu Sans", system-ui, sans-serif';

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  /**
   * Cosmetic effects only. This module may use Math.random and wall-clock deltas:
   * nothing here is allowed to feed back into the deterministic engine.
   */
  function createFx(options) {
    let reducedMotion = !!(options && options.reducedMotion);
    let clock = 0;
    let particles = [];
    let rings = [];
    let texts = [];
    let pops = [];
    let shake = 0;
    let shakeX = 0;
    let shakeY = 0;
    let chain = 0;
    let lastMergeAt = -99;

    function emitMerge(event) {
      const def = tiers.LIST[event.tier];
      if (!def) return;
      if (clock - lastMergeAt <= 0.85) chain++;
      else chain = 1;
      lastMergeAt = clock;

      rings.push({
        x: event.x,
        y: event.y,
        r0: tiers.LIST[event.fromTier].r * 0.85,
        r1: def.r * 1.95,
        color: def.light,
        life: 0.38,
        ttl: 0.38
      });

      texts.push({
        x: event.x,
        y: event.y - def.r * 0.35,
        text: '+' + event.gained,
        combo: chain > 1 ? 'x' + chain : '',
        size: 19 + Math.min(event.tier, 7) * 1.1,
        color: def.light,
        life: 0.95,
        ttl: 0.95
      });

      if (!reducedMotion) {
        const count = 10 + Math.min(event.tier, 8) * 2;
        const palette = [def.light, def.color, '#fff4de'];
        for (let i = 0; i < count; i++) {
          const angle = rand(0, TAU);
          const speed = rand(70, 250 + event.tier * 12);
          particles.push({
            x: event.x + Math.cos(angle) * def.r * 0.25,
            y: event.y + Math.sin(angle) * def.r * 0.25,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - rand(40, 130),
            r: rand(2.2, 4.2 + Math.min(event.tier, 6) * 0.45),
            color: palette[i % palette.length],
            life: rand(0.34, 0.62),
            ttl: 0.62,
            gravity: rand(650, 980)
          });
        }
        shake = Math.min(7, Math.max(shake, 1.4 + event.tier * 0.42));
        // Brief scale pop on the new fruit; skipped under reduced motion. Tapered for big
        // fruit so a burst near a wall or the floor does not balloon far past the bin.
        const amp = 0.34 * Math.min(1, 48 / def.r);
        pops.push({ id: event.bodyId, life: 0.24, ttl: 0.24, amp });
      } else {
        shake = 0;
      }
    }

    function emitBossSpawn(event) {
      const r = event.r || 32;
      rings.push({
        x: event.x,
        y: event.y,
        r0: r * 0.35,
        r1: r * 2.35,
        color: '#ffb347',
        life: 0.36,
        ttl: 0.36
      });
      if (reducedMotion) return;
      for (let i = 0; i < 7; i++) {
        const angle = rand(0, TAU);
        const speed = rand(50, 170);
        particles.push({
          x: event.x + Math.cos(angle) * r * 0.3,
          y: event.y + Math.sin(angle) * r * 0.3,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - rand(30, 100),
          r: rand(2, 4.2),
          color: i % 2 ? '#ffd23f' : '#ff7a2f',
          life: rand(0.3, 0.5),
          ttl: 0.5,
          gravity: rand(500, 800)
        });
      }
    }

    function emitAnnihilate(event) {
      const r = event.r || 32;
      rings.push({
        x: event.x,
        y: event.y,
        r0: r * 0.7,
        r1: r * 3.3,
        color: '#ffb347',
        life: 0.46,
        ttl: 0.46
      });
      texts.push({
        x: event.x,
        y: event.y - r * 0.55,
        text: '+' + event.gained,
        combo: '',
        size: 22,
        color: '#ffd23f',
        life: 0.95,
        ttl: 0.95
      });
      if (reducedMotion) return;
      const count = 20;
      const palette = ['#ffd23f', '#ff7a2f', '#fff4de', '#9a4a8c'];
      for (let i = 0; i < count; i++) {
        const angle = rand(0, TAU);
        const speed = rand(110, 430);
        particles.push({
          x: event.x + Math.cos(angle) * r * 0.25,
          y: event.y + Math.sin(angle) * r * 0.25,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - rand(20, 120),
          r: rand(2.4, 5),
          color: palette[i % palette.length],
          life: rand(0.35, 0.68),
          ttl: 0.68,
          gravity: rand(600, 980)
        });
      }
      shake = Math.min(9, Math.max(shake, 5.2));
    }

    function emitBossClear(event) {
      const r = event.r || 32;
      rings.push({
        x: event.x,
        y: event.y,
        r0: r * 0.9,
        r1: r * 4.2,
        color: '#ffd23f',
        life: 0.62,
        ttl: 0.62
      });
      texts.push({
        x: event.x,
        y: event.y - r * 0.8,
        text: '+' + event.bonus,
        combo: 'BOSS!',
        size: 25,
        color: '#ffd23f',
        life: 1.25,
        ttl: 1.25
      });
      if (reducedMotion) return;
      const palette = ['#ffd23f', '#ffb347', '#fff4de', '#b9df4f'];
      for (let i = 0; i < 22; i++) {
        const angle = rand(0, TAU);
        const speed = rand(120, 380);
        particles.push({
          x: event.x + Math.cos(angle) * r * 0.4,
          y: event.y + Math.sin(angle) * r * 0.4,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - rand(80, 200),
          r: rand(2.2, 4.8),
          color: palette[i % palette.length],
          life: rand(0.45, 0.85),
          ttl: 0.85,
          gravity: rand(500, 850)
        });
      }
      shake = Math.min(9, Math.max(shake, 5.8));
    }

    function emitGameOver() {
      if (reducedMotion) {
        shake = 0;
        return;
      }
      shake = 9;
      for (let i = 0; i < 14; i++) {
        particles.push({
          x: rand(FJ.engine.WORLD.LEFT, FJ.engine.WORLD.RIGHT),
          y: FJ.engine.WORLD.RIM_Y,
          vx: rand(-70, 70),
          vy: rand(-220, -80),
          r: rand(2, 4.6),
          color: i % 2 ? '#ff6a58' : '#ffc83d',
          life: rand(0.4, 0.7),
          ttl: 0.7,
          gravity: 700
        });
      }
    }

    function update(dt) {
      const step = Math.max(0, Math.min(Number(dt) || 0, 0.05));
      clock += step;

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= step;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        p.vy += p.gravity * step;
        p.vx *= Math.max(0, 1 - 1.3 * step);
        p.x += p.vx * step;
        p.y += p.vy * step;
      }

      for (let i = rings.length - 1; i >= 0; i--) {
        rings[i].life -= step;
        if (rings[i].life <= 0) rings.splice(i, 1);
      }

      for (let i = texts.length - 1; i >= 0; i--) {
        texts[i].life -= step;
        if (texts[i].life <= 0) texts.splice(i, 1);
      }

      for (let i = pops.length - 1; i >= 0; i--) {
        pops[i].life -= step;
        if (pops[i].life <= 0) pops.splice(i, 1);
      }

      if (shake > 0.05) {
        shakeX = rand(-shake, shake);
        shakeY = rand(-shake, shake) * 0.7;
        shake *= Math.pow(0.005, step);
      } else {
        shake = 0;
        shakeX = 0;
        shakeY = 0;
      }
    }

    function draw(ctx) {
      ctx.save();
      ctx.lineCap = 'round';

      for (let i = 0; i < rings.length; i++) {
        const ring = rings[i];
        const t = 1 - ring.life / ring.ttl;
        const radius = ring.r0 + (ring.r1 - ring.r0) * (1 - Math.pow(1 - t, 2));
        ctx.globalAlpha = Math.max(0, (1 - t) * 0.85);
        ctx.strokeStyle = ring.color;
        ctx.lineWidth = 7 * (1 - t) + 1.5;
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, radius, 0, TAU);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,244,222,0.8)';
        ctx.lineWidth = Math.max(1, 2.5 * (1 - t));
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, Math.max(0, radius - 4), 0, TAU);
        ctx.stroke();
      }

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const t = p.life / p.ttl;
        ctx.globalAlpha = Math.min(1, t * 1.8);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * (0.55 + 0.45 * t), 0, TAU);
        ctx.fill();
      }

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < texts.length; i++) {
        const item = texts[i];
        const t = 1 - item.life / item.ttl;
        const y = item.y - Math.min(1, t * 1.5) * 38;
        ctx.globalAlpha = Math.max(0, Math.min(1, (item.life / item.ttl) * 1.7));
        ctx.font = `900 ${item.size}px ${FONT}`;
        ctx.lineJoin = 'round';
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#2b1b2e';
        ctx.strokeText(item.text, item.x, y);
        ctx.fillStyle = '#fff4de';
        ctx.fillText(item.text, item.x, y);
        if (item.combo) {
          ctx.font = `900 ${Math.round(item.size * 0.72)}px ${FONT}`;
          const cx = item.x + item.size * 1.25;
          const cy = y - item.size * 0.4;
          ctx.lineWidth = 4;
          ctx.strokeStyle = '#2b1b2e';
          ctx.strokeText(item.combo, cx, cy);
          ctx.fillStyle = '#ffd23f';
          ctx.fillText(item.combo, cx, cy);
        }
      }

      ctx.restore();
      ctx.globalAlpha = 1;
    }

    function clear() {
      particles = [];
      rings = [];
      texts = [];
      pops = [];
      shake = 0;
      shakeX = 0;
      shakeY = 0;
      chain = 0;
      lastMergeAt = -99;
      clock = 0;
    }

    function getPopScale(bodyId) {
      if (reducedMotion) return 1;
      for (let i = 0; i < pops.length; i++) {
        if (pops[i].id !== bodyId) continue;
        const t = 1 - pops[i].life / pops[i].ttl;
        return 1 + pops[i].amp * Math.sin(Math.PI * Math.max(0, Math.min(1, t)));
      }
      return 1;
    }

    function getDebug() {
      return {
        reducedMotion,
        particles: particles.length,
        rings: rings.length,
        texts: texts.length,
        pops: pops.length,
        shaking: shake > 0.05,
        chain
      };
    }

    return {
      emitMerge,
      emitBossSpawn,
      emitAnnihilate,
      emitBossClear,
      emitGameOver,
      update,
      draw,
      clear,
      getPopScale,
      getDebug,
      getShake: () => ({ x: shakeX, y: shakeY }),
      getChain: () => chain,
      setReducedMotion(value) {
        reducedMotion = !!value;
        if (reducedMotion) {
          shake = 0;
          shakeX = 0;
          shakeY = 0;
          pops = [];
        }
      }
    };
  }

  FJ.fx = Object.freeze({ createFx });
})(globalThis);
