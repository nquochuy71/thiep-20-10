import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARENA_PAD,
  ARENA_SIZE,
  BALLOON_SPAWN_MARGIN,
  computeStandings,
  createTankState,
  findCrushedBalloons,
  formatMatchClock,
  getSpawnForSeat,
  isValidBalloonPayload,
  MATCH_DURATION_MS,
  pickRandomBalloonSpot,
  POP_DISTANCE,
  SPAWN_DISTANCE,
  stepLocalTank,
  TANK_SPEED,
} from '../src/xe-tang/engine.js';

test('corner spawns place 2 players diagonally opposite and 4 players in all corners', () => {
  const p0 = getSpawnForSeat(0, 2);
  const p1 = getSpawnForSeat(1, 2);
  assert.ok(p0.x < 200 && p0.y < 200);
  assert.ok(p1.x > ARENA_SIZE - 200 && p1.y > ARENA_SIZE - 200);

  const four = [0, 1, 2, 3].map((s) => getSpawnForSeat(s, 4));
  const corners = new Set(four.map((c) => `${c.x < 500 ? 'L' : 'R'}${c.y < 500 ? 'T' : 'B'}`));
  assert.deepEqual(corners, new Set(['LT', 'RT', 'LB', 'RB']));
});

test('driving spawns a balloon randomly on the arena away from tanks and stays inside walls', () => {
  const tank = createTankState(0, 2);
  const opponent = createTankState(1, 2);
  const spawned = [];
  const seq = [0.75, 0.2, 0.5, 0.8, 0.1, 0.9, 0.35, 0.65];
  let idx = 0;
  const rng = () => seq[idx++ % seq.length];

  for (let i = 0; i < 40; i++) {
    const res = stepLocalTank(tank, 1, 0, 0.05, [opponent], spawned, rng);
    if (res.spawnedBalloon) spawned.push(res.spawnedBalloon);
  }
  const expectedMin = Math.floor((TANK_SPEED * 2) / SPAWN_DISTANCE) - 1;
  assert.ok(spawned.length >= expectedMin && spawned.length >= 2);
  assert.equal(spawned[0].id, '0-1');
  assert.equal(spawned[0].seat, 0);
  for (const b of spawned) {
    assert.ok(b.x >= BALLOON_SPAWN_MARGIN && b.x <= ARENA_SIZE - BALLOON_SPAWN_MARGIN);
    assert.ok(b.y >= BALLOON_SPAWN_MARGIN && b.y <= ARENA_SIZE - BALLOON_SPAWN_MARGIN);
  }

  const spot = pickRandomBalloonSpot([tank, opponent], spawned, () => 0.5);
  assert.ok(Math.hypot(spot.x - tank.x, spot.y - tank.y) >= POP_DISTANCE);
  assert.ok(Math.hypot(spot.x - opponent.x, spot.y - opponent.y) >= POP_DISTANCE);

  // Drive hard into corner wall -> clamped inside ARENA_PAD
  for (let i = 0; i < 100; i++) stepLocalTank(tank, -1, -1, 0.05, [opponent], spawned, rng);
  assert.ok(tank.x >= ARENA_PAD && tank.y >= ARENA_PAD);
});

test('running over own balloons does nothing, crushing opponent balloons pops them', () => {
  const tank = createTankState(0, 2);
  const balloons = new Map([
    ['0-1', { id: '0-1', seat: 0, x: tank.x, y: tank.y }],
    ['1-1', { id: '1-1', seat: 1, x: tank.x + 15, y: tank.y }],
    ['1-2', { id: '1-2', seat: 1, x: tank.x + 200, y: tank.y }],
  ]);

  const crushed = findCrushedBalloons(tank, balloons);
  assert.deepEqual(crushed.map((b) => b.id), ['1-1']);
});

test('standings rank by most remaining balloons and detect ties', () => {
  const players = [{ seat: 0 }, { seat: 1 }, { seat: 2 }];
  const balloons = new Map([
    ['0-1', { id: '0-1', seat: 0 }],
    ['1-1', { id: '1-1', seat: 1 }],
    ['1-2', { id: '1-2', seat: 1 }],
    ['2-1', { id: '2-1', seat: 2 }],
    ['2-2', { id: '2-2', seat: 2 }],
  ]);
  const popped = new Map([[0, 1], [1, 3], [2, 2]]);
  const spawned = new Map([[0, 5], [1, 5], [2, 4]]);
  const result = computeStandings(players, balloons, popped, spawned);
  assert.equal(result.tied, true);
  assert.equal(result.topRemaining, 2);
  assert.equal(result.rows[0].seat, 1);
  assert.equal(result.rows[2].seat, 0);
});

test('balloon payload validation rejects malformed IDs and out-of-bounds coordinates', () => {
  assert.equal(isValidBalloonPayload({ id: '1-42', seat: 1, x: 500, y: 500 }, 2), true);
  assert.equal(isValidBalloonPayload({ id: '0-42', seat: 1, x: 500, y: 500 }, 2), false);
  assert.equal(isValidBalloonPayload({ id: '2-1', seat: 2, x: 500, y: 500 }, 2), false);
  assert.equal(isValidBalloonPayload({ id: '1-1', seat: 1, x: -5, y: 500 }, 2), false);
  assert.equal(MATCH_DURATION_MS, 120_000);
  assert.equal(formatMatchClock(120_000), '02:00');
  assert.equal(formatMatchClock(9_100), '00:10');
  assert.equal(formatMatchClock(0), '00:00');
});
