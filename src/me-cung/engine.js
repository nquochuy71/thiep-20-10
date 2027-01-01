// Pure simulation, deterministic braided maze generator & ricochet physics for Xe tăng mê cung.
// World: 9x9 cells of 100 units each => 900x900 square maze.

export const GRID_SIZE = 9;
export const CELL_SIZE = 100;
export const ARENA_SIZE = GRID_SIZE * CELL_SIZE; // 900
export const WALL_HALF = 5;
export const TANK_RADIUS = 23; // 46px diameter inside 100px wide corridors => smooth gliding!
export const TANK_SPEED = 195;
export const BARREL_LENGTH = 30;
export const BULLET_RADIUS = 7.5;
export const BULLET_SPEED = 320;
export const BULLET_TTL_MS = 10_000;
export const FIRE_INTERVAL_MS = 1_500;
export const RAPID_FIRE_INTERVAL_MS = 750;
export const GIFT_INTERVAL_MS = 10_000;
export const BUFF_GIFT_INTERVAL_MS = 10_000;
export const HP_GIFT_INTERVAL_MS = 20_000;
export const GIFT_RADIUS = 20;
export const MAX_HP = 100;
export const BASE_DAMAGE = 5;

export const PLAYER_THEMES = [
  {
    seat: 0,
    colorName: 'Đỏ san hô',
    hull: '#e11d48',
    dark: '#9f1239',
    turret: '#fb7185',
    bullet: '#f43f5e',
    softBg: '#ffe4e6',
    pad: 'rgba(225, 29, 72, 0.14)',
  },
  {
    seat: 1,
    colorName: 'Xanh dương',
    hull: '#2563eb',
    dark: '#1e3a8a',
    turret: '#60a5fa',
    bullet: '#3b82f6',
    softBg: '#dbeafe',
    pad: 'rgba(37, 99, 235, 0.14)',
  },
  {
    seat: 2,
    colorName: 'Vàng cam',
    hull: '#d97706',
    dark: '#92400e',
    turret: '#fbbf24',
    bullet: '#f59e0b',
    softBg: '#fef3c7',
    pad: 'rgba(217, 119, 6, 0.16)',
  },
  {
    seat: 3,
    colorName: 'Tím nho',
    hull: '#7c3aed',
    dark: '#5b21b6',
    turret: '#a78bfa',
    bullet: '#8b5cf6',
    softBg: '#ede9fe',
    pad: 'rgba(124, 58, 237, 0.14)',
  },
];

export const GIFT_TYPES = [
  { type: 'hp5', category: 'hp', label: '+5 HP', short: '+5 HP', color: '#16a34a', bg: '#dcfce7' },
  { type: 'hp10', category: 'hp', label: '+10 HP', short: '+10 HP', color: '#15803d', bg: '#bbf7d0' },
  { type: 'rapid5', category: 'buff', label: 'Bắn 0.75s/viên (5s)', short: '.75s·5s', color: '#ea580c', bg: '#ffedd5' },
  { type: 'rapid10', category: 'buff', label: 'Bắn 0.75s/viên (10s)', short: '.75s·10s', color: '#c2410c', bg: '#fed7aa' },
  { type: 'double5', category: 'buff', label: 'x2 đạn (5s)', short: '2đ·5s', color: '#7c3aed', bg: '#ede9fe' },
  { type: 'double10', category: 'buff', label: 'x2 đạn (10s)', short: '2đ·10s', color: '#6d28d9', bg: '#ddd6fe' },
  { type: 'shield5', category: 'buff', label: 'Bảo vệ (5s)', short: 'Khiên 5s', color: '#0284c7', bg: '#e0f2fe' },
  { type: 'shield10', category: 'buff', label: 'Bảo vệ (10s)', short: 'Khiên 10s', color: '#0369a1', bg: '#bae6fd' },
  { type: 'dmg5', category: 'buff', label: 'x2 sát thương (5s)', short: 'x2·5s', color: '#e11d48', bg: '#ffe4e6' },
  { type: 'dmg10', category: 'buff', label: 'x2 sát thương (10s)', short: 'x2·10s', color: '#be123c', bg: '#fecdd3' },
];

export function giftMeta(type) {
  return GIFT_TYPES.find((g) => g.type === type) ?? GIFT_TYPES[0];
}

// Deterministic Mulberry32 PRNG so every client builds the identical maze from mazeSeed
export function createSeededRng(seed) {
  let a = (seed >>> 0) || 1;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const MAZE_LAYOUTS = [
  { id: 'classic', name: 'Mê cung cổ điển' },
  { id: 'courtyard', name: 'Quảng trường trung tâm' },
  { id: 'rings', name: 'Vòng thành đồng tâm' },
  { id: 'pillars', name: 'Cột trụ đối xứng' },
  { id: 'crossroads', name: 'Ngã tư pháo đài' },
];

export const MAZE_THEME_IDS = ['tet', 'noel', 'halloween', 'trung-thu', 'le-hoi'];

/**
 * Deterministically select both a maze layout and a festive decoration theme
 * from mazeSeed so all 2–4 players see the exact same arena with zero SQL changes.
 */
export function pickMazePreset(seed = 1) {
  const s = (seed >>> 0) || 1;
  const layoutIdx = s % MAZE_LAYOUTS.length;
  // Use a separate mixed hash so theme and layout combine freely across matches
  const mixed = Math.imul(s ^ (s >>> 13), 0x45d9f3b) >>> 0;
  const themeIdx = mixed % MAZE_THEME_IDS.length;
  return {
    layoutId: MAZE_LAYOUTS[layoutIdx].id,
    layoutName: MAZE_LAYOUTS[layoutIdx].name,
    themeId: MAZE_THEME_IDS[themeIdx],
  };
}

function buildDfsBase(n, rng) {
  const hWalls = Array.from({ length: n + 1 }, () => Array(n).fill(true));
  const vWalls = Array.from({ length: n }, () => Array(n + 1).fill(true));
  const visited = Array.from({ length: n }, () => Array(n).fill(false));
  const stack = [[0, 0]];
  visited[0][0] = true;
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  while (stack.length > 0) {
    const [r, c] = stack[stack.length - 1];
    const choices = [];
    for (const [dr, dc] of dirs) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= 0 && nr < n && nc >= 0 && nc < n && !visited[nr][nc]) {
        choices.push([nr, nc, dr, dc]);
      }
    }
    if (!choices.length) {
      stack.pop();
      continue;
    }
    const [nr, nc, dr, dc] = choices[Math.floor(rng() * choices.length)];
    if (dr === -1) hWalls[r][c] = false;
    else if (dr === 1) hWalls[r + 1][c] = false;
    else if (dc === -1) vWalls[r][c] = false;
    else if (dc === 1) vWalls[r][c + 1] = false;
    visited[nr][nc] = true;
    stack.push([nr, nc]);
  }
  return { hWalls, vWalls };
}

function openInteriorWallsRandomly(hWalls, vWalls, n, rng, chance) {
  for (let r = 1; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (hWalls[r][c] && rng() < chance) hWalls[r][c] = false;
    }
  }
  for (let r = 0; r < n; r++) {
    for (let c = 1; c < n; c++) {
      if (vWalls[r][c] && rng() < chance) vWalls[r][c] = false;
    }
  }
}

/**
 * Guarantee 100% reachability across all 9x9 cells using BFS flood-fill,
 * opening a bordering interior wall whenever an isolated pocket exists.
 */
function ensureFullConnectivity(hWalls, vWalls, n, rng) {
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (let guard = 0; guard < n * n; guard++) {
    const seen = Array.from({ length: n }, () => Array(n).fill(false));
    const q = [[0, 0]];
    seen[0][0] = true;
    let count = 0;
    while (q.length > 0) {
      const [r, c] = q.shift();
      count += 1;
      if (r > 0 && !hWalls[r][c] && !seen[r - 1][c]) { seen[r - 1][c] = true; q.push([r - 1, c]); }
      if (r < n - 1 && !hWalls[r + 1][c] && !seen[r + 1][c]) { seen[r + 1][c] = true; q.push([r + 1, c]); }
      if (c > 0 && !vWalls[r][c] && !seen[r][c - 1]) { seen[r][c - 1] = true; q.push([r, c - 1]); }
      if (c < n - 1 && !vWalls[r][c + 1] && !seen[r][c + 1]) { seen[r][c + 1] = true; q.push([r, c + 1]); }
    }
    if (count === n * n) break;

    const frontiers = [];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!seen[r][c]) continue;
        for (const [dr, dc] of dirs) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < n && nc >= 0 && nc < n && !seen[nr][nc]) {
            frontiers.push([r, c, dr, dc]);
          }
        }
      }
    }
    if (!frontiers.length) break;
    const [r, c, dr, dc] = frontiers[Math.floor(rng() * frontiers.length)];
    if (dr === -1) hWalls[r][c] = false;
    else if (dr === 1) hWalls[r + 1][c] = false;
    else if (dc === -1) vWalls[r][c] = false;
    else if (dc === 1) vWalls[r][c + 1] = false;
  }
}

/**
 * Generate one of 5 distinct connected 9x9 maze topologies deterministically from seed.
 * Wall segments returned as AABBs { x1, y1, x2, y2, axis } for exact circle collision.
 */
export function generateMaze(seed = 1, forcedLayoutId = null) {
  const rng = createSeededRng(seed);
  const preset = pickMazePreset(seed);
  const layoutMeta = MAZE_LAYOUTS.find((l) => l.id === forcedLayoutId) ?? MAZE_LAYOUTS.find((l) => l.id === preset.layoutId) ?? MAZE_LAYOUTS[0];
  const n = GRID_SIZE;

  let hWalls;
  let vWalls;

  if (layoutMeta.id === 'courtyard') {
    ({ hWalls, vWalls } = buildDfsBase(n, rng));
    openInteriorWallsRandomly(hWalls, vWalls, n, rng, 0.36);
    // Open wide 3x3 central battle plaza (rows 3..5, cols 3..5)
    for (let r = 3; r <= 5; r++) {
      for (let c = 3; c <= 5; c++) {
        if (r > 3) hWalls[r][c] = false;
        if (c > 3) vWalls[r][c] = false;
      }
    }
    // Guarantee clean gates entering all 4 sides of plaza
    hWalls[3][4] = false;
    hWalls[6][4] = false;
    vWalls[4][3] = false;
    vWalls[4][6] = false;
  } else if (layoutMeta.id === 'rings') {
    // Open floor with 2 concentric fortress rings + randomized breach gates
    hWalls = Array.from({ length: n + 1 }, (_, r) => Array(n).fill(r === 0 || r === n));
    vWalls = Array.from({ length: n }, () => Array.from({ length: n + 1 }, (_, c) => c === 0 || c === n));
    for (let i = 1; i <= 7; i++) {
      hWalls[1][i] = true; hWalls[8][i] = true;
      vWalls[i][1] = true; vWalls[i][8] = true;
    }
    for (let i = 2; i <= 6; i++) {
      hWalls[2][i] = rng() < 0.72; hWalls[7][i] = rng() < 0.72;
      vWalls[i][2] = rng() < 0.72; vWalls[i][7] = rng() < 0.72;
    }
    for (let i = 3; i <= 5; i++) {
      hWalls[3][i] = rng() < 0.78; hWalls[6][i] = rng() < 0.78;
      vWalls[i][3] = rng() < 0.78; vWalls[i][6] = rng() < 0.78;
    }
    // Always open at least 2 random gates per side of outer ring
    for (const edge of [1, 8]) {
      hWalls[edge][1 + Math.floor(rng() * 3)] = false;
      hWalls[edge][5 + Math.floor(rng() * 3)] = false;
      vWalls[1 + Math.floor(rng() * 3)][edge] = false;
      vWalls[5 + Math.floor(rng() * 3)][edge] = false;
    }
  } else if (layoutMeta.id === 'pillars') {
    // Open arena with symmetric pillar baffles & flanking lanes for crisp ricochet shots
    hWalls = Array.from({ length: n + 1 }, (_, r) => Array(n).fill(r === 0 || r === n));
    vWalls = Array.from({ length: n }, () => Array.from({ length: n + 1 }, (_, c) => c === 0 || c === n));
    const blocks = [[1, 1], [1, 4], [1, 7], [4, 1], [4, 4], [4, 7], [7, 1], [7, 4], [7, 7]];
    for (const [br, bc] of blocks) {
      const mode = Math.floor(rng() * 4);
      if (mode === 0) { hWalls[br][bc] = true; vWalls[br][bc] = true; }
      else if (mode === 1) { hWalls[br + 1][bc] = true; vWalls[br][bc + 1] = true; }
      else if (mode === 2) { hWalls[br][bc] = true; hWalls[br + 1][bc] = rng() < 0.45; }
      else { vWalls[br][bc] = true; vWalls[br][bc + 1] = rng() < 0.45; }
    }
    // Add subtle diagonal accent walls halfway between pillars
    for (const [r, c] of [[2, 3], [2, 6], [6, 3], [6, 6]]) {
      if (rng() < 0.65) hWalls[r][c] = true;
      else vWalls[r][c] = true;
    }
  } else if (layoutMeta.id === 'crossroads') {
    // Grand open cross avenues (row 4 & col 4) connecting 4 distinct corner mini-mazes
    ({ hWalls, vWalls } = buildDfsBase(n, rng));
    openInteriorWallsRandomly(hWalls, vWalls, n, rng, 0.34);
    for (let i = 0; i < n; i++) {
      hWalls[4][i] = false;
      hWalls[5][i] = false;
      vWalls[i][4] = false;
      vWalls[i][5] = false;
    }
    // Add tactical shield divider at outer avenue tips only randomly
    if (rng() < 0.6) hWalls[4][0] = true;
    if (rng() < 0.6) hWalls[5][n - 1] = true;
  } else {
    // Classic winding braided DFS maze
    ({ hWalls, vWalls } = buildDfsBase(n, rng));
    openInteriorWallsRandomly(hWalls, vWalls, n, rng, 0.38);
  }

  ensureFullConnectivity(hWalls, vWalls, n, rng);

  // Build exact AABB wall boxes
  const walls = [];
  for (let r = 0; r <= n; r++) {
    for (let c = 0; c < n; c++) {
      if (!hWalls[r][c]) continue;
      const y = r * CELL_SIZE;
      walls.push({
        x1: c * CELL_SIZE - WALL_HALF,
        y1: y - WALL_HALF,
        x2: (c + 1) * CELL_SIZE + WALL_HALF,
        y2: y + WALL_HALF,
        axis: 'h',
      });
    }
  }
  for (let r = 0; r < n; r++) {
    for (let c = 0; c <= n; c++) {
      if (!vWalls[r][c]) continue;
      const x = c * CELL_SIZE;
      walls.push({
        x1: x - WALL_HALF,
        y1: r * CELL_SIZE - WALL_HALF,
        x2: x + WALL_HALF,
        y2: (r + 1) * CELL_SIZE + WALL_HALF,
        axis: 'v',
      });
    }
  }

  return {
    seed,
    size: n,
    layoutId: layoutMeta.id,
    layoutName: layoutMeta.name,
    themeId: preset.themeId,
    hWalls,
    vWalls,
    walls,
  };
}

export function getSpawnForSeat(seat, capacity = 4) {
  const tl = { x: CELL_SIZE * 0.5, y: CELL_SIZE * 0.5, angle: 0, label: 'Góc trên trái' };
  const tr = { x: ARENA_SIZE - CELL_SIZE * 0.5, y: CELL_SIZE * 0.5, angle: Math.PI, label: 'Góc trên phải' };
  const bl = { x: CELL_SIZE * 0.5, y: ARENA_SIZE - CELL_SIZE * 0.5, angle: 0, label: 'Góc dưới trái' };
  const br = { x: ARENA_SIZE - CELL_SIZE * 0.5, y: ARENA_SIZE - CELL_SIZE * 0.5, angle: Math.PI, label: 'Góc dưới phải' };
  if (capacity === 2) return seat === 0 ? tl : br;
  if (seat === 0) return tl;
  if (seat === 1) return tr;
  if (seat === 2) return bl;
  return br;
}

export function normalizeAngle(angle) {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function lerpAngle(from, to, t) {
  return from + normalizeAngle(to - from) * Math.min(1, Math.max(0, t));
}

export function createTankState(seat, capacity, nowMs = 0) {
  const sp = getSpawnForSeat(seat, capacity);
  return {
    seat,
    x: sp.x,
    y: sp.y,
    tx: sp.x,
    ty: sp.y,
    angle: sp.angle,
    ta: sp.angle,
    hp: MAX_HP,
    alive: true,
    hits: 0,
    gifts: 0,
    treadPhase: 0,
    lastFireMs: nowMs,
    shieldUntilMs: 0,
    rapidUntilMs: 0,
    dmgUntilMs: 0,
    doubleUntilMs: 0,
    hitFlash: 0,
  };
}

/**
 * Push a circle (x, y, radius) smoothly out of all maze wall AABBs.
 */
export function resolveCircleMazeWalls(x, y, radius, walls) {
  let cx = x;
  let cy = y;
  for (let pass = 0; pass < 2; pass++) {
    for (const w of walls) {
      const nearestX = Math.max(w.x1, Math.min(cx, w.x2));
      const nearestY = Math.max(w.y1, Math.min(cy, w.y2));
      const dx = cx - nearestX;
      const dy = cy - nearestY;
      const distSq = dx * dx + dy * dy;
      if (distSq < radius * radius) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = radius - dist;
          cx += (dx / dist) * push;
          cy += (dy / dist) * push;
        } else {
          // Inside box edge fallback: push along shortest axis
          const left = cx - w.x1;
          const right = w.x2 - cx;
          const top = cy - w.y1;
          const bottom = w.y2 - cy;
          const minSide = Math.min(left, right, top, bottom);
          if (minSide === left) cx = w.x1 - radius;
          else if (minSide === right) cx = w.x2 + radius;
          else if (minSide === top) cy = w.y1 - radius;
          else cy = w.y2 + radius;
        }
      }
    }
  }
  const bound = WALL_HALF + radius;
  cx = Math.max(bound, Math.min(ARENA_SIZE - bound, cx));
  cy = Math.max(bound, Math.min(ARENA_SIZE - bound, cy));
  return { x: cx, y: cy };
}

export function stepTankInMaze(tank, inputX, inputY, dtSec, walls) {
  if (!tank.alive) return 0;
  const dt = Math.min(Math.max(dtSec, 0), 0.06);
  const mag = Math.hypot(inputX, inputY);
  if (mag <= 0.08) return 0;

  const scale = Math.min(1, mag);
  const nx = inputX / mag;
  const ny = inputY / mag;
  const targetAngle = Math.atan2(ny, nx);
  tank.angle = lerpAngle(tank.angle, targetAngle, dt * 15);

  const prevX = tank.x;
  const prevY = tank.y;
  const resolved = resolveCircleMazeWalls(
    tank.x + nx * TANK_SPEED * scale * dt,
    tank.y + ny * TANK_SPEED * scale * dt,
    TANK_RADIUS,
    walls
  );
  tank.x = resolved.x;
  tank.y = resolved.y;
  const moved = Math.hypot(tank.x - prevX, tank.y - prevY);
  tank.treadPhase = (tank.treadPhase + moved * 0.16) % 1000;
  return moved;
}

export function getFireIntervalMs(tank, nowMs) {
  return tank.rapidUntilMs > nowMs ? RAPID_FIRE_INTERVAL_MS : FIRE_INTERVAL_MS;
}

function buildBulletAtAngle(tank, angle, seq, nowMs, walls) {
  const rawX = tank.x + Math.cos(angle) * BARREL_LENGTH;
  const rawY = tank.y + Math.sin(angle) * BARREL_LENGTH;
  // Pull muzzle inside corridor if tank nose is pressed flush against a wall
  const safe = resolveCircleMazeWalls(rawX, rawY, BULLET_RADIUS + 1, walls);
  const doubled = tank.dmgUntilMs > nowMs;
  return {
    id: `${tank.seat}-${seq}`,
    seat: tank.seat,
    x: safe.x,
    y: safe.y,
    vx: Math.cos(angle) * BULLET_SPEED,
    vy: Math.sin(angle) * BULLET_SPEED,
    dmg: doubled ? BASE_DAMAGE * 2 : BASE_DAMAGE,
    doubled,
    expiresAtMs: nowMs + BULLET_TTL_MS,
  };
}

export function spawnBulletFromTank(tank, seq, nowMs, walls) {
  return buildBulletAtAngle(tank, tank.angle, seq, nowMs, walls);
}

/**
 * Returns 1 bullet normally, or 2 spread bullets when the "x2 đạn" buff is active.
 */
export function spawnBulletsFromTank(tank, startSeq, nowMs, walls) {
  if (tank.doubleUntilMs > nowMs) {
    return [
      buildBulletAtAngle(tank, tank.angle - 0.14, startSeq + 1, nowMs, walls),
      buildBulletAtAngle(tank, tank.angle + 0.14, startSeq + 2, nowMs, walls),
    ];
  }
  return [buildBulletAtAngle(tank, tank.angle, startSeq + 1, nowMs, walls)];
}

/**
 * Step all bullets with substeps, reflecting cleanly off maze walls.
 * Bullets vanish at expiresAtMs (10s TTL), ignore their own owner tank,
 * bounce/get blocked by shields, and deal -2 HP (or -4 HP when doubled).
 */
export function stepBullets(bullets, tanksMap, walls, dtSec, nowMs) {
  const events = [];
  const totalDt = Math.min(Math.max(dtSec, 0), 0.05);
  const substeps = Math.max(2, Math.ceil(totalDt / 0.008));
  const dt = totalDt / substeps;

  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    if (nowMs >= b.expiresAtMs) {
      bullets.splice(i, 1);
      continue;
    }

    let consumed = false;
    for (let s = 0; s < substeps && !consumed; s++) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      // Wall ricochet (circle vs AABB)
      for (const w of walls) {
        const nearestX = Math.max(w.x1, Math.min(b.x, w.x2));
        const nearestY = Math.max(w.y1, Math.min(b.y, w.y2));
        const dx = b.x - nearestX;
        const dy = b.y - nearestY;
        const distSq = dx * dx + dy * dy;
        if (distSq < BULLET_RADIUS * BULLET_RADIUS) {
          const dist = Math.sqrt(distSq);
          let nx = 0;
          let ny = 0;
          if (dist > 0.0001) {
            nx = dx / dist;
            ny = dy / dist;
            b.x += nx * (BULLET_RADIUS - dist + 0.4);
            b.y += ny * (BULLET_RADIUS - dist + 0.4);
          } else {
            nx = w.axis === 'v' ? (b.vx >= 0 ? -1 : 1) : 0;
            ny = w.axis === 'h' ? (b.vy >= 0 ? -1 : 1) : 0;
          }
          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) {
            b.vx -= 2 * vn * nx;
            b.vy -= 2 * vn * ny;
          }
        }
      }

      // Clamp outer arena border safely
      const minB = WALL_HALF + BULLET_RADIUS;
      if (b.x < minB) { b.x = minB; b.vx = Math.abs(b.vx); }
      if (b.x > ARENA_SIZE - minB) { b.x = ARENA_SIZE - minB; b.vx = -Math.abs(b.vx); }
      if (b.y < minB) { b.y = minB; b.vy = Math.abs(b.vy); }
      if (b.y > ARENA_SIZE - minB) { b.y = ARENA_SIZE - minB; b.vy = -Math.abs(b.vy); }

      // Check tank hits — owner is completely immune ("Trúng viên mình không sao")
      const hitDistSq = (TANK_RADIUS + BULLET_RADIUS) ** 2;
      for (const tank of tanksMap.values()) {
        if (!tank.alive || tank.seat === b.seat) continue;
        const dx = b.x - tank.x;
        const dy = b.y - tank.y;
        if (dx * dx + dy * dy <= hitDistSq) {
          const shielded = tank.shieldUntilMs > nowMs;
          if (shielded) {
            events.push({ type: 'blocked', bulletId: b.id, victimSeat: tank.seat, x: b.x, y: b.y });
          } else {
            tank.hp = Math.max(0, tank.hp - b.dmg);
            tank.hitFlash = 1;
            const shooter = tanksMap.get(b.seat);
            if (shooter) shooter.hits += b.dmg;
            events.push({
              type: 'hit',
              bulletId: b.id,
              shooterSeat: b.seat,
              victimSeat: tank.seat,
              dmg: b.dmg,
              hpLeft: tank.hp,
              x: b.x,
              y: b.y,
            });
            if (tank.hp === 0) {
              tank.alive = false;
              events.push({ type: 'elim', victimSeat: tank.seat, bySeat: b.seat, x: tank.x, y: tank.y });
            }
          }
          consumed = true;
          break;
        }
      }
    }

    if (consumed) bullets.splice(i, 1);
  }
  return events;
}

export function pickRandomGift(tanksMap, seq, rng = Math.random, category = null) {
  const pool = category ? GIFT_TYPES.filter((g) => g.category === category) : GIFT_TYPES;
  const giftDef = pool[Math.floor(rng() * pool.length)] ?? GIFT_TYPES[0];
  const aliveTanks = [...tanksMap.values()].filter((t) => t.alive);
  let best = { x: CELL_SIZE * 4.5, y: CELL_SIZE * 4.5, dist: -1 };
  for (let i = 0; i < 20; i++) {
    const col = Math.floor(rng() * GRID_SIZE);
    const row = Math.floor(rng() * GRID_SIZE);
    const x = (col + 0.5) * CELL_SIZE;
    const y = (row + 0.5) * CELL_SIZE;
    let nearest = Infinity;
    for (const t of aliveTanks) nearest = Math.min(nearest, Math.hypot(t.x - x, t.y - y));
    if (nearest >= 120) {
      return { id: `g-${seq}`, type: giftDef.type, x, y };
    }
    if (nearest > best.dist) best = { x, y, dist: nearest };
  }
  return { id: `g-${seq}`, type: giftDef.type, x: best.x, y: best.y };
}

export function applyGiftToTank(tank, giftType, nowMs) {
  if (!tank.alive) return null;
  tank.gifts += 1;
  switch (giftType) {
    case 'hp5':
      tank.hp = Math.min(MAX_HP, tank.hp + 5);
      return '+5 HP';
    case 'hp10':
      tank.hp = Math.min(MAX_HP, tank.hp + 10);
      return '+10 HP';
    case 'rapid5':
      tank.rapidUntilMs = Math.max(tank.rapidUntilMs, nowMs) + 5_000;
      return 'Bắn 0.75s (5s)';
    case 'rapid10':
      tank.rapidUntilMs = Math.max(tank.rapidUntilMs, nowMs) + 10_000;
      return 'Bắn 0.75s (10s)';
    case 'double5':
      tank.doubleUntilMs = Math.max(tank.doubleUntilMs, nowMs) + 5_000;
      return 'x2 đạn (5s)';
    case 'double10':
      tank.doubleUntilMs = Math.max(tank.doubleUntilMs, nowMs) + 10_000;
      return 'x2 đạn (10s)';
    case 'shield5':
      tank.shieldUntilMs = Math.max(tank.shieldUntilMs, nowMs) + 5_000;
      return 'Bảo vệ 5s';
    case 'shield10':
      tank.shieldUntilMs = Math.max(tank.shieldUntilMs, nowMs) + 10_000;
      return 'Bảo vệ 10s';
    case 'dmg5':
      tank.dmgUntilMs = Math.max(tank.dmgUntilMs, nowMs) + 5_000;
      return 'x2 DMG (5s)';
    case 'dmg10':
      tank.dmgUntilMs = Math.max(tank.dmgUntilMs, nowMs) + 10_000;
      return 'x2 DMG (10s)';
    default:
      return null;
  }
}

export function checkMatchWinner(tanksMap) {
  const alive = [...tanksMap.values()].filter((t) => t.alive);
  if (alive.length > 1) return { over: false, winnerSeat: null, tied: false };
  if (alive.length === 1) return { over: true, winnerSeat: alive[0].seat, tied: false };
  return { over: true, winnerSeat: null, tied: true };
}
