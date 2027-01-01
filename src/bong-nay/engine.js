// Pure geometry & physics engine for Bóng nảy (2P rectangle, 3P 3-arc circle, 4P wide square).
// Centered world coordinates fit cleanly inside [-500, +500] on both axes.

export const WORLD_HALF = 500;
export const BALL_RADIUS = 17;
export const PADDLE_HALF_THICK = 14;
export const CORNER_RADIUS = 20;
export const MIN_BALL_SPEED = 410;
export const SERVE_SPEED = 470;
export const MAX_BALL_SPEED = 860;
export const MAX_PADDLE_VEL = 680;
export const SPEED_BOOST_ON_HIT = 1.045;
export const DEFAULT_TARGET_SCORE = 5;
export const MIN_TARGET_SCORE = 1;
export const MAX_TARGET_SCORE = 30;

export const PLAYER_THEMES = [
  {
    seat: 0,
    colorName: 'Đỏ san hô',
    main: '#e11d48',
    dark: '#9f1239',
    light: '#fb7185',
    soft: 'rgba(225, 29, 72, 0.14)',
    softBg: '#ffe4e6',
    trail: '244, 63, 94',
  },
  {
    seat: 1,
    colorName: 'Xanh dương',
    main: '#2563eb',
    dark: '#1e3a8a',
    light: '#60a5fa',
    soft: 'rgba(37, 99, 235, 0.14)',
    softBg: '#dbeafe',
    trail: '59, 130, 246',
  },
  {
    seat: 2,
    colorName: 'Vàng cam',
    main: '#d97706',
    dark: '#92400e',
    light: '#fbbf24',
    soft: 'rgba(217, 119, 6, 0.16)',
    softBg: '#fef3c7',
    trail: '245, 158, 11',
  },
  {
    seat: 3,
    colorName: 'Tím nho',
    main: '#7c3aed',
    dark: '#5b21b6',
    light: '#a78bfa',
    soft: 'rgba(124, 58, 237, 0.14)',
    softBg: '#ede9fe',
    trail: '139, 92, 246',
  },
];

function makeEdge(a, b, seat = null) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;

  // Compute outward unit normal guaranteed to point away from origin (0, 0)
  let nx = -dy / len;
  let ny = dx / len;
  if (nx * mx + ny * my < 0) {
    nx = -nx;
    ny = -ny;
  }

  // Tangent points RIGHT when player faces inward with their goal edge at bottom of screen.
  // With outward normal (nx, ny) pointing DOWN (0, +1), right is (+1, 0) = (ny, -nx).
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
    seat, // null = solid hard wall, 0..3 = player goal edge
    cameraAngle: Math.PI / 2 - normalAngle,
  };
}

function makeCircleArcEdge(radius, arcStart, arcEnd, seat) {
  const arcMid = (arcStart + arcEnd) / 2;
  const arcSpan = arcEnd - arcStart;
  const nx = Math.cos(arcMid);
  const ny = Math.sin(arcMid);
  const a = { x: radius * Math.cos(arcStart), y: radius * Math.sin(arcStart) };
  const b = { x: radius * Math.cos(arcEnd), y: radius * Math.sin(arcEnd) };
  const len = radius * arcSpan;
  return {
    a,
    b,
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

export function createArena(capacity) {
  let vertices = [];
  let edges = [];
  let shapeName = 'Hình vuông';
  let paddleHalfWidth = 72;
  let zoneDepth = 152;
  let cornerPegs = false;
  let isCircle = false;
  let circleRadius = 0;

  if (capacity === 2) {
    // Rectangle: hard side walls on left/right, goals at bottom (0) and top (1)
    const hw = 325;
    const hh = 435;
    vertices = [
      { x: -hw, y: hh }, // BL
      { x: hw, y: hh }, // BR
      { x: hw, y: -hh }, // TR
      { x: -hw, y: -hh }, // TL
    ];
    edges = [
      makeEdge(vertices[0], vertices[1], 0), // bottom (seat 0)
      makeEdge(vertices[2], vertices[3], 1), // top (seat 1)
      makeEdge(vertices[1], vertices[2], null), // hard right wall
      makeEdge(vertices[3], vertices[0], null), // hard left wall
    ];
    shapeName = 'Hình chữ nhật';
    paddleHalfWidth = 76;
    zoneDepth = 168;
    cornerPegs = false;
  } else if (capacity === 3) {
    // Spacious full circle divided into 3 strictly equal 120° curved goal arcs (replaces cramped triangle!)
    isCircle = true;
    circleRadius = 472;
    const a0 = Math.PI / 6; // 30°
    const a1 = (5 * Math.PI) / 6; // 150°
    const a2 = (3 * Math.PI) / 2; // 270° (-90°)
    vertices = [
      { x: circleRadius * Math.cos(a0), y: circleRadius * Math.sin(a0) },
      { x: circleRadius * Math.cos(a1), y: circleRadius * Math.sin(a1) },
      { x: circleRadius * Math.cos(a2), y: circleRadius * Math.sin(a2) },
    ];
    edges = [
      makeCircleArcEdge(circleRadius, a0, a1, 0), // bottom 120° arc (centered at 90°)
      makeCircleArcEdge(circleRadius, -Math.PI / 2, a0, 1), // upper-right 120° arc (centered at -30°)
      makeCircleArcEdge(circleRadius, a1, a2, 2), // upper-left 120° arc (centered at 210°)
    ];
    shapeName = 'Hình tròn (3 cung)';
    paddleHalfWidth = 72;
    zoneDepth = 152;
    cornerPegs = true;
  } else {
    // Wider 4-player square centered at (0, 0) (+37% playable area!)
    const h = 468;
    vertices = [
      { x: -h, y: h }, // BL
      { x: h, y: h }, // BR
      { x: h, y: -h }, // TR
      { x: -h, y: -h }, // TL
    ];
    edges = [
      makeEdge(vertices[0], vertices[1], 0), // bottom
      makeEdge(vertices[1], vertices[2], 1), // right
      makeEdge(vertices[2], vertices[3], 2), // top
      makeEdge(vertices[3], vertices[0], 3), // left
    ];
    shapeName = 'Hình vuông rộng';
    paddleHalfWidth = 72;
    zoneDepth = 152;
    cornerPegs = true;
  }

  const minDepth = capacity === 4 ? 22 : 24;
  const cornerClearance = cornerPegs ? 20 : 14;
  const goalEdges = edges.filter((e) => e.seat !== null);
  const wallEdges = edges.filter((e) => e.seat === null);

  return {
    capacity,
    shapeName,
    isCircle,
    circleRadius,
    vertices,
    edges,
    goalEdges,
    wallEdges,
    paddleHalfWidth,
    minDepth,
    zoneDepth,
    cornerClearance,
    cornerPegs,
  };
}

export function getGoalEdge(arena, seat) {
  return arena.goalEdges.find((e) => e.seat === seat) ?? arena.goalEdges[0];
}

export function getPaddleMaxLateral(arena, edge, depth = arena.minDepth) {
  if (arena.capacity === 4) {
    // Crisp 45°-mitered 4-player territory: flush with corner bumper at d=0, slides along 45° divider inward
    const rBack = Math.max(0, depth - PADDLE_HALF_THICK);
    const pillarChord = rBack < CORNER_RADIUS
      ? Math.sqrt(Math.max(0, CORNER_RADIUS * CORNER_RADIUS - rBack * rBack))
      : 0;
    const cornerLimit = edge.halfLen - Math.max(pillarChord + 2, depth + 4);
    return Math.max(24, cornerLimit - arena.paddleHalfWidth);
  }
  return Math.max(20, edge.halfLen - arena.paddleHalfWidth - arena.cornerClearance);
}

/**
 * Convert normalized paddle coordinates (u in [-1, 1], d in [0, 1]) to world pose.
 * On 3P circular arenas, paddles glide smoothly along their 120° curved arc right up
 * to the boundary bumper pillar & radial divider (closing any corner gap!).
 */
export function getPaddleWorldPose(arena, paddle) {
  const edge = getGoalEdge(arena, paddle.seat);
  const u = Math.max(-1, Math.min(1, paddle.u ?? 0));
  const d = Math.max(0, Math.min(1, paddle.d ?? 0));
  const depth = arena.minDepth + d * (arena.zoneDepth - arena.minDepth);

  if (arena.isCircle) {
    const r = arena.circleRadius - depth;
    const rBack = r + PADDLE_HALF_THICK;
    const dr = arena.circleRadius - rBack;
    // Exact chord width of the boundary bumper pillar at this paddle's back radius:
    // near outer rim, paddle corner kisses the 20px pillar; deeper inside, glides right up to 4px from radial seam!
    const pillarChord = dr < CORNER_RADIUS
      ? Math.sqrt(Math.max(0, CORNER_RADIUS * CORNER_RADIUS - Math.max(0, dr) * Math.max(0, dr)))
      : 0;
    const tipClearance = Math.max(4, pillarChord + 1);
    const padAng = Math.atan2(arena.paddleHalfWidth + tipClearance, Math.max(120, r));
    const maxArcHalf = Math.max(0.08, edge.arcSpan / 2 - padAng);
    const theta = edge.arcMid - u * maxArcHalf;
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
      u,
      d,
      depth,
      theta,
    };
  }

  const maxLat = getPaddleMaxLateral(arena, edge, depth);
  return {
    x: edge.mid.x + edge.tangent.x * (u * maxLat) + edge.inward.x * depth,
    y: edge.mid.y + edge.tangent.y * (u * maxLat) + edge.inward.y * depth,
    edge,
    u,
    d,
    depth,
  };
}

export function createPaddleState(seat) {
  return {
    seat,
    u: 0,
    d: 0.14,
    prevU: 0,
    prevD: 0.14,
    tu: 0,
    td: 0.14,
    vx: 0,
    vy: 0,
    hitFlash: 0, // 0..1 visual highlight pulse on collision
    recoil: 0, // inward/outward kick visual
  };
}

export function createBallState(arena, serveSeat = 0) {
  const ball = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    colorSeat: serveSeat, // color changes whenever hitting a player's paddle
    lastHitter: null,
    waitingServe: true,
    serveSeat,
    seq: 1,
  };
  snapBallToServe(arena, ball, { seat: serveSeat, u: 0, d: 0.14 });
  return ball;
}

export function snapBallToServe(arena, ball, paddle) {
  const pose = getPaddleWorldPose(arena, paddle);
  const dist = PADDLE_HALF_THICK + BALL_RADIUS + 14;
  ball.x = pose.x + pose.edge.inward.x * dist;
  ball.y = pose.y + pose.edge.inward.y * dist;
  ball.vx = 0;
  ball.vy = 0;
  ball.waitingServe = true;
  ball.serveSeat = paddle.seat;
  ball.colorSeat = paddle.seat;
  ball.lastHitter = paddle.seat;
}

export function launchServe(arena, ball, paddle, aimOffset = null) {
  if (!ball.waitingServe) return false;
  const pose = getPaddleWorldPose(arena, paddle);
  // Subtle natural aim toward opposite side based on paddle horizontal offset or explicit offset
  const raw = aimOffset !== null ? aimOffset : -(pose.u * 0.48) + (Math.random() - 0.5) * 0.36;
  const spread = Math.max(-0.55, Math.min(0.55, raw));
  const dirX = pose.edge.inward.x + pose.edge.tangent.x * spread;
  const dirY = pose.edge.inward.y + pose.edge.tangent.y * spread;
  const len = Math.hypot(dirX, dirY) || 1;
  ball.vx = (dirX / len) * SERVE_SPEED;
  ball.vy = (dirY / len) * SERVE_SPEED;
  ball.waitingServe = false;
  ball.colorSeat = paddle.seat;
  ball.lastHitter = paddle.seat;
  ball.seq += 1;
  return true;
}

function clampBallSpeed(ball) {
  const speed = Math.hypot(ball.vx, ball.vy);
  if (speed < 0.01) return;
  const clamped = Math.max(MIN_BALL_SPEED, Math.min(MAX_BALL_SPEED, speed));
  if (clamped !== speed) {
    ball.vx = (ball.vx / speed) * clamped;
    ball.vy = (ball.vy / speed) * clamped;
  }
}

function clampVecSpeed(vx, vy, maxSpeed) {
  const speed = Math.hypot(vx, vy);
  if (speed <= maxSpeed || speed < 0.001) return { x: vx, y: vy };
  const s = maxSpeed / speed;
  return { x: vx * s, y: vy * s };
}

/**
 * Resolve one physics tick with swept ball + swept paddle substeps to prevent
 * tunneling through paddles (even on fast mobile swipes or high ball speeds).
 * Returns array of events:
 *   - { type: 'hit', seat, x, y }
 *   - { type: 'wall', x, y }
 *   - { type: 'goal', concededSeat, scorerSeat, x, y }
 */
export function stepBallPhysics(arena, ball, paddlesMap, dtSec, options = {}) {
  const ignoreGoals = Boolean(options.ignoreGoals);
  const bumpSeq = options.bumpSeq !== false;
  const events = [];
  if (ball.waitingServe) {
    const serverPaddle = paddlesMap.get(ball.serveSeat);
    if (serverPaddle) snapBallToServe(arena, ball, serverPaddle);
    return events;
  }

  const totalDt = Math.min(Math.max(dtSec, 0), 0.05);
  let maxPaddleDisp = 0;
  const paddleSweeps = [];
  for (const paddle of paddlesMap.values()) {
    const pU0 = Number.isFinite(paddle.prevU) ? paddle.prevU : paddle.u;
    const pD0 = Number.isFinite(paddle.prevD) ? paddle.prevD : paddle.d;
    const startPose = getPaddleWorldPose(arena, { seat: paddle.seat, u: pU0, d: pD0 });
    const endPose = getPaddleWorldPose(arena, paddle);
    const disp = Math.hypot(endPose.x - startPose.x, endPose.y - startPose.y);
    if (disp > maxPaddleDisp) maxPaddleDisp = disp;
    paddleSweeps.push({ paddle, pU0, pD0 });
  }

  const maxBallDisp = Math.hypot(ball.vx, ball.vy) * totalDt;
  const substeps = Math.max(
    4,
    Math.min(28, Math.ceil(Math.max(maxBallDisp, maxPaddleDisp) / (BALL_RADIUS * 0.45)))
  );
  const dt = totalDt / substeps;
  const minDist = PADDLE_HALF_THICK + BALL_RADIUS;

  for (let step = 0; step < substeps; step++) {
    const prevBallX = ball.x;
    const prevBallY = ball.y;
    const frac = (step + 1) / substeps;

    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;

    // 1. Swept paddle collisions with full endcap protection (no tunneling on tips or fast drags)
    const tipBlockHalf = arena.paddleHalfWidth + BALL_RADIUS * 0.98;
    for (const { paddle, pU0, pD0 } of paddleSweeps) {
      const interpU = pU0 + (paddle.u - pU0) * frac;
      const interpD = pD0 + (paddle.d - pD0) * frac;
      const pose = getPaddleWorldPose(arena, { seat: paddle.seat, u: interpU, d: interpD });

      const prevRelX = prevBallX - pose.x;
      const prevRelY = prevBallY - pose.y;
      const prevLt = prevRelX * pose.edge.tangent.x + prevRelY * pose.edge.tangent.y;
      const prevLn = prevRelX * pose.edge.inward.x + prevRelY * pose.edge.inward.y;

      const relX = ball.x - pose.x;
      const relY = ball.y - pose.y;
      const lt = relX * pose.edge.tangent.x + relY * pose.edge.tangent.y;
      const ln = relX * pose.edge.inward.x + relY * pose.edge.inward.y;

      const clampedT = Math.max(-arena.paddleHalfWidth, Math.min(arena.paddleHalfWidth, lt));
      const diffT = lt - clampedT;
      const diffN = ln;
      const dist = Math.hypot(diffT, diffN);

      // Continuous crossing check across the full visual width + ball radius at both ends
      const insideBlockWidth =
        Math.abs(lt) <= tipBlockHalf || Math.abs(prevLt) <= tipBlockHalf;
      const crossedFace =
        prevLn >= -PADDLE_HALF_THICK * 0.8 &&
        ln < minDist &&
        insideBlockWidth &&
        ln <= prevLn + 0.5;
      const cornerBoxHit =
        Math.abs(lt) <= tipBlockHalf &&
        ln >= -PADDLE_HALF_THICK - BALL_RADIUS * 0.35 &&
        ln <= minDist;

      if (dist < minDist || crossedFace || cornerBoxHit) {
        const cameFromFront = prevLn >= -PADDLE_HALF_THICK * 0.9 && insideBlockWidth;
        const ballInward = ball.vx * pose.edge.inward.x + ball.vy * pose.edge.inward.y;

        let localNx = 0;
        let localNy = 1;
        if (cameFromFront) {
          // Strict inward reflection across entire body AND both tips so ball NEVER slips behind paddle
          const sideBias = Math.max(-0.52, Math.min(0.52, (lt - clampedT) / Math.max(1, minDist)));
          const mag = Math.hypot(sideBias, 1) || 1;
          localNx = sideBias / mag;
          localNy = 1 / mag;
        } else if (dist > 0.0001) {
          localNx = diffT / dist;
          localNy = diffN / dist;
        } else {
          localNy = prevLn >= 0 ? 1 : -1;
        }

        const nx = pose.edge.tangent.x * localNx + pose.edge.inward.x * localNy;
        const ny = pose.edge.tangent.y * localNx + pose.edge.inward.y * localNy;

        // Place ball cleanly outside the paddle front/tips without moving the paddle itself
        if (cameFromFront) {
          const minFrontLn = PADDLE_HALF_THICK + BALL_RADIUS + 1.5;
          if (ln < minFrontLn) {
            const lift = minFrontLn - ln;
            ball.x += pose.edge.inward.x * lift;
            ball.y += pose.edge.inward.y * lift;
          }
        } else {
          const overlap = minDist - dist + 1.2;
          ball.x += nx * overlap;
          ball.y += ny * overlap;
        }

        const pVel = clampVecSpeed(paddle.vx ?? 0, paddle.vy ?? 0, MAX_PADDLE_VEL);
        const rvx = ball.vx - pVel.x;
        const rvy = ball.vy - pVel.y;
        const relDot = rvx * nx + rvy * ny;
        const needsFrontBounce = cameFromFront && ballInward < 25;

        if (relDot < 0 || needsFrontBounce) {
          let nvx;
          let nvy;
          if (relDot < 0) {
            nvx = ball.vx - 2 * relDot * nx;
            nvy = ball.vy - 2 * relDot * ny;
          } else {
            // Even when paddle backs away slightly faster than ball, reflect cleanly toward arena
            const bn = ball.vx * pose.edge.inward.x + ball.vy * pose.edge.inward.y;
            nvx = ball.vx - 2 * bn * pose.edge.inward.x;
            nvy = ball.vy - 2 * bn * pose.edge.inward.y;
          }

          // Controlled spin/angle from contact offset along paddle width
          const offsetRatio = Math.max(-1, Math.min(1, lt / arena.paddleHalfWidth));
          const spinKick = offsetRatio * 145;
          nvx += pose.edge.tangent.x * spinKick + pVel.x * 0.22;
          nvy += pose.edge.tangent.y * spinKick + pVel.y * 0.22;

          // Guarantee strictly inward velocity when bouncing off front face or tips
          if (cameFromFront) {
            const outInward = nvx * pose.edge.inward.x + nvy * pose.edge.inward.y;
            if (outInward < 210) {
              const boost = 210 - outInward;
              nvx += pose.edge.inward.x * boost;
              nvy += pose.edge.inward.y * boost;
            }
          }

          ball.vx = nvx * SPEED_BOOST_ON_HIT;
          ball.vy = nvy * SPEED_BOOST_ON_HIT;
          clampBallSpeed(ball);

          ball.colorSeat = paddle.seat;
          ball.lastHitter = paddle.seat;
          if (bumpSeq) ball.seq += 1;
          events.push({ type: 'hit', seat: paddle.seat, x: ball.x, y: ball.y });
        }
      }
    }

    // 2. Hard side walls (2-player rectangle)
    for (const wall of arena.wallEdges) {
      const distOut = (ball.x - wall.mid.x) * wall.normal.x + (ball.y - wall.mid.y) * wall.normal.y;
      if (distOut > -BALL_RADIUS) {
        const push = distOut + BALL_RADIUS;
        ball.x -= wall.normal.x * push;
        ball.y -= wall.normal.y * push;
        const vn = ball.vx * wall.normal.x + ball.vy * wall.normal.y;
        if (vn > 0) {
          ball.vx -= 2 * vn * wall.normal.x;
          ball.vy -= 2 * vn * wall.normal.y;
          if (bumpSeq) ball.seq += 1;
          events.push({ type: 'wall', x: ball.x, y: ball.y });
        }
      }
    }

    // 3. Corner bumpers (3P triangle & 4P square) to prevent corner traps
    if (arena.cornerPegs) {
      for (const v of arena.vertices) {
        const dx = ball.x - v.x;
        const dy = ball.y - v.y;
        const dist = Math.hypot(dx, dy);
        const cornerMin = CORNER_RADIUS + BALL_RADIUS;
        if (dist > 0.001 && dist < cornerMin) {
          const nx = dx / dist;
          const ny = dy / dist;
          ball.x = v.x + nx * (cornerMin + 0.5);
          ball.y = v.y + ny * (cornerMin + 0.5);
          const vn = ball.vx * nx + ball.vy * ny;
          if (vn < 0) {
            ball.vx -= 2 * vn * nx;
            ball.vy -= 2 * vn * ny;
            clampBallSpeed(ball);
            if (bumpSeq) ball.seq += 1;
            events.push({ type: 'wall', x: ball.x, y: ball.y });
          }
        }
      }
    }

    // 4. Goal edge detection (host authoritative only)
    if (!ignoreGoals) {
      if (arena.isCircle) {
        const distFromCenter = Math.hypot(ball.x, ball.y);
        if (distFromCenter > arena.circleRadius + BALL_RADIUS * 0.45) {
          let ang = Math.atan2(ball.y, ball.x);
          // Normalize into [-π/2, 3π/2) to match the 3 equal 120° arcs cleanly
          while (ang < -Math.PI / 2) ang += Math.PI * 2;
          while (ang >= (3 * Math.PI) / 2) ang -= Math.PI * 2;
          const goal =
            arena.goalEdges.find((g) => ang >= g.arcStart && ang < g.arcEnd) ??
            arena.goalEdges[0];
          const concededSeat = goal.seat;
          const scorerSeat =
            ball.lastHitter !== null && ball.lastHitter !== concededSeat ? ball.lastHitter : null;
          const nx = ball.x / (distFromCenter || 1);
          const ny = ball.y / (distFromCenter || 1);
          events.push({
            type: 'goal',
            concededSeat,
            scorerSeat,
            x: nx * arena.circleRadius,
            y: ny * arena.circleRadius,
          });
          return events;
        }
      } else {
        for (const goal of arena.goalEdges) {
          const distOut = (ball.x - goal.mid.x) * goal.normal.x + (ball.y - goal.mid.y) * goal.normal.y;
          if (distOut > BALL_RADIUS * 0.5) {
            const concededSeat = goal.seat;
            let scorerSeat = null;
            if (ball.lastHitter !== null && ball.lastHitter !== concededSeat) {
              scorerSeat = ball.lastHitter;
            } else if (arena.capacity === 2) {
              scorerSeat = 1 - concededSeat;
            }
            events.push({
              type: 'goal',
              concededSeat,
              scorerSeat,
              x: ball.x - goal.normal.x * BALL_RADIUS,
              y: ball.y - goal.normal.y * BALL_RADIUS,
            });
            return events;
          }
        }
      }
    }
  }

  return events;
}

/**
 * Apply +1 to scorer, -1 to conceding player, and check targetScore victory.
 */
export function applyGoalScore(scoresMap, concededSeat, scorerSeat, targetScore) {
  const next = new Map(scoresMap);
  const cRow = { ...(next.get(concededSeat) ?? { score: 0, scored: 0, conceded: 0 }) };
  cRow.score -= 1;
  cRow.conceded += 1;
  next.set(concededSeat, cRow);

  if (scorerSeat !== null && scorerSeat !== undefined && scorerSeat !== concededSeat) {
    const sRow = { ...(next.get(scorerSeat) ?? { score: 0, scored: 0, conceded: 0 }) };
    sRow.score += 1;
    sRow.scored += 1;
    next.set(scorerSeat, sRow);
  }

  let winnerSeat = null;
  for (const [seat, row] of next.entries()) {
    if (row.score >= targetScore) {
      winnerSeat = seat;
      break;
    }
  }
  return { scores: next, winnerSeat };
}
