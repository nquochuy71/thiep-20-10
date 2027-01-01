// Pure geometry, 10-species herd simulation (68 roaming animals) & lasso catching engine for Bắt động vật.
// 2-4 players, 2-minute match, aim + throw lasso -> rapid tap "Kéo" -> auto-reel & score!

export const WORLD_HALF = 500;
export const MEADOW_RADIUS = 382;
export const POST_RADIUS = 446;
export const MATCH_MS = 120_000; // 2 phút
export const FIXED_DT = 1 / 60;

export const LASSO_THROW_SPEED = 940;
export const LASSO_RETRACT_SPEED = 1180;
export const LASSO_REEL_SPEED = 860;
export const LASSO_LOOP_RADIUS = 16;
export const MAX_LASSO_RANGE = 830;

// Exact 10 species spec: (count; pulls; points) with decreasing speed matching pull difficulty
export const ANIMAL_SPECIES = [
  { id: 'elephant', name: 'Voi', count: 1, pulls: 50, points: 50, speed: 175, radius: 28, color: '#64748b', accent: '#94a3b8' },
  { id: 'rhino', name: 'Tê giác', count: 1, pulls: 45, points: 45, speed: 162, radius: 26, color: '#475569', accent: '#cbd5e1' },
  { id: 'hippo', name: 'Hà mã', count: 2, pulls: 40, points: 40, speed: 148, radius: 25, color: '#7c3aed', accent: '#c4b5fd' },
  { id: 'tiger', name: 'Hổ', count: 4, pulls: 30, points: 30, speed: 132, radius: 22, color: '#ea580c', accent: '#fed7aa' },
  { id: 'lion', name: 'Sư tử', count: 4, pulls: 30, points: 30, speed: 128, radius: 22, color: '#d97706', accent: '#fde68a' },
  { id: 'bear', name: 'Gấu', count: 5, pulls: 25, points: 25, speed: 112, radius: 21, color: '#78350f', accent: '#d6a472' },
  { id: 'buffalo', name: 'Trâu', count: 6, pulls: 20, points: 20, speed: 98, radius: 20, color: '#334155', accent: '#94a3b8' },
  { id: 'cow', name: 'Bò', count: 10, pulls: 15, points: 15, speed: 84, radius: 18, color: '#92400e', accent: '#fef3c7' },
  { id: 'pig', name: 'Heo', count: 15, pulls: 10, points: 10, speed: 70, radius: 16, color: '#ec4899', accent: '#fbcfe8' },
  { id: 'chicken', name: 'Gà', count: 20, pulls: 5, points: 5, speed: 56, radius: 14, color: '#dc2626', accent: '#fef08a' },
];

export const SPECIES_BY_ID = new Map(ANIMAL_SPECIES.map((s) => [s.id, s]));
export const TOTAL_ANIMALS = ANIMAL_SPECIES.reduce((sum, s) => sum + s.count, 0); // 68

export const PLAYER_THEMES = [
  { seat: 0, colorName: 'Đỏ san hô', main: '#e11d48', dark: '#9f1239', light: '#fb7185', softBg: '#ffe4e6' },
  { seat: 1, colorName: 'Xanh dương', main: '#2563eb', dark: '#1e3a8a', light: '#60a5fa', softBg: '#dbeafe' },
  { seat: 2, colorName: 'Vàng cam', main: '#d97706', dark: '#92400e', light: '#fbbf24', softBg: '#fef3c7' },
  { seat: 3, colorName: 'Tím nho', main: '#7c3aed', dark: '#5b21b6', light: '#a78bfa', softBg: '#ede9fe' },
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

export function createSafariArena(capacity) {
  const meadowRadius = capacity === 2 ? MEADOW_RADIUS : capacity === 3 ? 418 : 434;
  const postRadius = meadowRadius + 60;
  const maxRange = Math.round(postRadius * 1.9);
  const angles =
    capacity === 2
      ? [Math.PI / 2, -Math.PI / 2]
      : capacity === 3
        ? [Math.PI / 2, -Math.PI / 6, (-5 * Math.PI) / 6]
        : [Math.PI / 2, 0, -Math.PI / 2, Math.PI];

  const posts = angles.map((ang, seat) => {
    const x = Math.cos(ang) * postRadius;
    const y = Math.sin(ang) * postRadius;
    const ix = -Math.cos(ang);
    const iy = -Math.sin(ang);
    const tx = -iy;
    const ty = ix;
    return {
      seat,
      angle: ang,
      x,
      y,
      inward: { x: ix, y: iy },
      tangent: { x: tx, y: ty },
      cameraAngle: Math.PI / 2 - ang,
    };
  });

  return {
    capacity,
    meadowRadius,
    postRadius,
    maxRange,
    posts,
  };
}

export function getPlayerPost(arena, seat) {
  return arena.posts.find((p) => p.seat === seat) ?? arena.posts[0];
}

export function generateAnimals(arena, seed = 1) {
  const rng = createSeededRng(seed);
  const animals = [];
  let seq = 0;

  for (const sp of ANIMAL_SPECIES) {
    for (let i = 0; i < sp.count; i++) {
      const maxR = arena.meadowRadius - sp.radius - 16;
      const dist = Math.sqrt(rng()) * maxR;
      const theta = rng() * Math.PI * 2;
      const heading = rng() * Math.PI * 2;
      animals.push({
        id: seq++,
        species: sp.id,
        name: sp.name,
        pulls: sp.pulls,
        points: sp.points,
        speed: sp.speed,
        radius: sp.radius,
        x: Math.cos(theta) * dist,
        y: Math.sin(theta) * dist,
        tx: Math.cos(theta) * dist,
        ty: Math.sin(theta) * dist,
        heading,
        tHeading: heading,
        turnRate: (rng() - 0.5) * 1.6,
        turnTimer: 0.4 + rng() * 1.4,
        state: 'free', // 'free' | 'hooked' | 'reeling' | 'caught'
        hookedBy: null,
        bobPhase: rng() * Math.PI * 2,
      });
    }
  }
  return animals;
}

export function createLassoState(arena, seat) {
  const post = getPlayerPost(arena, seat);
  return {
    seat,
    state: 'idle', // 'idle' | 'throwing' | 'retracting' | 'hooked' | 'reeling'
    x: post.x,
    y: post.y,
    dirX: post.inward.x,
    dirY: post.inward.y,
    dist: 0,
    hookDist: 0,
    animalId: null,
    pullsDone: 0,
    pullsNeeded: 0,
    tugFlash: 0,
  };
}

export function clampAimDirection(post, rawX, rawY) {
  const mag = Math.hypot(rawX, rawY);
  if (mag < 0.001) return { x: post.inward.x, y: post.inward.y };
  const nx = rawX / mag;
  const ny = rawY / mag;
  // Project into post's forward hemisphere (within ±78° of inward)
  const forward = nx * post.inward.x + ny * post.inward.y;
  const lat = nx * post.tangent.x + ny * post.tangent.y;
  const minForward = Math.cos((78 * Math.PI) / 180);
  if (forward >= minForward) return { x: nx, y: ny };
  const sign = lat >= 0 ? 1 : -1;
  const maxLat = Math.sin((78 * Math.PI) / 180);
  return {
    x: post.inward.x * minForward + post.tangent.x * (sign * maxLat),
    y: post.inward.y * minForward + post.tangent.y * (sign * maxLat),
  };
}

export function throwLasso(arena, lasso, rawDirX, rawDirY) {
  if (!lasso || lasso.state !== 'idle') return false;
  const post = getPlayerPost(arena, lasso.seat);
  const dir = clampAimDirection(post, rawDirX, rawDirY);
  lasso.state = 'throwing';
  lasso.x = post.x;
  lasso.y = post.y;
  lasso.dirX = dir.x;
  lasso.dirY = dir.y;
  lasso.dist = 0;
  lasso.hookDist = 0;
  lasso.animalId = null;
  lasso.pullsDone = 0;
  lasso.pullsNeeded = 0;
  return true;
}

export function pullLasso(lasso, animals) {
  if (!lasso || lasso.state !== 'hooked') return { changed: false, completed: false };
  const target = animals.find((a) => a.id === lasso.animalId);
  if (!target || target.state !== 'hooked' || target.hookedBy !== lasso.seat) {
    lasso.state = 'retracting';
    lasso.animalId = null;
    return { changed: true, completed: false };
  }
  lasso.pullsDone = Math.min(lasso.pullsNeeded, lasso.pullsDone + 1);
  lasso.tugFlash = 1;
  if (lasso.pullsDone >= lasso.pullsNeeded) {
    lasso.state = 'reeling';
    target.state = 'reeling';
    return { changed: true, completed: true, animal: target };
  }
  return { changed: true, completed: false, animal: target };
}

export function releaseLasso(lasso, animals) {
  if (!lasso || lasso.state !== 'hooked') return false;
  const target = animals.find((a) => a.id === lasso.animalId);
  if (target && target.hookedBy === lasso.seat) {
    target.state = 'free';
    target.hookedBy = null;
  }
  lasso.state = 'retracting';
  lasso.animalId = null;
  lasso.pullsDone = 0;
  lasso.pullsNeeded = 0;
  return true;
}

function normalizeAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

/**
 * Chaotic organic roaming for all free animals inside the sunlit savanna meadow.
 * Speed scales smoothly with species difficulty; gentle steering keeps herd lively and catchable.
 */
export function stepAnimals(arena, animals, dtSec, rng = Math.random) {
  const dt = Math.min(Math.max(dtSec, 0), 0.05);
  for (const a of animals) {
    if (a.state === 'caught') continue;
    a.bobPhase = (a.bobPhase + dt * (5 + a.speed * 0.05)) % (Math.PI * 2);
    if (a.state !== 'free') continue;

    a.turnTimer -= dt;
    if (a.turnTimer <= 0) {
      a.turnTimer = 0.45 + rng() * 1.25;
      // Chaotic wandering curves: faster animals turn slightly sharper
      const agility = 1.4 + (a.speed / 175) * 1.3;
      a.turnRate = (rng() - 0.5) * 2 * agility;
    }

    a.heading = normalizeAngle(a.heading + a.turnRate * dt);

    // Smoothly steer back inside the wooden fence before touching the edge
    const maxR = arena.meadowRadius - a.radius - 10;
    const r = Math.hypot(a.x, a.y);
    if (r > maxR * 0.82) {
      const toCenter = Math.atan2(-a.y, -a.x);
      const diff = normalizeAngle(toCenter - a.heading);
      a.heading = normalizeAngle(a.heading + diff * Math.min(1, dt * 4.5));
    }

    a.x += Math.cos(a.heading) * a.speed * dt;
    a.y += Math.sin(a.heading) * a.speed * dt;

    const nr = Math.hypot(a.x, a.y);
    if (nr > maxR) {
      a.x = (a.x / nr) * maxR;
      a.y = (a.y / nr) * maxR;
      a.heading = Math.atan2(-a.y, -a.x) + (rng() - 0.5) * 0.9;
    }
  }
}

/**
 * Step all player lassos: flight, snare capture, tug resistance, auto-reel home, and scoring events.
 */
export function stepLassos(arena, lassos, animals, dtSec, nowSec = 0) {
  const dt = Math.min(Math.max(dtSec, 0), 0.05);
  const events = [];

  for (const lasso of lassos.values()) {
    const post = getPlayerPost(arena, lasso.seat);
    if (lasso.tugFlash > 0) lasso.tugFlash = Math.max(0, lasso.tugFlash - dt * 5);

    if (lasso.state === 'idle') {
      lasso.x = post.x;
      lasso.y = post.y;
      lasso.dist = 0;
      continue;
    }

    if (lasso.state === 'throwing') {
      const stepDist = LASSO_THROW_SPEED * dt;
      const substeps = Math.max(2, Math.ceil(stepDist / 10));
      const subStep = stepDist / substeps;
      let hitAnimal = null;

      for (let s = 0; s < substeps; s++) {
        lasso.dist += subStep;
        lasso.x = post.x + lasso.dirX * lasso.dist;
        lasso.y = post.y + lasso.dirY * lasso.dist;

        let bestDist = Infinity;
        for (const a of animals) {
          if (a.state !== 'free') continue;
          const d = Math.hypot(a.x - lasso.x, a.y - lasso.y);
          const capR = a.radius + LASSO_LOOP_RADIUS;
          if (d <= capR && d < bestDist) {
            bestDist = d;
            hitAnimal = a;
          }
        }
        if (hitAnimal) break;
        const rangeLimit = arena.maxRange || MAX_LASSO_RANGE;
        if (lasso.dist >= rangeLimit || Math.hypot(lasso.x, lasso.y) > arena.postRadius + 18) {
          lasso.state = 'retracting';
          events.push({ type: 'miss', seat: lasso.seat, x: lasso.x, y: lasso.y });
          break;
        }
      }

      if (hitAnimal) {
        hitAnimal.state = 'hooked';
        hitAnimal.hookedBy = lasso.seat;
        lasso.state = 'hooked';
        lasso.animalId = hitAnimal.id;
        lasso.pullsDone = 0;
        lasso.pullsNeeded = hitAnimal.pulls;
        lasso.x = hitAnimal.x;
        lasso.y = hitAnimal.y;
        lasso.hookDist = Math.hypot(hitAnimal.x - post.x, hitAnimal.y - post.y);
        events.push({
          type: 'hook',
          seat: lasso.seat,
          animalId: hitAnimal.id,
          species: hitAnimal.species,
          name: hitAnimal.name,
          pulls: hitAnimal.pulls,
          points: hitAnimal.points,
          x: hitAnimal.x,
          y: hitAnimal.y,
        });
      }
      continue;
    }

    if (lasso.state === 'retracting') {
      const dx = post.x - lasso.x;
      const dy = post.y - lasso.y;
      const d = Math.hypot(dx, dy);
      const step = LASSO_RETRACT_SPEED * dt;
      if (d <= step + 8) {
        lasso.state = 'idle';
        lasso.x = post.x;
        lasso.y = post.y;
        lasso.dist = 0;
      } else {
        lasso.x += (dx / d) * step;
        lasso.y += (dy / d) * step;
        lasso.dist = d - step;
      }
      continue;
    }

    if (lasso.state === 'hooked') {
      const target = animals.find((a) => a.id === lasso.animalId);
      if (!target || target.state !== 'hooked' || target.hookedBy !== lasso.seat) {
        lasso.state = 'retracting';
        lasso.animalId = null;
        continue;
      }
      // Pull animal incrementally closer as taps progress (up to 48% closer before final auto-reel!)
      const progress = lasso.pullsNeeded > 0 ? lasso.pullsDone / lasso.pullsNeeded : 0;
      const desiredDist = Math.max(85, lasso.hookDist * (1 - 0.48 * progress));
      const rx = target.x - post.x;
      const ry = target.y - post.y;
      const curDist = Math.hypot(rx, ry) || 1;
      const ux = rx / curDist;
      const uy = ry / curDist;
      const perpX = -uy;
      const perpY = ux;
      const struggle = Math.sin(nowSec * 16 + target.id) * (4 + target.radius * 0.12);
      const nextDist = curDist + (desiredDist - curDist) * Math.min(1, dt * 10);
      target.x = post.x + ux * nextDist + perpX * struggle * dt * 18;
      target.y = post.y + uy * nextDist + perpY * struggle * dt * 18;
      target.heading = Math.atan2(uy, ux); // faces away, resisting the pull!
      lasso.x = target.x;
      lasso.y = target.y;
      lasso.dist = nextDist;
      continue;
    }

    if (lasso.state === 'reeling') {
      const target = animals.find((a) => a.id === lasso.animalId);
      if (!target) {
        lasso.state = 'idle';
        lasso.animalId = null;
        continue;
      }
      const dx = post.x - target.x;
      const dy = post.y - target.y;
      const d = Math.hypot(dx, dy);
      const step = LASSO_REEL_SPEED * dt;
      if (d <= step + 22) {
        target.state = 'caught';
        target.hookedBy = null;
        lasso.state = 'idle';
        lasso.animalId = null;
        lasso.x = post.x;
        lasso.y = post.y;
        lasso.dist = 0;
        lasso.pullsDone = 0;
        lasso.pullsNeeded = 0;
        events.push({
          type: 'catch',
          seat: lasso.seat,
          animalId: target.id,
          species: target.species,
          name: target.name,
          points: target.points,
          x: post.x,
          y: post.y,
        });
      } else {
        target.x += (dx / d) * step;
        target.y += (dy / d) * step;
        target.heading = Math.atan2(dy, dx);
        lasso.x = target.x;
        lasso.y = target.y;
        lasso.dist = d - step;
      }
    }
  }

  return events;
}

export function countRemainingBySpecies(animals) {
  const map = new Map();
  for (const sp of ANIMAL_SPECIES) map.set(sp.id, 0);
  let total = 0;
  for (const a of animals) {
    if (a.state !== 'caught') {
      map.set(a.species, (map.get(a.species) ?? 0) + 1);
      total += 1;
    }
  }
  return { bySpecies: map, total };
}

export function rankPlayers(scoresBySeat, caughtBySeat, capacity) {
  const seats = [];
  for (let s = 0; s < capacity; s++) {
    seats.push({
      seat: s,
      score: scoresBySeat.get(s) ?? 0,
      caught: caughtBySeat.get(s) ?? 0,
    });
  }
  seats.sort((a, b) => b.score - a.score || b.caught - a.caught || a.seat - b.seat);
  const topScore = seats[0]?.score ?? 0;
  const tied = seats.filter((s) => s.score === topScore).length > 1;
  return { ordered: seats, tied, topScore };
}
