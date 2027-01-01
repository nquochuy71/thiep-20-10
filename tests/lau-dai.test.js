import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBrickReward,
  autoPlaceBricks,
  BRICK_COUNT,
  BRICK_MAX_HP,
  BRICK_REWARDS,
  BUILD_MS,
  checkBattleWinner,
  clampAndSeparateObstacle,
  COUNTDOWN_MS,
  createCastleArena,
  createEmptyBuffs,
  createTruckState,
  findGrabbableBrick,
  FIXED_DT,
  GATHER_MS,
  generateCenterPile,
  generateYardObstacles,
  getActiveBuffSnapshot,
  getZoneEdge,
  isPointInOwnZone,
  isTruckFullyInOwnZone,
  launchPellet,
  launchPelletVolley,
  OBSTACLE_MAX_HP,
  OBSTACLE_TYPES,
  PROTECTED_ITEM_COUNT,
  SLING_HEIGHT,
  screenInputToWorld,
  stepPellets,
  stepTruck,
  zoneLocalToWorld,
} from '../src/lau-dai/engine.js';

test('castle arenas support 2P rectangle, 3P 3-arc circle, 4P wide square and 50 deterministic center bricks', () => {
  for (const cap of [2, 3, 4]) {
    const arena = createCastleArena(cap);
    assert.equal(arena.goalEdges.length, cap);
    if (cap === 3) {
      assert.equal(arena.isCircle, true);
      assert.equal(arena.shapeName, 'Hình tròn (3 cung)');
      assert.ok(arena.circleRadius >= 480);
    } else if (cap === 4) {
      assert.ok(arena.goalEdges[0].len >= 940, '4P square must be spacious');
    }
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

test('bricks shield protected items behind them, take 2 hits to break, and losing all 5 items decides winner', () => {
  const arena = createCastleArena(2);
  const edge0 = getZoneEdge(arena, 0);
  const edge1 = getZoneEdge(arena, 1);

  const ownItem = { id: 'o-0-0', seat: 0, type: 'hammock', u: 0, d: 0.3, hp: 2 };
  const enemyItem = { id: 'o-1-0', seat: 1, type: 'pig', u: 0, d: 0.3, hp: 2 };
  const items = [ownItem, enemyItem];

  // Place enemy protective brick wall directly in front of enemy's pig!
  const ownBrick = { id: 'b-0-1', seat: 0, u: 0, d: 0.72, hp: 2 };
  const shieldBrick = { id: 'b-1-1', seat: 1, u: 0, d: 0.52, hp: 2 };
  const bricks = [ownBrick, shieldBrick];

  const sw = zoneLocalToWorld(arena, 1, 0, 0.52);
  // First shot hits protective brick in front — pig behind stays at full 2 HP!
  const p1 = launchPellet(arena, 0, 0, 120, 1, 0);
  assert.ok(p1 && p1.vy < 0);
  p1.x = sw.x;
  p1.y = sw.y + 40;
  p1.vx = 0;
  p1.vy = -650;

  let events = stepPellets(arena, [p1], bricks, 0.1, 100, items);
  assert.equal(ownBrick.hp, 2, 'own brick must stay untouched');
  assert.equal(shieldBrick.hp, 1, 'first hit cracks enemy shield brick');
  assert.equal(enemyItem.hp, 2, 'protected item behind brick must remain safe!');
  assert.equal(events[0]?.type, 'brick_crack');
  assert.equal(checkBattleWinner(items, 2).over, false);

  // Second hit destroys shield brick — match STILL ongoing because enemy item still alive!
  const p2 = { id: 's-0-2', seat: 0, x: sw.x, y: sw.y + 40, vx: 0, vy: -650, expiresAtMs: 3000 };
  events = stepPellets(arena, [p2], bricks, 0.1, 200, items);
  assert.equal(shieldBrick.hp, 0, 'second hit breaks shield brick');
  assert.equal(events[0]?.type, 'brick_break');
  assert.equal(checkBattleWinner(items, 2).over, false, 'breaking bricks alone must not end match while items survive');

  // Now 2 hits directly on enemy protected item destroy it and win the match!
  const iw = zoneLocalToWorld(arena, 1, 0, 0.3);
  const p3 = { id: 's-0-3', seat: 0, x: iw.x, y: iw.y + 35, vx: 0, vy: -650, expiresAtMs: 3000 };
  events = stepPellets(arena, [p3], bricks, 0.1, 300, items);
  assert.equal(enemyItem.hp, 1);
  assert.equal(events[0]?.type, 'obstacle_crack');

  const p4 = { id: 's-0-4', seat: 0, x: iw.x, y: iw.y + 35, vx: 0, vy: -650, expiresAtMs: 3000 };
  events = stepPellets(arena, [p4], bricks, 0.1, 400, items);
  assert.equal(enemyItem.hp, 0);
  assert.equal(events[0]?.type, 'obstacle_break');
  assert.equal(checkBattleWinner(items, 2).winnerSeat, 0);
  assert.equal(checkBattleWinner(items, 2).over, true);
  assert.ok(edge0.seat === 0 && edge1.seat === 1);
});

test('gather phase is 2m (no separate build phase), countdown is 5s, and rotated steering drives UP inward', () => {
  assert.equal(GATHER_MS, 120_000);
  assert.equal(BUILD_MS, 0);
  assert.ok(COUNTDOWN_MS >= 5_000);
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

test('every player receives 5 unique protected Mekong Delta items across 2P/3P/4P with distinct types and positions', () => {
  assert.ok(OBSTACLE_TYPES.length >= 24, `expected rich item pool (>=24), got ${OBSTACLE_TYPES.length}`);
  assert.equal(PROTECTED_ITEM_COUNT, 5);

  for (const cap of [2, 3, 4]) {
    const arena = createCastleArena(cap);
    const oA = generateYardObstacles(arena, 1001);
    const oB = generateYardObstacles(arena, 2002);
    assert.notDeepEqual(oA, oB, `cap=${cap}: different matches must generate completely different layouts`);

    const allTypesInMatch = new Set();
    const seatSigs = new Set();
    for (let s = 0; s < cap; s++) {
      const mine = oA.filter((o) => o.seat === s);
      assert.equal(mine.length, 5, `cap=${cap} seat=${s} must have strictly 5 protected items`);
      for (const o of mine) {
        assert.equal(o.hp, OBSTACLE_MAX_HP);
        allTypesInMatch.add(o.type);
        const w = zoneLocalToWorld(arena, s, o.u, o.d);
        assert.equal(isPointInOwnZone(arena, s, w.x, w.y), true);
      }
      seatSigs.add(mine.map((o) => `${o.type}:${o.u}:${o.d}`).join('|'));
    }
    assert.equal(seatSigs.size, cap, `cap=${cap}: every player in same match must have unique item layout`);
    assert.equal(allTypesInMatch.size, cap * 5, `cap=${cap}: every player gets 5 completely distinct items in the same match`);
  }

  // Test protected item absorbs 2 enemy hits while ignoring own pellet
  const arena = createCastleArena(4);
  const obs = { id: 'o-1-0', seat: 1, type: 'hammock', u: 0, d: 0.4, hp: 2 };
  const ow = zoneLocalToWorld(arena, 1, 0, 0.4);
  const ownPellet = { id: 's-1-1', seat: 1, x: ow.x, y: ow.y + 10, vx: 0, vy: -300, expiresAtMs: 2000 };
  stepPellets(arena, [ownPellet], [], 0.05, 50, [obs]);
  assert.equal(obs.hp, 2, 'own pellet must pass own protected item');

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

test('50 center bricks contain exact shuffled reward counts and special powers (pierce, x2dmg, destroyer, multi 2/3/5, bomb) work cleanly', () => {
  const arena = createCastleArena(2);
  const pile1 = generateCenterPile(arena, 999);
  const pile2 = generateCenterPile(arena, 555);

  const counts = new Map();
  for (const b of pile1) {
    if (b.reward) counts.set(b.reward, (counts.get(b.reward) ?? 0) + 1);
  }
  assert.equal(counts.get('pierce'), 2);
  assert.equal(counts.get('x2dmg'), 10);
  assert.equal(counts.get('destroyer'), 1);
  assert.equal(counts.get('multi2'), 8);
  assert.equal(counts.get('multi3'), 2);
  assert.equal(counts.get('multi5'), 1);
  assert.ok((counts.get('bomb') ?? 0) >= 1);
  assert.notDeepEqual(
    pile1.map((b) => b.reward),
    pile2.map((b) => b.reward),
    'reward brick positions must vary randomly across matches'
  );
  assert.equal(BRICK_REWARDS.length, 7);

  // Multi-shot 2 / 3 / 5 volleys
  const buffs = createEmptyBuffs();
  applyBrickReward(buffs, 'multi2', 100);
  assert.equal(launchPelletVolley(arena, 0, 0, 120, 'v2', 150, getActiveBuffSnapshot(buffs, 150)).length, 2);
  applyBrickReward(buffs, 'multi3', 150);
  assert.equal(launchPelletVolley(arena, 0, 0, 120, 'v3', 160, getActiveBuffSnapshot(buffs, 160)).length, 3);
  applyBrickReward(buffs, 'multi5', 160);
  assert.equal(launchPelletVolley(arena, 0, 0, 120, 'v5', 170, getActiveBuffSnapshot(buffs, 170)).length, 5);

  // X2 damage breaks a full-HP brick in 1 hit & emits hidden reward
  const rewardBrick = { id: 'b-1-r', seat: 1, u: 0, d: 0.6, hp: 2, reward: 'x2dmg' };
  const rw = zoneLocalToWorld(arena, 1, 0, 0.6);
  const x2Pellet = launchPellet(arena, 0, 0, 120, 'x2', 0, { x2dmg: true });
  x2Pellet.x = rw.x; x2Pellet.y = rw.y + 25; x2Pellet.vx = 0; x2Pellet.vy = -700;
  const x2Evs = stepPellets(arena, [x2Pellet], [rewardBrick], 0.08, 80, []);
  assert.equal(rewardBrick.hp, 0, 'x2dmg must 1-shot break full-HP brick');
  assert.equal(x2Evs.find((e) => e.type === 'brick_break')?.reward, 'x2dmg');

  // Pierce brick tears through front brick to damage rear brick too
  const frontB = { id: 'b-1-f', seat: 1, u: 0, d: 0.72, hp: 2, reward: null };
  const backB = { id: 'b-1-b', seat: 1, u: 0, d: 0.48, hp: 2, reward: null };
  const fw = zoneLocalToWorld(arena, 1, 0, 0.72);
  const pPellet = launchPellet(arena, 0, 0, 120, 'pr', 0, { pierce: true });
  pPellet.x = fw.x; pPellet.y = fw.y + 20; pPellet.vx = 0; pPellet.vy = -800;
  for (let i = 0; i < 6; i++) stepPellets(arena, [pPellet], [frontB, backB], 0.025, 25 * (i + 1), []);
  assert.equal(frontB.hp, 1, 'pierce damages front brick');
  assert.equal(backB.hp, 1, 'pierce continues through to damage rear brick');

  // Destroyer 1-touch shatters multi-layer bricks AND protected items behind them
  const dBrick = { id: 'b-1-d', seat: 1, u: 0, d: 0.7, hp: 2, reward: null };
  const dItem = { id: 'o-1-d', seat: 1, type: 'pig', u: 0, d: 0.42, hp: 2 };
  const dw = zoneLocalToWorld(arena, 1, 0, 0.7);
  const dPellet = launchPellet(arena, 0, 0, 120, 'ds', 0, { destroyer: true });
  dPellet.x = dw.x; dPellet.y = dw.y + 20; dPellet.vx = 0; dPellet.vy = -850;
  for (let i = 0; i < 6; i++) stepPellets(arena, [dPellet], [dBrick], 0.025, 25 * (i + 1), [dItem]);
  assert.equal(dBrick.hp, 0, 'destroyer shatters brick on touch');
  assert.equal(dItem.hp, 0, 'destroyer continues through to shatter item on touch');

  // Bomb explodes on hit and damages nearby enemy bricks & items within splash radius
  const centerB = { id: 'b-1-c', seat: 1, u: 0, d: 0.65, hp: 2, reward: null };
  const nearB = { id: 'b-1-n', seat: 1, u: 0.14, d: 0.65, hp: 2, reward: null };
  const nearO = { id: 'o-1-n', seat: 1, type: 'jar', u: -0.1, d: 0.55, hp: 2 };
  const cw = zoneLocalToWorld(arena, 1, 0, 0.65);
  const bombP = launchPellet(arena, 0, 0, 120, 'bm', 0, { bomb: true });
  bombP.x = cw.x; bombP.y = cw.y + 20; bombP.vx = 0; bombP.vy = -700;
  const bEvs = stepPellets(arena, [bombP], [centerB, nearB], 0.08, 80, [nearO]);
  assert.ok(bEvs.some((e) => e.type === 'explosion'), 'bomb must trigger explosion event');
  assert.equal(centerB.hp, 1);
  assert.equal(nearB.hp, 1, 'bomb splash must damage nearby brick');
  assert.equal(nearO.hp, 1, 'bomb splash must damage nearby protected item');
});

test('3P circular and 4P 45°-mitered castle yards never overlap adjacent players at outer corners', () => {
  for (const cap of [3, 4]) {
    const arena = createCastleArena(cap);
    for (let seat = 0; seat < cap; seat++) {
      for (const u of [-1, 0, 1]) {
        for (const d of [0.16, 0.5, 0.88]) {
          const w = zoneLocalToWorld(arena, seat, u, d);
          assert.equal(
            isPointInOwnZone(arena, seat, w.x, w.y),
            true,
            `cap=${cap} seat=${seat} (${u},${d}) must sit inside own yard`
          );
          for (let other = 0; other < cap; other++) {
            if (other === seat) continue;
            assert.equal(
              isPointInOwnZone(arena, other, w.x, w.y),
              false,
              `cap=${cap} seat=${seat} (${u},${d}) must not overlap seat=${other} yard`
            );
          }
        }
      }
    }
  }
});
