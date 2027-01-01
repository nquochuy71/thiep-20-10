// Pure geometry, deterministic 50-brick pile generator & physics for Xây lâu đài bắn ná.
// Phases: 'gather' (2m gather bricks & build walls around 5 protected items) -> 'countdown' (5s) -> 'battle' (slingshot until <=1 player has protected items left).

export const WORLD_HALF = 500;
export const BRICK_COUNT = 50;
export const BRICK_W = 32;
export const BRICK_H = 18;
export const BRICK_HIT_RADIUS = 16;
export const BRICK_MAX_HP = 2;

export const TRUCK_RADIUS = 19;
export const TRUCK_SPEED = 325;
export const GRAB_RANGE = 78;

export const PELLET_RADIUS = 7.5;
export const MAX_PULL = 140;
export const MIN_PULL_RATIO = 0.16;
export const MIN_SHOT_SPEED = 470;
export const MAX_SHOT_SPEED = 1040;
export const SHOT_COOLDOWN_MS = 720;
export const PELLET_TTL_MS = 3_000;
export const FIXED_DT = 1 / 120;
export const SLING_HEIGHT = 24;
export const PELLET_GRAVITY = 420;
export const PELLET_AIR_DRAG = 0.045;
export const WALL_RESTITUTION = 0.86;
export const GROUND_RESTITUTION = 0.5;
export const GROUND_FRICTION = 0.78;
export const MAX_GROUND_BOUNCES = 2;

export const GATHER_MS = 120_000; // 2 phút lấy gạch & xếp tường bảo vệ 5 họa tiết
export const BUILD_MS = 0; // Không còn giai đoạn xếp gạch riêng
export const COUNTDOWN_MS = 5_200; // Đếm ngược 5-4-3-2-1-CHIẾN!

export const PROTECTED_ITEM_COUNT = 5;
export const OBSTACLE_HIT_RADIUS = 19;
export const OBSTACLE_MAX_HP = 2;
export const BOMB_SPLASH_RADIUS = 78;

// Hidden rewards distributed randomly inside the 50 center bricks (28 reward bricks total)
export const BRICK_REWARDS = [
  { id: 'pierce', name: 'Đạn xuyên gạch', short: 'Xuyên gạch', count: 2, durationMs: 10_000, color: '#06b6d4', bg: '#cffafe' },
  { id: 'x2dmg', name: 'X2 sát thương', short: 'X2 ST', count: 10, durationMs: 10_000, color: '#d97706', bg: '#fef3c7' },
  { id: 'destroyer', name: 'Siêu đạn hủy diệt', short: 'Hủy diệt', count: 1, durationMs: 7_000, color: '#dc2626', bg: '#fee2e2', rare: true },
  { id: 'multi2', name: 'Đạn bắn 2 viên', short: '2 viên', count: 8, durationMs: 10_000, color: '#2563eb', bg: '#dbeafe' },
  { id: 'multi3', name: 'Đạn bắn 3 viên', short: '3 viên', count: 2, durationMs: 9_000, color: '#7c3aed', bg: '#ede9fe', rare: true },
  { id: 'multi5', name: 'Đạn bắn 5 viên', short: '5 viên', count: 1, durationMs: 8_000, color: '#9333ea', bg: '#f3e8ff', rare: true },
  { id: 'bomb', name: 'Đạn nổ lan', short: 'Nổ lan', count: 4, durationMs: 10_000, color: '#ea580c', bg: '#ffedd5' },
];

export const REWARD_BY_ID = new Map(BRICK_REWARDS.map((r) => [r.id, r]));

export function getRewardMeta(id) {
  return REWARD_BY_ID.get(id) ?? null;
}

export function createEmptyBuffs() {
  return {
    pierceUntil: 0,
    x2dmgUntil: 0,
    destroyerUntil: 0,
    bombUntil: 0,
    multi2Until: 0,
    multi3Until: 0,
    multi5Until: 0,
  };
}

export function applyBrickReward(buffs, rewardId, nowMs) {
  const meta = getRewardMeta(rewardId);
  if (!meta || !buffs) return null;
  const until = nowMs + meta.durationMs;
  const key = `${rewardId}Until`;
  buffs[key] = Math.max(buffs[key] ?? 0, until);
  return meta;
}

export function getActiveBuffSnapshot(buffs, nowMs) {
  if (!buffs) {
    return { pierce: false, x2dmg: false, destroyer: false, bomb: false, multiCount: 1, active: [] };
  }
  const pierce = (buffs.pierceUntil ?? 0) > nowMs;
  const x2dmg = (buffs.x2dmgUntil ?? 0) > nowMs;
  const destroyer = (buffs.destroyerUntil ?? 0) > nowMs;
  const bomb = (buffs.bombUntil ?? 0) > nowMs;
  const multi5 = (buffs.multi5Until ?? 0) > nowMs;
  const multi3 = (buffs.multi3Until ?? 0) > nowMs;
  const multi2 = (buffs.multi2Until ?? 0) > nowMs;
  const multiCount = multi5 ? 5 : multi3 ? 3 : multi2 ? 2 : 1;

  const active = [];
  if (destroyer) active.push({ id: 'destroyer', remMs: buffs.destroyerUntil - nowMs, meta: REWARD_BY_ID.get('destroyer') });
  if (multi5) active.push({ id: 'multi5', remMs: buffs.multi5Until - nowMs, meta: REWARD_BY_ID.get('multi5') });
  else if (multi3) active.push({ id: 'multi3', remMs: buffs.multi3Until - nowMs, meta: REWARD_BY_ID.get('multi3') });
  else if (multi2) active.push({ id: 'multi2', remMs: buffs.multi2Until - nowMs, meta: REWARD_BY_ID.get('multi2') });
  if (bomb) active.push({ id: 'bomb', remMs: buffs.bombUntil - nowMs, meta: REWARD_BY_ID.get('bomb') });
  if (pierce) active.push({ id: 'pierce', remMs: buffs.pierceUntil - nowMs, meta: REWARD_BY_ID.get('pierce') });
  if (x2dmg) active.push({ id: 'x2dmg', remMs: buffs.x2dmgUntil - nowMs, meta: REWARD_BY_ID.get('x2dmg') });

  return { pierce, x2dmg, destroyer, bomb, multiCount, active };
}

export const OBSTACLE_TYPES = [
  { id: 'pig', name: 'Con heo', color: '#f472b6' },
  { id: 'chicken', name: 'Con gà', color: '#ef4444' },
  { id: 'duck', name: 'Con vịt', color: '#f59e0b' },
  { id: 'ball', name: 'Trái banh', color: '#334155' },
  { id: 'dog', name: 'Con chó', color: '#d97706' },
  { id: 'cat', name: 'Con mèo', color: '#fb923c' },
  { id: 'motorbike', name: 'Xe máy', color: '#dc2626' },
  { id: 'car', name: 'Xe hơi', color: '#2563eb' },
  { id: 'house', name: 'Ngôi nhà', color: '#b91c1c' },
  { id: 'pole', name: 'Cột điện', color: '#64748b' },
  { id: 'tree', name: 'Cây xanh', color: '#16a34a' },
  { id: 'flowerpot', name: 'Chậu hoa', color: '#eab308' },
  { id: 'computer', name: 'Máy tính', color: '#0284c7' },
  { id: 'table', name: 'Cái bàn', color: '#92400e' },
  { id: 'chair', name: 'Cái ghế', color: '#a16207' },
  { id: 'hammock', name: 'Cái võng', color: '#059669' },
  { id: 'pot', name: 'Cái nồi', color: '#78716c' },
  { id: 'fridge', name: 'Tủ lạnh', color: '#38bdf8' },
  { id: 'jar', name: 'Lu nước', color: '#9a3412' },
  { id: 'cow', name: 'Con bò', color: '#78350f' },
  { id: 'buffalo', name: 'Con trâu', color: '#475569' },
  { id: 'bike', name: 'Xe đạp', color: '#0d9488' },
  { id: 'hay', name: 'Đống rơm', color: '#ca8a04' },
  { id: 'boat', name: 'Xuồng ba lá', color: '#854d0e' },
  { id: 'fan', name: 'Quạt máy', color: '#0ea5e9' },
  { id: 'tv', name: 'Tivi cổ', color: '#7c2d12' },
];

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

function makeCircleArcEdge(radius, arcStart, arcEnd, seat) {
  const arcMid = (arcStart + arcEnd) / 2;
  const arcSpan = arcEnd - arcStart;
  const nx = Math.cos(arcMid);
  const ny = Math.sin(arcMid);
  const len = radius * arcSpan;
  return {
    a: { x: radius * Math.cos(arcStart), y: radius * Math.sin(arcStart) },
    b: { x: radius * Math.cos(arcEnd), y: radius * Math.sin(arcEnd) },
    mid: { x: radius * nx, y: radius * ny },
    len,
    halfLen: len / 2,
    normal: { x: nx, y: ny },
    inward: { x: -nx, y: -ny },
    tangent: { x: ny, y: -nx },
    seat,
    arcStart,
    arcEnd,
    arcMid,
    arcSpan,
    cameraAngle: Math.PI / 2 - arcMid,
  };
}

export function createCastleArena(capacity) {
  let vertices = [];
  let edges = [];
  let shapeName = 'Hình vuông rộng';
  let zoneDepth = 176;
  let pileRadius = 158;
  let cornerTrim = 44;
  let isCircle = false;
  let circleRadius = 0;

  if (capacity === 2) {
    const hw = 340;
    const hh = 442;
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
    zoneDepth = 192;
    pileRadius = 154;
    cornerTrim = 24;
  } else if (capacity === 3) {
    // Spacious full circle divided into 3 equal 120° curved yards (replaces cramped triangle!)
    isCircle = true;
    circleRadius = 492;
    const a0 = Math.PI / 6;
    const a1 = (5 * Math.PI) / 6;
    const a2 = (3 * Math.PI) / 2;
    vertices = [
      { x: circleRadius * Math.cos(a0), y: circleRadius * Math.sin(a0) },
      { x: circleRadius * Math.cos(a1), y: circleRadius * Math.sin(a1) },
      { x: circleRadius * Math.cos(a2), y: circleRadius * Math.sin(a2) },
    ];
    edges = [
      makeCircleArcEdge(circleRadius, a0, a1, 0), // bottom 120° arc
      makeCircleArcEdge(circleRadius, -Math.PI / 2, a0, 1), // upper-right 120° arc
      makeCircleArcEdge(circleRadius, a1, a2, 2), // upper-left 120° arc
    ];
    shapeName = 'Hình tròn (3 cung)';
    zoneDepth = 176;
    pileRadius = 152;
    cornerTrim = 32;
  } else {
    // Wider 4-player square (+34% more playable area!)
    const h = 486;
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
    shapeName = 'Hình vuông rộng';
    zoneDepth = 176;
    pileRadius = 166;
    cornerTrim = 44;
  }

  return {
    capacity,
    shapeName,
    isCircle,
    circleRadius,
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
  if (arena.isCircle) {
    const r = Math.max(120, arena.circleRadius - depth);
    return Math.max(90, r * (edge.arcSpan / 2 - 0.055));
  }
  if (arena.capacity === 4) {
    // Crisp 45°-mitered 4-player yard so adjacent players' territories never overlap in corners!
    return Math.max(96, edge.halfLen - depth - 24);
  }
  return Math.max(64, edge.halfLen - arena.cornerTrim);
}

export function zoneLocalToWorld(arena, seat, u, d) {
  const edge = getZoneEdge(arena, seat);
  const clampedD = Math.max(0.08, Math.min(0.92, d));
  const depth = clampedD * arena.zoneDepth;
  const clampedU = Math.max(-1, Math.min(1, u));

  if (arena.isCircle) {
    const r = arena.circleRadius - depth;
    const usableHalf = edge.arcSpan / 2 - 0.055;
    const theta = edge.arcMid - clampedU * usableHalf;
    const nx = Math.cos(theta);
    const ny = Math.sin(theta);
    return {
      x: r * nx,
      y: r * ny,
      edge: {
        ...edge,
        normal: { x: nx, y: ny },
        inward: { x: -nx, y: -ny },
        tangent: { x: ny, y: -nx },
      },
      u: clampedU,
      d: clampedD,
    };
  }

  const hw = zoneHalfWidthAtDepth(arena, edge, depth);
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
  if (arena.isCircle) {
    const r = Math.hypot(wx, wy);
    const depth = arena.circleRadius - r;
    const clampedD = Math.max(0.08, Math.min(0.92, depth / arena.zoneDepth));
    const usableHalf = edge.arcSpan / 2 - 0.055;
    const diff = normalizeAngle(Math.atan2(wy, wx) - edge.arcMid);
    const clampedU = Math.max(-1, Math.min(1, -diff / usableHalf));
    const hw = zoneHalfWidthAtDepth(arena, edge, clampedD * arena.zoneDepth);
    return { u: clampedU, d: clampedD, rawDepth: depth, rawLat: -diff * Math.max(120, r), hw };
  }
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
  if (arena.isCircle) {
    const r = Math.hypot(wx, wy);
    const depth = arena.circleRadius - r;
    if (depth < 0 || depth > arena.zoneDepth + 14) return false;
    const diff = Math.abs(normalizeAngle(Math.atan2(wy, wx) - edge.arcMid));
    return diff <= edge.arcSpan / 2 + 0.04;
  }
  const relX = wx - edge.mid.x;
  const relY = wy - edge.mid.y;
  const depth = relX * edge.inward.x + relY * edge.inward.y;
  const lat = relX * edge.tangent.x + relY * edge.tangent.y;
  if (depth < 0 || depth > arena.zoneDepth + 12) return false;
  if (arena.capacity === 4) {
    return Math.abs(lat) <= Math.max(80, edge.halfLen - depth) + 10;
  }
  const hw = zoneHalfWidthAtDepth(arena, edge, depth) + 28;
  return Math.abs(lat) <= hw;
}

/**
 * Strict check requiring the entire truck body to sit cleanly INSIDE the player's own yard
 * before unloading a carried brick.
 */
export function isTruckFullyInOwnZone(arena, seat, wx, wy, radius = TRUCK_RADIUS) {
  const edge = getZoneEdge(arena, seat);
  if (arena.isCircle) {
    const r = Math.hypot(wx, wy);
    const depth = arena.circleRadius - r;
    if (depth < radius * 0.9 || depth > arena.zoneDepth - radius * 0.85) return false;
    const diff = Math.abs(normalizeAngle(Math.atan2(wy, wx) - edge.arcMid));
    const angularPad = radius / Math.max(120, r);
    return diff <= edge.arcSpan / 2 - angularPad;
  }
  const relX = wx - edge.mid.x;
  const relY = wy - edge.mid.y;
  const depth = relX * edge.inward.x + relY * edge.inward.y;
  const lat = relX * edge.tangent.x + relY * edge.tangent.y;
  if (depth < radius * 0.9 || depth > arena.zoneDepth - radius * 0.85) return false;
  if (arena.capacity === 4) {
    return Math.abs(lat) <= Math.max(70, edge.halfLen - depth) - radius * 0.9;
  }
  const hw = zoneHalfWidthAtDepth(arena, edge, depth);
  return Math.abs(lat) <= hw - radius * 0.45;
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
 * Deterministic 50 scattered bricks placed randomly in the center pile,
 * with all 7 special reward types shuffled randomly into random bricks.
 */
export function generateCenterPile(arena, seed = 1) {
  const rng = createSeededRng(seed);
  const bricks = [];
  const maxR = arena.pileRadius;

  // Build deterministic shuffled reward slots across the 50 bricks
  const rewardSlots = [];
  for (const r of BRICK_REWARDS) {
    for (let k = 0; k < r.count; k++) rewardSlots.push(r.id);
  }
  while (rewardSlots.length < BRICK_COUNT) rewardSlots.push(null);
  const rewardRng = createSeededRng(((seed ^ 0x2f6e2b1) >>> 0) || 1);
  for (let i = rewardSlots.length - 1; i > 0; i--) {
    const j = Math.floor(rewardRng() * (i + 1));
    [rewardSlots[i], rewardSlots[j]] = [rewardSlots[j], rewardSlots[i]];
  }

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
      reward: rewardSlots[i] ?? null,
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
    vx: 0,
    vy: 0,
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
  if (arena.isCircle) {
    const r = Math.hypot(wx, wy);
    const maxR = Math.max(40, arena.circleRadius - pad);
    if (r > maxR) {
      return { x: (wx / r) * maxR, y: (wy / r) * maxR };
    }
    return { x: wx, y: wy };
  }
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

export function stepTruck(arena, truck, inputX, inputY, dtSec, solidCircles = []) {
  const dt = Math.min(Math.max(dtSec, 0), 0.05);
  if (typeof truck.vx !== 'number') truck.vx = 0;
  if (typeof truck.vy !== 'number') truck.vy = 0;

  const mag = Math.hypot(inputX, inputY);
  let targetVx = 0;
  let targetVy = 0;
  if (mag > 0.08) {
    const scale = Math.min(1, mag);
    const nx = inputX / mag;
    const ny = inputY / mag;
    targetVx = nx * TRUCK_SPEED * scale;
    targetVy = ny * TRUCK_SPEED * scale;
  }

  // Smooth physical acceleration & braking friction (prevents jerky starts/stops & jitter spin)
  const response = mag > 0.08 ? 15 : 12;
  const blend = 1 - Math.exp(-response * dt);
  truck.vx += (targetVx - truck.vx) * blend;
  truck.vy += (targetVy - truck.vy) * blend;

  const spd = Math.hypot(truck.vx, truck.vy);
  if (spd < 3 && mag <= 0.08) {
    truck.vx = 0;
    truck.vy = 0;
    return 0;
  }

  // Rotate smoothly along velocity/input only when moving decisively (eliminates spin jitter)
  if (mag > 0.14) {
    truck.angle = lerpAngle(truck.angle, Math.atan2(inputY, inputX), 1 - Math.exp(-15 * dt));
  } else if (spd > 28) {
    truck.angle = lerpAngle(truck.angle, Math.atan2(truck.vy, truck.vx), 1 - Math.exp(-10 * dt));
  }

  const prevX = truck.x;
  const prevY = truck.y;
  let cx = truck.x + truck.vx * dt;
  let cy = truck.y + truck.vy * dt;

  // Solid collision so truck can NEVER drive over bricks or yard obstacles
  for (let pass = 0; pass < 2; pass++) {
    for (const s of solidCircles) {
      const dx = cx - s.x;
      const dy = cy - s.y;
      const minDist = TRUCK_RADIUS + s.r;
      const distSq = dx * dx + dy * dy;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        const nx = dist > 0.001 ? dx / dist : 1;
        const ny = dist > 0.001 ? dy / dist : 0;
        const push = minDist - dist;
        cx += nx * push;
        cy += ny * push;
        // Project out inward velocity along normal for smooth sliding along bricks
        const vn = truck.vx * nx + truck.vy * ny;
        if (vn < 0) {
          truck.vx -= vn * nx * 1.05;
          truck.vy -= vn * ny * 1.05;
        }
      }
    }
    const clamped = clampPointInsideArena(arena, cx, cy, TRUCK_RADIUS + 4);
    if (clamped.x !== cx) truck.vx *= 0.4;
    if (clamped.y !== cy) truck.vy *= 0.4;
    cx = clamped.x;
    cy = clamped.y;
  }

  truck.x = cx;
  truck.y = cy;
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
 * Rotate screen-space joystick/WASD input into world space according to cameraAngle
 * so UP always drives toward center of the player's screen regardless of seat (2P/3P/4P).
 */
export function screenInputToWorld(inputX, inputY, cameraAngle = 0) {
  const c = Math.cos(-cameraAngle);
  const s = Math.sin(-cameraAngle);
  return {
    x: inputX * c - inputY * s,
    y: inputX * s + inputY * c,
  };
}

/**
 * Generate 5 unique, immovable protected Mekong Delta / Vietnamese household items per player.
 * Guaranteed completely different items AND positions across players in the same match
 * and across different matches. Placed in the back/mid yard so players can build
 * protective brick walls in front of them!
 */
export function generateYardObstacles(arena, seed = 1) {
  const result = [];
  const usedSignatures = new Set();
  const count = PROTECTED_ITEM_COUNT;

  // Shuffle the 26-item pool once per match so all 2-4 players receive disjoint sets (4*5 = 20 <= 26!)
  const matchRng = createSeededRng(((seed ^ 0x51f15e5) >>> 0) || 1);
  const deck = [...OBSTACLE_TYPES];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(matchRng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  for (let seat = 0; seat < arena.capacity; seat++) {
    const picked = deck.slice(seat * count, seat * count + count);
    let seatItems = [];

    for (let attempt = 0; attempt < 10; attempt++) {
      const mixed = ((seed ^ Math.imul(seat + 1, 0x9e3779b1) ^ Math.imul(attempt + 1, 0x85ebca6b)) >>> 0) || 1;
      const rng = createSeededRng(mixed);
      const placed = [];
      const baseMinGap = arena.capacity === 3 ? 56 : 70;

      for (let k = 0; k < picked.length; k++) {
        let chosen = null;
        // Try progressively softer spacing if tight on triangle corners, always guaranteeing 5 items
        for (const minGap of [baseMinGap, baseMinGap * 0.78, 42]) {
          for (let tries = 0; tries < 36; tries++) {
            // Back & mid yard (d: 0.16..0.56) leaves front band open for building brick walls!
            const u = -0.84 + rng() * 1.68;
            const d = 0.16 + rng() * 0.4;
            const candW = zoneLocalToWorld(arena, seat, u, d);
            const tooClose = placed.some((o) => {
              const ow = zoneLocalToWorld(arena, seat, o.u, o.d);
              return Math.hypot(ow.x - candW.x, ow.y - candW.y) < minGap;
            });
            if (!tooClose) {
              chosen = {
                id: `o-${seat}-${k}`,
                seat,
                type: picked[k].id,
                u: Math.round(u * 1000) / 1000,
                d: Math.round(d * 1000) / 1000,
                hp: OBSTACLE_MAX_HP,
              };
              break;
            }
          }
          if (chosen) break;
        }
        if (!chosen) {
          // Guaranteed deterministic fallback slot inside own yard
          const u = -0.76 + (k / Math.max(1, count - 1)) * 1.52;
          const d = 0.22 + (k % 2) * 0.22;
          chosen = {
            id: `o-${seat}-${k}`,
            seat,
            type: picked[k].id,
            u: Math.round(u * 1000) / 1000,
            d: Math.round(d * 1000) / 1000,
            hp: OBSTACLE_MAX_HP,
          };
        }
        placed.push(chosen);
      }

      const sig = placed.map((o) => `${o.type}:${Math.round(o.u * 10)}:${Math.round(o.d * 10)}`).sort().join('|');
      seatItems = placed;
      if (!usedSignatures.has(sig) && placed.length === count) {
        usedSignatures.add(sig);
        break;
      }
    }

    result.push(...seatItems);
  }

  return result;
}

/**
 * Clamp and separate a player-repositioned yard obstacle strictly inside own territory.
 */
export function clampAndSeparateObstacle(arena, seat, u, d, obstacles, castleBricks = [], ignoreId = null) {
  let cu = Math.max(-0.88, Math.min(0.88, u));
  let cd = Math.max(0.18, Math.min(0.86, d));
  for (let pass = 0; pass < 3; pass++) {
    const curW = zoneLocalToWorld(arena, seat, cu, cd);
    for (const o of obstacles) {
      if (o.id === ignoreId || o.seat !== seat || o.hp <= 0) continue;
      const ow = zoneLocalToWorld(arena, seat, o.u, o.d);
      const dx = curW.x - ow.x;
      const dy = curW.y - ow.y;
      const dist = Math.hypot(dx, dy);
      const minGap = 46;
      if (dist < minGap) {
        const push = minGap - dist;
        const ang = dist > 0.1 ? Math.atan2(dy, dx) : (pass * 1.1 + 0.3);
        const nextLocal = worldToZoneLocal(arena, seat, curW.x + Math.cos(ang) * push, curW.y + Math.sin(ang) * push);
        cu = Math.max(-0.88, Math.min(0.88, nextLocal.u));
        cd = Math.max(0.18, Math.min(0.86, nextLocal.d));
      }
    }
    for (const b of castleBricks) {
      if (b.seat !== seat || b.hp <= 0) continue;
      const bw = zoneLocalToWorld(arena, seat, b.u, b.d);
      const dx = curW.x - bw.x;
      const dy = curW.y - bw.y;
      const dist = Math.hypot(dx, dy);
      const minGap = 38;
      if (dist < minGap) {
        const push = minGap - dist;
        const ang = dist > 0.1 ? Math.atan2(dy, dx) : (pass * 0.9 + 0.6);
        const nextLocal = worldToZoneLocal(arena, seat, curW.x + Math.cos(ang) * push, curW.y + Math.sin(ang) * push);
        cu = Math.max(-0.88, Math.min(0.88, nextLocal.u));
        cd = Math.max(0.18, Math.min(0.86, nextLocal.d));
      }
    }
  }
  return { u: Math.round(cu * 1000) / 1000, d: Math.round(cd * 1000) / 1000 };
}

/**
 * Place a new brick into a player's castle zone while preventing heavy overlap
 * with existing bricks OR intact yard obstacles.
 */
export function clampAndSeparateBrick(arena, seat, u, d, existingBricks, ignoreId = null, obstacles = []) {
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
      const minGap = 26;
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
    for (const o of obstacles) {
      if (o.seat !== seat || o.hp <= 0) continue;
      const ow = zoneLocalToWorld(arena, seat, o.u, o.d);
      const dx = curW.x - ow.x;
      const dy = curW.y - ow.y;
      const dist = Math.hypot(dx, dy);
      const minGap = 36;
      if (dist < minGap) {
        // Prefer tucking behind obstacle (smaller d) for natural defensive cover
        const push = minGap - dist;
        const nx = dist > 0.1 ? dx / dist : 0;
        const ny = dist > 0.1 ? dy / dist : 0;
        const nextLocal = worldToZoneLocal(arena, seat, curW.x + nx * push, curW.y + ny * push);
        cu = Math.max(-0.92, Math.min(0.92, nextLocal.u));
        cd = Math.max(0.14, Math.min(0.88, nextLocal.d));
      }
    }
  }
  return { u: Math.round(cu * 1000) / 1000, d: Math.round(cd * 1000) / 1000 };
}

/**
 * Auto-arrange `count` remaining bricks neatly into rows inside the player's castle zone
 * (preferring rows tucked behind yard obstacles for cover).
 */
export function autoPlaceBricks(arena, existingForSeat, count, seat, startSeq = 1, obstacles = []) {
  const placed = [...existingForSeat];
  let seq = startSeq;
  const cols = arena.capacity === 3 ? 5 : 6;
  const rows = [0.24, 0.38, 0.56, 0.76];

  for (let i = 0; i < count; i++) {
    let chosen = null;
    outer: for (let r = 0; r < rows.length; r++) {
      const stagger = (r % 2) * 0.12;
      for (let c = 0; c < cols; c++) {
        const u = -0.82 + (c / Math.max(1, cols - 1)) * 1.64 + (stagger - 0.06);
        const d = rows[r];
        const testW = zoneLocalToWorld(arena, seat, u, d);
        const busyBrick = placed.some((b) => {
          const bw = zoneLocalToWorld(arena, seat, b.u, b.d);
          return Math.hypot(bw.x - testW.x, bw.y - testW.y) < 30;
        });
        const busyObs = obstacles.some((o) => {
          if (o.seat !== seat || o.hp <= 0) return false;
          const ow = zoneLocalToWorld(arena, seat, o.u, o.d);
          return Math.hypot(ow.x - testW.x, ow.y - testW.y) < 42;
        });
        if (!busyBrick && !busyObs) {
          chosen = { u: Math.max(-0.9, Math.min(0.9, u)), d };
          break outer;
        }
      }
    }
    if (!chosen) {
      const idx = placed.length;
      chosen = {
        u: ((idx % 7) - 3) * 0.25,
        d: 0.18 + ((Math.floor(idx / 7) % 4) * 0.18),
      };
    }
    const clean = clampAndSeparateBrick(arena, seat, chosen.u, chosen.d, placed, null, obstacles);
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

export function launchPellet(arena, seat, pullX, pullY, idOrSeq, nowMs, mods = {}) {
  const pullDist = Math.hypot(pullX, pullY);
  const ratio = Math.min(1, pullDist / MAX_PULL);
  if (ratio < MIN_PULL_RATIO) return null;
  const anchor = getSlingshotAnchor(arena, seat);
  // Slingshot launches OPPOSITE to the pull-back vector
  const baseAngle = Math.atan2(-pullY, -pullX) + (mods.angleOffset || 0);
  const dirX = Math.cos(baseAngle);
  const dirY = Math.sin(baseAngle);
  const speed = MIN_SHOT_SPEED + (MAX_SHOT_SPEED - MIN_SHOT_SPEED) * ratio;
  // Parabolic vertical loft proportional to pull power so shots arc gracefully across the arena
  const vz = 165 + 160 * ratio;
  const id = typeof idOrSeq === 'string' ? idOrSeq : `s-${seat}-${idOrSeq}`;
  const destroyer = Boolean(mods.destroyer);
  const pierce = Boolean(mods.pierce);
  const x2dmg = Boolean(mods.x2dmg);
  const bomb = Boolean(mods.bomb);
  return {
    id,
    seat,
    x: anchor.x,
    y: anchor.y,
    z: SLING_HEIGHT,
    vx: dirX * speed,
    vy: dirY * speed,
    vz,
    rot: baseAngle,
    spin: (dirX >= 0 ? 1 : -1) * (8 + ratio * 10),
    bounces: 0,
    spawnedAtMs: nowMs,
    expiresAtMs: nowMs + PELLET_TTL_MS,
    errX: 0,
    errY: 0,
    trail: [{ x: anchor.x, y: anchor.y, z: SLING_HEIGHT }],
    damage: destroyer ? 99 : x2dmg ? 2 : 1,
    pierceBricks: destroyer ? 99 : pierce ? 3 : 0,
    pierceItems: destroyer ? 99 : 0,
    bomb,
    destroyer,
    x2dmg,
    pierce,
    hitIds: [],
  };
}

/**
 * Launch 1, 2, 3, or 5 pellets in a tight fan volley based on active player reward buffs!
 */
export function launchPelletVolley(arena, seat, pullX, pullY, baseId, nowMs, activeBuffs = {}) {
  const count = activeBuffs.multiCount || 1;
  const spreads =
    count === 5
      ? [-0.21, -0.105, 0, 0.105, 0.21]
      : count === 3
        ? [-0.115, 0, 0.115]
        : count === 2
          ? [-0.068, 0.068]
          : [0];

  const list = [];
  for (let i = 0; i < spreads.length; i++) {
    const id = count === 1 ? baseId : `${baseId}-${i}`;
    const p = launchPellet(arena, seat, pullX, pullY, id, nowMs, {
      angleOffset: spreads[i],
      destroyer: activeBuffs.destroyer,
      pierce: activeBuffs.pierce,
      x2dmg: activeBuffs.x2dmg,
      bomb: activeBuffs.bomb,
    });
    if (p) list.push(p);
  }
  return list;
}

function applyExplosionSplash(arena, originX, originY, shooterSeat, splashDamage, castleBricks, obstacles, excludeId, events) {
  const radSq = BOMB_SPLASH_RADIUS * BOMB_SPLASH_RADIUS;
  events.push({
    type: 'explosion',
    shooterSeat,
    x: originX,
    y: originY,
    radius: BOMB_SPLASH_RADIUS,
  });

  for (const b of castleBricks) {
    if (b.hp <= 0 || b.seat === shooterSeat || b.id === excludeId) continue;
    const bw = zoneLocalToWorld(arena, b.seat, b.u, b.d);
    const dx = bw.x - originX;
    const dy = bw.y - originY;
    if (dx * dx + dy * dy <= radSq) {
      b.hp = Math.max(0, b.hp - splashDamage);
      const broke = b.hp === 0;
      events.push({
        type: broke ? 'brick_break' : 'brick_crack',
        brickId: b.id,
        shooterSeat,
        victimSeat: b.seat,
        hpLeft: b.hp,
        reward: broke ? (b.reward ?? null) : null,
        x: bw.x,
        y: bw.y,
        vx: dx * 5,
        vy: dy * 5,
      });
    }
  }

  for (const o of obstacles) {
    if (o.hp <= 0 || o.seat === shooterSeat || o.id === excludeId) continue;
    const ow = zoneLocalToWorld(arena, o.seat, o.u, o.d);
    const dx = ow.x - originX;
    const dy = ow.y - originY;
    if (dx * dx + dy * dy <= radSq) {
      o.hp = Math.max(0, o.hp - splashDamage);
      events.push({
        type: o.hp === 0 ? 'obstacle_break' : 'obstacle_crack',
        obstacleId: o.id,
        obstacleType: o.type,
        shooterSeat,
        victimSeat: o.seat,
        hpLeft: o.hp,
        x: ow.x,
        y: ow.y,
        vx: dx * 5,
        vy: dy * 5,
      });
    }
  }
}

/**
 * Step slingshot pellets with true 3D parabolic gravity arc, air drag, ground skips,
 * elastic 2P side-wall ricochet, and 2-hit enemy brick/obstacle destruction.
 * Set options.authoritative = false on non-host clients for identical smooth local flight
 * without mutating authoritative HP before host confirms.
 */
export function stepPellets(arena, pellets, castleBricks, dtSec, nowMs, obstacles = [], options = {}) {
  const authoritative = options.authoritative !== false;
  const events = [];
  const totalDt = Math.min(Math.max(dtSec, 0), 0.05);
  if (totalDt <= 0 || pellets.length === 0) return events;

  const substeps = Math.max(2, Math.ceil((MAX_SHOT_SPEED * totalDt) / 9));
  const dt = totalDt / substeps;
  const dragFactor = Math.exp(-PELLET_AIR_DRAG * dt);

  for (let i = pellets.length - 1; i >= 0; i--) {
    const p = pellets[i];
    if (nowMs >= p.expiresAtMs) {
      pellets.splice(i, 1);
      continue;
    }

    // Backwards-compatible defaults for pellets constructed manually in tests or sync packets
    if (typeof p.z !== 'number') p.z = SLING_HEIGHT;
    if (typeof p.vz !== 'number') p.vz = 140;
    if (typeof p.bounces !== 'number') p.bounces = 0;
    if (typeof p.rot !== 'number') p.rot = 0;
    if (typeof p.spin !== 'number') p.spin = 10;

    let consumed = false;
    for (let s = 0; s < substeps && !consumed; s++) {
      // Horizontal motion with subtle realistic air drag
      p.vx *= dragFactor;
      p.vy *= dragFactor;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Vertical ballistic gravity arc + realistic ground skip bounces
      p.vz -= PELLET_GRAVITY * dt;
      p.z += p.vz * dt;
      p.rot += p.spin * dt;

      if (p.z <= 0) {
        p.z = 0;
        const impactVz = Math.abs(p.vz);
        if (p.bounces < MAX_GROUND_BOUNCES && impactVz > 45 && Math.hypot(p.vx, p.vy) > 110) {
          p.bounces += 1;
          p.vz = impactVz * GROUND_RESTITUTION;
          p.vx *= GROUND_FRICTION;
          p.vy *= GROUND_FRICTION;
          p.spin *= 0.72;
          events.push({ type: 'bounce', pelletId: p.id, seat: p.seat, x: p.x, y: p.y, intensity: Math.min(1, impactVz / 260) });
        } else {
          // Stone loses energy and settles into the courtyard sand
          events.push({ type: 'settle', pelletId: p.id, seat: p.seat, x: p.x, y: p.y });
          consumed = true;
          break;
        }
      }

      // Hard side walls ricochet (2P rectangle) with realistic restitution & spin flip
      for (const wall of arena.wallEdges) {
        const distOut = (p.x - wall.mid.x) * wall.normal.x + (p.y - wall.mid.y) * wall.normal.y;
        if (distOut > -PELLET_RADIUS) {
          const push = distOut + PELLET_RADIUS;
          p.x -= wall.normal.x * push;
          p.y -= wall.normal.y * push;
          const vn = p.vx * wall.normal.x + p.vy * wall.normal.y;
          if (vn > 0) {
            p.vx = (p.vx - 2 * vn * wall.normal.x) * WALL_RESTITUTION;
            p.vy = (p.vy - 2 * vn * wall.normal.y) * WALL_RESTITUTION;
            p.spin = -p.spin * 0.85;
            events.push({ type: 'wall', pelletId: p.id, x: p.x, y: p.y, z: p.z });
          }
        }
      }

      // Discard pellets that leave outer arena boundary past goal edges/arcs
      if (arena.isCircle) {
        if (Math.hypot(p.x, p.y) > arena.circleRadius + 56) {
          consumed = true;
        }
      } else {
        for (const goal of arena.goalEdges) {
          const distOut = (p.x - goal.mid.x) * goal.normal.x + (p.y - goal.mid.y) * goal.normal.y;
          if (distOut > 56) {
            consumed = true;
            break;
          }
        }
      }
      if (consumed) break;

      // Check collision against enemy protective BRICK WALLS FIRST so bricks shield the 5 items behind!
      const hitDistSq = (BRICK_HIT_RADIUS + PELLET_RADIUS) ** 2;
      const dmg = p.damage || 1;
      if (!Array.isArray(p.hitIds)) p.hitIds = [];

      for (const b of castleBricks) {
        if (b.hp <= 0 || b.seat === p.seat || p.hitIds.includes(b.id)) continue;
        const bw = zoneLocalToWorld(arena, b.seat, b.u, b.d);
        const dx = p.x - bw.x;
        const dy = p.y - bw.y;
        if (dx * dx + dy * dy <= hitDistSq) {
          p.hitIds.push(b.id);
          const willPierce = (p.pierceBricks || 0) > 0;
          if (authoritative) {
            b.hp = Math.max(0, b.hp - dmg);
            const broke = b.hp === 0;
            events.push({
              type: broke ? 'brick_break' : 'brick_crack',
              pelletId: willPierce ? null : p.id,
              brickId: b.id,
              shooterSeat: p.seat,
              victimSeat: b.seat,
              hpLeft: b.hp,
              reward: broke ? (b.reward ?? null) : null,
              x: bw.x,
              y: bw.y,
              vx: p.vx,
              vy: p.vy,
            });
            if (p.bomb) {
              applyExplosionSplash(arena, bw.x, bw.y, p.seat, Math.min(2, dmg), castleBricks, obstacles, b.id, events);
            }
          } else {
            events.push({ type: 'predicted_hit', pelletId: willPierce ? null : p.id, x: bw.x, y: bw.y });
          }
          if (willPierce) {
            p.pierceBricks -= 1;
            p.vx *= 0.94;
            p.vy *= 0.94;
          } else {
            consumed = true;
            break;
          }
        }
      }
      if (consumed) break;

      // Check collision against enemy protected yard items (own items pass-through; 2 hits destroy, or 1 hit with x2dmg/destroyer!)
      const obsHitDistSq = (OBSTACLE_HIT_RADIUS + PELLET_RADIUS) ** 2;
      for (const o of obstacles) {
        if (o.hp <= 0 || o.seat === p.seat || p.hitIds.includes(o.id)) continue;
        const ow = zoneLocalToWorld(arena, o.seat, o.u, o.d);
        const dx = p.x - ow.x;
        const dy = p.y - ow.y;
        if (dx * dx + dy * dy <= obsHitDistSq) {
          p.hitIds.push(o.id);
          const willPierceItem = (p.pierceItems || 0) > 0;
          if (authoritative) {
            o.hp = Math.max(0, o.hp - dmg);
            events.push({
              type: o.hp === 0 ? 'obstacle_break' : 'obstacle_crack',
              pelletId: willPierceItem ? null : p.id,
              obstacleId: o.id,
              obstacleType: o.type,
              shooterSeat: p.seat,
              victimSeat: o.seat,
              hpLeft: o.hp,
              x: ow.x,
              y: ow.y,
              vx: p.vx,
              vy: p.vy,
            });
            if (p.bomb) {
              applyExplosionSplash(arena, ow.x, ow.y, p.seat, Math.min(2, dmg), castleBricks, obstacles, o.id, events);
            }
          } else {
            events.push({ type: 'predicted_hit', pelletId: willPierceItem ? null : p.id, x: ow.x, y: ow.y });
          }
          if (willPierceItem) {
            p.pierceItems -= 1;
            p.vx *= 0.94;
            p.vy *= 0.94;
          } else {
            consumed = true;
            break;
          }
        }
      }
    }

    if (consumed) {
      pellets.splice(i, 1);
    } else if (Array.isArray(p.trail)) {
      const last = p.trail[p.trail.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= 8) {
        p.trail.push({ x: p.x, y: p.y, z: p.z });
        if (p.trail.length > 12) p.trail.shift();
      }
    }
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

export function countAliveObstaclesBySeat(obstacles, capacity) {
  const counts = new Map();
  for (let s = 0; s < capacity; s++) counts.set(s, 0);
  for (const o of obstacles) {
    if (o.hp > 0) counts.set(o.seat, (counts.get(o.seat) ?? 0) + 1);
  }
  return counts;
}

/**
 * Winner check: each player protects their 5 village items behind brick walls.
 * Losing all 5 protected items eliminates that player; last player standing wins!
 */
export function checkBattleWinner(obstacles, capacity) {
  const counts = countAliveObstaclesBySeat(obstacles, capacity);
  const aliveSeats = [];
  for (let s = 0; s < capacity; s++) {
    if ((counts.get(s) ?? 0) > 0) aliveSeats.push(s);
  }
  if (aliveSeats.length > 1) return { over: false, winnerSeat: null, tied: false, counts };
  if (aliveSeats.length === 1) return { over: true, winnerSeat: aliveSeats[0], tied: false, counts };
  return { over: true, winnerSeat: null, tied: true, counts };
}
