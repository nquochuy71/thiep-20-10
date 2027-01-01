import {
  BALL_RADIUS,
  CORNER_RADIUS,
  getGoalEdge,
  getPaddleWorldPose,
  PADDLE_HALF_THICK,
  PLAYER_THEMES,
  WORLD_HALF,
} from './engine.js';

export function createBounceRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const trail = []; // { x, y, colorSeat }
  const rings = []; // { x, y, r, life, color }
  const sparks = []; // { x, y, vx, vy, life, size, color }
  const floaters = []; // { x, y, life, text, color }
  let shake = 0;
  let cssSize = 400;
  let dpr = 1;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    cssSize = Math.round(rect.width);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.round(cssSize * dpr);
    if (canvas.width !== px || canvas.height !== px) {
      canvas.width = px;
      canvas.height = px;
    }
  }

  function clearFx() {
    trail.length = 0;
    rings.length = 0;
    sparks.length = 0;
    floaters.length = 0;
    shake = 0;
  }

  function addTrailPoint(x, y, colorSeat) {
    trail.push({ x, y, colorSeat });
    if (trail.length > 18) trail.shift();
  }

  function addHitFx(x, y, seat) {
    const theme = PLAYER_THEMES[seat] ?? PLAYER_THEMES[0];
    rings.push({ x, y, r: BALL_RADIUS + 6, life: 1, color: theme.main });
    rings.push({ x, y, r: BALL_RADIUS + 18, life: 0.8, color: theme.light });
    if (!reducedMotion.matches) {
      shake = Math.min(8, shake + 4);
      for (let i = 0; i < 12; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 120 + Math.random() * 210;
        sparks.push({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          life: 1,
          size: 4 + Math.random() * 4.5,
          color: i % 3 === 0 ? '#ffffff' : theme.light,
        });
      }
      if (sparks.length > 260) sparks.splice(0, sparks.length - 260);
    }
  }

  function addWallFx(x, y) {
    rings.push({ x, y, r: 10, life: 0.65, color: '#64748b' });
  }

  function addGoalFireworks(x, y, scorerSeat, concededSeat) {
    const theme = scorerSeat !== null && scorerSeat !== undefined
      ? (PLAYER_THEMES[scorerSeat] ?? PLAYER_THEMES[0])
      : null;
    const palette = theme
      ? [theme.main, theme.light, '#fde047', '#ffffff']
      : ['#cbd5e1', '#94a3b8', '#fde047', '#ffffff'];

    if (!reducedMotion.matches) {
      shake = 12;
      // Multi-ring celebratory color firework burst inward from the goal point
      const dirX = -x;
      const dirY = -y;
      const baseAngle = Math.atan2(dirY, dirX);
      for (let i = 0; i < 42; i++) {
        const spread = (Math.random() - 0.5) * 2.1;
        const angle = baseAngle + spread;
        const speed = 150 + Math.random() * 340;
        sparks.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 1.25 + Math.random() * 0.45,
          size: 5 + Math.random() * 6,
          color: palette[i % palette.length],
        });
      }
      rings.push({ x, y, r: 18, life: 1.2, color: theme ? theme.main : '#e2e8f0' });
    }

    if (scorerSeat !== null && scorerSeat !== undefined) {
      floaters.push({ x: x * 0.68, y: y * 0.68, life: 1.35, text: '+1!', color: theme.dark });
    }
    const cTheme = PLAYER_THEMES[concededSeat] ?? PLAYER_THEMES[0];
    floaters.push({ x: x * 0.85, y: y * 0.85, life: 1.35, text: '−1', color: cTheme.main });
  }

  function drawArena(arena, paddles, mySeat) {
    // Base polygon floor
    ctx.save();
    ctx.beginPath();
    arena.vertices.forEach((v, i) => {
      if (i === 0) ctx.moveTo(v.x, v.y);
      else ctx.lineTo(v.x, v.y);
    });
    ctx.closePath();
    ctx.fillStyle = '#f8fafc';
    ctx.fill();

    ctx.clip();

    // Subtle concentric arena courts
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.06)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 120, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 260, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.09)';
    ctx.fill();

    // Tinted player defense zones ("trong phạm vi mình")
    for (const edge of arena.goalEdges) {
      const theme = PLAYER_THEMES[edge.seat] ?? PLAYER_THEMES[0];
      const isSelf = edge.seat === mySeat;
      ctx.save();
      ctx.fillStyle = theme.soft;
      ctx.globalAlpha = isSelf ? 1 : 0.6;
      ctx.beginPath();
      ctx.moveTo(edge.a.x, edge.a.y);
      ctx.lineTo(edge.b.x, edge.b.y);
      ctx.lineTo(edge.b.x + edge.inward.x * arena.zoneDepth, edge.b.y + edge.inward.y * arena.zoneDepth);
      ctx.lineTo(edge.a.x + edge.inward.x * arena.zoneDepth, edge.a.y + edge.inward.y * arena.zoneDepth);
      ctx.closePath();
      ctx.fill();

      // Inner defense boundary line
      ctx.strokeStyle = theme.main;
      ctx.globalAlpha = isSelf ? 0.52 : 0.25;
      ctx.lineWidth = isSelf ? 4 : 2.5;
      ctx.setLineDash([14, 10]);
      ctx.beginPath();
      ctx.moveTo(edge.a.x + edge.inward.x * arena.zoneDepth, edge.a.y + edge.inward.y * arena.zoneDepth);
      ctx.lineTo(edge.b.x + edge.inward.x * arena.zoneDepth, edge.b.y + edge.inward.y * arena.zoneDepth);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // Solid side walls (2-player rectangle)
    ctx.save();
    ctx.lineCap = 'round';
    for (const wall of arena.wallEdges) {
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(wall.a.x, wall.a.y);
      ctx.lineTo(wall.b.x, wall.b.y);
      ctx.stroke();

      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(wall.a.x, wall.a.y);
      ctx.lineTo(wall.b.x, wall.b.y);
      ctx.stroke();
    }

    // Color-coded goal edges + subtle "BẠN" chevron beneath local player's edge
    for (const edge of arena.goalEdges) {
      const theme = PLAYER_THEMES[edge.seat] ?? PLAYER_THEMES[0];
      const isSelf = edge.seat === mySeat;
      ctx.strokeStyle = theme.main;
      ctx.lineWidth = isSelf ? 16 : 11;
      ctx.beginPath();
      ctx.moveTo(edge.a.x, edge.a.y);
      ctx.lineTo(edge.b.x, edge.b.y);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.52;
      ctx.lineWidth = 3;
      ctx.setLineDash([16, 14]);
      ctx.beginPath();
      ctx.moveTo(edge.a.x, edge.a.y);
      ctx.lineTo(edge.b.x, edge.b.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);

      if (isSelf) {
        const bx = edge.mid.x + edge.normal.x * 30;
        const by = edge.mid.y + edge.normal.y * 30;
        const angle = Math.atan2(edge.inward.y, edge.inward.x);
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(angle);
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.moveTo(12, 0);
        ctx.lineTo(-9, -11);
        ctx.lineTo(-5, 0);
        ctx.lineTo(-9, 11);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // Rounded corner pegs (3P triangle & 4P square)
    if (arena.cornerPegs) {
      for (const v of arena.vertices) {
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(v.x, v.y, CORNER_RADIUS, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.arc(v.x - 4, v.y - 4, CORNER_RADIUS * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // Draw player paddles — strictly fixed at player's controlled position (no recoil jump on hit)
    for (const paddle of paddles.values()) {
      const pose = getPaddleWorldPose(arena, paddle);
      const theme = PLAYER_THEMES[paddle.seat] ?? PLAYER_THEMES[0];
      const isSelf = paddle.seat === mySeat;
      const angle = Math.atan2(pose.edge.tangent.y, pose.edge.tangent.x);
      const flash = Math.max(0, paddle.hitFlash ?? 0);
      const cornerR = Math.min(7, PADDLE_HALF_THICK);

      ctx.save();
      ctx.translate(pose.x, pose.y);
      ctx.rotate(angle);

      // Highlight bloom on collision (paddle itself stays steady)
      if (flash > 0.01) {
        ctx.save();
        ctx.globalAlpha = flash * 0.72;
        ctx.fillStyle = theme.light;
        roundRect(
          ctx,
          -arena.paddleHalfWidth - 8 * flash,
          -PADDLE_HALF_THICK - 8 * flash,
          (arena.paddleHalfWidth + 8 * flash) * 2,
          (PADDLE_HALF_THICK + 8 * flash) * 2,
          cornerR + 6
        );
        ctx.fill();
        ctx.restore();
      }

      // Shadow
      ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
      roundRect(
        ctx,
        -arena.paddleHalfWidth,
        -PADDLE_HALF_THICK + 5,
        arena.paddleHalfWidth * 2,
        PADDLE_HALF_THICK * 2,
        cornerR
      );
      ctx.fill();

      // Main paddle body (crisp flat-capped corners matching exact collision ends)
      ctx.fillStyle = flash > 0.35 ? '#ffffff' : theme.main;
      ctx.strokeStyle = isSelf ? '#0f172a' : theme.dark;
      ctx.lineWidth = isSelf ? 4.5 : 3;
      roundRect(
        ctx,
        -arena.paddleHalfWidth,
        -PADDLE_HALF_THICK,
        arena.paddleHalfWidth * 2,
        PADDLE_HALF_THICK * 2,
        cornerR
      );
      ctx.fill();
      ctx.stroke();

      // Inner gloss bar
      ctx.fillStyle = flash > 0.2 ? theme.light : 'rgba(255, 255, 255, 0.52)';
      roundRect(
        ctx,
        -arena.paddleHalfWidth + 10,
        -5,
        (arena.paddleHalfWidth - 10) * 2,
        6,
        3
      );
      ctx.fill();

      ctx.restore();
    }
  }

  function drawBallAndTrail(ball, nowSec) {
    // Soft tapering color motion trail
    if (trail.length > 1) {
      for (let i = 0; i < trail.length; i++) {
        const pt = trail[i];
        const t = (i + 1) / trail.length;
        const theme = PLAYER_THEMES[pt.colorSeat] ?? PLAYER_THEMES[0];
        ctx.save();
        ctx.fillStyle = `rgba(${theme.trail}, ${(t * 0.42).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, BALL_RADIUS * (0.28 + 0.68 * t), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    const theme = PLAYER_THEMES[ball.colorSeat] ?? PLAYER_THEMES[0];
    ctx.save();
    ctx.translate(ball.x, ball.y);

    // Waiting-to-serve beacon ring
    if (ball.waitingServe) {
      const pulse = reducedMotion.matches ? 1 : 1 + Math.sin(nowSec * 6.5) * 0.16;
      ctx.strokeStyle = theme.main;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, BALL_RADIUS * 1.45 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    const visR = BALL_RADIUS + 2;
    // Soft halo in current ball owner's color
    ctx.fillStyle = `rgba(${theme.trail}, 0.28)`;
    ctx.beginPath();
    ctx.arc(0, 0, visR + 7, 0, Math.PI * 2);
    ctx.fill();

    // Ball body
    ctx.fillStyle = theme.main;
    ctx.strokeStyle = theme.dark;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, visR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Gloss specular dot
    ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
    ctx.beginPath();
    ctx.ellipse(-5.5, -5.5, 6, 4.5, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawEffects(dtSec, cameraAngle) {
    // Expanding impact rings
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.life -= dtSec * 3.1;
      r.r += dtSec * 195;
      if (r.life <= 0) {
        rings.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = Math.max(0, r.life * 0.85);
      ctx.lineWidth = 7 * Math.min(1, r.life);
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Sparks / color fireworks
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.life -= dtSec * 1.45;
      if (s.life <= 0) {
        sparks.splice(i, 1);
        continue;
      }
      s.x += s.vx * dtSec;
      s.y += s.vy * dtSec;
      s.vx *= 0.94;
      s.vy *= 0.94;
      ctx.save();
      ctx.globalAlpha = Math.min(1, Math.max(0, s.life));
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size * Math.min(1, s.life * 0.9 + 0.1), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Upright floating score popups (+1! / -1) counter-rotated to camera
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i];
      f.life -= dtSec * 0.95;
      if (f.life <= 0) {
        floaters.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(-cameraAngle);
      ctx.translate(0, -(1.35 - f.life) * 34);
      ctx.globalAlpha = Math.min(1, Math.max(0, f.life * 1.4));
      ctx.font = '800 44px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, 0, 0);
      ctx.restore();
    }
  }

  function render({ arena, paddles, ball, mySeat, dtSec, nowSec }) {
    if (!ctx) return;
    resize();
    const camAngle = mySeat !== null && mySeat !== undefined
      ? getGoalEdge(arena, mySeat).cameraAngle
      : 0;

    if (shake > 0.1) shake = Math.max(0, shake - dtSec * 38);
    else shake = 0;

    const sx = shake && !reducedMotion.matches ? (Math.random() - 0.5) * shake : 0;
    const sy = shake && !reducedMotion.matches ? (Math.random() - 0.5) * shake : 0;

    const px = cssSize * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, px);

    // Tight per-shape fit so 2P/3P/4P fill phone screens generously without clipping
    const span = arena.capacity === 2 ? WORLD_HALF * 1.98 : arena.capacity === 3 ? WORLD_HALF * 2.12 : WORLD_HALF * 1.94;
    const scale = px / span;
    ctx.save();
    ctx.translate(px / 2 + sx * dpr, px / 2 + sy * dpr);
    ctx.scale(scale, scale);
    ctx.rotate(camAngle);
    if (arena.capacity === 3) {
      // Shift triangle slightly down so centroid feels optically balanced inside the square
      ctx.translate(0, 42);
    }

    drawArena(arena, paddles, mySeat);
    drawBallAndTrail(ball, nowSec);
    drawEffects(dtSec, camAngle);

    ctx.restore();
  }

  return {
    resize,
    render,
    addTrailPoint,
    addHitFx,
    addWallFx,
    addGoalFireworks,
    clearFx,
  };
}

function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}
