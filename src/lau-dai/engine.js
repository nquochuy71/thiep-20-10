// Pure geometry, deterministic 50-brick pile generator & physics for Xây lâu đài bắn ná.
// Phases: 'gather' (30s) -> 'build' (60s) -> 'battle' (slingshot until <=1 castle has bricks).

export const WORLD_HALF = 500;
export const BRICK_COUNT = 50;
export const BRICK_W = 42;
export const BRICK_H = 24;
export const BRICK_HIT_RADIUS = 20;
export const BRICK_MAX_HP = 2;

export const TRUCK_RADIUS = 22;
export const TRUCK_SPEED = 325;
export const GRAB_RANGE = 78;

export const PELLET_RADIUS = 10;
export const MAX_PULL = 140;
export const MIN_PULL_RATIO = 0.2;
export const MIN_SHOT_SPEED = 450;
export const MAX_SHOT_SPEED = 980;
export const SHOT_COOLDOWN_MS = 750;
export const PELLET_TTL_MS = 2_800;

export const GATHER_MS = 30_000;
export const BUILD_MS = 60_000;

export const PLAYER_THEMES = [
  {
    seat: 0,
    colorName: 'Đỏ san hô',
    main: '#e11d48',
    dark: '#9f1239',
    light: '#fb7185',
    mortar: '#881337',
    soft: 'rgba(225, 29, 72, 0.13)',
    softBg: '#ffe4e6',
  },
  {
    seat: 1,
    colorName: 'Xanh dương',
    main: '#2563eb',
    dark: '#1e3a8a',
    light: '#60a5fa',
    mortar: '#172554',
    soft: 'rgba(37, 99, 235, 0.13)',
    softBg: '#dbeafe',
  },
  {
    seat: 2,
    colorName: 'Vàng cam',
    main: '#d97706',
    dark: '#92400e',
    light: '#fbbf24',
    mortar: '#78350f',
    soft: 'rgba(217, 119, 6, 0.15)',
    softBg: '#fef3c7',
  },
  {
    seat: 3,
    colorName: 'Tím nho',
    main: '#7c3aed',
    dark: '#5b21b6',
    light: '#a78bfa',
    mortar: '#4c1d95',
    soft: 'rgba(124, 58, 237, 0.13)',
    softBg: '#ede9fe',
  },
];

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

function makeEdge(a, b, seat = null) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  let nx = -dy / len;
  let ny = dx / len;
  if (nx * mx + ny * my < 0) {
    nx = -nx;
    ny = -ny;
  }
  const tx = ny;
  const ty = -nx;
  const ix = -nx;
  const iy = -ny;
  const normalAngle = Math.atan2(ny, nx);
  return {
    a,
    b,
    mid: { x: mx, y: my },
    len,
    halfLen: len / 2,
    normal: { x: nx, y: ny },
    inward: { x: ix, y: iy },
    tangent: { x: tx, y: ty },
    seat,
    cameraAngle: Math.PI / 2 - normalAngle,
  };
}

export function createCastleArena(capacity) {
  let vertices = [];
  let edges = [];
  let shapeName = 'Hình vuông';
  let zoneDepth = 152;
  let pileRadius = 148;
  let cornerTrim = 36;

  if (capacity === 2) {
    const hw = 330;
    const hh = 435;
    vertices = [
      { x: -hw, y: hh },
      { x: hw, y: hh },
      { x: hw, y: -hh },
      { x: -hw, y: -hh },
    ];
    edges = [
      makeEdge(vertices[0], vertices[1], 0),
      makeEdge(vertices[2], vertices[3], 1),
      makeEdge(vertices[1], vertices[2], null),
      makeEdge(vertices[3], vertices[0], null),
    ];
    shapeName = 'Hình chữ nhật';
    zoneDepth = 188;
    pileRadius = 150;
    cornerTrim = 24;
  } else if (capacity === 3) {
    const R = 485;
    const v0 = { x: R * Math.cos(Math.PI / 6), y: R * Math.sin(Math.PI / 6) };
    const v1 = { x: R * Math.cos((5 * Math.PI) / 6), y: R * Math.sin((5 * Math.PI) / 6) };
    const v2 = { x: R * Math.cos(-Math.PI / 2), y: R * Math.sin(-Math.PI / 2) };
    vertices = [v0, v1, v2];
    edges = [
      makeEdge(v0, v1, 0),
      makeEdge(v2, v0, 1),
      makeEdge(v1, v2, 2),
    ];
    shapeName = 'Hình tam giác';
    zoneDepth = 138;
    pileRadius = 114;
    cornerTrim = 82;
  } else {
    const h = 420;
    vertices = [
      { x: -h, y: h },
      { x: h, y: h },
      { x: h, y: -h },
      { x: -h, y: -h },
    ];
    edges = [
      makeEdge(vertices[0], vertices[1], 0),
      makeEdge(vertices[1], vertices[2], 1),
      makeEdge(vertices[2], vertices[3], 2),
      makeEdge(vertices[3], vertices[0], 3),
    ];
    shapeName = 'Hình vuông';
    zoneDepth = 152;
    pileRadius = 150;
    cornerTrim = 54;
  }

  return {
    capacity,
    shapeName,
    vertices,
    edges,
    goalEdges: edges.filter((e) => e.seat !== null),
    wallEdges: edges.filter((e) => e.seat === null),
    zoneDepth,
    pileRadius,
    cornerTrim,
  };
}

export function getZoneEdge(arena, seat) {
  return arena.goalEdges.find((e) => e.seat === seat) ?? arena.goalEdges[0];
}

export function zoneHalfWidthAtDepth(arena, edge, depth) {
  if (arena.capacity === 3) {
    // Equilateral triangle narrows inward as depth rises
    const maxW = edge.halfLen - arena.cornerTrim;
    const shrink = depth * 0.58;
    return Math.max(46, maxW - shrink);
  }
  return Math.max(64, edge.halfLen - arena.cornerTrim);
}

export function zoneLocalToWorld(arena, seat, u, d) {
  const edge = getZoneEdge(arena, seat);
  const clampedD = Math.max(0.08, Math.min(0.92, d));
  const depth = clampedD * arena.zoneDepth;
  const hw = zoneHalfWidthAtDepth(arena, edge, depth);
  const clampedU = Math.max(-1, Math.min(1, u));
  return {
    x: edge.mid.x + edge.tangent.x * (clampedU * hw) + edge.inward.x * depth,
    y: edge.mid.y + edge.tangent.y * (clampedU * hw) + edge.inward.y * depth,
    edge,
    u: clampedU,
    d: clampedD,
  };
}

export function worldToZoneLocal(arena, seat, wx, wy) {
  const edge = getZoneEdge(arena, seat);
  const relX = wx - edge.mid.x;
  const relY = wy - edge.mid.y;
  const depth = relX * edge.inward.x + relY * edge.inward.y;
  const lat = relX * edge.tangent.x + relY * edge.tangent.y;
  const clampedD = Math.max(0.08, Math.min(0.92, depth / arena.zoneDepth));
  const hw = zoneHalfWidthAtDepth(arena, edge, clampedD * arena.zoneDepth);
  const clampedU = Math.max(-1, Math.min(1, lat / hw));
  return { u: clampedU, d: clampedD, rawDepth: depth, rawLat: lat, hw };
}

export function isPointInOwnZone(arena, seat, wx, wy) {
  const edge = getZoneEdge(arena, seat);
  const relX = wx - edge.mid.x;
  const relY = wy - edge.mid.y;
  const depth = relX * edge.inward.x + relY * edge.inward.y;
  const lat = relX * edge.tangent.x + relY * edge.tangent.y;
  if (depth < 0 || depth > arena.zoneDepth + 12) return false;
  const hw = zoneHalfWidthAtDepth(arena, edge, depth) + 28;
  return Math.abs(lat) <= hw;
}

export function getSlingshotAnchor(arena, seat) {
  const edge = getZoneEdge(arena, seat);
  return {
    x: edge.mid.x + edge.inward.x * 26,
    y: edge.mid.y + edge.inward.y * 26,
    edge,
  };
}

/**
 * Deterministic 50 scattered bricks placed randomly in the center pile.
 */
export function generateCenterPile(arena, seed = 1) {
  const rng = createSeededRng(seed);
  const bricks = [];
  const maxR = arena.pileRadius;

  for (let i = 0; i < BRICK_COUNT; i++) {
    let bx = 0;
    let by = 0;
    let found = false;
    for (let attempt = 0; attempt < 26; attempt++) {
      const ang = rng() * Math.PI * 2;
      const dist = Math.sqrt(rng()) * maxR;
      const cx = Math.cos(ang) * dist;
      const cy = Math.sin(ang) * dist;
      const overlap = bricks.some((b) => Math.hypot(b.x - cx, b.y - cy) < 28);
      if (!overlap) {
        bx = cx;
        by = cy;
        found = true;
        break;
      }
    }
    if (!found) {
      const ang = rng() * Math.PI * 2;
      const dist = Math.sqrt(rng()) * maxR;
      bx = Math.cos(ang) * dist;
      by = Math.sin(ang) * dist;
    }
    bricks.push({
      id: `p-${i}`,
      x: Math.round(bx * 10) / 10,
      y: Math.round(by * 10) / 10,
      rot: (rng() - 0.5) * 2.2,
      taken: false,
    });
  }
  return bricks;
}

export function createTruckState(arena, seat) {
  const p = zoneLocalToWorld(arena, seat, 0, 0.52);
  const angle = Math.atan2(p.edge.inward.y, p.edge.inward.x);
  return {
    seat,
    x: p.x,
    y: p.y,
    tx: p.x,
    ty: p.y,
    angle,
    ta: angle,
    carrying: null, // pile brick id when carrying 1 brick
    treadPhase: 0,
  };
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

export function clampPointInsideArena(arena, wx, wy, pad = TRUCK_RADIUS) {
  let x = wx;
  let y = wy;
  for (const edge of arena.edges) {
    const distOut = (x - edge.mid.x) * edge.normal.x + (y - edge.mid.y) * edge.normal.y;
    if (distOut > -pad) {
      const push = distOut + pad;
      x -= edge.normal.x * push;
      y -= edge.normal.y * push;
    }
  }
  return { x, y };
}

export function stepTruck(arena, truck, inputX, inputY, dtSec) {
  const dt = Math.min(Math.max(dtSec, 0), 0.05);
  const mag = Math.hypot(inputX, inputY);
  if (mag <= 0.08) return 0;
  const scale = Math.min(1, mag);
  const nx = inputX / mag;
  const ny = inputY / mag;
  truck.angle = lerpAngle(truck.angle, Math.atan2(ny, nx), dt * 16);
  const prevX = truck.x;
  const prevY = truck.y;
  const clamped = clampPointInsideArena(
    arena,
    truck.x + nx * TRUCK_SPEED * scale * dt,
    truck.y + ny * TRUCK_SPEED * scale * dt,
    TRUCK_RADIUS + 4
  );
  truck.x = clamped.x;
  truck.y = clamped.y;
  const moved = Math.hypot(truck.x - prevX, truck.y - prevY);
  truck.treadPhase = (truck.treadPhase + moved * 0.16) % 1000;
  return moved;
}

/**
 * Find the closest untaken pile brick roughly in front of the truck within grab range.
 */
export function findGrabbableBrick(truck, pileBricks) {
  if (truck.carrying) return null;
  const fx = Math.cos(truck.angle);
  const fy = Math.sin(truck.angle);
  let best = null;
  let bestScore = Infinity;

  for (const b of pileBricks) {
    if (b.taken) continue;
    const dx = b.x - truck.x;
    const dy = b.y - truck.y;
    const dist = Math.hypot(dx, dy);
    if (dist > GRAB_RANGE) continue;
    const dot = dist > 0.1 ? (dx * fx + dy * fy) / dist : 1;
    // Forgiving ~135° forward cone (cos ~ -0.35) so mobile players grab effortlessly
    if (dist > 34 && dot < -0.35) continue;
    const score = dist - dot * 18;
    if (score < bestScore) {
      bestScore = score;
      best = b;
    }
  }
  return best;
}

/**
 * Place a new brick into a player's castle zone while preventing heavy overlap.
 */
export function clampAndSeparateBrick(arena, seat, u, d, existingBricks, ignoreId = null) {
  let cu = Math.max(-0.92, Math.min(0.92, u));
  let cd = Math.max(0.14, Math.min(0.88, d));
  for (let pass = 0; pass < 3; pass++) {
    const curW = zoneLocalToWorld(arena, seat, cu, cd);
    for (const b of existingBricks) {
      if (b.id === ignoreId || b.seat !== seat || b.hp <= 0) continue;
      const bw = zoneLocalToWorld(arena, seat, b.u, b.d);
      const dx = curW.x - bw.x;
      const dy = curW.y - bw.y;
      const dist = Math.hypot(dx, dy);
      const minGap = 32;
      if (dist < minGap) {
        const push = minGap - dist;
        const ang = dist > 0.1 ? Math.atan2(dy, dx) : (pass * 1.1 + 0.4);
        const nextLocal = worldToZoneLocal(
          arena,
          seat,
          curW.x + Math.cos(ang) * push,
          curW.y + Math.sin(ang) * push
        );
        cu = Math.max(-0.92, Math.min(0.92, nextLocal.u));
        cd = Math.max(0.14, Math.min(0.88, nextLocal.d));
      }
    }
  }
  return { u: Math.round(cu * 1000) / 1000, d: Math.round(cd * 1000) / 1000 };
}

/**
 * Auto-arrange `count` remaining bricks neatly into rows inside the player's castle zone.
 */
export function autoPlaceBricks(arena, existingForSeat, count, seat, startSeq = 1) {
  const placed = [...existingForSeat];
  let seq = startSeq;
  const cols = arena.capacity === 3 ? 5 : 6;
  const rows = [0.78, 0.56, 0.34, 0.18];

  for (let i = 0; i < count; i++) {
    let chosen = null;
    outer: for (let r = 0; r < rows.length; r++) {
      const stagger = (r % 2) * 0.12;
      for (let c = 0; c < cols; c++) {
        const u = -0.82 + (c / Math.max(1, cols - 1)) * 1.64 + (stagger - 0.06);
        const d = rows[r];
        const testW = zoneLocalToWorld(arena, seat, u, d);
        const busy = placed.some((b) => {
          const bw = zoneLocalToWorld(arena, seat, b.u, b.d);
          return Math.hypot(bw.x - testW.x, bw.y - testW.y) < 30;
        });
        if (!busy) {
          chosen = { u: Math.max(-0.9, Math.min(0.9, u)), d };
          break outer;
        }
      }
    }
    if (!chosen) {
      const idx = placed.length;
      chosen = {
        u: ((idx % 7) - 3) * 0.25,
        d: 0.2 + ((Math.floor(idx / 7) % 4) * 0.2),
      };
    }
    const clean = clampAndSeparateBrick(arena, seat, chosen.u, chosen.d, placed);
    placed.push({
      id: `b-${seat}-${seq++}`,
      seat,
      u: clean.u,
      d: clean.d,
      hp: BRICK_MAX_HP,
    });
  }
  return { bricks: placed, nextSeq: seq };
}

export function launchPellet(arena, seat, pullX, pullY, seq, nowMs) {
  const pullDist = Math.hypot(pullX, pullY);
  const ratio = Math.min(1, pullDist / MAX_PULL);
  if (ratio < MIN_PULL_RATIO) return null;
  const anchor = getSlingshotAnchor(arena, seat);
  // Slingshot launches OPPOSITE to the pull-back vector
  const dirX = -pullX / (pullDist || 1);
  const dirY = -pullY / (pullDist || 1);
  const speed = MIN_SHOT_SPEED + (MAX_SHOT_SPEED - MIN_SHOT_SPEED) * ratio;
  return {
    id: `s-${seat}-${seq}`,
    seat,
    x: anchor.x,
    y: anchor.y,
    vx: dirX * speed,
    vy: dirY * speed,
    expiresAtMs: nowMs + PELLET_TTL_MS,
  };
}

/**
 * Step slingshot pellets with substeps; bounces off 2P hard side walls,
 * ignores own bricks, deals 1 HP damage to enemy bricks (2 hits destroy 1 brick).
 */
export function stepPellets(arena, pellets, castleBricks, dtSec, nowMs) {
  const events = [];
  const totalDt = Math.min(Math.max(dtSec, 0), 0.05);
  const substeps = Math.max(3, Math.ceil((MAX_SHOT_SPEED * totalDt) / 9));
  const dt = totalDt / substeps;

  for (let i = pellets.length - 1; i >= 0; i--) {
    const p = pellets[i];
    if (nowMs >= p.expiresAtMs) {
      pellets.splice(i, 1);
      continue;
    }

    let consumed = false;
    for (let s = 0; s < substeps && !consumed; s++) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Hard side walls bounce (2P rectangle)
      for (const wall of arena.wallEdges) {
        const distOut = (p.x - wall.mid.x) * wall.normal.x + (p.y - wall.mid.y) * wall.normal.y;
        if (distOut > -PELLET_RADIUS) {
          const push = distOut + PELLET_RADIUS;
          p.x -= wall.normal.x * push;
          p.y -= wall.normal.y * push;
          const vn = p.vx * wall.normal.x + p.vy * wall.normal.y;
          if (vn > 0) {
            p.vx -= 2 * vn * wall.normal.x;
            p.vy -= 2 * vn * wall.normal.y;
            events.push({ type: 'wall', x: p.x, y: p.y });
          }
        }
      }

      // Discard pellets that leave outer arena boundary past goal edges
      for (const goal of arena.goalEdges) {
        const distOut = (p.x - goal.mid.x) * goal.normal.x + (p.y - goal.mid.y) * goal.normal.y;
        if (distOut > 56) {
          consumed = true;
          break;
        }
      }
      if (consumed) break;

      // Check collision against enemy alive bricks (own bricks immune)
      const hitDistSq = (BRICK_HIT_RADIUS + PELLET_RADIUS) ** 2;
      for (const b of castleBricks) {
        if (b.hp <= 0 || b.seat === p.seat) continue;
        const bw = zoneLocalToWorld(arena, b.seat, b.u, b.d);
        const dx = p.x - bw.x;
        const dy = p.y - bw.y;
        if (dx * dx + dy * dy <= hitDistSq) {
          b.hp = Math.max(0, b.hp - 1);
          events.push({
            type: b.hp === 0 ? 'brick_break' : 'brick_crack',
            brickId: b.id,
            shooterSeat: p.seat,
            victimSeat: b.seat,
            hpLeft: b.hp,
            x: bw.x,
            y: bw.y,
          });
          consumed = true;
          break;
        }
      }
    }

    if (consumed) pellets.splice(i, 1);
  }
  return events;
}

export function countAliveBricksBySeat(castleBricks, capacity) {
  const counts = new Map();
  for (let s = 0; s < capacity; s++) counts.set(s, 0);
  for (const b of castleBricks) {
    if (b.hp > 0) counts.set(b.seat, (counts.get(b.seat) ?? 0) + 1);
  }
  return counts;
}

export function checkBattleWinner(castleBricks, capacity) {
  const counts = countAliveBricksBySeat(castleBricks, capacity);
  const aliveSeats = [];
  for (let s = 0; s < capacity; s++) {
    if ((counts.get(s) ?? 0) > 0) aliveSeats.push(s);
  }
  if (aliveSeats.length > 1) return { over: false, winnerSeat: null, tied: false, counts };
  if (aliveSeats.length === 1) return { over: true, winnerSeat: aliveSeats[0], tied: false, counts };
  return { over: true, winnerSeat: null, tied: true, counts };
}
