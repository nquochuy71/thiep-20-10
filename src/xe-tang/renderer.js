import {
  ARENA_SIZE,
  BALLOON_RADIUS,
  getSpawnForSeat,
  PLAYER_THEMES,
  SPAWN_DISTANCE,
  TANK_RADIUS,
} from './engine.js';

function drawShapeStamp(ctx, shape, r) {
  ctx.beginPath();
  if (shape === 'diamond') {
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.85, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r * 0.85, 0);
    ctx.closePath();
  } else if (shape === 'triangle') {
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.9, r * 0.78);
    ctx.lineTo(-r * 0.9, r * 0.78);
    ctx.closePath();
  } else if (shape === 'star') {
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 - Math.PI / 2;
      const rad = i % 2 === 0 ? r : r * 0.46;
      if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
  } else {
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
  }
}

export function createArenaRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const particles = [];
  const floaters = [];
  const treadMarks = [];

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

  function addBurst(x, y, seat, text = 'BỤP!') {
    const theme = PLAYER_THEMES[seat] ?? PLAYER_THEMES[0];
    if (!reducedMotion.matches) {
      const count = 11;
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.35;
        const speed = 70 + Math.random() * 145;
        particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 1,
          size: 4 + Math.random() * 5,
          color: i % 3 === 0 ? '#ffffff' : theme.balloon,
        });
      }
      if (particles.length > 220) particles.splice(0, particles.length - 220);
    }
    floaters.push({ x, y: y - 16, life: 1, text, color: theme.hullDark });
    if (floaters.length > 24) floaters.shift();
  }

  function addTreadMark(x, y, angle, seat) {
    if (reducedMotion.matches) return;
    treadMarks.push({ x, y, angle, life: 1, seat });
    if (treadMarks.length > 90) treadMarks.shift();
  }

  function clearFx() {
    particles.length = 0;
    floaters.length = 0;
    treadMarks.length = 0;
  }

  function drawArenaFloor(players, capacity) {
    const tile = ARENA_SIZE / 10;
    for (let row = 0; row < 10; row++) {
      for (let col = 0; col < 10; col++) {
        ctx.fillStyle = (row + col) % 2 === 0 ? '#eaf4e3' : '#dfedd7';
        ctx.fillRect(col * tile, row * tile, tile, tile);
      }
    }

    // Center court ring
    ctx.save();
    ctx.strokeStyle = 'rgba(15, 118, 110, 0.14)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(ARENA_SIZE / 2, ARENA_SIZE / 2, 130, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ARENA_SIZE / 2, ARENA_SIZE / 2, 16, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 118, 110, 0.14)';
    ctx.fill();
    ctx.restore();

    // Corner spawn pads matching each active player's color
    players.forEach((p) => {
      const theme = PLAYER_THEMES[p.seat] ?? PLAYER_THEMES[0];
      const spawn = getSpawnForSeat(p.seat, capacity);
      ctx.save();
      ctx.fillStyle = theme.pad;
      ctx.beginPath();
      ctx.arc(spawn.x, spawn.y, 72, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = theme.hull;
      ctx.globalAlpha = 0.42;
      ctx.lineWidth = 4;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.arc(spawn.x, spawn.y, 72, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    });

    // Subtle arena border trim
    ctx.save();
    ctx.strokeStyle = '#0f4c5c';
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, ARENA_SIZE - 14, ARENA_SIZE - 14);
    ctx.restore();
  }

  function drawBalloon(b, nowSec) {
    const theme = PLAYER_THEMES[b.seat] ?? PLAYER_THEMES[0];
    const age = b.bornAt ? Math.min(1, (Date.now() - b.bornAt) / 220) : 1;
    const popScale = age < 1 ? 0.4 + 0.6 * (1 - Math.pow(1 - age, 3)) : 1;
    const bob = reducedMotion.matches ? 0 : Math.sin(nowSec * 3.8 + b.x * 0.03 + b.y * 0.02) * 2.2;
    const r = (BALLOON_RADIUS + 2) * popScale;

    ctx.save();
    ctx.translate(b.x, b.y + bob);

    // Shadow
    ctx.fillStyle = 'rgba(15, 45, 38, 0.16)';
    ctx.beginPath();
    ctx.ellipse(2, r * 0.85 - bob * 0.5, r * 0.85, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    // Knot
    ctx.fillStyle = theme.hullDark;
    ctx.beginPath();
    ctx.moveTo(-4, r * 0.88);
    ctx.lineTo(4, r * 0.88);
    ctx.lineTo(0, r * 1.18);
    ctx.closePath();
    ctx.fill();

    // Body
    ctx.fillStyle = theme.balloon;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.96, r * 1.04, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = theme.hullDark;
    ctx.stroke();

    // Gloss highlight
    ctx.fillStyle = theme.balloonHighlight;
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.ellipse(-r * 0.34, -r * 0.36, r * 0.24, r * 0.34, -0.45, 0, Math.PI * 2);
    ctx.fill();

    // Colorblind-friendly shape mark inside balloon
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = '#ffffff';
    ctx.translate(r * 0.14, r * 0.16);
    drawShapeStamp(ctx, theme.shape, r * 0.28);
    ctx.fill();

    ctx.restore();
  }

  function drawTank(tank, isSelf, name, nowSec) {
    const theme = PLAYER_THEMES[tank.seat] ?? PLAYER_THEMES[0];

    ctx.save();
    ctx.translate(tank.x, tank.y);

    // Clear "BẠN" ownership halo for the local player's tank
    if (isSelf) {
      const pulse = reducedMotion.matches ? 1 : 1 + Math.sin(nowSec * 5.2) * 0.06;
      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 7.5;
      ctx.globalAlpha = 0.95;
      ctx.beginPath();
      ctx.arc(0, 0, (TANK_RADIUS + 15) * pulse, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = theme.hull;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, (TANK_RADIUS + 15) * pulse, 0, Math.PI * 2);
      ctx.stroke();

      // Next-balloon charge arc
      const progress = Math.min(1, Math.max(0, (tank.distSinceSpawn ?? 0) / SPAWN_DISTANCE));
      if (progress > 0.02) {
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 6.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, TANK_RADIUS + 24, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Ground shadow
    ctx.save();
    ctx.fillStyle = 'rgba(15, 42, 36, 0.22)';
    ctx.beginPath();
    ctx.ellipse(4, 9, TANK_RADIUS * 1.05, TANK_RADIUS * 0.92, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Rotate tank chassis
    ctx.save();
    ctx.rotate(tank.angle);

    // Left & right treads
    ctx.fillStyle = '#1e293b';
    roundRect(ctx, -30, -31, 60, 15, 6);
    ctx.fill();
    roundRect(ctx, -30, 16, 60, 15, 6);
    ctx.fill();

    // Tread cleats
    const cleatOffset = (tank.treadPhase ?? 0) % 12;
    ctx.fillStyle = '#475569';
    for (let x = -26 + cleatOffset; x < 28; x += 12) {
      ctx.fillRect(x, -30, 4, 13);
      ctx.fillRect(x, 17, 4, 13);
    }

    // Hull
    ctx.fillStyle = theme.hull;
    ctx.strokeStyle = theme.hullDark;
    ctx.lineWidth = 3.2;
    roundRect(ctx, -26, -21, 52, 42, 10);
    ctx.fill();
    ctx.stroke();

    // Hull front arrow notch for clear direction
    ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
    ctx.beginPath();
    ctx.moveTo(22, 0);
    ctx.lineTo(13, -7);
    ctx.lineTo(13, 7);
    ctx.closePath();
    ctx.fill();

    // Barrel
    ctx.fillStyle = theme.hullDark;
    roundRect(ctx, 2, -6.5, 36, 13, 5);
    ctx.fill();
    ctx.fillStyle = theme.turret;
    roundRect(ctx, 28, -8, 12, 16, 4);
    ctx.fill();
    ctx.strokeStyle = theme.hullDark;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Turret dome
    ctx.fillStyle = theme.turret;
    ctx.beginPath();
    ctx.arc(-2, 0, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = theme.hullDark;
    ctx.stroke();

    // Hatch highlight + shape stamp
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.92;
    drawShapeStamp(ctx, theme.shape, 7);
    ctx.fill();

    ctx.restore();

    // Name / "BẠN" floating pill scaled cleanly for phone screens and kept inside bounds
    const tag = isSelf ? 'BẠN' : truncateName(name);
    ctx.save();
    ctx.font = isSelf
      ? '800 30px "Be Vietnam Pro", system-ui, sans-serif'
      : '800 25px "Be Vietnam Pro", system-ui, sans-serif';
    const textW = ctx.measureText(tag).width;
    const pillW = textW + 26;
    const pillH = isSelf ? 38 : 34;
    const rawPillY = tank.y < 115 ? TANK_RADIUS + 46 : -TANK_RADIUS - 44;
    const pillX = Math.max(14 - tank.x + pillW / 2, Math.min(ARENA_SIZE - 14 - tank.x - pillW / 2, 0));
    ctx.fillStyle = isSelf ? theme.hullDark : 'rgba(15, 23, 42, 0.84)';
    roundRect(ctx, pillX - pillW / 2, rawPillY - pillH / 2, pillW, pillH, pillH / 2);
    ctx.fill();
    if (isSelf) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.5;
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, pillX, rawPillY + 1);
    ctx.restore();

    ctx.restore();
  }

  function drawParticles(dtSec) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dtSec * 2.6;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      p.vx *= 0.92;
      p.vy *= 0.92;
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i];
      f.life -= dtSec * 1.45;
      if (f.life <= 0) {
        floaters.splice(i, 1);
        continue;
      }
      f.y -= 52 * dtSec;
      ctx.save();
      ctx.globalAlpha = Math.max(0, f.life);
      ctx.font = '800 30px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    }
  }

  function drawTreadMarks(dtSec) {
    for (let i = treadMarks.length - 1; i >= 0; i--) {
      const m = treadMarks[i];
      m.life -= dtSec * 0.4;
      if (m.life <= 0) {
        treadMarks.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.angle);
      ctx.globalAlpha = m.life * 0.14;
      ctx.fillStyle = '#0f3d33';
      ctx.fillRect(-10, -27, 8, 8);
      ctx.fillRect(-10, 19, 8, 8);
      ctx.restore();
    }
  }

  function render({ players, capacity, tanks, balloons, mySeat, dtSec, nowSec }) {
    if (!ctx) return;
    resize();
    const scale = (cssSize * dpr) / ARENA_SIZE;
    ctx.save();
    ctx.scale(scale, scale);

    drawArenaFloor(players, capacity);
    drawTreadMarks(dtSec);

    // Draw balloons
    for (const b of balloons.values()) {
      drawBalloon(b, nowSec);
    }

    // Draw opponents first, then local tank on top for maximum clarity
    const orderedTanks = [...tanks.values()].sort((a, b) => Number(a.seat === mySeat) - Number(b.seat === mySeat));
    for (const t of orderedTanks) {
      const p = players.find((item) => item.seat === t.seat);
      drawTank(t, t.seat === mySeat, p?.name ?? `Xe ${t.seat + 1}`, nowSec);
    }

    drawParticles(dtSec);
    ctx.restore();
  }

  return {
    resize,
    render,
    addBurst,
    addTreadMark,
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

function truncateName(name) {
  const s = String(name ?? '').trim();
  return s.length > 10 ? s.slice(0, 9) + '…' : s;
}
