import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoPlaceBricks,
  BRICK_COUNT,
  BRICK_MAX_HP,
  checkBattleWinner,
  createCastleArena,
  createTruckState,
  findGrabbableBrick,
  generateCenterPile,
  getZoneEdge,
  isPointInOwnZone,
  launchPellet,
  stepPellets,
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
