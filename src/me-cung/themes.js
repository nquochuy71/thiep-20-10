// 5 festive visual decoration themes for Xe tăng mê cung.
// Drawn once onto an offscreen static canvas per match (zero per-frame overhead).
// Floor tones intentionally stay light/balanced so colored tanks & bullets remain high-contrast.

import {
  ARENA_SIZE,
  CELL_SIZE,
  createSeededRng,
  getSpawnForSeat,
  GRID_SIZE,
  PLAYER_THEMES,
  WALL_HALF,
} from './engine.js';

export const MAZE_THEMES = [
  {
    id: 'tet',
    name: 'Tết',
    fullName: 'Tết Nguyên Đán',
    floorA: '#fff8ef',
    floorB: '#ffefd9',
    gridLine: 'rgba(180, 83, 9, 0.12)',
    shadow: 'rgba(124, 45, 18, 0.2)',
    wallBody: '#991b1b',
    wallBevel: '#dc2626',
    rivet: '#fbbf24',
    rivetStroke: '#7f1d1d',
    ambient: 'petal',
    accent: '#dc2626',
    softBg: '#fee2e2',
  },
  {
    id: 'noel',
    name: 'Noel',
    fullName: 'Giáng Sinh',
    floorA: '#f2f9ff',
    floorB: '#e3f1fc',
    gridLine: 'rgba(2, 132, 199, 0.13)',
    shadow: 'rgba(20, 83, 45, 0.18)',
    wallBody: '#14532d',
    wallBevel: '#15803d',
    rivet: '#ef4444',
    rivetStroke: '#ffffff',
    ambient: 'snow',
    accent: '#15803d',
    softBg: '#dcfce7',
  },
  {
    id: 'halloween',
    name: 'Halloween',
    fullName: 'Halloween',
    floorA: '#efeaf6',
    floorB: '#e2d9ed',
    gridLine: 'rgba(91, 33, 182, 0.13)',
    shadow: 'rgba(46, 16, 101, 0.22)',
    wallBody: '#3b0764',
    wallBevel: '#6b21a8',
    rivet: '#f97316',
    rivetStroke: '#2e1065',
    ambient: 'ember',
    accent: '#7e22ce',
    softBg: '#f3e8ff',
  },
  {
    id: 'trung-thu',
    name: 'Trung Thu',
    fullName: 'Trung Thu',
    floorA: '#fffdf2',
    floorB: '#f7f2dc',
    gridLine: 'rgba(67, 56, 202, 0.11)',
    shadow: 'rgba(49, 46, 129, 0.2)',
    wallBody: '#312e81',
    wallBevel: '#4338ca',
    rivet: '#facc15',
    rivetStroke: '#1e1b4b',
    ambient: 'firefly',
    accent: '#4338ca',
    softBg: '#e0e7ff',
  },
  {
    id: 'le-hoi',
    name: 'Lễ hội',
    fullName: 'Lễ hội sắc màu',
    floorA: '#f8fafc',
    floorB: '#eef2f6',
    gridLine: 'rgba(15, 118, 110, 0.12)',
    shadow: 'rgba(15, 23, 42, 0.16)',
    wallBody: '#115e59',
    wallBevel: '#0d9488',
    rivet: '#f59e0b',
    rivetStroke: '#134e4a',
    ambient: 'confetti',
    accent: '#0f766e',
    softBg: '#ccfbf1',
  },
];

const FESTIVE_COLORS = ['#f43f5e', '#f59e0b', '#06b6d4', '#a855f7', '#22c55e'];

export function mazeThemeById(id) {
  return MAZE_THEMES.find((t) => t.id === id) ?? MAZE_THEMES[0];
}

function drawBlossom(g, x, y, r, petalColor, centerColor) {
  g.save();
  g.translate(x, y);
  g.fillStyle = petalColor;
  for (let i = 0; i < 5; i++) {
    const a = (Math.PI * 2 * i) / 5 - Math.PI / 2;
    g.beginPath();
    g.arc(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.42, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = centerColor;
  g.beginPath();
  g.arc(0, 0, r * 0.28, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

function drawLantern(g, x, y) {
  g.save();
  g.translate(x, y);
  g.fillStyle = '#fbbf24';
  g.fillRect(-3.5, -10, 7, 3);
  g.fillRect(-2.5, 7, 5, 3);
  g.fillStyle = '#dc2626';
  g.beginPath();
  g.ellipse(0, -1, 7.5, 8.5, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#fbbf24';
  g.lineWidth = 1.4;
  g.beginPath();
  g.ellipse(0, -1, 3.2, 8.2, 0, 0, Math.PI * 2);
  g.stroke();
  g.restore();
}

function drawPineTree(g, x, y, s = 1) {
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  g.fillStyle = '#78350f';
  g.fillRect(-3, 7, 6, 7);
  g.fillStyle = '#15803d';
  g.beginPath();
  g.moveTo(0, -14);
  g.lineTo(12, 0);
  g.lineTo(-12, 0);
  g.closePath();
  g.fill();
  g.beginPath();
  g.moveTo(0, -6);
  g.lineTo(14, 9);
  g.lineTo(-14, 9);
  g.closePath();
  g.fill();
  g.fillStyle = '#fde047';
  g.beginPath();
  g.arc(0, -14, 3, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ef4444';
  g.beginPath();
  g.arc(-4, -2, 2.2, 0, Math.PI * 2);
  g.arc(5, 4, 2.2, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

function drawSnowflake(g, x, y, r) {
  g.save();
  g.translate(x, y);
  g.strokeStyle = 'rgba(56, 189, 248, 0.36)';
  g.lineWidth = 2;
  g.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI * i) / 3;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    g.stroke();
  }
  g.restore();
}

function drawPumpkin(g, x, y, r = 11) {
  g.save();
  g.translate(x, y);
  g.fillStyle = '#15803d';
  g.fillRect(-2, -r - 3, 4, 5);
  g.fillStyle = '#ea580c';
  g.beginPath();
  g.ellipse(-r * 0.38, 0, r * 0.65, r * 0.85, 0, 0, Math.PI * 2);
  g.ellipse(r * 0.38, 0, r * 0.65, r * 0.85, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#f97316';
  g.beginPath();
  g.ellipse(0, 0, r * 0.62, r * 0.88, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#fef08a';
  g.beginPath();
  g.moveTo(-4.5, -2); g.lineTo(-1.5, -2); g.lineTo(-3, -5); g.closePath();
  g.moveTo(4.5, -2); g.lineTo(1.5, -2); g.lineTo(3, -5); g.closePath();
  g.fill();
  g.strokeStyle = '#7c2d12';
  g.lineWidth = 1.6;
  g.beginPath();
  g.arc(0, 2, 4, 0.15, Math.PI - 0.15);
  g.stroke();
  g.restore();
}

function drawCobweb(g, x, y, sx, sy) {
  g.save();
  g.translate(x, y);
  g.scale(sx, sy);
  g.strokeStyle = 'rgba(71, 85, 105, 0.28)';
  g.lineWidth = 1.2;
  for (let i = 0; i <= 4; i++) {
    const a = (Math.PI * 0.5 * i) / 4;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(Math.cos(a) * 28, Math.sin(a) * 28);
    g.stroke();
  }
  for (const rad of [10, 18, 26]) {
    g.beginPath();
    g.arc(0, 0, rad, 0, Math.PI / 2);
    g.stroke();
  }
  g.restore();
}

function drawStarLantern(g, x, y, r = 10) {
  g.save();
  g.translate(x, y);
  g.fillStyle = '#fef08a';
  g.strokeStyle = '#dc2626';
  g.lineWidth = 1.8;
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const a = (Math.PI * i) / 5 - Math.PI / 2;
    if (i === 0) g.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
    else g.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  g.closePath();
  g.fill();
  g.stroke();
  g.restore();
}

function drawBunting(g, x1, y1, x2, y2, seedOffset = 0) {
  const count = 4;
  const dx = (x2 - x1) / count;
  for (let i = 0; i < count; i++) {
    const sx = x1 + dx * i;
    const mx = sx + dx / 2;
    const ex = sx + dx;
    g.fillStyle = FESTIVE_COLORS[(i + seedOffset) % FESTIVE_COLORS.length];
    g.beginPath();
    g.moveTo(sx + 2, y1);
    g.lineTo(ex - 2, y1);
    g.lineTo(mx, y1 + 11);
    g.closePath();
    g.fill();
  }
}

export function drawMazeThemeStatic(g, maze, capacity, theme) {
  const rng = createSeededRng(((maze?.seed ?? 1) ^ 0x9e3779b9) >>> 0);

  // 1. Checkerboard floor
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      g.fillStyle = (r + c) % 2 === 0 ? theme.floorA : theme.floorB;
      g.fillRect(c * CELL_SIZE, r * CELL_SIZE, CELL_SIZE, CELL_SIZE);
    }
  }

  // 2. Center medallion / ambient theme floor art (under tanks & bullets)
  g.save();
  const cx = ARENA_SIZE / 2;
  const cy = ARENA_SIZE / 2;
  if (theme.id === 'tet') {
    // Auspicious crimson-gold center diamond seal
    g.translate(cx, cy);
    g.rotate(Math.PI / 4);
    g.fillStyle = 'rgba(220, 38, 38, 0.08)';
    g.strokeStyle = 'rgba(217, 119, 6, 0.28)';
    g.lineWidth = 4;
    g.fillRect(-58, -58, 116, 116);
    g.strokeRect(-58, -58, 116, 116);
  } else if (theme.id === 'trung-thu') {
    // Glowing full moon medallion
    const grad = g.createRadialGradient(cx, cy, 12, cx, cy, 115);
    grad.addColorStop(0, 'rgba(253, 224, 71, 0.42)');
    grad.addColorStop(0.65, 'rgba(253, 224, 71, 0.14)');
    grad.addColorStop(1, 'rgba(253, 224, 71, 0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(cx, cy, 115, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(67, 56, 202, 0.16)';
    g.lineWidth = 2.5;
    g.setLineDash([10, 8]);
    g.beginPath();
    g.arc(cx, cy, 74, 0, Math.PI * 2);
    g.stroke();
  } else if (theme.id === 'halloween') {
    const grad = g.createRadialGradient(cx, cy, 10, cx, cy, 130);
    grad.addColorStop(0, 'rgba(249, 115, 22, 0.16)');
    grad.addColorStop(1, 'rgba(107, 33, 168, 0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(cx, cy, 130, 0, Math.PI * 2);
    g.fill();
  } else if (theme.id === 'noel') {
    const grad = g.createRadialGradient(cx, cy, 8, cx, cy, 120);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
    grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(cx, cy, 120, 0, Math.PI * 2);
    g.fill();
  } else if (theme.id === 'le-hoi') {
    // Festive firework burst ring in center
    g.translate(cx, cy);
    for (let i = 0; i < 12; i++) {
      const a = (Math.PI * 2 * i) / 12;
      g.strokeStyle = FESTIVE_COLORS[i % FESTIVE_COLORS.length];
      g.globalAlpha = 0.24;
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(Math.cos(a) * 28, Math.sin(a) * 28);
      g.lineTo(Math.cos(a) * 66, Math.sin(a) * 66);
      g.stroke();
    }
  }
  g.restore();

  // 3. Subtle tile lines
  g.strokeStyle = theme.gridLine;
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

  // 4. Scattered subtle non-blocking floor decals per theme
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const roll = rng();
      if (roll > 0.34) continue;
      const dx = (c + 0.22 + rng() * 0.56) * CELL_SIZE;
      const dy = (r + 0.22 + rng() * 0.56) * CELL_SIZE;
      g.save();
      g.globalAlpha = 0.5;
      if (theme.id === 'tet') {
        const isMai = rng() > 0.35;
        drawBlossom(g, dx, dy, 8 + rng() * 3, isMai ? '#facc15' : '#fb7185', isMai ? '#d97706' : '#e11d48');
      } else if (theme.id === 'noel') {
        drawSnowflake(g, dx, dy, 8 + rng() * 5);
      } else if (theme.id === 'halloween') {
        g.fillStyle = rng() > 0.4 ? 'rgba(234, 88, 12, 0.26)' : 'rgba(88, 28, 135, 0.2)';
        g.beginPath();
        g.arc(dx, dy, 4 + rng() * 4, 0, Math.PI * 2);
        g.fill();
      } else if (theme.id === 'trung-thu') {
        g.fillStyle = 'rgba(250, 204, 21, 0.38)';
        g.beginPath();
        g.arc(dx, dy, 3.5 + rng() * 2.5, 0, Math.PI * 2);
        g.fill();
      } else {
        g.fillStyle = FESTIVE_COLORS[Math.floor(rng() * FESTIVE_COLORS.length)];
        g.globalAlpha = 0.28;
        g.translate(dx, dy);
        g.rotate(rng() * Math.PI);
        g.fillRect(-5, -2.5, 10, 5);
      }
      g.restore();
    }
  }

  // 5. Cobwebs tucked cleanly into outer corners for Halloween
  if (theme.id === 'halloween') {
    drawCobweb(g, WALL_HALF, WALL_HALF, 1, 1);
    drawCobweb(g, ARENA_SIZE - WALL_HALF, WALL_HALF, -1, 1);
    drawCobweb(g, WALL_HALF, ARENA_SIZE - WALL_HALF, 1, -1);
    drawCobweb(g, ARENA_SIZE - WALL_HALF, ARENA_SIZE - WALL_HALF, -1, -1);
  }

  // 6. Spawn corner pads
  for (let seat = 0; seat < capacity; seat++) {
    const sp = getSpawnForSeat(seat, capacity);
    const pTheme = PLAYER_THEMES[seat] ?? PLAYER_THEMES[0];
    g.save();
    g.fillStyle = pTheme.pad;
    g.beginPath();
    g.arc(sp.x, sp.y, 35, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = pTheme.hull;
    g.globalAlpha = 0.3;
    g.lineWidth = 2.5;
    g.setLineDash([7, 6]);
    g.beginPath();
    g.arc(sp.x, sp.y, 35, 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }

  if (!maze) return;

  // 7. Ground drop shadow under walls
  g.fillStyle = theme.shadow;
  for (const w of maze.walls) {
    g.fillRect(w.x1 + 3, w.y1 + 5, w.x2 - w.x1, w.y2 - w.y1);
  }

  // 8. Theme-styled beveled maze walls
  for (const w of maze.walls) {
    g.fillStyle = theme.wallBody;
    g.fillRect(w.x1, w.y1, w.x2 - w.x1, w.y2 - w.y1);
    g.fillStyle = theme.wallBevel;
    if (w.axis === 'h') {
      g.fillRect(w.x1 + 1, w.y1 + 1, Math.max(0, w.x2 - w.x1 - 2), Math.max(2, WALL_HALF * 0.7));
      if (theme.id === 'noel') {
        // Crisp snow caps along top edge of horizontal walls
        g.fillStyle = 'rgba(255, 255, 255, 0.88)';
        g.fillRect(w.x1 + 4, w.y1 - 1, Math.max(0, w.x2 - w.x1 - 8), 4.2);
      } else if (theme.id === 'tet' || theme.id === 'trung-thu') {
        g.fillStyle = 'rgba(251, 191, 36, 0.55)';
        g.fillRect(w.x1 + 6, w.y1 + 1, Math.max(0, w.x2 - w.x1 - 12), 2.5);
      }
    } else {
      g.fillRect(w.x1 + 1, w.y1 + 1, Math.max(2, WALL_HALF * 0.7), Math.max(0, w.y2 - w.y1 - 2));
    }
  }

  // 9. Festival bunting along top inner border wall for Lễ hội
  if (theme.id === 'le-hoi') {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (c % 2 === 0) {
        drawBunting(g, c * CELL_SIZE + 4, WALL_HALF, (c + 1) * CELL_SIZE - 4, WALL_HALF, c);
      }
    }
  }

  // 10. Decorative corner rivets / themed charms at wall junctions
  for (let r = 0; r <= GRID_SIZE; r++) {
    for (let c = 0; c <= GRID_SIZE; c++) {
      const hasH = (c > 0 && maze.hWalls[r][c - 1]) || (c < GRID_SIZE && maze.hWalls[r][c]);
      const hasV = (r > 0 && maze.vWalls[r - 1][c]) || (r < GRID_SIZE && maze.vWalls[r][c]);
      if (!hasH && !hasV) continue;
      const x = c * CELL_SIZE;
      const y = r * CELL_SIZE;

      const isEdgeCorner = (r === 0 || r === GRID_SIZE) && (c === 0 || c === GRID_SIZE);
      const isSpecial = (r + c) % 4 === 0 && r > 0 && r < GRID_SIZE && c > 0 && c < GRID_SIZE;

      g.fillStyle = theme.id === 'le-hoi'
        ? FESTIVE_COLORS[(r + c) % FESTIVE_COLORS.length]
        : theme.rivet;
      g.strokeStyle = theme.rivetStroke;
      g.lineWidth = 1.6;
      g.beginPath();
      g.arc(x, y, WALL_HALF + 0.9, 0, Math.PI * 2);
      g.fill();
      g.stroke();

      if (isSpecial) {
        if (theme.id === 'tet') drawLantern(g, x, y);
        else if (theme.id === 'noel') drawPineTree(g, x, y, 0.72);
        else if (theme.id === 'halloween') drawPumpkin(g, x, y, 9.5);
        else if (theme.id === 'trung-thu') drawStarLantern(g, x, y, 9.5);
      } else if (isEdgeCorner) {
        if (theme.id === 'tet') drawBlossom(g, x === 0 ? 22 : ARENA_SIZE - 22, y === 0 ? 22 : ARENA_SIZE - 22, 9, '#facc15', '#dc2626');
        else if (theme.id === 'noel') drawPineTree(g, x === 0 ? 22 : ARENA_SIZE - 22, y === 0 ? 22 : ARENA_SIZE - 22, 0.78);
        else if (theme.id === 'halloween') drawPumpkin(g, x === 0 ? 22 : ARENA_SIZE - 22, y === 0 ? 22 : ARENA_SIZE - 22, 9.5);
        else if (theme.id === 'trung-thu') drawStarLantern(g, x === 0 ? 22 : ARENA_SIZE - 22, y === 0 ? 22 : ARENA_SIZE - 22, 9.5);
      }
    }
  }
}

/**
 * Lightweight ambient particles (14 tiny drifting elements), respecting reduced-motion.
 */
export function drawThemeAmbient(ctx, theme, nowSec, reducedMotion) {
  if (reducedMotion || !theme?.ambient) return;
  ctx.save();
  for (let i = 0; i < 14; i++) {
    const seed = i * 137.5;
    if (theme.ambient === 'snow') {
      const x = ((seed * 6.4 + Math.sin(nowSec * 0.9 + i) * 28) % ARENA_SIZE + ARENA_SIZE) % ARENA_SIZE;
      const y = ((seed * 3.1 + nowSec * (32 + (i % 4) * 9)) % ARENA_SIZE);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath();
      ctx.arc(x, y, 2.5 + (i % 3) * 1.1, 0, Math.PI * 2);
      ctx.fill();
    } else if (theme.ambient === 'petal') {
      const x = ((seed * 6.2 + nowSec * 14 + Math.sin(nowSec * 1.1 + i) * 24) % ARENA_SIZE + ARENA_SIZE) % ARENA_SIZE;
      const y = ((seed * 3.5 + nowSec * (22 + (i % 3) * 7)) % ARENA_SIZE);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(250, 204, 21, 0.65)' : 'rgba(251, 113, 133, 0.55)';
      ctx.beginPath();
      ctx.ellipse(x, y, 4.2, 2.4, nowSec + i, 0, Math.PI * 2);
      ctx.fill();
    } else if (theme.ambient === 'firefly') {
      const x = ((seed * 6.1 + Math.sin(nowSec * 0.6 + i * 2) * 40) % ARENA_SIZE + ARENA_SIZE) % ARENA_SIZE;
      const y = ((seed * 4.3 + Math.cos(nowSec * 0.5 + i * 1.5) * 32) % ARENA_SIZE + ARENA_SIZE) % ARENA_SIZE;
      ctx.globalAlpha = 0.25 + 0.4 * Math.abs(Math.sin(nowSec * 1.8 + i));
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(x, y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (theme.ambient === 'ember') {
      const x = ((seed * 6.3 + Math.sin(nowSec * 1.1 + i) * 22) % ARENA_SIZE + ARENA_SIZE) % ARENA_SIZE;
      const y = ARENA_SIZE - (((seed * 2.9 + nowSec * (24 + (i % 3) * 8)) % ARENA_SIZE));
      ctx.fillStyle = 'rgba(249, 115, 22, 0.55)';
      ctx.beginPath();
      ctx.arc(x, y, 2.6 + (i % 2), 0, Math.PI * 2);
      ctx.fill();
    } else if (theme.ambient === 'confetti') {
      const x = ((seed * 6.7 + Math.sin(nowSec * 1.3 + i) * 18) % ARENA_SIZE + ARENA_SIZE) % ARENA_SIZE;
      const y = ((seed * 3.3 + nowSec * (28 + (i % 4) * 6)) % ARENA_SIZE);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(nowSec * 2 + i);
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = FESTIVE_COLORS[i % FESTIVE_COLORS.length];
      ctx.fillRect(-3.5, -1.8, 7, 3.6);
      ctx.restore();
    }
  }
  ctx.restore();
}
