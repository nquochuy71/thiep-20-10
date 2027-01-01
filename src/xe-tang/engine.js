// Pure simulation & rules module for Xe tăng cán bóng.
// Resolution-independent square world: 0..1000 on both axes.

export const ARENA_SIZE = 1000;
export const ARENA_PAD = 38;
export const TANK_RADIUS = 34;
export const TANK_SPEED = 215;
export const BALLOON_RADIUS = 19;
export const POP_DISTANCE = TANK_RADIUS + BALLOON_RADIUS; // 53 units
export const BALLOON_SPAWN_MARGIN = 48; // keeps random balloons inside border
export const SPAWN_DISTANCE = 105; // distance traveled per spawned balloon (~0.5s driving)
export const MIN_BALLOON_SPACING = 34;
export const MAX_BALLOONS_PER_PLAYER = 120;
export const MATCH_DURATION_MS = 120_000;

export const PLAYER_THEMES = [
  {
    seat: 0,
    colorName: 'Đỏ san hô',
    hull: '#e11d48',
    hullDark: '#9f1239',
    turret: '#fb7185',
    balloon: '#f43f5e',
    balloonHighlight: '#ffe4e6',
    softBg: '#ffe4e6',
    text: '#9f1239',
    pad: 'rgba(225, 29, 72, 0.16)',
    shape: 'circle',
  },
  {
    seat: 1,
    colorName: 'Xanh dương',
    hull: '#2563eb',
    hullDark: '#1e3a8a',
    turret: '#60a5fa',
    balloon: '#3b82f6',
    balloonHighlight: '#dbeafe',
    softBg: '#dbeafe',
    text: '#1e3a8a',
    pad: 'rgba(37, 99, 235, 0.16)',
    shape: 'diamond',
  },
  {
    seat: 2,
    colorName: 'Vàng cam',
    hull: '#d97706',
    hullDark: '#92400e',
    turret: '#fbbf24',
    balloon: '#f59e0b',
    balloonHighlight: '#fef3c7',
    softBg: '#fef3c7',
    text: '#92400e',
    pad: 'rgba(217, 119, 6, 0.18)',
    shape: 'triangle',
  },
  {
    seat: 3,
    colorName: 'Tím nho',
    hull: '#7c3aed',
    hullDark: '#5b21b6',
    turret: '#a78bfa',
    balloon: '#8b5cf6',
    balloonHighlight: '#ede9fe',
    softBg: '#ede9fe',
    text: '#5b21b6',
    pad: 'rgba(124, 58, 237, 0.16)',
    shape: 'star',
  },
];

const CORNERS = {
  tl: { x: 118, y: 118, angle: Math.PI / 4, label: 'Góc trên trái' },
  tr: { x: ARENA_SIZE - 118, y: 118, angle: (3 * Math.PI) / 4, label: 'Góc trên phải' },
  bl: { x: 118, y: ARENA_SIZE - 118, angle: -Math.PI / 4, label: 'Góc dưới trái' },
  br: { x: ARENA_SIZE - 118, y: ARENA_SIZE - 118, angle: (-3 * Math.PI) / 4, label: 'Góc dưới phải' },
};

export function getSpawnForSeat(seat, totalPlayers = 4) {
  if (totalPlayers === 2) {
    return seat === 0 ? { ...CORNERS.tl } : { ...CORNERS.br };
  }
  if (seat === 0) return { ...CORNERS.tl };
  if (seat === 1) return { ...CORNERS.tr };
  if (seat === 2) return { ...CORNERS.bl };
  return { ...CORNERS.br };
}

export function clampCoord(value, min = ARENA_PAD, max = ARENA_SIZE - ARENA_PAD) {
  return Math.max(min, Math.min(max, value));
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

export function createTankState(seat, totalPlayers) {
  const spawn = getSpawnForSeat(seat, totalPlayers);
  return {
    seat,
    x: spawn.x,
    y: spawn.y,
    angle: spawn.angle,
    speed: 0,
    distSinceSpawn: 0,
    nextSeq: 1,
    treadPhase: 0,
    spawned: 0,
    popped: 0,
  };
}

/**
 * Pick a random valid balloon position inside the square arena, keeping
 * clear of tanks (to avoid instant unfair pops) and existing balloons.
 */
export function pickRandomBalloonSpot(allTanks = [], allBalloons = [], rng = Math.random) {
  const min = BALLOON_SPAWN_MARGIN;
  const span = ARENA_SIZE - min * 2;

  const isClear = (x, y, minBalloonDist, minTankDist) => {
    for (const t of allTanks) {
      if (t && Math.hypot(t.x - x, t.y - y) < minTankDist) return false;
    }
    for (const b of allBalloons) {
      if (b && Math.hypot(b.x - x, b.y - y) < minBalloonDist) return false;
    }
    return true;
  };

  for (let i = 0; i < 24; i++) {
    const x = min + rng() * span;
    const y = min + rng() * span;
    if (isClear(x, y, MIN_BALLOON_SPACING + 12, POP_DISTANCE + 36)) {
      return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
    }
  }

  for (let i = 0; i < 16; i++) {
    const x = min + rng() * span;
    const y = min + rng() * span;
    if (isClear(x, y, MIN_BALLOON_SPACING, POP_DISTANCE + 10)) {
      return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
    }
  }

  // Fallback on very crowded arenas: pick best-spaced among a few candidates
  let best = { x: min + rng() * span, y: min + rng() * span, score: -1 };
  for (let i = 0; i < 10; i++) {
    const x = min + rng() * span;
    const y = min + rng() * span;
    let nearest = Infinity;
    for (const t of allTanks) {
      if (t) nearest = Math.min(nearest, Math.hypot(t.x - x, t.y - y));
    }
    for (const b of allBalloons) {
      if (b) nearest = Math.min(nearest, Math.hypot(b.x - x, b.y - y));
    }
    if (nearest > best.score) best = { x, y, score: nearest };
  }
  return { x: Math.round(best.x * 10) / 10, y: Math.round(best.y * 10) / 10 };
}

/**
 * Step the local tank forward using input vector (ix, iy) and dt in seconds.
 * Resolves arena wall bounds and soft push-apart against other tanks.
 * Spawns balloons at random clear coordinates in the arena after driving SPAWN_DISTANCE.
 * Returns { moved, spawnedBalloon }.
 */
export function stepLocalTank(
  tank,
  inputX,
  inputY,
  dtSec,
  otherTanks = [],
  allBalloons = [],
  rng = Math.random
) {
  const dt = Math.min(Math.max(dtSec, 0), 0.08);
  const mag = Math.hypot(inputX, inputY);
  let dx = 0;
  let dy = 0;

  if (mag > 0.08) {
    const scale = Math.min(1, mag);
    const nx = inputX / mag;
    const ny = inputY / mag;
    const targetAngle = Math.atan2(ny, nx);
    tank.angle = lerpAngle(tank.angle, targetAngle, dt * 14);
    tank.speed = TANK_SPEED * scale;
    dx = nx * tank.speed * dt;
    dy = ny * tank.speed * dt;
  } else {
    tank.speed = 0;
  }

  const prevX = tank.x;
  const prevY = tank.y;
  let nextX = clampCoord(tank.x + dx);
  let nextY = clampCoord(tank.y + dy);

  const minTankDist = TANK_RADIUS * 2;
  for (const other of otherTanks) {
    if (!other || other.seat === tank.seat) continue;
    const rx = nextX - other.x;
    const ry = nextY - other.y;
    const dist = Math.hypot(rx, ry);
    if (dist > 0.001 && dist < minTankDist) {
      const push = (minTankDist - dist) * 0.65;
      nextX = clampCoord(nextX + (rx / dist) * push);
      nextY = clampCoord(nextY + (ry / dist) * push);
    } else if (dist <= 0.001) {
      nextX = clampCoord(nextX + 2);
    }
  }

  tank.x = nextX;
  tank.y = nextY;

  const moved = Math.hypot(tank.x - prevX, tank.y - prevY);
  if (moved > 0.01) {
    tank.treadPhase = (tank.treadPhase + moved * 0.14) % 1000;
    tank.distSinceSpawn += moved;
  }

  let spawnedBalloon = null;
  if (tank.distSinceSpawn >= SPAWN_DISTANCE) {
    const ownCount = allBalloons.filter((b) => b && b.seat === tank.seat).length;
    if (ownCount < MAX_BALLOONS_PER_PLAYER) {
      tank.distSinceSpawn -= SPAWN_DISTANCE;
      const spot = pickRandomBalloonSpot([tank, ...otherTanks], allBalloons, rng);
      const seq = tank.nextSeq++;
      tank.spawned += 1;
      spawnedBalloon = {
        id: `${tank.seat}-${seq}`,
        seat: tank.seat,
        x: spot.x,
        y: spot.y,
        bornAt: Date.now(),
      };
    } else {
      // Cap reached: keep meter softly below 100% until one is popped
      tank.distSinceSpawn = SPAWN_DISTANCE * 0.99;
    }
  }

  return { moved, spawnedBalloon };
}

/**
 * Find opponent balloons crushed by the given tank.
 * Running over the tank's own balloons intentionally does nothing.
 */
export function findCrushedBalloons(tank, balloonsMap) {
  const crushed = [];
  const popDistSq = POP_DISTANCE * POP_DISTANCE;
  for (const balloon of balloonsMap.values()) {
    if (balloon.seat === tank.seat) continue;
    const dx = tank.x - balloon.x;
    const dy = tank.y - balloon.y;
    if (dx * dx + dy * dy <= popDistSq) {
      crushed.push(balloon);
    }
  }
  return crushed;
}

/**
 * Build deterministic match standings from seat score records.
 * Winner = highest remaining balloons; tie flag is true if multiple share the top count.
 */
export function computeStandings(players = [], balloonsMap = null, poppedCountsBySeat = null, spawnedBySeat = null) {
  const remainingBySeat = new Map();
  if (balloonsMap) {
    for (const b of balloonsMap.values()) {
      remainingBySeat.set(b.seat, (remainingBySeat.get(b.seat) ?? 0) + 1);
    }
  }

  const rows = players.map((p) => ({
    seat: p.seat,
    remaining: balloonsMap ? (remainingBySeat.get(p.seat) ?? 0) : (p.remaining ?? 0),
    popped: poppedCountsBySeat ? (poppedCountsBySeat.get(p.seat) ?? 0) : (p.popped ?? 0),
    spawned: spawnedBySeat ? (spawnedBySeat.get(p.seat) ?? 0) : (p.spawned ?? 0),
  }));

  rows.sort((a, b) => b.remaining - a.remaining || b.popped - a.popped || a.seat - b.seat);
  const topRemaining = rows[0]?.remaining ?? 0;
  const tied = rows.filter((r) => r.remaining === topRemaining).length > 1;
  return { rows, tied, topRemaining };
}

export function isValidBalloonPayload(payload, capacity) {
  if (!payload || typeof payload !== 'object') return false;
  const seat = Number(payload.seat);
  if (!Number.isInteger(seat) || seat < 0 || seat >= capacity) return false;
  if (typeof payload.id !== 'string' || !new RegExp(`^${seat}-\\d{1,5}$`).test(payload.id)) return false;
  const x = Number(payload.x);
  const y = Number(payload.y);
  return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= ARENA_SIZE && y >= 0 && y <= ARENA_SIZE;
}

export function formatMatchClock(remainingMs) {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}
