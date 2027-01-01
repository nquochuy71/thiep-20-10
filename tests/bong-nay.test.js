import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyGoalScore,
  BALL_RADIUS,
  CORNER_RADIUS,
  createArena,
  createBallState,
  createPaddleState,
  getGoalEdge,
  getPaddleWorldPose,
  launchServe,
  stepBallPhysics,
} from '../src/bong-nay/engine.js';

test('arenas match required shapes: 2P rectangle, 3P 3-arc circle, 4P wide square with outward normals', () => {
  const a2 = createArena(2);
  assert.equal(a2.shapeName, 'Hình chữ nhật');
  assert.equal(a2.goalEdges.length, 2);
  assert.equal(a2.wallEdges.length, 2);

  const a3 = createArena(3);
  assert.equal(a3.shapeName, 'Hình tròn (3 cung)');
  assert.equal(a3.isCircle, true);
  assert.ok(a3.circleRadius >= 460);
  assert.equal(a3.goalEdges.length, 3);
  assert.equal(a3.wallEdges.length, 0);
  // 3 equal 120° arcs
  for (const e of a3.goalEdges) {
    assert.ok(Math.abs(e.arcSpan - (2 * Math.PI) / 3) < 1e-6);
  }

  const a4 = createArena(4);
  assert.equal(a4.shapeName, 'Hình vuông rộng');
  assert.equal(a4.goalEdges.length, 4);
  assert.equal(a4.wallEdges.length, 0);
  assert.ok(a4.goalEdges[0].len >= 900, '4P square must be spacious (>= 900 units wide)');

  for (const arena of [a2, a3, a4]) {
    for (const edge of arena.goalEdges) {
      // Outward normal dotted with edge midpoint must be strictly positive
      const dot = edge.normal.x * edge.mid.x + edge.normal.y * edge.mid.y;
      assert.ok(dot > 0, `Edge ${edge.seat} normal must point outward`);
      // Camera rotation must rotate outward normal to (0, +1) (bottom of screen)
      const c = Math.cos(edge.cameraAngle);
      const s = Math.sin(edge.cameraAngle);
      const rx = edge.normal.x * c - edge.normal.y * s;
      const ry = edge.normal.x * s + edge.normal.y * c;
      assert.ok(Math.abs(rx) < 1e-6 && Math.abs(ry - 1) < 1e-6, `Seat ${edge.seat} rotates to bottom`);
    }
  }
});

test('paddle hit bounces ball back into arena and changes ball color to hitting player', () => {
  const arena = createArena(2);
  const p0 = createPaddleState(0);
  const p1 = createPaddleState(1);
  p0.u = 0;
  p0.d = 0.2;
  const pose = getPaddleWorldPose(arena, p0);

  const ball = createBallState(arena, 1);
  ball.waitingServe = false;
  ball.colorSeat = 1;
  ball.lastHitter = 1;
  ball.x = pose.x;
  ball.y = pose.y - 24;
  ball.vx = 0;
  ball.vy = 500;

  const events = stepBallPhysics(arena, ball, new Map([[0, p0], [1, p1]]), 0.03);
  assert.ok(events.some((e) => e.type === 'hit' && e.seat === 0));
  assert.equal(ball.colorSeat, 0);
  assert.equal(ball.lastHitter, 0);
  assert.ok(ball.vy < 0, 'ball should bounce upward after hitting bottom paddle');
});

test('2-player rectangle hard side walls bounce ball without scoring', () => {
  const arena = createArena(2);
  const paddles = new Map([[0, createPaddleState(0)], [1, createPaddleState(1)]]);
  const ball = createBallState(arena, 0);
  ball.waitingServe = false;
  ball.x = 305;
  ball.y = 0;
  ball.vx = 520;
  ball.vy = 0;

  const events = stepBallPhysics(arena, ball, paddles, 0.04);
  assert.ok(events.some((e) => e.type === 'wall'));
  assert.ok(!events.some((e) => e.type === 'goal'));
  assert.ok(ball.vx < 0, 'ball should rebound left off right wall');

  // 3P circular arena goal detection assigns the exact 120° arc sector
  const arena3 = createArena(3);
  const p3 = new Map([[0, createPaddleState(0)], [1, createPaddleState(1)], [2, createPaddleState(2)]]);
  const b3 = createBallState(arena3, 1);
  b3.waitingServe = false;
  b3.lastHitter = 1;
  b3.x = 0;
  b3.y = arena3.circleRadius - 2; // bottom arc = seat 0
  b3.vx = 0;
  b3.vy = 500;
  const ev3 = stepBallPhysics(arena3, b3, p3, 0.04);
  const g3 = ev3.find((e) => e.type === 'goal');
  assert.ok(g3, '3P circular arena must detect goal crossing');
  assert.equal(g3.concededSeat, 0);
  assert.equal(g3.scorerSeat, 1);
});

test('goal detection awards +1 to scorer, -1 to conceder, and triggers win at target score', () => {
  const arena = createArena(4);
  const paddles = new Map([
    [0, createPaddleState(0)],
    [1, createPaddleState(1)],
    [2, createPaddleState(2)],
    [3, createPaddleState(3)],
  ]);
  const ball = createBallState(arena, 0);
  ball.waitingServe = false;
  ball.lastHitter = 2; // Seat 2 hit it
  ball.colorSeat = 2;
  const edge0 = getGoalEdge(arena, 0);
  ball.x = edge0.mid.x;
  ball.y = edge0.mid.y - 2;
  ball.vx = 0;
  ball.vy = 500;

  const events = stepBallPhysics(arena, ball, paddles, 0.04);
  const goal = events.find((e) => e.type === 'goal');
  assert.ok(goal);
  assert.equal(goal.concededSeat, 0);
  assert.equal(goal.scorerSeat, 2);

  const initial = new Map([
    [0, { score: 0, scored: 0, conceded: 0 }],
    [1, { score: 0, scored: 0, conceded: 0 }],
    [2, { score: 4, scored: 4, conceded: 0 }],
    [3, { score: 0, scored: 0, conceded: 0 }],
  ]);
  const res = applyGoalScore(initial, 0, 2, 5);
  assert.equal(res.scores.get(0).score, -1);
  assert.equal(res.scores.get(2).score, 5);
  assert.equal(res.winnerSeat, 2);

  // Serve launch moves ball inward toward arena center
  assert.equal(launchServe(arena, createBallState(arena, 0), paddles.get(0), 0), true);
});

test('swept physics prevents tunneling during fast upward paddle swipe and high ball speed', () => {
  const arena = createArena(2);
  const p0 = createPaddleState(0);
  const p1 = createPaddleState(1);
  // Fast upward swipe across ball path in a single 40ms frame
  p0.prevU = 0;
  p0.prevD = 0.0;
  p0.u = 0;
  p0.d = 0.9;
  p0.vx = 0;
  p0.vy = -3100;

  const startPose = getPaddleWorldPose(arena, { seat: 0, u: 0, d: 0.45 });
  const ball = createBallState(arena, 1);
  ball.waitingServe = false;
  ball.colorSeat = 1;
  ball.lastHitter = 1;
  ball.x = startPose.x;
  ball.y = startPose.y;
  ball.vx = 0;
  ball.vy = 860;

  const events = stepBallPhysics(arena, ball, new Map([[0, p0], [1, p1]]), 0.04);
  assert.ok(events.some((e) => e.type === 'hit' && e.seat === 0), 'fast swipe must catch ball');
  assert.ok(!events.some((e) => e.type === 'goal'), 'ball must never tunnel into own goal');
  assert.ok(ball.vy < 0, `ball must bounce upward toward center, got vy=${ball.vy}`);
});

test('retreating paddle and guest ignoreGoals prediction never let ball ghost into own goal', () => {
  const arena = createArena(4);
  const p0 = createPaddleState(0);
  p0.prevU = 0;
  p0.prevD = 0.5;
  p0.u = 0;
  p0.d = 0.4;
  p0.vx = 0;
  p0.vy = 900; // pulling backward faster than incoming ball

  const pose = getPaddleWorldPose(arena, p0);
  const ball = createBallState(arena, 1);
  ball.waitingServe = false;
  ball.x = pose.x;
  ball.y = pose.y - 26;
  ball.vx = 0;
  ball.vy = 520;
  const origSeq = ball.seq;

  const events = stepBallPhysics(arena, ball, new Map([[0, p0]]), 0.04, {
    ignoreGoals: true,
    bumpSeq: false,
  });
  assert.ok(events.some((e) => e.type === 'hit' && e.seat === 0));
  assert.ok(!events.some((e) => e.type === 'goal'));
  assert.equal(ball.seq, origSeq, 'guest prediction must not bump host seq');
  assert.ok(ball.vy < 0, 'ball must bounce back inward even if paddle retreats slightly');
});

test('ball hitting either outer tip of paddle always bounces inward without slipping through', () => {
  for (const side of [-1, 1]) {
    const arena = createArena(2);
    const p0 = createPaddleState(0);
    p0.u = 0;
    p0.d = 0.25;
    p0.prevU = 0;
    p0.prevD = 0.25;
    const pose = getPaddleWorldPose(arena, p0);

    const ball = createBallState(arena, 1);
    ball.waitingServe = false;
    // Aim diagonally straight at the outer end corner of the paddle
    ball.x = pose.x + side * (arena.paddleHalfWidth + 12);
    ball.y = pose.y - 24;
    ball.vx = side * -120;
    ball.vy = 620;

    const events = stepBallPhysics(arena, ball, new Map([[0, p0]]), 0.04);
    assert.ok(
      events.some((e) => e.type === 'hit' && e.seat === 0),
      `side ${side} tip must catch the ball`
    );
    assert.ok(!events.some((e) => e.type === 'goal'), `side ${side} tip must not let ball pass to goal`);
    assert.ok(ball.vy < 0, `side ${side} tip must bounce ball upward (got vy=${ball.vy})`);
  }
});

test('3P circular & 4P square paddles reach flush to neighbor boundaries with no ball-sized corner gap and no overlap', () => {
  // 3P circle: paddle outer tip must close corner gap right next to the boundary pillar & radial seam
  const a3 = createArena(3);
  const edge0 = getGoalEdge(a3, 0);
  for (const d of [0, 0.35, 1]) {
    const poseR = getPaddleWorldPose(a3, { seat: 0, u: 1, d });
    const tipX = poseR.x + poseR.edge.tangent.x * a3.paddleHalfWidth;
    const tipY = poseR.y + poseR.edge.tangent.y * a3.paddleHalfWidth;
    const tipAngle = Math.atan2(tipY, tipX);
    const angleGap = tipAngle - edge0.arcStart;
    assert.ok(angleGap > 0, `3P d=${d}: paddle must not cross into neighbor arc (gap=${angleGap})`);
    const arcGapPx = Math.hypot(tipX, tipY) * angleGap;
    if (d === 0) {
      // Right next to the 20px bumper pillar: open gap between pillar surface and tip must be smaller than a ball!
      const openBetweenTipAndPillar = arcGapPx - CORNER_RADIUS;
      assert.ok(
        openBetweenTipAndPillar < BALL_RADIUS * 0.5,
        `3P d=0: corner gap must be closed (arcGapPx=${arcGapPx.toFixed(1)}, pillar=${CORNER_RADIUS})`
      );
    } else {
      assert.ok(arcGapPx <= 8, `3P d=${d}: tip must glide flush to radial divider (arcGapPx=${arcGapPx.toFixed(1)})`);
    }
  }

  // Adjacent 3P paddles at maximum opposite edges must never overlap each other
  const p0Max = getPaddleWorldPose(a3, { seat: 0, u: 1, d: 0.5 });
  const p1Min = getPaddleWorldPose(a3, { seat: 1, u: -1, d: 0.5 });
  const p0TipX = p0Max.x + p0Max.edge.tangent.x * a3.paddleHalfWidth;
  const p0TipY = p0Max.y + p0Max.edge.tangent.y * a3.paddleHalfWidth;
  const p1TipX = p1Min.x - p1Min.edge.tangent.x * a3.paddleHalfWidth;
  const p1TipY = p1Min.y - p1Min.edge.tangent.y * a3.paddleHalfWidth;
  assert.ok(Math.hypot(p0TipX - p1TipX, p0TipY - p1TipY) >= 4, 'adjacent 3P paddles must never collide/overlap');

  // 4P square: d=0 reaches flush to corner bumper; d=1 stays strictly inside 45° miter line without overlapping neighbor
  const a4 = createArena(4);
  const h4 = a4.vertices[1].x;
  const p4Back = getPaddleWorldPose(a4, { seat: 0, u: 1, d: 0 });
  const p4BackTipX = p4Back.x + a4.paddleHalfWidth;
  assert.ok(
    h4 - p4BackTipX - CORNER_RADIUS < BALL_RADIUS,
    `4P d=0: tip must reach right next to corner bumper (tipX=${p4BackTipX}, corner=${h4})`
  );

  const p4Front = getPaddleWorldPose(a4, { seat: 0, u: 1, d: 1 });
  const p4FrontTipX = p4Front.x + a4.paddleHalfWidth;
  const miterAtFront = h4 - p4Front.depth;
  assert.ok(
    p4FrontTipX <= miterAtFront && miterAtFront - p4FrontTipX <= 12,
    `4P d=1: tip must track 45° miter line without crossing neighbor zone (tipX=${p4FrontTipX}, miter=${miterAtFront})`
  );
});
