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
  const trail = []; // { x, y, colorSeat, age }
  const rings = []; // { x, y, r, life, color }
  const sparks = []; // { x, y, vx, vy, life, size, color }
  const floaters = []; // { x, y, life, text, color }
  let shake = 0;
  let cssSize = 400;
  let dpr = 1;
  let staticCanvas = null;
  let staticKey = '';

  function resize() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    const nextCss = Math.round(rect.width);
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.round(nextCss * nextDpr);
    if (nextCss === cssSize && nextDpr === dpr && canvas.width === px && canvas.height === px) return;
    cssSize = nextCss;
    dpr = nextDpr;
    canvas.width = px;
    canvas.height = px;
    staticKey = '';
  }

  function clearTrail() {
    trail.length = 0;
  }

  function clearFx() {
    trail.length = 0;
    rings.length = 0;
    sparks.length = 0;
    floaters.length = 0;
    shake = 0;
  }

  function addTrailPoint(x, y, colorSeat) {
    const last = trail[trail.length - 1];
    if (last && Math.hypot(x - last.x, y - last.y) < 5) return;
    trail.push({ x, y, colorSeat, age: 0 });
    if (trail.length > 14) trail.shift();
  }

  function addHitFx(x, y, seat) {
    const theme = PLAYER_THEMES[seat] ?? PLAYER_THEMES[0];
    rings.push({ x, y, r: BALL_RADIUS + 6, life: 1, color: theme.main });
    rings.push({ x, y, r: BALL_RADIUS + 18, life: 0.78, color: theme.light });
    if (!reducedMotion.matches) {
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 120 + Math.random() * 195;
        sparks.push({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          life: 0.9,
          size: 3.8 + Math.random() * 4,
          color: i % 3 === 0 ? '#ffffff' : theme.light,
        });
      }
      if (sparks.length > 220) sparks.splice(0, sparks.length - 220);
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

  function buildStaticArena(arena, mySeat, px, scale, camAngle) {
    if (!staticCanvas) staticCanvas = document.createElement('canvas');
    staticCanvas.width = px;
    staticCanvas.height = px;
    const g = staticCanvas.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, px, px);
    g.translate(px / 2, px / 2);
    g.scale(scale, scale);
    g.rotate(camAngle);

    // Crisp lit arena court floor (full circle for 3P, polygon for 2P/4P)
    g.save();
    g.beginPath();
    if (arena.isCircle) {
      g.arc(0, 0, arena.circleRadius, 0, Math.PI * 2);
    } else {
      arena.vertices.forEach((v, i) => {
        if (i === 0) g.moveTo(v.x, v.y);
        else g.lineTo(v.x, v.y);
      });
      g.closePath();
    }
    const floorGrad = g.createRadialGradient(0, 0, 24, 0, 0, arena.isCircle ? arena.circleRadius : 560);
    floorGrad.addColorStop(0, '#ffffff');
    floorGrad.addColorStop(0.68, '#f8fafc');
    floorGrad.addColorStop(1, '#eef2f7');
    g.fillStyle = floorGrad;
    g.fill();
    g.clip();

    // Subtle concentric arena courts & center emblem
    g.strokeStyle = 'rgba(15, 23, 42, 0.065)';
    g.lineWidth = 3.5;
    g.beginPath();
    g.arc(0, 0, 120, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(0, 0, arena.isCircle ? 250 : 268, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(0, 0, 11, 0, Math.PI * 2);
    g.fillStyle = 'rgba(15, 23, 42, 0.1)';
    g.fill();

    // Tinted non-overlapping player defense zones ("trong phạm vi mình")
    // 3P: 3 equal 120° annular sectors; 4P: 4 crisp 45°-mitered trapezoids (zero overlapping corners!)
    for (const edge of arena.goalEdges) {
      const theme = PLAYER_THEMES[edge.seat] ?? PLAYER_THEMES[0];
      const isSelf = edge.seat === mySeat;
      g.save();
      g.fillStyle = theme.soft;
      g.globalAlpha = isSelf ? 1.15 : 0.62;
      if (arena.isCircle) {
        const innerR = arena.circleRadius - arena.zoneDepth;
        g.beginPath();
        g.arc(0, 0, arena.circleRadius, edge.arcStart, edge.arcEnd);
        g.arc(0, 0, innerR, edge.arcEnd, edge.arcStart, true);
        g.closePath();
        g.fill();

        // Subtle curved movement guide track inside local player's arc
        if (isSelf) {
          g.strokeStyle = theme.main;
          g.globalAlpha = 0.18;
          g.lineWidth = 10;
          g.beginPath();
          g.arc(0, 0, arena.circleRadius - arena.minDepth - 14, edge.arcStart + 0.06, edge.arcEnd - 0.06);
          g.stroke();
        }

        g.strokeStyle = theme.main;
        g.globalAlpha = isSelf ? 0.68 : 0.3;
        g.lineWidth = isSelf ? 4.5 : 2.5;
        g.setLineDash([14, 10]);
        g.beginPath();
        g.arc(0, 0, innerR, edge.arcStart, edge.arcEnd);
        g.stroke();
      } else if (arena.capacity === 4) {
        // 45°-mitered trapezoid: inner corners pull inward by zoneDepth along BOTH normal and tangent
        const innerHalf = edge.halfLen - arena.zoneDepth;
        const pInA = {
          x: edge.mid.x - edge.tangent.x * innerHalf + edge.inward.x * arena.zoneDepth,
          y: edge.mid.y - edge.tangent.y * innerHalf + edge.inward.y * arena.zoneDepth,
        };
        const pInB = {
          x: edge.mid.x + edge.tangent.x * innerHalf + edge.inward.x * arena.zoneDepth,
          y: edge.mid.y + edge.tangent.y * innerHalf + edge.inward.y * arena.zoneDepth,
        };
        const pOutA = {
          x: edge.mid.x - edge.tangent.x * edge.halfLen,
          y: edge.mid.y - edge.tangent.y * edge.halfLen,
        };
        const pOutB = {
          x: edge.mid.x + edge.tangent.x * edge.halfLen,
          y: edge.mid.y + edge.tangent.y * edge.halfLen,
        };
        g.beginPath();
        g.moveTo(pOutA.x, pOutA.y);
        g.lineTo(pOutB.x, pOutB.y);
        g.lineTo(pInB.x, pInB.y);
        g.lineTo(pInA.x, pInA.y);
        g.closePath();
        g.fill();

        if (isSelf) {
          const trackDepth = arena.minDepth + 12;
          const trackHalf = edge.halfLen - trackDepth - 14;
          g.strokeStyle = theme.main;
          g.globalAlpha = 0.18;
          g.lineWidth = 10;
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(edge.mid.x - edge.tangent.x * trackHalf + edge.inward.x * trackDepth, edge.mid.y - edge.tangent.y * trackHalf + edge.inward.y * trackDepth);
          g.lineTo(edge.mid.x + edge.tangent.x * trackHalf + edge.inward.x * trackDepth, edge.mid.y + edge.tangent.y * trackHalf + edge.inward.y * trackDepth);
          g.stroke();
        }

        g.strokeStyle = theme.main;
        g.globalAlpha = isSelf ? 0.66 : 0.28;
        g.lineWidth = isSelf ? 4.5 : 2.5;
        g.setLineDash([14, 10]);
        g.beginPath();
        g.moveTo(pInA.x, pInA.y);
        g.lineTo(pInB.x, pInB.y);
        g.stroke();
      } else {
        g.beginPath();
        g.moveTo(edge.a.x, edge.a.y);
        g.lineTo(edge.b.x, edge.b.y);
        g.lineTo(edge.b.x + edge.inward.x * arena.zoneDepth, edge.b.y + edge.inward.y * arena.zoneDepth);
        g.lineTo(edge.a.x + edge.inward.x * arena.zoneDepth, edge.a.y + edge.inward.y * arena.zoneDepth);
        g.closePath();
        g.fill();

        g.strokeStyle = theme.main;
        g.globalAlpha = isSelf ? 0.56 : 0.25;
        g.lineWidth = isSelf ? 4 : 2.5;
        g.setLineDash([14, 10]);
        g.beginPath();
        g.moveTo(edge.a.x + edge.inward.x * arena.zoneDepth, edge.a.y + edge.inward.y * arena.zoneDepth);
        g.lineTo(edge.b.x + edge.inward.x * arena.zoneDepth, edge.b.y + edge.inward.y * arena.zoneDepth);
        g.stroke();
      }
      g.restore();
    }

    // Crisp sector boundary divider lines on 3P circle & 4P square
    if (arena.isCircle) {
      const innerR = arena.circleRadius - arena.zoneDepth;
      g.strokeStyle = 'rgba(15, 23, 42, 0.2)';
      g.lineWidth = 3.2;
      g.setLineDash([10, 8]);
      for (const v of arena.vertices) {
        const len = Math.hypot(v.x, v.y) || 1;
        g.beginPath();
        g.moveTo((v.x / len) * innerR, (v.y / len) * innerR);
        g.lineTo(v.x, v.y);
        g.stroke();
      }
      g.setLineDash([]);
    } else if (arena.capacity === 4) {
      const h = arena.vertices[1].x;
      const innerH = h - arena.zoneDepth;
      g.strokeStyle = 'rgba(15, 23, 42, 0.18)';
      g.lineWidth = 3;
      g.setLineDash([10, 8]);
      for (const v of arena.vertices) {
        const sx = Math.sign(v.x);
        const sy = Math.sign(v.y);
        g.beginPath();
        g.moveTo(sx * innerH, sy * innerH);
        g.lineTo(v.x, v.y);
        g.stroke();
      }
      g.setLineDash([]);
    }
    g.restore();

    // Solid side walls (2-player rectangle)
    g.save();
    g.lineCap = 'round';
    for (const wall of arena.wallEdges) {
      g.strokeStyle = '#1e293b';
      g.lineWidth = 14;
      g.beginPath();
      g.moveTo(wall.a.x, wall.a.y);
      g.lineTo(wall.b.x, wall.b.y);
      g.stroke();

      g.strokeStyle = '#94a3b8';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(wall.a.x, wall.a.y);
      g.lineTo(wall.b.x, wall.b.y);
      g.stroke();
    }

    // Color-coded goal arcs/edges + subtle upright seat labels on 3P/4P & yellow chevron on own goal
    for (const edge of arena.goalEdges) {
      const theme = PLAYER_THEMES[edge.seat] ?? PLAYER_THEMES[0];
      const isSelf = edge.seat === mySeat;
      g.strokeStyle = theme.main;
      g.lineWidth = isSelf ? 16 : 11;
      g.beginPath();
      if (arena.isCircle) g.arc(0, 0, arena.circleRadius, edge.arcStart, edge.arcEnd);
      else { g.moveTo(edge.a.x, edge.a.y); g.lineTo(edge.b.x, edge.b.y); }
      g.stroke();

      g.strokeStyle = '#ffffff';
      g.globalAlpha = isSelf ? 0.65 : 0.45;
      g.lineWidth = 3;
      g.setLineDash([16, 14]);
      g.beginPath();
      if (arena.isCircle) g.arc(0, 0, arena.circleRadius, edge.arcStart, edge.arcEnd);
      else { g.moveTo(edge.a.x, edge.a.y); g.lineTo(edge.b.x, edge.b.y); }
      g.stroke();
      g.globalAlpha = 1;
      g.setLineDash([]);

      if (isSelf) {
        const bx = edge.mid.x + edge.normal.x * 26;
        const by = edge.mid.y + edge.normal.y * 26;
        const angle = Math.atan2(edge.inward.y, edge.inward.x);
        g.save();
        g.translate(bx, by);
        g.rotate(angle);
        g.fillStyle = '#fde047';
        g.beginPath();
        g.moveTo(12, 0);
        g.lineTo(-9, -11);
        g.lineTo(-5, 0);
        g.lineTo(-9, 11);
        g.closePath();
        g.fill();
        g.restore();
      } else if (arena.capacity >= 3) {
        // Upright pill tag outside opponent goals so players spot targets instantly in 3P/4P
        const lx = edge.mid.x + edge.normal.x * 22;
        const ly = edge.mid.y + edge.normal.y * 22;
        g.save();
        g.translate(lx, ly);
        g.rotate(-camAngle);
        g.fillStyle = theme.main;
        g.strokeStyle = '#ffffff';
        g.lineWidth = 2.5;
        roundRect(g, -20, -11, 40, 22, 11);
        g.fill();
        g.stroke();
        g.fillStyle = '#ffffff';
        g.font = '800 13px "Be Vietnam Pro", system-ui, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(`P${edge.seat + 1}`, 0, 0.5);
        g.restore();
      }
    }

    // High-contrast metallic boundary bumper pegs (3P circle junctions & 4P square corners)
    if (arena.cornerPegs) {
      for (const v of arena.vertices) {
        g.fillStyle = 'rgba(255, 255, 255, 0.85)';
        g.beginPath();
        g.arc(v.x, v.y, CORNER_RADIUS + 4, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#0f172a';
        g.beginPath();
        g.arc(v.x, v.y, CORNER_RADIUS, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#94a3b8';
        g.beginPath();
        g.arc(v.x - 4.5, v.y - 4.5, CORNER_RADIUS * 0.42, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.restore();
  }

  function drawPaddles(arena, paddles, mySeat) {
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

  function drawBallAndTrail(ball, nowSec, dtSec, visX, visY) {
    // Soft time-faded color motion trail (no save/restore inside loop)
    for (let i = trail.length - 1; i >= 0; i--) {
      const pt = trail[i];
      pt.age += dtSec;
      if (pt.age >= 0.24) {
        trail.splice(i, 1);
      }
    }
    if (trail.length > 0 && !ball.waitingServe) {
      for (let i = 0; i < trail.length; i++) {
        const pt = trail[i];
        const t = Math.max(0, 1 - pt.age / 0.24);
        const theme = PLAYER_THEMES[pt.colorSeat] ?? PLAYER_THEMES[0];
        ctx.fillStyle = `rgba(${theme.trail}, ${(t * 0.36).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, BALL_RADIUS * (0.28 + 0.66 * t), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const theme = PLAYER_THEMES[ball.colorSeat] ?? PLAYER_THEMES[0];
    ctx.save();
    ctx.translate(visX, visY);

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

  function render({ arena, paddles, ball, mySeat, dtSec, nowSec, visX = ball.x, visY = ball.y }) {
    if (!ctx) return;
    if (!canvas.width) resize();
    const camAngle = mySeat !== null && mySeat !== undefined
      ? getGoalEdge(arena, mySeat).cameraAngle
      : 0;

    if (shake > 0.1) shake = Math.max(0, shake - dtSec * 38);
    else shake = 0;

    const sx = shake && !reducedMotion.matches ? (Math.random() - 0.5) * shake : 0;
    const sy = shake && !reducedMotion.matches ? (Math.random() - 0.5) * shake : 0;

    const px = canvas.width;
    const span = arena.capacity === 2 ? WORLD_HALF * 1.98 : arena.capacity === 3 ? 1022 : 1020;
    const scale = px / span;
    const nextKey = `${arena.capacity}:${mySeat ?? 'spec'}:${px}`;
    if (!staticCanvas || staticKey !== nextKey) {
      staticKey = nextKey;
      buildStaticArena(arena, mySeat, px, scale, camAngle);
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, px);
    ctx.drawImage(staticCanvas, sx * dpr, sy * dpr);

    ctx.save();
    ctx.translate(px / 2 + sx * dpr, px / 2 + sy * dpr);
    ctx.scale(scale, scale);
    ctx.rotate(camAngle);

    drawPaddles(arena, paddles, mySeat);
    drawBallAndTrail(ball, nowSec, dtSec, visX, visY);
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
    clearTrail,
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
