import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoPlaceBricks,
  BRICK_COUNT,
  BRICK_MAX_HP,
  BUILD_MS,
  checkBattleWinner,
  clampAndSeparateObstacle,
  COUNTDOWN_MS,
  createCastleArena,
  createTruckState,
  findGrabbableBrick,
  FIXED_DT,
  GATHER_MS,
  generateCenterPile,
  generateYardObstacles,
  getZoneEdge,
  isPointInOwnZone,
  isTruckFullyInOwnZone,
  launchPellet,
  OBSTACLE_MAX_HP,
  OBSTACLE_TYPES,
  SLING_HEIGHT,
  screenInputToWorld,
  stepPellets,
  stepTruck,
  zoneLocalToWorld,
} from '../src/lau-dai/engine.js';

test('castle arenas support 2P rectangle, 3P triangle, 4P square and 50 deterministic center bricks', () => {
  for (const cap of [2, 3, 4]) {
    const arena = createCastleArena(cap);
    assert.equal(arena.goalEdges.length, cap);
    const pileA = generateCenterPile(arena, 12345);
    const pileB = generateCenterPile(arena, 12345);
    assert.equal(pileA.length, BRICK_COUNT);
    assert.deepEqual(pileA, pileB);
    for (const e of arena.goalEdges) {
      assert.ok(e.normal.x * e.mid.x + e.normal.y * e.mid.y > 0);
    }
  }
});

test('truck grabs nearby forward brick and unloads inside own territory', () => {
  const arena = createCastleArena(2);
  const truck = createTruckState(arena, 0);
  const target = { id: 'p-0', x: truck.x, y: truck.y - 45, rot: 0, taken: false };
  truck.angle = -Math.PI / 2; // facing directly upward toward brick

  assert.equal(findGrabbableBrick(truck, [target])?.id, 'p-0');
  assert.equal(isPointInOwnZone(arena, 0, truck.x, truck.y), true);
  assert.equal(isPointInOwnZone(arena, 1, truck.x, truck.y), false);

  truck.carrying = 'p-0';
  assert.equal(findGrabbableBrick(truck, [target]), null, 'carrying truck cannot grab second brick');
});

test('autoPlaceBricks places all remaining bricks safely inside player zone', () => {
  const arena = createCastleArena(3);
  const { bricks } = autoPlaceBricks(arena, [], 8, 1, 1);
  assert.equal(bricks.length, 8);
  for (const b of bricks) {
    assert.equal(b.seat, 1);
    assert.equal(b.hp, BRICK_MAX_HP);
    const w = zoneLocalToWorld(arena, 1, b.u, b.d);
    assert.equal(isPointInOwnZone(arena, 1, w.x, w.y), true);
  }
});

test('slingshot pellets ignore own bricks, take 2 hits to break 1 enemy brick, and declare winner', () => {
  const arena = createCastleArena(2);
  const edge0 = getZoneEdge(arena, 0);
  const edge1 = getZoneEdge(arena, 1);

  const ownBrick = { id: 'b-0-1', seat: 0, u: 0, d: 0.5, hp: 2 };
  const enemyBrick = { id: 'b-1-1', seat: 1, u: 0, d: 0.5, hp: 2 };
  const bricks = [ownBrick, enemyBrick];

  const ew = zoneLocalToWorld(arena, 1, 0, 0.5);
  // First shot aimed upward toward enemy brick
  const p1 = launchPellet(arena, 0, 0, 120, 1, 0);
  assert.ok(p1 && p1.vy < 0);
  p1.x = ew.x;
  p1.y = ew.y + 45;
  p1.vx = 0;
  p1.vy = -650;

  let events = stepPellets(arena, [p1], bricks, 0.1, 100);
  assert.equal(ownBrick.hp, 2, 'own brick must stay untouched');
  assert.equal(enemyBrick.hp, 1, 'first hit cracks enemy brick to 1 HP');
  assert.equal(events[0]?.type, 'brick_crack');
  assert.equal(checkBattleWinner(bricks, 2).over, false);

  // Second hit destroys enemy brick
  const p2 = { id: 's-0-2', seat: 0, x: ew.x, y: ew.y + 45, vx: 0, vy: -650, expiresAtMs: 3000 };
  events = stepPellets(arena, [p2], bricks, 0.1, 200);
  assert.equal(enemyBrick.hp, 0, 'second hit destroys enemy brick');
  assert.equal(events[0]?.type, 'brick_break');
  assert.deepEqual(checkBattleWinner(bricks, 2).winnerSeat, 0);
  assert.equal(checkBattleWinner(bricks, 2).over, true);
  assert.ok(edge0.seat === 0 && edge1.seat === 1);
});

test('gather phase is 90s, build is 30s, countdown is 3-2-1, and rotated steering drives UP inward', () => {
  assert.equal(GATHER_MS, 90_000);
  assert.equal(BUILD_MS, 30_000);
  assert.ok(COUNTDOWN_MS >= 3_000);
  for (const cap of [2, 3, 4]) {
    const arena = createCastleArena(cap);
    for (let seat = 0; seat < cap; seat++) {
      const edge = getZoneEdge(arena, seat);
      // Pressing screen UP (0, -1) must drive strictly inward toward arena center
      const upWorld = screenInputToWorld(0, -1, edge.cameraAngle);
      const inwardDot = upWorld.x * edge.inward.x + upWorld.y * edge.inward.y;
      assert.ok(inwardDot > 0.999, `cap=${cap} seat=${seat} UP must drive inward (got ${inwardDot})`);
      // Pressing screen RIGHT (+1, 0) must drive strictly along edge tangent
      const rightWorld = screenInputToWorld(1, 0, edge.cameraAngle);
      const tangentDot = rightWorld.x * edge.tangent.x + rightWorld.y * edge.tangent.y;
      assert.ok(tangentDot > 0.999, `cap=${cap} seat=${seat} RIGHT must drive tangent (got ${tangentDot})`);
    }
  }
});

test('yard obstacles vary per player and per seed, and break after 2 enemy hits', () => {
  assert.equal(OBSTACLE_TYPES.length, 6);
  const arena = createCastleArena(4);
  const oA = generateYardObstacles(arena, 1001);
  const oB = generateYardObstacles(arena, 2002);
  assert.notDeepEqual(oA, oB, 'different matches must generate different obstacle layouts');

  const seatSigs = new Set();
  const seatCounts = new Set();
  for (let s = 0; s < 4; s++) {
    const mine = oA.filter((o) => o.seat === s);
    seatCounts.add(mine.length);
    for (const o of mine) {
      assert.equal(o.hp, OBSTACLE_MAX_HP);
      const w = zoneLocalToWorld(arena, s, o.u, o.d);
      assert.equal(isPointInOwnZone(arena, s, w.x, w.y), true);
    }
    seatSigs.add(mine.map((o) => `${o.type}:${o.u}:${o.d}`).join('|'));
  }
  assert.equal(seatCounts.size, 1, 'all players in the same match must get the exact same number of obstacles');
  assert.equal(seatSigs.size, 4, 'every player in same match must have unique obstacle layout');

  // Player-repositioned obstacle stays strictly inside own yard
  const moved = clampAndSeparateObstacle(arena, 0, 1.5, 0.05, oA, [], 'o-0-0');
  assert.ok(moved.u <= 0.88 && moved.d >= 0.18);

  // Test obstacle absorbs 2 enemy hits while ignoring own pellet
  const obs = { id: 'o-1-0', seat: 1, type: 'cow', u: 0, d: 0.6, hp: 2 };
  const ow = zoneLocalToWorld(arena, 1, 0, 0.6);
  const ownPellet = { id: 's-1-1', seat: 1, x: ow.x, y: ow.y + 10, vx: 0, vy: -300, expiresAtMs: 2000 };
  stepPellets(arena, [ownPellet], [], 0.05, 50, [obs]);
  assert.equal(obs.hp, 2, 'own pellet must pass own obstacle');

  const enemy1 = { id: 's-0-1', seat: 0, x: ow.x, y: ow.y + 20, vx: 0, vy: -500, expiresAtMs: 2000 };
  let ev = stepPellets(arena, [enemy1], [], 0.08, 60, [obs]);
  assert.equal(ev[0]?.type, 'obstacle_crack');
  assert.equal(obs.hp, 1);

  const enemy2 = { id: 's-0-2', seat: 0, x: ow.x, y: ow.y + 20, vx: 0, vy: -500, expiresAtMs: 2000 };
  ev = stepPellets(arena, [enemy2], [], 0.08, 70, [obs]);
  assert.equal(ev[0]?.type, 'obstacle_break');
  assert.equal(obs.hp, 0);
});

test('truck must sit fully inside own zone to drop and cannot drive over solid bricks', () => {
  const arena = createCastleArena(2);
  const truck = createTruckState(arena, 0);
  // Right inside yard => fully inside
  assert.equal(isTruckFullyInOwnZone(arena, 0, truck.x, truck.y), true);
  // Sitting straddling the front border line => NOT fully inside yet
  const border = zoneLocalToWorld(arena, 0, 0, 0.96);
  assert.equal(isTruckFullyInOwnZone(arena, 0, border.x, border.y), false);

  // Place solid brick directly ahead of truck and drive straight into it
  const brick = { x: truck.x, y: truck.y - 36, r: 16 };
  for (let i = 0; i < 12; i++) {
    stepTruck(arena, truck, 0, -1, 0.03, [brick]);
  }
  const dist = Math.hypot(truck.x - brick.x, truck.y - brick.y);
  assert.ok(dist >= 34, `truck must stop before driving onto brick (dist=${dist})`);
});

test('pellet follows 3D parabolic arc, bounces on ground with energy loss, and respects non-authoritative guest mode', () => {
  const arena = createCastleArena(4);
  // Launch with deterministic client string ID (used for instant prediction + dedup)
  const pellet = launchPellet(arena, 0, 0, 60, 's-0-42', 0);
  assert.equal(pellet.id, 's-0-42');
  assert.equal(pellet.z, SLING_HEIGHT);
  assert.ok(pellet.vz > 160, 'launched pellet must rise vertically');

  const initialSpeed = Math.hypot(pellet.vx, pellet.vy);
  let maxZ = pellet.z;
  let sawBounce = false;
  const list = [pellet];
  for (let step = 0; step < 300 && list.length > 0; step++) {
    const evs = stepPellets(arena, list, [], FIXED_DT, step * FIXED_DT * 1000, []);
    if (list[0] && list[0].z > maxZ) maxZ = list[0].z;
    if (evs.some((e) => e.type === 'bounce')) sawBounce = true;
  }
  assert.ok(maxZ > SLING_HEIGHT + 40, `pellet must climb in parabolic arc (maxZ=${maxZ})`);
  assert.equal(sawBounce, true, 'short pellet must skip/bounce realistically on ground');

  // Guest non-authoritative mode stops pellet visually on enemy brick WITHOUT mutating brick HP
  const arena2 = createCastleArena(2);
  const enemyBrick = { id: 'b-1-1', seat: 1, u: 0, d: 0.5, hp: 2 };
  const ew = zoneLocalToWorld(arena2, 1, 0, 0.5);
  const guestPellet = launchPellet(arena2, 0, 0, 110, 's-0-99', 0);
  guestPellet.x = ew.x;
  guestPellet.y = ew.y + 30;
  guestPellet.vx = 0;
  guestPellet.vy = -700;
  const guestList = [guestPellet];
  const evs = stepPellets(arena2, guestList, [enemyBrick], 0.05, 50, [], { authoritative: false });
  assert.equal(enemyBrick.hp, 2, 'non-authoritative guest must not mutate brick HP');
  assert.equal(guestList.length, 0, 'guest predicted pellet stops cleanly at impact point');
  assert.equal(evs[0]?.type, 'predicted_hit');
  assert.ok(initialSpeed > 450);
});
