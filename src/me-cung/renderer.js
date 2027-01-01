// Crisp DPR-aware Canvas 2D renderer for Xe tăng mê cung (900x900 braided maze).
import {
  ARENA_SIZE,
  BARREL_LENGTH,
  BULLET_RADIUS,
  CELL_SIZE,
  getFireIntervalMs,
  getSpawnForSeat,
  GIFT_RADIUS,
  giftMeta,
  GRID_SIZE,
  MAX_HP,
  PLAYER_THEMES,
  TANK_RADIUS,
  WALL_HALF,
} from './engine.js';

const FONT_STACK = '"Be Vietnam Pro", system-ui, -apple-system, sans-serif';

export function createMazeRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  let cssSize = 480;
  let dpr = 1;
  let cachedMazeSeed = null;
  let cachedCapacity = null;
  let staticLayer = null;

  const particles = [];
  const floaters = [];
  const rings = [];
  const recoil = new Map(); // seat -> 0..1

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const size = Math.max(200, Math.round(rect.width || rect.height || 480));
    const nextDpr = Math.min(2, window.devicePixelRatio || 1);
    if (size === cssSize && nextDpr === dpr && canvas.width > 0) return;
    cssSize = size;
    dpr = nextDpr;
    canvas.width = Math.round(cssSize * dpr);
    canvas.height = Math.round(cssSize * dpr);
  }

  function buildStaticMaze(maze, capacity) {
    staticLayer = document.createElement('canvas');
    staticLayer.width = ARENA_SIZE;
    staticLayer.height = ARENA_SIZE;
    const g = staticLayer.getContext('2d');

    // Checkerboard stone-slate floor for clear spatial orientation
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        g.fillStyle = (r + c) % 2 === 0 ? '#f4f6fa' : '#e9eef5';
        g.fillRect(c * CELL_SIZE, r * CELL_SIZE, CELL_SIZE, CELL_SIZE);
      }
    }

    // Subtle tile mortar crosshairs
    g.strokeStyle = 'rgba(100, 116, 139, 0.14)';
    g.lineWidth = 1.5;
    for (let i = 1; i < GRID_SIZE; i++) {
      const pos = i * CELL_SIZE;
      g.beginPath();
      g.moveTo(pos, 0);
      g.lineTo(pos, ARENA_SIZE);
      g.stroke();
      g.beginPath();
      g.moveTo(0, pos);
      g.lineTo(ARENA_SIZE, pos);
      g.stroke();
    }

    // Spawn corner pads
    for (let seat = 0; seat < capacity; seat++) {
      const sp = getSpawnForSeat(seat, capacity);
      const theme = PLAYER_THEMES[seat] ?? PLAYER_THEMES[0];
      g.save();
      g.fillStyle = theme.pad;
      g.beginPath();
      g.arc(sp.x, sp.y, 35, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = theme.hull;
      g.globalAlpha = 0.28;
      g.lineWidth = 2.5;
      g.setLineDash([7, 6]);
      g.beginPath();
      g.arc(sp.x, sp.y, 35, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }

    if (!maze) return;

    // Ground drop shadow under walls
    g.fillStyle = 'rgba(15, 23, 42, 0.16)';
    for (const w of maze.walls) {
      g.fillRect(w.x1 + 3, w.y1 + 5, w.x2 - w.x1, w.y2 - w.y1);
    }

    // Crisp beveled dark-slate maze walls
    for (const w of maze.walls) {
      g.fillStyle = '#1e293b';
      g.fillRect(w.x1, w.y1, w.x2 - w.x1, w.y2 - w.y1);
      g.fillStyle = '#334155';
      if (w.axis === 'h') {
        g.fillRect(w.x1 + 1, w.y1 + 1, Math.max(0, w.x2 - w.x1 - 2), Math.max(2, WALL_HALF * 0.7));
      } else {
        g.fillRect(w.x1 + 1, w.y1 + 1, Math.max(2, WALL_HALF * 0.7), Math.max(0, w.y2 - w.y1 - 2));
      }
    }

    // Round rivet joints at corners for clean intersections
    g.fillStyle = '#0f172a';
    for (let r = 0; r <= GRID_SIZE; r++) {
      for (let c = 0; c <= GRID_SIZE; c++) {
        const hasH = (c > 0 && maze.hWalls[r][c - 1]) || (c < GRID_SIZE && maze.hWalls[r][c]);
        const hasV = (r > 0 && maze.vWalls[r - 1][c]) || (r < GRID_SIZE && maze.vWalls[r][c]);
        if (!hasH && !hasV) continue;
        g.beginPath();
        g.arc(c * CELL_SIZE, r * CELL_SIZE, WALL_HALF + 0.6, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  function addSpark(x, y, color, text = '', size = 1) {
    if (!reducedMotion) {
      const count = Math.round(7 * size);
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
        const speed = (65 + Math.random() * 120) * size;
        particles.push({
          x,
          y,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed,
          color,
          r: (3 + Math.random() * 3) * size,
          life: 0,
          maxLife: 0.28 + Math.random() * 0.16,
        });
      }
    }
    if (text) {
      floaters.push({ x, y: y - 16, text, color, life: 0, maxLife: 0.85 });
    }
  }

  function addRing(x, y, color, maxR = 46) {
    if (reducedMotion) return;
    rings.push({ x, y, color, maxR, life: 0, maxLife: 0.34 });
  }

  function addExplosion(x, y, seat) {
    const theme = PLAYER_THEMES[seat] ?? PLAYER_THEMES[0];
    addRing(x, y, theme.hull, 68);
    addRing(x, y, '#fbbf24', 44);
    addSpark(x, y, theme.hull, 'HẠ GỤC!', 1.5);
    addSpark(x, y, '#fbbf24', '', 1.1);
  }

  function addRecoil(seat) {
    recoil.set(seat, 1);
  }

  function clearFx() {
    particles.length = 0;
    floaters.length = 0;
    rings.length = 0;
    recoil.clear();
  }

  function drawGift(gift, nowSec) {
    const meta = giftMeta(gift.type);
    const pulse = reducedMotion ? 1 : 1 + Math.sin(nowSec * 5.2 + gift.x * 0.05) * 0.08;
    ctx.save();
    ctx.translate(gift.x, gift.y);

    // Outer beckoning halo
    ctx.strokeStyle = meta.color;
    ctx.globalAlpha = 0.28 + (reducedMotion ? 0 : Math.sin(nowSec * 4) * 0.12);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, GIFT_RADIUS + 8 * pulse, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.scale(pulse, pulse);

    // Shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.2)';
    ctx.beginPath();
    ctx.roundRect(-19, -15, 38, 36, 9);
    ctx.fill();

    // Crate body
    ctx.fillStyle = meta.bg;
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(-19, -19, 38, 38, 9);
    ctx.fill();
    ctx.stroke();

    // Ribbon accents
    ctx.fillStyle = meta.color;
    ctx.globalAlpha = 0.2;
    ctx.fillRect(-19, -4, 38, 8);
    ctx.fillRect(-4, -19, 8, 38);
    ctx.globalAlpha = 1;

    // Short readable label
    ctx.fillStyle = meta.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fontSize = meta.short.length > 7 ? 8.8 : meta.short.length > 5 ? 9.8 : 12;
    ctx.font = `800 ${fontSize}px ${FONT_STACK}`;
    ctx.fillText(meta.short, 0, 1);

    ctx.restore();
  }

  function drawBullet(bullet, nowMs) {
    const theme = PLAYER_THEMES[bullet.seat] ?? PLAYER_THEMES[0];
    const remMs = bullet.expiresAtMs - nowMs;
    if (remMs <= 0) return;
    // Blink slightly during final 1.5s before expiring
    const alpha = remMs < 1500 ? (Math.floor(remMs / 110) % 2 === 0 ? 0.92 : 0.42) : 1;
    const r = bullet.doubled ? BULLET_RADIUS + 2.6 : BULLET_RADIUS;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Subtle velocity tail for readability
    const speed = Math.hypot(bullet.vx, bullet.vy) || 1;
    const tailX = bullet.x - (bullet.vx / speed) * (bullet.doubled ? 18 : 13);
    const tailY = bullet.y - (bullet.vy / speed) * (bullet.doubled ? 18 : 13);
    ctx.strokeStyle = theme.bullet;
    ctx.lineWidth = bullet.doubled ? 7 : 5;
    ctx.lineCap = 'round';
    ctx.globalAlpha = alpha * 0.34;
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.lineTo(bullet.x, bullet.y);
    ctx.stroke();

    ctx.globalAlpha = alpha;
    if (bullet.doubled) {
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(bullet.x, bullet.y, r + 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = theme.bullet;
    ctx.strokeStyle = theme.dark;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(bullet.x, bullet.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Specular core
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(bullet.x - r * 0.28, bullet.y - r * 0.28, r * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawTank(tank, player, isSelf, simNowMs, nowSec) {
    const theme = PLAYER_THEMES[tank.seat] ?? PLAYER_THEMES[0];
    if (!tank.alive) {
      // Subtle scorch crater marking eliminated tank
      ctx.save();
      ctx.translate(tank.x, tank.y);
      ctx.fillStyle = 'rgba(30, 41, 59, 0.2)';
      ctx.beginPath();
      ctx.arc(0, 0, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = theme.hull;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-10, -10);
      ctx.lineTo(10, 10);
      ctx.moveTo(10, -10);
      ctx.lineTo(-10, 10);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const kick = recoil.get(tank.seat) ?? 0;
    const hasShield = tank.shieldUntilMs > simNowMs;
    const hasRapid = tank.rapidUntilMs > simNowMs;
    const hasDmg = tank.dmgUntilMs > simNowMs;
    const hasDouble = tank.doubleUntilMs > simNowMs;

    ctx.save();
    ctx.translate(tank.x, tank.y);

    // Local player halo + fire-cooldown arc
    if (isSelf) {
      const pulse = reducedMotion ? 1 : 1 + Math.sin(nowSec * 5) * 0.05;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(0, 0, (TANK_RADIUS + 9) * pulse, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = theme.hull;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, (TANK_RADIUS + 9) * pulse, 0, Math.PI * 2);
      ctx.stroke();

      // Auto-fire recharge arc
      const interval = getFireIntervalMs(tank, simNowMs);
      const frac = Math.min(1, Math.max(0, (simNowMs - tank.lastFireMs) / interval));
      ctx.strokeStyle = hasRapid ? '#ea580c' : '#fbbf24';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, TANK_RADIUS + 14.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.stroke();
    }

    // Active buff auras
    if (hasDmg) {
      ctx.strokeStyle = 'rgba(225, 29, 72, 0.72)';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, TANK_RADIUS + 6.5, nowSec * 2.4, nowSec * 2.4 + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (hasRapid) {
      ctx.strokeStyle = 'rgba(234, 88, 12, 0.7)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, TANK_RADIUS + 11.5, -nowSec * 3.1, -nowSec * 3.1 + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (hasDouble) {
      ctx.strokeStyle = 'rgba(124, 58, 237, 0.78)';
      ctx.lineWidth = 2.8;
      ctx.setLineDash([8, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, TANK_RADIUS + 16.5, nowSec * 1.9, nowSec * 1.9 + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Tank body rotation
    ctx.save();
    ctx.rotate(tank.angle);

    // Shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
    ctx.beginPath();
    ctx.roundRect(-20, -15, 42, 34, 7);
    ctx.fill();

    // Treads
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(-20, -19, 40, 9, 4);
    ctx.roundRect(-20, 10, 40, 9, 4);
    ctx.fill();

    // Animated tread cleats
    ctx.fillStyle = '#475569';
    const offset = ((tank.treadPhase % 8) + 8) % 8;
    for (let tx = -16 + offset; tx <= 16; tx += 8) {
      ctx.fillRect(tx, -18, 2.6, 7);
      ctx.fillRect(tx, 11, 2.6, 7);
    }

    // Hull
    ctx.fillStyle = tank.hitFlash > 0.25 ? '#ffffff' : theme.hull;
    ctx.strokeStyle = theme.dark;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(-17, -13, 34, 26, 6);
    ctx.fill();
    ctx.stroke();

    // Barrel with recoil kick
    const barrelShift = kick * 6;
    ctx.fillStyle = theme.dark;
    ctx.beginPath();
    ctx.roundRect(2 - barrelShift, -4.4, BARREL_LENGTH - 2, 8.8, 4);
    ctx.fill();
    ctx.fillStyle = theme.turret;
    ctx.fillRect(BARREL_LENGTH - 8 - barrelShift, -5.2, 6.5, 10.4);

    // Turret dome
    ctx.fillStyle = tank.hitFlash > 0.25 ? '#fff1f2' : theme.turret;
    ctx.strokeStyle = theme.dark;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(-1, 0, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Seat dot
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-1, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Shield bubble on top of tank
    if (hasShield) {
      const shPulse = reducedMotion ? 1 : 1 + Math.sin(nowSec * 8) * 0.04;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, 0, (TANK_RADIUS + 8) * shPulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Micro HP bar below tank (flip above if close to bottom wall)
    const barY = tank.y > ARENA_SIZE - 68 ? -TANK_RADIUS - 14 : TANK_RADIUS + 8;
    const barW = 42;
    const barH = 6.5;
    const ratio = Math.max(0, Math.min(1, tank.hp / MAX_HP));
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.beginPath();
    ctx.roundRect(-barW / 2 - 1, barY - 1, barW + 2, barH + 2, 4);
    ctx.fill();
    ctx.fillStyle = ratio > 0.5 ? '#22c55e' : ratio > 0.25 ? '#f59e0b' : '#ef4444';
    if (ratio > 0) {
      ctx.beginPath();
      ctx.roundRect(-barW / 2, barY, barW * ratio, barH, 3);
      ctx.fill();
    }

    // "BẠN" pill tag on local player (flip below if near top edge)
    if (isSelf) {
      const tagY = tank.y < 78 ? TANK_RADIUS + 26 : -TANK_RADIUS - 22;
      ctx.font = `800 11.5px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = 'BẠN';
      const w = 40;
      const h = 18;
      ctx.fillStyle = theme.dark;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-w / 2, tagY - h / 2, w, h, 9);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, 0, tagY + 0.5);
    } else if (player?.left) {
      ctx.font = `700 10px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#475569';
      ctx.fillText('Rời', 0, -TANK_RADIUS - 12);
    }

    ctx.restore();
  }

  function render({ maze, players, capacity, tanks, bullets, gifts, mySeat, dtSec, nowSec, simNowMs }) {
    if (!ctx) return;
    resize();

    if (!staticLayer || cachedMazeSeed !== maze?.seed || cachedCapacity !== capacity) {
      cachedMazeSeed = maze?.seed ?? null;
      cachedCapacity = capacity;
      buildStaticMaze(maze, capacity);
    }

    // Decay recoil & hit flashes
    for (const [seat, val] of recoil.entries()) {
      const next = Math.max(0, val - dtSec * 6.5);
      if (next <= 0.01) recoil.delete(seat);
      else recoil.set(seat, next);
    }
    for (const t of tanks.values()) {
      if (t.hitFlash > 0) t.hitFlash = Math.max(0, t.hitFlash - dtSec * 5.2);
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const scale = cssSize / ARENA_SIZE;
    ctx.scale(scale, scale);

    ctx.drawImage(staticLayer, 0, 0);

    // Expanding rings
    for (let i = rings.length - 1; i >= 0; i--) {
      const rg = rings[i];
      rg.life += dtSec;
      if (rg.life >= rg.maxLife) {
        rings.splice(i, 1);
        continue;
      }
      const p = rg.life / rg.maxLife;
      ctx.save();
      ctx.strokeStyle = rg.color;
      ctx.globalAlpha = 1 - p;
      ctx.lineWidth = 4 * (1 - p * 0.6);
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, rg.maxR * p, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Gifts
    for (const g of gifts) drawGift(g, nowSec);

    // Dead tanks under live tanks
    const playerBySeat = new Map((players ?? []).map((p) => [p.seat, p]));
    for (const t of tanks.values()) {
      if (!t.alive) drawTank(t, playerBySeat.get(t.seat), t.seat === mySeat, simNowMs, nowSec);
    }

    // Bullets
    for (const b of bullets) drawBullet(b, simNowMs);

    // Alive tanks (draw local tank last so its halo/tag sits cleanly on top)
    let myTank = null;
    for (const t of tanks.values()) {
      if (!t.alive) continue;
      if (t.seat === mySeat) {
        myTank = t;
        continue;
      }
      drawTank(t, playerBySeat.get(t.seat), false, simNowMs, nowSec);
    }
    if (myTank) drawTank(myTank, playerBySeat.get(myTank.seat), true, simNowMs, nowSec);

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.life += dtSec;
      if (pt.life >= pt.maxLife) {
        particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dtSec;
      pt.y += pt.vy * dtSec;
      pt.vx *= 0.92;
      pt.vy *= 0.92;
      const a = 1 - pt.life / pt.maxLife;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r * a, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Floating combat labels
    for (let i = floaters.length - 1; i >= 0; i--) {
      const fl = floaters[i];
      fl.life += dtSec;
      if (fl.life >= fl.maxLife) {
        floaters.splice(i, 1);
        continue;
      }
      const p = fl.life / fl.maxLife;
      ctx.save();
      ctx.globalAlpha = 1 - p * p;
      ctx.font = `800 18px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.strokeText(fl.text, fl.x, fl.y - p * 34);
      ctx.fillStyle = fl.color;
      ctx.fillText(fl.text, fl.x, fl.y - p * 34);
      ctx.restore();
    }

    ctx.restore();
  }

  return {
    resize,
    addSpark,
    addRing,
    addExplosion,
    addRecoil,
    clearFx,
    render,
  };
}
