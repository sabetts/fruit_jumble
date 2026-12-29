(function (global) {
  'use strict';

  const FJ = (global.FruitJumble = global.FruitJumble || {});
  const tiers = FJ.tiers;
  const WORLD = FJ.engine.WORLD;
  const CONFIG = FJ.engine.CONFIG;
  const TAU = Math.PI * 2;
  const FONT = '"Arial Rounded MT Bold", "Trebuchet MS", "DejaVu Sans", system-ui, sans-serif';
  const INK = '#2b1b2e';
  // Presentation debounce shared with main.js: brief one-frame overhangs do not flash the warning.
  const DANGER_VISIBLE_AFTER = 0.1;
  // Paper margin reserved below the bin in CSS pixels so a thumb resting at the bottom does not
  // hide floor-level fruit. The world is scaled to fit above it; the remainder stays dotted paper.
  const WORLD_BOTTOM_MARGIN = 40;

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(typeof r === 'number' ? r : 0, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function drawFruit(ctx, tierIndex, x, y, radius, angle) {
    const def = tiers.LIST[tierIndex];
    if (!def || !(radius > 0)) return;
    const R = def.r;
    const s = radius / R;
    const lw = Math.max(1.25 / s, R * 0.052);
    const fine = Math.max(0.8 / s, R * 0.024);
    const eyeR = Math.max(1.35 / s, R * 0.074);
    const ink = 'rgba(43,27,46,0.84)';

    ctx.save();
    ctx.translate(x, y);
    if (angle) ctx.rotate(angle);
    ctx.scale(s, s);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const bodyGradient = (r) => {
      const g = ctx.createRadialGradient(-R * 0.34, -R * 0.4, R * 0.05, 0, 0, r * 1.08);
      g.addColorStop(0, def.light);
      g.addColorStop(0.55, def.color);
      g.addColorStop(1, def.dark);
      return g;
    };

    const leaf = (px, py, len, wid, rot, color, dark) => {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(len * 0.55, -wid, len, 0);
      ctx.quadraticCurveTo(len * 0.55, wid, 0, 0);
      ctx.closePath();
      ctx.fillStyle = color || '#5fae5a';
      ctx.fill();
      ctx.strokeStyle = dark || '#2f6e3c';
      ctx.lineWidth = fine;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(len * 0.16, 0);
      ctx.lineTo(len * 0.82, 0);
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = fine * 0.8;
      ctx.stroke();
      ctx.restore();
    };

    const stem = (x0, y0, x1, y1, bend, color) => {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo((x0 + x1) / 2 + bend, (y0 + y1) / 2, x1, y1);
      ctx.strokeStyle = 'rgba(43,27,46,0.5)';
      ctx.lineWidth = R * 0.13;
      ctx.stroke();
      ctx.strokeStyle = color || '#6f472b';
      ctx.lineWidth = R * 0.085;
      ctx.stroke();
    };

    const highlight = () => {
      ctx.save();
      ctx.rotate(-0.52);
      ctx.beginPath();
      ctx.ellipse(-R * 0.36, -R * 0.42, R * 0.24, R * 0.115, 0, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.36)';
      ctx.fill();
      ctx.restore();
    };

    const face = (cy, scale) => {
      const k = scale || 1;
      const ey = (cy === undefined ? R * 0.16 : cy) - R * 0.02 * k;
      const ex = R * 0.27 * k;
      const er = eyeR * k;
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.beginPath();
      ctx.ellipse(-R * 0.48 * k, ey + R * 0.2, R * 0.13 * k, R * 0.085 * k, 0, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(R * 0.48 * k, ey + R * 0.2, R * 0.13 * k, R * 0.085 * k, 0, 0, TAU);
      ctx.fill();

      ctx.fillStyle = INK;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(side * ex, ey, er, 0, TAU);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(side * ex - er * 0.3, ey - er * 0.34, Math.max(er * 0.3, 0.7 / s), 0, TAU);
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.fill();
        ctx.fillStyle = INK;
      }
      ctx.beginPath();
      ctx.arc(0, ey + R * 0.05 * k, R * 0.16 * k, 0.14 * Math.PI, 0.86 * Math.PI);
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(1.1 / s, R * 0.045);
      ctx.stroke();
    };

    const circleBody = (r, cy) => {
      ctx.beginPath();
      ctx.arc(0, cy || 0, r, 0, TAU);
      ctx.fillStyle = bodyGradient(r);
      ctx.fill();
    };

    const clipCircle = (r, cy) => {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, cy || 0, r, 0, TAU);
      ctx.clip();
    };

    const outlineCircle = (r, cy) => {
      ctx.beginPath();
      ctx.arc(0, cy || 0, r, 0, TAU);
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      ctx.stroke();
    };

    const dots = (list, radius, color, rotScale) => {
      for (let i = 0; i < list.length; i++) {
        const [dx, dy] = list[i];
        ctx.save();
        ctx.translate(dx * R, dy * R);
        if (rotScale) ctx.rotate(Math.atan2(dy, dx) + Math.PI / 2);
        ctx.beginPath();
        ctx.ellipse(0, 0, radius * R * (rotScale ? 0.62 : 1), radius * R * (rotScale ? 1.15 : 1), 0, 0, TAU);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.restore();
      }
    };

    if (def.id === 'cherry') {
      circleBody(R);
      stem(R * 0.02, -R * 0.82, R * 0.26, -R * 1.03, R * 0.1);
      leaf(R * 0.22, -R * 1.0, R * 0.52, R * 0.2, -0.28);
      highlight();
      face(R * 0.14);
      outlineCircle(R);

    } else if (def.id === 'strawberry') {
      // Heart-berry body: wide shoulders tapering to a rounded tip (collision half-width 0.94R,
      // top -0.80R, bottom +0.88R).
      const berryPath = () => {
        ctx.beginPath();
        ctx.moveTo(0, R * 0.88);
        ctx.bezierCurveTo(-R * 0.2, R * 0.88, -R * 0.74, R * 0.52, -R * 0.9, R * 0.02);
        ctx.bezierCurveTo(-R * 1.0, -R * 0.36, -R * 0.74, -R * 0.76, -R * 0.3, -R * 0.74);
        ctx.bezierCurveTo(-R * 0.14, -R * 0.73, -R * 0.04, -R * 0.64, 0, -R * 0.56);
        ctx.bezierCurveTo(R * 0.04, -R * 0.64, R * 0.14, -R * 0.73, R * 0.3, -R * 0.74);
        ctx.bezierCurveTo(R * 0.74, -R * 0.76, R * 1.0, -R * 0.36, R * 0.9, R * 0.02);
        ctx.bezierCurveTo(R * 0.74, R * 0.52, R * 0.2, R * 0.88, 0, R * 0.88);
        ctx.closePath();
      };
      berryPath();
      ctx.fillStyle = bodyGradient(R);
      ctx.fill();
      ctx.save();
      berryPath();
      ctx.clip();
      dots(
        [[-0.56, -0.26], [0.54, -0.26], [-0.68, 0.08], [0.68, 0.08], [-0.46, 0.46], [0.46, 0.46], [-0.22, -0.54], [0.24, -0.54], [0, 0.68]],
        0.05, 'rgba(255,236,166,0.95)', true
      );
      ctx.restore();
      // Leafy cap.
      const capAngles = [0.12, 0.42, -0.42, 0.9, -0.9];
      for (let i = 0; i < capAngles.length; i++) {
        leaf(0, -R * 0.62, R * 0.56, R * 0.17, Math.PI / 2 + capAngles[i], i % 2 ? '#4c9e58' : '#62b462', '#2f6e3c');
      }
      stem(0, -R * 0.68, R * 0.06, -R * 0.92, R * 0.02, '#6d9d3c');
      highlight();
      face(R * 0.2, 0.9);
      berryPath();
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      ctx.stroke();

    } else if (def.id === 'grape') {
      circleBody(R);
      clipCircle(R);
      const bumps = [[-0.34, -0.5], [0.34, -0.5], [0, -0.26], [-0.5, -0.16], [0.5, -0.16]];
      for (let i = 0; i < bumps.length; i++) {
        ctx.beginPath();
        ctx.arc(bumps[i][0] * R, bumps[i][1] * R, R * 0.34, 0, TAU);
        ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.075)' : 'rgba(43,27,46,0.09)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(43,27,46,0.24)';
        ctx.lineWidth = fine * 1.3;
        ctx.stroke();
      }
      ctx.restore();
      stem(0, -R * 0.64, R * 0.1, -R * 1.0, R * 0.08, '#6d9d3c');
      leaf(R * 0.08, -R * 0.91, R * 0.46, R * 0.19, -0.34);
      highlight();
      face(R * 0.25, 0.94);
      outlineCircle(R);

    } else if (def.id === 'lime') {
      circleBody(R);
      clipCircle(R);
      dots(
        [[-0.58, -0.3], [0.6, -0.2], [-0.68, 0.18], [0.62, 0.32], [-0.36, 0.62], [0.28, 0.72], [0.06, -0.7], [-0.25, -0.58], [0.48, -0.56]],
        0.038, 'rgba(32,86,26,0.3)'
      );
      ctx.restore();
      leaf(R * 0.04, -R * 0.86, R * 0.5, R * 0.2, -0.22);
      stem(0, -R * 0.8, R * 0.02, -R * 1.0, R * 0.03, '#5c7f2c');
      highlight();
      face(R * 0.16);
      outlineCircle(R);

    } else if (def.id === 'lemon') {
      // Lens shape: intersection of two overlapping circles, pointy at the sides and plump
      // in the middle. Collision circles in tiers.SHAPES match its half-width 0.88R, half-height 0.60R.
      const hw = R * 0.88;
      const hh = R * 0.6;
      const rho = (hh * hh + hw * hw) / (2 * hh);
      const a = rho - hh;
      const t = Math.atan2(a, hw);
      const lemonPath = () => {
        ctx.beginPath();
        ctx.arc(0, a, rho, Math.PI + t, Math.PI * 2 - t, false);
        ctx.arc(0, -a, rho, t, Math.PI - t, false);
        ctx.closePath();
      };
      lemonPath();
      ctx.fillStyle = bodyGradient(R);
      ctx.fill();
      ctx.save();
      lemonPath();
      ctx.clip();
      dots(
        [[-0.56, -0.16], [0.5, -0.24], [-0.62, 0.14], [0.6, 0.12], [-0.3, 0.4], [0.32, 0.4], [0.02, -0.44], [-0.14, -0.08], [0.16, 0.22], [0.38, -0.04]],
        0.036, 'rgba(154,102,12,0.25)'
      );
      ctx.save();
      ctx.rotate(-0.22);
      ctx.beginPath();
      ctx.ellipse(-R * 0.34, -R * 0.2, R * 0.22, R * 0.08, 0, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.36)';
      ctx.fill();
      ctx.restore();
      ctx.restore();
      leaf(R * 0.02, -R * 0.56, R * 0.44, R * 0.17, -0.3);
      stem(0, -R * 0.52, R * 0.05, -R * 0.78, R * 0.04, '#7c9131');
      face(R * 0.06, 0.68);
      lemonPath();
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      ctx.stroke();

    } else if (def.id === 'banana') {
      // Big curved crescent: outer belly at +0.68R, pointed tips curling up to -0.56R.
      // The four collision circles in tiers.SHAPES follow the same smile arc (±1.16R wide).
      const bananaPath = () => {
        ctx.beginPath();
        ctx.moveTo(-R * 1.14, -R * 0.56);
        ctx.bezierCurveTo(-R * 1.18, R * 0.16, -R * 0.62, R * 0.68, 0, R * 0.68);
        ctx.bezierCurveTo(R * 0.62, R * 0.68, R * 1.18, R * 0.16, R * 1.14, -R * 0.56);
        ctx.bezierCurveTo(R * 0.82, R * 0.04, R * 0.44, R * 0.1, 0, R * 0.1);
        ctx.bezierCurveTo(-R * 0.44, R * 0.1, -R * 0.82, R * 0.04, -R * 1.14, -R * 0.56);
        ctx.closePath();
      };
      const bananaGradient = ctx.createLinearGradient(0, -R * 0.66, 0, R * 0.72);
      bananaGradient.addColorStop(0, def.light);
      bananaGradient.addColorStop(0.55, def.color);
      bananaGradient.addColorStop(1, def.dark);
      bananaPath();
      ctx.fillStyle = bananaGradient;
      ctx.fill();
      ctx.save();
      bananaPath();
      ctx.clip();
      // Soft belly highlights following the lower curve.
      ctx.save();
      ctx.translate(-R * 0.27, R * 0.4);
      ctx.rotate(-0.2);
      ctx.beginPath();
      ctx.ellipse(0, 0, R * 0.36, R * 0.068, 0, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.34)';
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.translate(R * 0.34, R * 0.36);
      ctx.rotate(0.32);
      ctx.beginPath();
      ctx.ellipse(0, 0, R * 0.22, R * 0.05, 0, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.24)';
      ctx.fill();
      ctx.restore();
      dots(
        [[-0.82, 0.06], [-0.52, 0.4], [-0.14, 0.56], [0.24, 0.54], [0.58, 0.38], [0.86, 0.06]],
        0.04, 'rgba(126,84,18,0.32)'
      );
      // A faint ridge line just inside the inner curve.
      ctx.beginPath();
      ctx.moveTo(-R * 0.86, -R * 0.12);
      ctx.quadraticCurveTo(0, R * 0.48, R * 0.86, -R * 0.12);
      ctx.strokeStyle = 'rgba(255,255,255,0.2)';
      ctx.lineWidth = fine * 1.3;
      ctx.stroke();
      ctx.restore();
      // Brown stem nub at the left tip and dark blossom end at the right.
      ctx.beginPath();
      ctx.arc(-R * 1.13, -R * 0.56, R * 0.065, 0, TAU);
      ctx.fillStyle = '#7a5320';
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = fine;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(R * 1.13, -R * 0.56, R * 0.045, 0, TAU);
      ctx.fillStyle = '#5c3a17';
      ctx.fill();
      face(R * 0.37, 0.78);
      bananaPath();
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      ctx.stroke();

    } else if (def.id === 'peach') {
      circleBody(R);
      clipCircle(R);
      // Soft rosy blush on the lower right.
      const blush = ctx.createRadialGradient(R * 0.45, R * 0.35, R * 0.05, R * 0.45, R * 0.35, R * 0.75);
      blush.addColorStop(0, 'rgba(255,86,104,0.42)');
      blush.addColorStop(1, 'rgba(255,86,104,0)');
      ctx.fillStyle = blush;
      ctx.fillRect(-R, 0, R * 2, R);
      ctx.restore();
      // Cleft.
      ctx.beginPath();
      ctx.moveTo(-R * 0.06, -R * 0.92);
      ctx.bezierCurveTo(-R * 0.32, -R * 0.5, -R * 0.02, -R * 0.12, -R * 0.06, R * 0.3);
      ctx.strokeStyle = 'rgba(150,58,54,0.3)';
      ctx.lineWidth = R * 0.055;
      ctx.stroke();
      leaf(R * 0.06, -R * 0.88, R * 0.5, R * 0.22, -0.36, '#62b05d');
      stem(0, -R * 0.84, R * 0.02, -R * 1.0, R * 0.04, '#6f472b');
      highlight();
      face(R * 0.17);
      outlineCircle(R);

    } else if (def.id === 'orange') {
      circleBody(R);
      clipCircle(R);
      dots(
        [[-0.56, -0.34], [0.58, -0.3], [-0.7, 0.1], [0.7, 0.14], [-0.46, 0.58], [0.46, 0.58], [0, -0.72], [-0.18, 0.78], [0.24, 0.74], [0.3, -0.6], [-0.3, -0.58], [0.02, 0.48]],
        0.036, 'rgba(126,64,8,0.26)'
      );
      ctx.restore();
      leaf(R * 0.1, -R * 0.86, R * 0.52, R * 0.2, -0.3, '#58a857');
      stem(0, -R * 0.82, R * 0.06, -R * 1.0, R * 0.02, '#6f472b');
      highlight();
      face(R * 0.16);
      outlineCircle(R);

    } else if (def.id === 'apple') {
      circleBody(R);
      clipCircle(R);
      const shade = ctx.createRadialGradient(-R * 0.1, R * 0.2, R * 0.1, R * 0.2, R * 0.4, R * 0.9);
      shade.addColorStop(0, 'rgba(255,180,120,0.12)');
      shade.addColorStop(1, 'rgba(90,12,30,0.3)');
      ctx.fillStyle = shade;
      ctx.fillRect(-R, -R, R * 2, R * 2);
      ctx.restore();
      stem(0, -R * 0.82, R * 0.12, -R * 1.02, R * 0.08, '#5f3a26');
      leaf(R * 0.12, -R * 0.94, R * 0.52, R * 0.22, -0.3, '#62b05d');
      highlight();
      face(R * 0.17);
      outlineCircle(R);

    } else if (def.id === 'pear') {
      // Teardrop pear silhouette; collisions use the matching two-circle union in tiers.SHAPES.
      const pearPath = () => {
        ctx.beginPath();
        ctx.moveTo(0, -R * 0.92);
        ctx.bezierCurveTo(R * 0.38, -R * 0.92, R * 0.44, -R * 0.44, R * 0.6, -R * 0.12);
        ctx.bezierCurveTo(R * 0.9, R * 0.34, R * 0.62, R * 0.97, 0, R * 0.97);
        ctx.bezierCurveTo(-R * 0.62, R * 0.97, -R * 0.9, R * 0.34, -R * 0.6, -R * 0.12);
        ctx.bezierCurveTo(-R * 0.44, -R * 0.44, -R * 0.38, -R * 0.92, 0, -R * 0.92);
        ctx.closePath();
      };
      pearPath();
      ctx.fillStyle = bodyGradient(R);
      ctx.fill();
      ctx.save();
      pearPath();
      ctx.clip();
      dots(
        [[-0.5, -0.34], [0.46, -0.42], [-0.62, 0.16], [0.58, 0.2], [-0.3, 0.58], [0.34, 0.62], [0, 0.82], [-0.48, 0.44], [0.5, -0.1], [0.1, -0.56]],
        0.035, 'rgba(106,104,30,0.28)'
      );
      ctx.restore();
      stem(0, -R * 0.88, R * 0.1, -R * 1.04, R * 0.06, '#5f3a26');
      leaf(R * 0.1, -R * 0.98, R * 0.48, R * 0.2, -0.3, '#5fae5a');
      highlight();
      face(R * 0.34, 0.9);
      pearPath();
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      ctx.stroke();

    } else if (def.id === 'pineapple') {
      // Spiky crown behind the tall, blockish body.
      const hw = R * 0.58;
      const hh = R * 0.82;
      const corner = R * 0.28;
      const tips = [
        [-0.42, -0.74, -0.54, -1.0, -0.16, -0.8],
        [-0.22, -0.78, -0.2, -1.15, 0.0, -0.82],
        [-0.04, -0.8, 0.0, -1.25, 0.12, -0.82],
        [0.16, -0.78, 0.2, -1.15, 0.36, -0.78],
        [0.24, -0.74, 0.54, -1.0, 0.5, -0.74]
      ];
      for (let i = 0; i < tips.length; i++) {
        const t = tips[i];
        ctx.beginPath();
        ctx.moveTo(t[0] * R, t[1] * R);
        ctx.lineTo(t[2] * R, t[3] * R);
        ctx.lineTo(t[4] * R, t[5] * R);
        ctx.closePath();
        ctx.fillStyle = i % 2 ? '#3f8a4b' : '#57a85d';
        ctx.fill();
        ctx.strokeStyle = '#2c6138';
        ctx.lineWidth = fine;
        ctx.stroke();
      }
      roundRect(ctx, -hw, -hh, hw * 2, hh * 2, corner);
      ctx.fillStyle = bodyGradient(R);
      ctx.fill();
      ctx.save();
      roundRect(ctx, -hw, -hh, hw * 2, hh * 2, corner);
      ctx.clip();
      ctx.strokeStyle = 'rgba(114,70,12,0.36)';
      ctx.lineWidth = R * 0.042;
      const step = R * 0.3;
      for (let k = -7; k <= 7; k++) {
        const o = k * step;
        ctx.beginPath();
        ctx.moveTo(o - R * 1.2, -R * 1.4);
        ctx.lineTo(o + R * 1.2, R * 1.4);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(o + R * 1.2, -R * 1.4);
        ctx.lineTo(o - R * 1.2, R * 1.4);
        ctx.stroke();
      }
      // Small diamond eyes at the hatch intersections.
      dots(
        [[-0.3, -0.36], [0.3, -0.36], [0, -0.18], [-0.3, 0.18], [0.3, 0.18], [0, 0.36], [-0.3, 0.54], [0.3, 0.54]],
        0.042, 'rgba(120,72,12,0.34)'
      );
      ctx.restore();
      ctx.save();
      ctx.translate(-R * 0.27, -R * 0.46);
      ctx.rotate(-0.3);
      ctx.beginPath();
      ctx.ellipse(0, 0, R * 0.15, R * 0.065, 0, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.34)';
      ctx.fill();
      ctx.restore();
      face(R * 0.08, 0.92);
      roundRect(ctx, -hw, -hh, hw * 2, hh * 2, corner);
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      ctx.stroke();

    } else if (def.id === 'watermelon') {
      // Wide ellipse body: half-width 1.14R, half-height 0.84R.
      const rx = R * 1.14;
      const ry = R * 0.84;
      const melonPath = () => {
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
      };
      melonPath();
      ctx.fillStyle = bodyGradient(R);
      ctx.fill();
      ctx.save();
      melonPath();
      ctx.clip();
      // Curving dark stripes.
      for (const k of [-2, -1, 0, 1, 2]) {
        const bx = k * R * 0.34;
        ctx.beginPath();
        ctx.moveTo(bx, -ry * 1.08);
        ctx.bezierCurveTo(bx + R * 0.2, -ry * 0.42, bx - R * 0.18, ry * 0.42, bx, ry * 1.08);
        ctx.strokeStyle = 'rgba(18,74,42,0.72)';
        ctx.lineWidth = R * 0.105;
        ctx.stroke();
      }
      const sheen = ctx.createRadialGradient(-R * 0.35, -R * 0.4, R * 0.05, 0, 0, R * 1.25);
      sheen.addColorStop(0, 'rgba(255,255,255,0.22)');
      sheen.addColorStop(0.45, 'rgba(255,255,255,0)');
      sheen.addColorStop(1, 'rgba(9,45,28,0.28)');
      ctx.fillStyle = sheen;
      ctx.fillRect(-rx, -ry, rx * 2, ry * 2);
      ctx.restore();
      stem(R * 0.02, -ry * 0.9, R * 0.12, -ry * 1.08, R * 0.05, '#4f7f2d');
      leaf(R * 0.08, -ry * 0.97, R * 0.28, R * 0.11, -0.34, '#5fae5a');
      highlight();
      face(R * 0.14, 0.95);
      melonPath();
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      ctx.stroke();

    } else if (def.id === 'dragonfruit') {
      // Upright oval body (half-width 0.80R, half-height 0.92R) with leafy scales.
      const rx = R * 0.8;
      const ry = R * 0.92;
      const body = () => {
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
      };
      body();
      ctx.fillStyle = bodyGradient(R);
      ctx.fill();
      ctx.save();
      body();
      ctx.clip();
      const sheen = ctx.createRadialGradient(-R * 0.32, -R * 0.42, R * 0.05, 0, 0, R * 1.15);
      sheen.addColorStop(0, 'rgba(255,255,255,0.24)');
      sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
      sheen.addColorStop(1, 'rgba(76,8,40,0.3)');
      ctx.fillStyle = sheen;
      ctx.fillRect(-rx, -ry, rx * 2, ry * 2);
      dots(
        [[-0.46, -0.32], [0.48, -0.28], [-0.54, 0.16], [0.54, 0.2], [-0.32, 0.58], [0.34, 0.6], [0.04, -0.6], [-0.02, 0.72]],
        0.036, 'rgba(255,230,240,0.42)'
      );
      ctx.restore();
      body();
      ctx.strokeStyle = ink;
      ctx.lineWidth = lw;
      ctx.stroke();
      highlight();
      // Leafy scales with green tips around the rim. Side and bottom tips stay inside the
      // collision extents tolerance; the top bract is decorative (under 1.3R).
      const scaleLeaf = (px, py, len, wid, rot) => {
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rot);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(len * 0.45, -wid, len, 0);
        ctx.quadraticCurveTo(len * 0.45, wid, 0, 0);
        ctx.closePath();
        ctx.fillStyle = def.light;
        ctx.fill();
        ctx.strokeStyle = ink;
        ctx.lineWidth = fine;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(len * 0.62, 0);
        ctx.quadraticCurveTo(len * 0.84, -wid * 0.55, len, 0);
        ctx.quadraticCurveTo(len * 0.84, wid * 0.55, len * 0.62, 0);
        ctx.closePath();
        ctx.fillStyle = '#7ec850';
        ctx.fill();
        ctx.strokeStyle = '#3f7a2e';
        ctx.lineWidth = fine * 0.75;
        ctx.stroke();
        ctx.restore();
      };
      scaleLeaf(0, -R * 0.8, R * 0.44, R * 0.15, -Math.PI / 2);
      scaleLeaf(-R * 0.34, -R * 0.7, R * 0.38, R * 0.13, -Math.PI / 2 - 0.62);
      scaleLeaf(R * 0.34, -R * 0.7, R * 0.38, R * 0.13, -Math.PI / 2 + 0.62);
      scaleLeaf(-R * 0.62, -R * 0.18, R * 0.24, R * 0.11, -Math.PI + 0.36);
      scaleLeaf(R * 0.62, -R * 0.18, R * 0.24, R * 0.11, -0.36);
      scaleLeaf(-R * 0.64, R * 0.18, R * 0.22, R * 0.1, Math.PI - 0.36);
      scaleLeaf(R * 0.64, R * 0.18, R * 0.22, R * 0.1, 0.36);
      scaleLeaf(-R * 0.34, R * 0.72, R * 0.2, R * 0.1, Math.PI / 2 + 0.55);
      scaleLeaf(R * 0.34, R * 0.72, R * 0.2, R * 0.1, Math.PI / 2 - 0.55);
      scaleLeaf(0, R * 0.8, R * 0.16, R * 0.12, Math.PI / 2);
      face(R * 0.06, 0.95);

    } else {
      circleBody(R);
      highlight();
      face(R * 0.16);
      outlineCircle(R);
    }

    ctx.restore();
  }

  /** Special fuse/boss fruit art: dark plum berry with glowing cracks, flame crown and bright face. */
  function drawBossFruit(ctx, x, y, R, angle) {
    if (!(R > 0)) return;
    const ink = 'rgba(43,27,46,0.86)';
    ctx.save();
    ctx.translate(x, y);
    if (angle) ctx.rotate(angle);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Soft fiery aura.
    const aura = ctx.createRadialGradient(0, 0, R * 0.7, 0, 0, R * 1.32);
    aura.addColorStop(0, 'rgba(255,138,61,0.34)');
    aura.addColorStop(1, 'rgba(255,138,61,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, R * 1.32, 0, TAU);
    ctx.fill();

    // Flame tufts behind the top of the body (decorative, inside the 1.3R sprite cache).
    const tufts = [-0.72, -0.36, 0, 0.36, 0.72];
    for (let i = 0; i < tufts.length; i++) {
      const a = -Math.PI / 2 + tufts[i];
      const baseR = R * 0.92;
      const tipR = R * (1.2 - Math.abs(tufts[i]) * 0.07);
      const w = R * 0.16;
      const bx = Math.cos(a) * baseR;
      const by = Math.sin(a) * baseR;
      const tx = Math.cos(a) * tipR;
      const ty = Math.sin(a) * tipR;
      const px = -Math.sin(a) * w;
      const py = Math.cos(a) * w;
      ctx.beginPath();
      ctx.moveTo(bx + px, by + py);
      ctx.lineTo(tx, ty);
      ctx.lineTo(bx - px, by - py);
      ctx.closePath();
      ctx.fillStyle = i % 2 ? '#ff7a2f' : '#ffd23f';
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = R * 0.045;
      ctx.stroke();
    }

    // Dark plum body.
    const body = ctx.createRadialGradient(-R * 0.34, -R * 0.38, R * 0.06, 0, 0, R * 1.02);
    body.addColorStop(0, '#a85a9c');
    body.addColorStop(0.45, '#6a2f70');
    body.addColorStop(1, '#2c1536');
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TAU);
    ctx.fillStyle = body;
    ctx.fill();

    // Glowing fissures and rim clipped to the body.
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TAU);
    ctx.clip();
    const cracks = [
      [[-0.74, -0.08], [-0.44, 0.12], [-0.56, 0.42], [-0.22, 0.56]],
      [[0.72, 0.06], [0.44, -0.18], [0.52, -0.48], [0.24, -0.64]],
      [[0.12, 0.94], [0.05, 0.6], [0.3, 0.42]]
    ];
    for (const crack of cracks) {
      ctx.beginPath();
      ctx.moveTo(crack[0][0] * R, crack[0][1] * R);
      for (let k = 1; k < crack.length; k++) ctx.lineTo(crack[k][0] * R, crack[k][1] * R);
      ctx.strokeStyle = 'rgba(255,122,47,0.65)';
      ctx.lineWidth = R * 0.14;
      ctx.stroke();
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = R * 0.07;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.9, 0, TAU);
    ctx.strokeStyle = 'rgba(255,159,67,0.55)';
    ctx.lineWidth = R * 0.1;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-R * 0.36, -R * 0.42, R * 0.22, R * 0.1, -0.5, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fill();
    ctx.restore();

    // Bright face so it reads at small sizes.
    const ex = R * 0.3;
    const ey = -R * 0.02;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(side * ex, ey, R * 0.2, 0, TAU);
      ctx.fillStyle = '#ffe9a8';
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = R * 0.045;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(side * ex, ey + R * 0.02, R * 0.09, 0, TAU);
      ctx.fillStyle = '#2b1b2e';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(side * ex - R * 0.03, ey - R * 0.01, R * 0.028, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(0, R * 0.22, R * 0.2, 0.12 * Math.PI, 0.88 * Math.PI);
    ctx.strokeStyle = '#ffe9a8';
    ctx.lineWidth = R * 0.065;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TAU);
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(1.2, R * 0.055);
    ctx.stroke();
    ctx.restore();
  }

  function fitView(canvas) {
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);
    const dpr = Math.min(global.devicePixelRatio || 1, 2.5);
    const pw = Math.max(1, Math.round(cssW * dpr));
    const ph = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const availH = Math.max(1, cssH - WORLD_BOTTOM_MARGIN);
    const scale = Math.min(cssW / WORLD.W, availH / WORLD.H);
    return { cssW, cssH, dpr, pw, ph, scale, ox: (cssW - WORLD.W * scale) / 2, oy: (availH - WORLD.H * scale) / 2 };
  }

  function createRenderer(options) {
    const canvas = options && options.canvas;
    let view = { cssW: 1, cssH: 1, dpr: 1, scale: 1, ox: 0, oy: 0 };

    function resize() {
      view = fitView(canvas);
      return view;
    }

    function clientToWorldX(clientX) {
      if (!canvas) return WORLD.W / 2;
      const rect = canvas.getBoundingClientRect();
      return (clientX - rect.left - view.ox) / view.scale;
    }

    function drawBase(ctx, v) {
      const g = ctx.createLinearGradient(0, 0, 0, v.cssH);
      g.addColorStop(0, '#fbeed4');
      g.addColorStop(0.55, '#f8e5bf');
      g.addColorStop(1, '#f2d8aa');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, v.cssW, v.cssH);

      const sun = ctx.createRadialGradient(v.cssW * 0.5, v.cssH * 0.2, 4, v.cssW * 0.5, v.cssH * 0.2, v.cssW * 0.62);
      sun.addColorStop(0, 'rgba(255,252,226,0.6)');
      sun.addColorStop(1, 'rgba(255,252,226,0)');
      ctx.fillStyle = sun;
      ctx.fillRect(0, 0, v.cssW, v.cssH);

      // Polka-paper dots, positioned deterministically.
      const gap = 34;
      ctx.fillStyle = 'rgba(120,78,44,0.075)';
      let row = 0;
      for (let y = 14; y < v.cssH + gap; y += gap, row++) {
        for (let x = row % 2 ? 14 : 31; x < v.cssW + gap; x += gap) {
          ctx.beginPath();
          ctx.arc(x, y, 2.1, 0, TAU);
          ctx.fill();
        }
      }
    }

    function drawWorldBack(ctx) {
      const L = WORLD.LEFT;
      const R = WORLD.RIGHT;
      const TOP = WORLD.TOP_Y;
      const FLOOR = WORLD.FLOOR_Y;
      const wallTop = TOP - 12;

      // Decorative orchard leaves peeking outside the crate's top corners.
      ctx.save();
      ctx.globalAlpha = 0.3;
      for (const side of [-1, 1]) {
        const ox = side < 0 ? 0 : WORLD.W;
        ctx.save();
        ctx.translate(ox, 12);
        ctx.scale(side, 1);
        const leafPositions = [[8, 6, 0.55, 26, 9], [14, 28, 0.95, 24, 8], [4, 52, 0.3, 20, 7]];
        for (const [lx, ly, rot, len, wid] of leafPositions) {
          ctx.save();
          ctx.translate(lx, ly);
          ctx.rotate(rot);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(len * 0.55, -wid, len * 1.5, 0);
          ctx.quadraticCurveTo(len * 0.55, wid, 0, 0);
          ctx.closePath();
          ctx.fillStyle = '#4f9156';
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();
      }
      ctx.restore();

      // Crate shadow.
      roundRect(ctx, L - 24, wallTop - 6, (R - L) + 48, (FLOOR - wallTop) + 40, 22);
      ctx.fillStyle = 'rgba(43,27,46,0.15)';
      ctx.fill();

      // Inner back wall of the crate (floor to ceiling).
      const inner = ctx.createLinearGradient(0, TOP, 0, FLOOR);
      inner.addColorStop(0, '#efd3a0');
      inner.addColorStop(0.5, '#e5c28b');
      inner.addColorStop(1, '#d3a771');
      ctx.fillStyle = inner;
      ctx.fillRect(L, TOP - 2, R - L, FLOOR - TOP + 2);

      // Soft planks and grain inside the back wall.
      ctx.save();
      ctx.beginPath();
      ctx.rect(L, TOP - 2, R - L, FLOOR - TOP + 2);
      ctx.clip();
      ctx.strokeStyle = 'rgba(125,71,40,0.10)';
      ctx.lineWidth = 2;
      for (let i = 1; i <= 3; i++) {
        const x = L + ((R - L) * i) / 4;
        ctx.beginPath();
        ctx.moveTo(x, TOP);
        ctx.lineTo(x, FLOOR);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.11)';
      const grainSpan = FLOOR - TOP;
      for (let i = 0; i < 5; i++) {
        const x = L + 26 + (i % 4) * 92 + (i > 3 ? 44 : 0);
        const gy = TOP + 30 + ((i * 127) % Math.max(1, grainSpan - 190));
        ctx.beginPath();
        ctx.moveTo(x, gy);
        ctx.bezierCurveTo(x + 22, gy + 44, x - 16, gy + 86, x + 10, gy + 126);
        ctx.stroke();
      }
      // Inner shadow at the sides.
      const sideShadeL = ctx.createLinearGradient(L, 0, L + 30, 0);
      sideShadeL.addColorStop(0, 'rgba(66,34,20,0.22)');
      sideShadeL.addColorStop(1, 'rgba(66,34,20,0)');
      ctx.fillStyle = sideShadeL;
      ctx.fillRect(L, TOP - 2, 30, FLOOR - TOP + 2);
      const sideShadeR = ctx.createLinearGradient(R - 30, 0, R, 0);
      sideShadeR.addColorStop(0, 'rgba(66,34,20,0)');
      sideShadeR.addColorStop(1, 'rgba(66,34,20,0.22)');
      ctx.fillStyle = sideShadeR;
      ctx.fillRect(R - 30, TOP - 2, 30, FLOOR - TOP + 2);
      ctx.restore();

      // Side walls run the full height so fruit can tumble above the rot line.
      const wallHeight = FLOOR - wallTop + 24;
      for (const side of [-1, 1]) {
        const wx = side < 0 ? L - 22 : R;
        const g = ctx.createLinearGradient(wx, 0, wx + 22, 0);
        if (side < 0) {
          g.addColorStop(0, '#e2a766');
          g.addColorStop(0.45, '#c17c43');
          g.addColorStop(1, '#95552d');
        } else {
          g.addColorStop(0, '#95552d');
          g.addColorStop(0.55, '#c17c43');
          g.addColorStop(1, '#e2a766');
        }
        roundRect(ctx, wx, wallTop, 22, wallHeight, 8);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = 'rgba(43,27,46,0.55)';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        // seams and nails
        ctx.strokeStyle = 'rgba(43,27,46,0.25)';
        ctx.lineWidth = 1.6;
        for (let i = 1; i <= 5; i++) {
          const y = wallTop + (wallHeight * i) / 6;
          ctx.beginPath();
          ctx.moveTo(wx + 2, y);
          ctx.lineTo(wx + 20, y);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(side < 0 ? wx + 6 : wx + 16, y + 9, 1.8, 0, TAU);
          ctx.fillStyle = 'rgba(62,32,20,0.6)';
          ctx.fill();
        }
        // edge highlight
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        const hx = side < 0 ? wx + 4 : wx + 18;
        ctx.moveTo(hx, wallTop + 10);
        ctx.lineTo(hx, FLOOR - 4);
        ctx.stroke();
      }

      // Top lid beam closes the crate above the danger headroom.
      const lidY = wallTop - 6;
      const lidG = ctx.createLinearGradient(0, lidY, 0, lidY + 20);
      lidG.addColorStop(0, '#f3bd7b');
      lidG.addColorStop(0.5, '#d18d51');
      lidG.addColorStop(1, '#a9663a');
      roundRect(ctx, L - 26, lidY, (R - L) + 52, 20, 7);
      ctx.fillStyle = lidG;
      ctx.fill();
      ctx.strokeStyle = 'rgba(43,27,46,0.58)';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(L - 16, lidY + 4.5);
      ctx.lineTo(R + 16, lidY + 4.5);
      ctx.stroke();
      for (const sx of [L + 4, (L + R) / 2, R - 4]) {
        ctx.beginPath();
        ctx.arc(sx, lidY + 11, 2.4, 0, TAU);
        ctx.fillStyle = 'rgba(72,38,22,0.6)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(sx - 0.7, lidY + 10.3, 0.8, 0, TAU);
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fill();
      }

      // Floor beam.
      const floorG = ctx.createLinearGradient(0, FLOOR, 0, FLOOR + 28);
      floorG.addColorStop(0, '#db9b5a');
      floorG.addColorStop(0.5, '#b8733e');
      floorG.addColorStop(1, '#8e502b');
      roundRect(ctx, L - 22, FLOOR, (R - L) + 44, 28, [6, 6, 12, 12]);
      ctx.fillStyle = floorG;
      ctx.fill();
      ctx.strokeStyle = 'rgba(43,27,46,0.55)';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.26)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(L - 12, FLOOR + 4);
      ctx.lineTo(R + 12, FLOOR + 4);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(43,27,46,0.22)';
      ctx.lineWidth = 1.5;
      for (const sx of [L + 74, L + 182, L + 290]) {
        ctx.beginPath();
        ctx.moveTo(sx, FLOOR + 3);
        ctx.lineTo(sx, FLOOR + 25);
        ctx.stroke();
      }
      ctx.font = `900 12px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(43,27,46,0.38)';
      ctx.fillText('F R U I T   J U M B L E', (L + R) / 2, FLOOR + 17);

      // The rot line is hidden during normal play; it only appears during the danger warning.
    }

    /** Pulsing red wash behind the fruit when the danger presentation is active. */
    function drawDangerWash(ctx, state, opts) {
      const danger = state.status === 'playing' && state.overfillTimer >= DANGER_VISIBLE_AFTER;
      if (!danger) return;
      const reduced = !!(opts && opts.reducedMotion);
      const time = state.time || 0;
      const L = WORLD.LEFT;
      const R = WORLD.RIGHT;
      const RIM = WORLD.RIM_Y;
      const pulse = reduced ? 1 : 0.65 + 0.35 * Math.sin(time * 9);
      const band = ctx.createLinearGradient(0, RIM - 32, 0, RIM + 32);
      band.addColorStop(0, 'rgba(255,90,72,0)');
      band.addColorStop(0.5, `rgba(255,90,72,${0.16 * pulse})`);
      band.addColorStop(1, 'rgba(255,90,72,0)');
      ctx.fillStyle = band;
      ctx.fillRect(L, RIM - 32, R - L, 64);
    }

    function drawDangerLine(ctx, state, opts) {
      const L = WORLD.LEFT;
      const R = WORLD.RIGHT;
      const RIM = WORLD.RIM_Y;
      const danger = state.status === 'playing' && state.overfillTimer >= DANGER_VISIBLE_AFTER;
      // No permanent line across the crate; the rot line appears only while the warning is live.
      if (!danger) return;
      const reduced = !!(opts && opts.reducedMotion);
      const time = state.time || 0;
      const pulse = reduced ? 1 : 0.78 + 0.22 * Math.sin(time * 9);

      ctx.save();
      ctx.setLineDash([12, 9]);
      ctx.lineDashOffset = !reduced ? -((time * 34) % 21) : 0;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(L + 4, RIM);
      ctx.lineTo(R - 4, RIM);
      ctx.strokeStyle = `rgba(255,90,72,${0.45 * pulse})`;
      ctx.lineWidth = 9;
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,86,68,${0.95 * pulse})`;
      ctx.lineWidth = 4.4;
      ctx.stroke();
      ctx.restore();
    }

    // ---------- cached static scene + fruit sprites ----------
    // The paper/bin/rails never change during a game, and each fruit tier is static art.
    // Caching them in offscreen canvases avoids rebuilding hundreds of dots/gradients/paths per frame.
    const spriteCache = new Map();
    let sceneCache = null;
    let baseCache = null;

    function getBaseCanvas(v) {
      const key = `${v.pw}x${v.ph}|${v.dpr.toFixed(3)}|${v.cssW.toFixed(2)}x${v.cssH.toFixed(2)}`;
      if (baseCache && baseCache.key === key) return baseCache.canvas;
      const off = document.createElement('canvas');
      off.width = v.pw;
      off.height = v.ph;
      const octx = off.getContext('2d');
      octx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
      drawBase(octx, v);
      baseCache = { key, canvas: off };
      return off;
    }

    function getSceneCanvas(v) {
      const key = `${v.pw}x${v.ph}|${v.dpr.toFixed(3)}|${v.cssW.toFixed(2)}x${v.cssH.toFixed(2)}|${v.scale.toFixed(5)}|${v.ox.toFixed(2)}|${v.oy.toFixed(2)}`;
      if (sceneCache && sceneCache.key === key) return sceneCache.canvas;
      if (sceneCache) spriteCache.clear();
      const off = document.createElement('canvas');
      off.width = v.pw;
      off.height = v.ph;
      const octx = off.getContext('2d');
      octx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
      drawBase(octx, v);
      octx.setTransform(v.dpr * v.scale, 0, 0, v.dpr * v.scale, v.dpr * v.ox, v.dpr * v.oy);
      drawWorldBack(octx);
      sceneCache = { key, canvas: off };
      return off;
    }

    function getFruitSprite(tierIndex, v) {
      const def = tiers.LIST[tierIndex];
      const radiusPx = Math.round(def.r * v.dpr * v.scale * 10) / 10;
      const key = `${tierIndex}:${radiusPx}`;
      let sprite = spriteCache.get(key);
      if (sprite) return sprite;
      if (spriteCache.size >= 48) spriteCache.clear();
      const baseR = Math.max(1.5, radiusPx);
      const scale = baseR / def.r;
      // 1.30R + padding leaves room for stems, leaves and the pineapple crown at every DPR/zoom.
      const size = Math.ceil(baseR * 2.6) + 2;
      const off = document.createElement('canvas');
      off.width = size;
      off.height = size;
      const octx = off.getContext('2d');
      octx.translate(size / 2, size / 2);
      octx.scale(scale, scale);
      drawFruit(octx, tierIndex, 0, 0, def.r, 0);
      sprite = { canvas: off, halfWorld: size / 2 / scale };
      spriteCache.set(key, sprite);
      return sprite;
    }

    function getBossSprite(v) {
      const def = tiers.LIST[CONFIG.BOSS_TIER];
      const radiusPx = Math.round(def.r * v.dpr * v.scale * 10) / 10;
      const key = `boss:${radiusPx}`;
      let sprite = spriteCache.get(key);
      if (sprite) return sprite;
      if (spriteCache.size >= 48) spriteCache.clear();
      const baseR = Math.max(1.5, radiusPx);
      const scale = baseR / def.r;
      const size = Math.ceil(baseR * 2.9) + 2;
      const off = document.createElement('canvas');
      off.width = size;
      off.height = size;
      const octx = off.getContext('2d');
      octx.translate(size / 2, size / 2);
      octx.scale(scale, scale);
      drawBossFruit(octx, 0, 0, def.r, 0);
      sprite = { canvas: off, halfWorld: size / 2 / scale };
      spriteCache.set(key, sprite);
      return sprite;
    }

    function drawBossSpriteFast(ctx, x, y, angle, v, scale) {
      const sprite = getBossSprite(v);
      ctx.save();
      ctx.translate(x, y);
      if (angle) ctx.rotate(angle);
      if (scale && scale !== 1) ctx.scale(scale, scale);
      ctx.drawImage(sprite.canvas, -sprite.halfWorld, -sprite.halfWorld, sprite.halfWorld * 2, sprite.halfWorld * 2);
      ctx.restore();
    }

    function drawFruitFast(ctx, tierIndex, x, y, radius, angle, v, scale) {
      const def = tiers.LIST[tierIndex];
      const k = scale || 1;
      if (!def || Math.abs(radius - def.r) > 1e-6) {
        drawFruit(ctx, tierIndex, x, y, radius * k, angle);
        return;
      }
      const sprite = getFruitSprite(tierIndex, v);
      ctx.save();
      ctx.translate(x, y);
      if (angle) ctx.rotate(angle);
      if (k !== 1) ctx.scale(k, k);
      ctx.drawImage(sprite.canvas, -sprite.halfWorld, -sprite.halfWorld, sprite.halfWorld * 2, sprite.halfWorld * 2);
      ctx.restore();
    }

    const orderedBodies = [];

    function render(state, opts) {
      const options = opts || {};
      if (!canvas) return;
      view = fitView(canvas);
      const ctx = canvas.getContext('2d');
      const fx = options.fx;
      const shake = fx && fx.getShake ? fx.getShake() : { x: 0, y: 0 };
      const scene = getSceneCanvas(view);
      const deviceScale = view.dpr * view.scale;
      const sx = Math.round(shake.x * deviceScale);
      const sy = Math.round(shake.y * deviceScale);

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (sx !== 0 || sy !== 0) {
        // Static paper underneath fills any sliver exposed by the shifted scene.
        ctx.drawImage(getBaseCanvas(view), 0, 0);
        ctx.drawImage(scene, sx, sy);
      } else {
        ctx.drawImage(scene, 0, 0);
      }

      ctx.setTransform(deviceScale, 0, 0, deviceScale, view.dpr * view.ox, view.dpr * view.oy);
      ctx.save();
      if (shake.x || shake.y) ctx.translate(shake.x, shake.y);
      drawDangerWash(ctx, state, options);

      // Draw larger fruit behind smaller ones for a tidier pile (reuse scratch array).
      orderedBodies.length = 0;
      for (let i = 0; i < state.bodies.length; i++) orderedBodies.push(state.bodies[i]);
      orderedBodies.sort((a, b) => b.r - a.r || a.id - b.id);
      for (let i = 0; i < orderedBodies.length; i++) {
        const b = orderedBodies[i];
        const pop = fx && fx.getPopScale ? fx.getPopScale(b.id) : 1;
        if (b.boss) drawBossSpriteFast(ctx, b.x, b.y, b.angle, view, pop);
        else drawFruitFast(ctx, b.tier, b.x, b.y, b.r, b.angle, view, pop);
      }
      drawDangerLine(ctx, state, options);
      if (fx && fx.draw) fx.draw(ctx);
      ctx.restore();
    }

    function drawPreview(previewCanvas, tierIndex) {
      if (!previewCanvas) return;
      const rect = previewCanvas.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const dpr = Math.min(global.devicePixelRatio || 1, 2.5);
      const pw = Math.round(rect.width * dpr);
      const ph = Math.round(rect.height * dpr);
      if (previewCanvas.width !== pw || previewCanvas.height !== ph) {
        previewCanvas.width = pw;
        previewCanvas.height = ph;
      }
      const ctx = previewCanvas.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pw, ph);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const radius = Math.min(rect.width, rect.height) * 0.385;
      drawFruit(ctx, tierIndex, rect.width / 2, rect.height / 2 + radius * 0.06, radius, 0);
    }

    function drawBossPreview(previewCanvas) {
      if (!previewCanvas) return;
      const rect = previewCanvas.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const dpr = Math.min(global.devicePixelRatio || 1, 2.5);
      const pw = Math.round(rect.width * dpr);
      const ph = Math.round(rect.height * dpr);
      if (previewCanvas.width !== pw || previewCanvas.height !== ph) {
        previewCanvas.width = pw;
        previewCanvas.height = ph;
      }
      const ctx = previewCanvas.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pw, ph);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const radius = Math.min(rect.width, rect.height) * 0.36;
      drawBossFruit(ctx, rect.width / 2, rect.height / 2 + radius * 0.06, radius, 0);
    }

    function drawLadder(ladderCanvas) {
      if (!ladderCanvas) return;
      const rect = ladderCanvas.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const dpr = Math.min(global.devicePixelRatio || 1, 2.5);
      const pw = Math.round(rect.width * dpr);
      const ph = Math.round(rect.height * dpr);
      if (ladderCanvas.width !== pw || ladderCanvas.height !== ph) {
        ladderCanvas.width = pw;
        ladderCanvas.height = ph;
      }
      const ctx = ladderCanvas.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pw, ph);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const w = rect.width;
      const h = rect.height;
      const n = tiers.LIST.length;
      const minR = tiers.LIST[0].r;
      const maxR = tiers.LIST[n - 1].r;
      const raw = tiers.LIST.map((t) => 4.4 + ((t.r - minR) / (maxR - minR)) * 9.2);
      const gaps = 2;
      const rawDiam = raw.reduce((sum, r) => sum + r * 2, 0);
      const scale = Math.min(1.16, Math.max(0.58, (w - 8 - gaps * (n - 1)) / rawDiam));
      const radii = raw.map((r) => r * scale);
      const total = radii.reduce((sum, r) => sum + r * 2, 0);
      const gap = n > 1 ? (w - 8 - total) / (n - 1) : 0;
      const cy = h / 2 + 0.5;
      let x = 4;
      for (let i = 0; i < n; i++) {
        x += radii[i];
        drawFruit(ctx, i, x, cy, radii[i], 0);
        x += radii[i] + gap;
      }
    }

    return Object.freeze({ resize, render, drawPreview, drawBossPreview, drawLadder, clientToWorldX, drawFruit, getView: () => view });
  }

  FJ.render = Object.freeze({ createRenderer, drawFruit, DANGER_VISIBLE_AFTER, WORLD_BOTTOM_MARGIN });
})(globalThis);
