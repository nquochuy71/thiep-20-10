import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyGiftToTank,
  ARENA_SIZE,
  BASE_DAMAGE,
  BUFF_GIFT_INTERVAL_MS,
  BULLET_RADIUS,
  BULLET_SPEED,
  BULLET_TTL_MS,
  checkMatchWinner,
  createTankState,
  FIRE_INTERVAL_MS,
  generateMaze,
  getFireIntervalMs,
  GIFT_TYPES,
  GRID_SIZE,
  HP_GIFT_INTERVAL_MS,
  MAX_HP,
  MAZE_LAYOUTS,
  MAZE_THEME_IDS,
  pickMazePreset,
  pickRandomGift,
  RAPID_FIRE_INTERVAL_MS,
  resolveCircleMazeWalls,
  spawnBulletFromTank,
  spawnBulletsFromTank,
  stepBullets,
  stepTankInMaze,
  TANK_RADIUS,
  WALL_HALF,
} from '../src/me-cung/engine.js';

function isFullyConnected(maze) {
  const n = GRID_SIZE;
  const seen = Array.from({ length: n }, () => Array(n).fill(false));
  const queue = [[0, 0]];
  seen[0][0] = true;
  let count = 0;

  while (queue.length > 0) {
    const [r, c] = queue.shift();
    count += 1;
    // up
    if (r > 0 && !maze.hWalls[r][c] && !seen[r - 1][c]) {
      seen[r - 1][c] = true;
      queue.push([r - 1, c]);
    }
    // down
    if (r < n - 1 && !maze.hWalls[r + 1][c] && !seen[r + 1][c]) {
      seen[r + 1][c] = true;
      queue.push([r + 1, c]);
    }
    // left
    if (c > 0 && !maze.vWalls[r][c] && !seen[r][c - 1]) {
      seen[r][c - 1] = true;
      queue.push([r, c - 1]);
    }
    // right
    if (c < n - 1 && !maze.vWalls[r][c + 1] && !seen[r][c + 1]) {
      seen[r][c + 1] = true;
      queue.push([r, c + 1]);
    }
  }
  return count === n * n && seen[0][n - 1] && seen[n - 1][0] && seen[n - 1][n - 1];
}

test('all 5 maze layouts are deterministic, distinct, and 100% connected across 5 festive themes', () => {
  assert.equal(MAZE_LAYOUTS.length, 5);
  assert.deepEqual(MAZE_THEME_IDS, ['tet', 'noel', 'halloween', 'trung-thu', 'le-hoi']);

  const seenThemes = new Set();
  const seenLayouts = new Set();
  for (let seed = 1; seed <= 60; seed++) {
    const preset = pickMazePreset(seed * 37);
    seenThemes.add(preset.themeId);
    seenLayouts.add(preset.layoutId);
  }
  assert.equal(seenThemes.size, 5, 'all 5 festive themes should be reachable from seeds');
  assert.equal(seenLayouts.size, 5, 'all 5 maze layouts should be reachable from seeds');

  const wallSigs = new Set();
  for (const layout of MAZE_LAYOUTS) {
    const m1 = generateMaze(42, layout.id);
    const m2 = generateMaze(42, layout.id);
    assert.deepEqual(m1.hWalls, m2.hWalls);
    assert.deepEqual(m1.vWalls, m2.vWalls);
    assert.equal(m1.layoutId, layout.id);
    assert.equal(isFullyConnected(m1), true, `layout ${layout.id} must be 100% connected`);
    wallSigs.add(JSON.stringify(m1.hWalls));
  }
  assert.equal(wallSigs.size, 5, 'each of the 5 layouts must generate a genuinely distinct maze');

  // Verify multiple random seeds across every layout stay connected
  for (const layout of MAZE_LAYOUTS) {
    for (const seed of [7, 101, 555, 2027, 99999]) {
      assert.equal(isFullyConnected(generateMaze(seed, layout.id)), true, `seed ${seed} / ${layout.id}`);
    }
  }
});

test('tank wall collision clamps safely inside outer maze boundaries', () => {
  const maze = generateMaze(7);
  const tank = createTankState(0, 4, 0);

  for (let i = 0; i < 40; i++) {
    stepTankInMaze(tank, -1, -1, 0.04, maze.walls);
  }
  const bound = WALL_HALF + TANK_RADIUS;
  assert.ok(tank.x >= bound - 0.01);
  assert.ok(tank.y >= bound - 0.01);

  const pushed = resolveCircleMazeWalls(ARENA_SIZE + 50, -30, TANK_RADIUS, maze.walls);
  assert.ok(pushed.x <= ARENA_SIZE - bound + 0.01);
  assert.ok(pushed.y >= bound - 0.01);
});

test('bullets ricochet off maze walls and vanish strictly after 10s TTL', () => {
  const wall = { x1: 200, y1: 0, x2: 210, y2: 300, axis: 'v' };
  const tanks = new Map();
  const bullets = [
    {
      id: '0-1',
      seat: 0,
      x: 185,
      y: 120,
      vx: BULLET_SPEED,
      vy: 0,
      dmg: BASE_DAMAGE,
      doubled: false,
      expiresAtMs: BULLET_TTL_MS,
    },
  ];

  // Bounce off vertical wall
  stepBullets(bullets, tanks, [wall], 0.05, 50);
  assert.equal(bullets.length, 1);
  assert.ok(bullets[0].vx < 0, `expected negative vx after bounce, got ${bullets[0].vx}`);
  assert.ok(bullets[0].x <= wall.x1 - BULLET_RADIUS + 1);

  // Expire after 10s TTL
  stepBullets(bullets, tanks, [wall], 0.016, BULLET_TTL_MS + 1);
  assert.equal(bullets.length, 0);
});

test('bullets ignore own tank, deal -5/-10 HP to enemies, and are blocked by shield', () => {
  assert.equal(BASE_DAMAGE, 5);
  const owner = createTankState(0, 2, 0);
  owner.x = 150;
  owner.y = 150;
  const enemy = createTankState(1, 2, 0);
  enemy.x = 220;
  enemy.y = 150;
  const tanks = new Map([
    [0, owner],
    [1, enemy],
  ]);

  // Self bullet overlapping owner tank does zero damage
  const selfBullet = {
    id: '0-self',
    seat: 0,
    x: 150,
    y: 150,
    vx: 100,
    vy: 0,
    dmg: BASE_DAMAGE,
    doubled: false,
    expiresAtMs: 10_000,
  };
  let events = stepBullets([selfBullet], tanks, [], 0.016, 100);
  assert.equal(events.length, 0);
  assert.equal(owner.hp, MAX_HP);

  // Normal enemy hit: -5 HP
  const normalHit = {
    id: '0-hit1',
    seat: 0,
    x: 215,
    y: 150,
    vx: 200,
    vy: 0,
    dmg: BASE_DAMAGE,
    doubled: false,
    expiresAtMs: 10_000,
  };
  events = stepBullets([normalHit], tanks, [], 0.016, 100);
  assert.equal(events[0]?.type, 'hit');
  assert.equal(enemy.hp, 95);
  assert.equal(owner.hits, 5);

  // Doubled damage hit via x2 gift: -10 HP
  applyGiftToTank(owner, 'dmg10', 200);
  const dblBullet = spawnBulletFromTank(owner, 9, 250, []);
  assert.equal(dblBullet.doubled, true);
  assert.equal(dblBullet.dmg, 10);
  dblBullet.x = 218;
  dblBullet.y = 150;
  events = stepBullets([dblBullet], tanks, [], 0.016, 260);
  assert.equal(events[0]?.type, 'hit');
  assert.equal(enemy.hp, 85);
  assert.equal(owner.hits, 15);

  // Shield completely blocks damage
  applyGiftToTank(enemy, 'shield5', 300);
  const blockedBullet = {
    id: '0-blk',
    seat: 0,
    x: 218,
    y: 150,
    vx: 200,
    vy: 0,
    dmg: 10,
    doubled: true,
    expiresAtMs: 10_000,
  };
  events = stepBullets([blockedBullet], tanks, [], 0.016, 500);
  assert.equal(events[0]?.type, 'blocked');
  assert.equal(enemy.hp, 85);
});

test('all 10 gifts apply expected effects, double-bullet spawns 2 shots, and categories split 10s/20s', () => {
  assert.equal(GIFT_TYPES.length, 10);
  assert.equal(BUFF_GIFT_INTERVAL_MS, 10_000);
  assert.equal(HP_GIFT_INTERVAL_MS, 20_000);

  const tank = createTankState(0, 2, 0);
  tank.hp = 96;

  applyGiftToTank(tank, 'hp5', 1000);
  assert.equal(tank.hp, 100);

  tank.hp = 80;
  applyGiftToTank(tank, 'hp10', 1000);
  assert.equal(tank.hp, 90);

  assert.equal(FIRE_INTERVAL_MS, 1_500);
  assert.equal(RAPID_FIRE_INTERVAL_MS, 750);
  assert.equal(getFireIntervalMs(tank, 1000), FIRE_INTERVAL_MS);
  applyGiftToTank(tank, 'rapid5', 1000);
  assert.equal(getFireIntervalMs(tank, 4000), RAPID_FIRE_INTERVAL_MS);
  assert.equal(getFireIntervalMs(tank, 6500), FIRE_INTERVAL_MS);

  applyGiftToTank(tank, 'rapid10', 7000);
  assert.equal(getFireIntervalMs(tank, 16500), RAPID_FIRE_INTERVAL_MS);
  assert.equal(getFireIntervalMs(tank, 17500), FIRE_INTERVAL_MS);

  applyGiftToTank(tank, 'shield5', 1000);
  assert.equal(tank.shieldUntilMs, 6000);
  applyGiftToTank(tank, 'shield10', 2000);
  assert.equal(tank.shieldUntilMs, 16000);

  applyGiftToTank(tank, 'dmg5', 2000);
  assert.equal(tank.dmgUntilMs, 7000);
  applyGiftToTank(tank, 'dmg10', 2000);
  assert.equal(tank.dmgUntilMs, 17000);

  assert.equal(spawnBulletsFromTank(tank, 0, 1000, []).length, 1);
  applyGiftToTank(tank, 'double5', 1000);
  assert.equal(spawnBulletsFromTank(tank, 1, 2000, []).length, 2);
  applyGiftToTank(tank, 'double10', 2000);
  assert.equal(tank.doubleUntilMs, 16000);

  const tanks = new Map([[0, tank]]);
  for (let i = 0; i < 12; i++) {
    const buff = pickRandomGift(tanks, i, Math.random, 'buff');
    assert.ok(!buff.type.startsWith('hp'), `expected buff gift, got ${buff.type}`);
    const hp = pickRandomGift(tanks, i, Math.random, 'hp');
    assert.ok(hp.type === 'hp5' || hp.type === 'hp10', `expected hp gift, got ${hp.type}`);
  }
});

test('checkMatchWinner detects ongoing match, single survivor, and simultaneous tie', () => {
  const t0 = createTankState(0, 2, 0);
  const t1 = createTankState(1, 2, 0);
  const map = new Map([
    [0, t0],
    [1, t1],
  ]);

  assert.deepEqual(checkMatchWinner(map), { over: false, winnerSeat: null, tied: false });

  t1.hp = 0;
  t1.alive = false;
  assert.deepEqual(checkMatchWinner(map), { over: true, winnerSeat: 0, tied: false });

  t0.hp = 0;
  t0.alive = false;
  assert.deepEqual(checkMatchWinner(map), { over: true, winnerSeat: null, tied: true });
});
