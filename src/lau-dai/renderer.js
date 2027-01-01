// Crisp DPR-aware Canvas 2D renderer for Xây lâu đài bắn ná.
// Renders beveled 3D masonry bricks (with crack states), trucks carrying bricks,
// zoomed build camera, wooden Y-slingshot with elastic bands & dotted aim line.

import {
  BRICK_H,
  BRICK_W,
  getSlingshotAnchor,
  getZoneEdge,
  MAX_PULL,
  MAX_SHOT_SPEED,
  MIN_PULL_RATIO,
  MIN_SHOT_SPEED,
  PELLET_RADIUS,
  PLAYER_THEMES,
  TRUCK_RADIUS,
  WORLD_HALF,
  zoneLocalToWorld,
} from './engine.js';

const FONT_STACK = '"Be Vietnam Pro", system-ui, -apple-system, sans-serif';

export function createCastleRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  let cssSize = 420;
  let dpr = 1;
  let lastTransform = { px: 420, scale: 0.4, camAngle: 0, tx: 0, ty: 0 };

  const shards = [];
  const floaters = [];
  const rings = [];

  function resize() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    const nextCss = Math.round(rect.width);
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.round(nextCss * nextDpr);
    if (nextCss === cssSize && nextDpr === dpr && canvas.width === px && canvas.height === px) return;
    cssSize = nextCss;
    dpr = nextDpr;
    canvas.width = px;
    canvas.height = px;
  }

  function clearFx() {
    shards.length = 0;
    floaters.length = 0;
    rings.length = 0;
  }

  function addShardBurst(x, y, color, text = '', count = 10) {
    if (!reducedMotion) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 90 + Math.random() * 220;
        shards.push({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          rot: Math.random() * Math.PI,
          vrot: (Math.random() - 0.5) * 9,
          w: 7 + Math.random() * 7,
          h: 5 + Math.random() * 5,
          color: i % 4 === 0 ? '#fef3c7' : color,
          life: 0,
          maxLife: 0.45 + Math.random() * 0.25,
        });
      }
      if (shards.length > 220) shards.splice(0, shards.length - 220);
    }
    if (text) {
      floaters.push({ x, y: y - 14, text, color, life: 0, maxLife: 0.9 });
    }
  }

  function addRing(x, y, color, maxR = 46) {
    if (reducedMotion) return;
    rings.push({ x, y, color, maxR, life: 0, maxLife: 0.36 });
  }

  // Convert screen pointer coordinates (clientX, clientY) back to centered world coords
  function screenToWorld(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const cx = (clientX - rect.left) * dpr - lastTransform.px / 2;
    const cy = (clientY - rect.top) * dpr - lastTransform.px / 2;
    const sx = cx / lastTransform.scale;
    const sy = cy / lastTransform.scale;
    const c = Math.cos(-lastTransform.camAngle);
    const s = Math.sin(-lastTransform.camAngle);
    return {
      x: sx * c - sy * s - lastTransform.tx,
      y: sx * s + sy * c - lastTransform.ty,
    };
  }

  // Beautiful beveled 3D masonry brick (supports terracotta neutral pile OR player colors + cracked HP=1)
  function drawBrickShape(x, y, angle, mainColor, darkColor, lightColor, hp = 2, highlight = false, isDragging = false) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    if (isDragging) ctx.scale(1.14, 1.14);

    if (highlight) {
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.roundRect(-BRICK_W / 2 - 5, -BRICK_H / 2 - 5, BRICK_W + 10, BRICK_H + 10, 7);
      ctx.stroke();
    }

    // Drop shadow
    ctx.fillStyle = isDragging ? 'rgba(15, 23, 42, 0.34)' : 'rgba(15, 23, 42, 0.24)';
    ctx.beginPath();
    ctx.roundRect(-BRICK_W / 2, -BRICK_H / 2 + (isDragging ? 8 : 4), BRICK_W, BRICK_H, 5);
    ctx.fill();

    // Base brick body (deep underside)
    ctx.fillStyle = darkColor;
    ctx.beginPath();
    ctx.roundRect(-BRICK_W / 2, -BRICK_H / 2, BRICK_W, BRICK_H, 5);
    ctx.fill();

    // Raised top face
    ctx.fillStyle = mainColor;
    ctx.beginPath();
    ctx.roundRect(-BRICK_W / 2 + 1.5, -BRICK_H / 2 + 1.5, BRICK_W - 3, BRICK_H - 6, 4);
    ctx.fill();

    // Specular glaze bar
    ctx.fillStyle = lightColor;
    ctx.globalAlpha = 0.42;
    ctx.beginPath();
    ctx.roundRect(-BRICK_W / 2 + 4, -BRICK_H / 2 + 3, BRICK_W - 8, 5, 2.5);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Two subtle classic masonry dimples/studs
    ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    ctx.beginPath();
    ctx.roundRect(-12, -2, 8, 5, 2);
    ctx.roundRect(4, -2, 8, 5, 2);
    ctx.fill();

    // Crisp outer rim
    ctx.strokeStyle = darkColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-BRICK_W / 2, -BRICK_H / 2, BRICK_W, BRICK_H, 5);
    ctx.stroke();

    // Jagged dark cracks when damaged (hp === 1, 1 more hit destroys it!)
    if (hp === 1) {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-9, -BRICK_H / 2 + 1);
      ctx.lineTo(-3, -2);
      ctx.lineTo(4, 3);
      ctx.lineTo(-1, BRICK_H / 2 - 2);
      ctx.moveTo(-3, -2);
      ctx.lineTo(9, -6);
      ctx.moveTo(4, 3);
      ctx.lineTo(14, 1);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-7, -BRICK_H / 2 + 2);
      ctx.lineTo(-2, -2);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawArenaBase(arena, mySeat, phase) {
    ctx.save();
    ctx.beginPath();
    arena.vertices.forEach((v, i) => (i === 0 ? ctx.moveTo(v.x, v.y) : ctx.lineTo(v.x, v.y)));
    ctx.closePath();
    ctx.fillStyle = '#fefbf2';
    ctx.fill();
    ctx.clip();

    // Subtle courtyard paving circle at center
    ctx.fillStyle = phase === 'gather' ? 'rgba(217, 119, 6, 0.1)' : 'rgba(148, 163, 184, 0.08)';
    ctx.beginPath();
    ctx.arc(0, 0, arena.pileRadius + 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(180, 83, 9, 0.22)';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, arena.pileRadius + 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Player territory zones
    for (const edge of arena.goalEdges) {
      const theme = PLAYER_THEMES[edge.seat] ?? PLAYER_THEMES[0];
      const isSelf = edge.seat === mySeat;
      ctx.save();
      ctx.fillStyle = theme.soft;
      ctx.globalAlpha = phase === 'build' && isSelf ? 1.15 : isSelf ? 0.95 : 0.62;
      ctx.beginPath();
      ctx.moveTo(edge.a.x, edge.a.y);
      ctx.lineTo(edge.b.x, edge.b.y);
      ctx.lineTo(edge.b.x + edge.inward.x * arena.zoneDepth, edge.b.y + edge.inward.y * arena.zoneDepth);
      ctx.lineTo(edge.a.x + edge.inward.x * arena.zoneDepth, edge.a.y + edge.inward.y * arena.zoneDepth);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = theme.main;
      ctx.globalAlpha = isSelf ? 0.72 : 0.3;
      ctx.lineWidth = isSelf ? 4.5 : 2.5;
      ctx.setLineDash([14, 10]);
      ctx.beginPath();
      ctx.moveTo(edge.a.x + edge.inward.x * arena.zoneDepth, edge.a.y + edge.inward.y * arena.zoneDepth);
      ctx.lineTo(edge.b.x + edge.inward.x * arena.zoneDepth, edge.b.y + edge.inward.y * arena.zoneDepth);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // Borders
    ctx.save();
    ctx.lineCap = 'round';
    for (const wall of arena.wallEdges) {
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(wall.a.x, wall.a.y);
      ctx.lineTo(wall.b.x, wall.b.y);
      ctx.stroke();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(wall.a.x, wall.a.y);
      ctx.lineTo(wall.b.x, wall.b.y);
      ctx.stroke();
    }

    for (const edge of arena.goalEdges) {
      const theme = PLAYER_THEMES[edge.seat] ?? PLAYER_THEMES[0];
      const isSelf = edge.seat === mySeat;
      ctx.strokeStyle = theme.main;
      ctx.lineWidth = isSelf ? 14 : 10;
      ctx.beginPath();
      ctx.moveTo(edge.a.x, edge.a.y);
      ctx.lineTo(edge.b.x, edge.b.y);
      ctx.stroke();

      if (isSelf) {
        const bx = edge.mid.x + edge.normal.x * 26;
        const by = edge.mid.y + edge.normal.y * 26;
        const angle = Math.atan2(edge.inward.y, edge.inward.x);
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(angle);
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.moveTo(11, 0);
        ctx.lineTo(-9, -10);
        ctx.lineTo(-5, 0);
        ctx.lineTo(-9, 10);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  function drawTruck(truck, isSelf, nowSec) {
    const theme = PLAYER_THEMES[truck.seat] ?? PLAYER_THEMES[0];
    ctx.save();
    ctx.translate(truck.x, truck.y);

    if (isSelf) {
      const pulse = reducedMotion ? 1 : 1 + Math.sin(nowSec * 5) * 0.06;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(0, 0, (TRUCK_RADIUS + 9) * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = theme.main;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, (TRUCK_RADIUS + 9) * pulse, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.rotate(truck.angle);

    // Shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
    ctx.beginPath();
    ctx.roundRect(-22, -16, 46, 36, 8);
    ctx.fill();

    // Wheels
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-17, -19, 12, 6);
    ctx.fillRect(6, -19, 12, 6);
    ctx.fillRect(-17, 13, 12, 6);
    ctx.fillRect(6, 13, 12, 6);

    // Front lifting forks
    ctx.fillStyle = '#475569';
    ctx.fillRect(16, -11, 12, 4.5);
    ctx.fillRect(16, 6.5, 12, 4.5);

    // Rear bed / body
    ctx.fillStyle = theme.main;
    ctx.strokeStyle = theme.dark;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(-21, -15, 39, 30, 6);
    ctx.fill();
    ctx.stroke();

    // Cab & windshield
    ctx.fillStyle = theme.light;
    ctx.beginPath();
    ctx.roundRect(1, -12, 15, 24, 5);
    ctx.fill();
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.roundRect(9, -9, 5, 18, 2);
    ctx.fill();

    // Carried brick perched prominently on the truck bed / forks
    if (truck.carrying) {
      drawBrickShape(-9, 0, Math.PI / 2, theme.main, theme.dark, theme.light, 2, isSelf, false);
    }

    ctx.restore();
  }

  function drawSlingshot(arena, seat, isSelf, aim, nowSec) {
    const anchor = getSlingshotAnchor(arena, seat);
    const theme = PLAYER_THEMES[seat] ?? PLAYER_THEMES[0];
    const tx = anchor.edge.tangent.x;
    const ty = anchor.edge.tangent.y;
    const ix = anchor.edge.inward.x;
    const iy = anchor.edge.inward.y;

    const forkL = { x: anchor.x - tx * 22 + ix * 10, y: anchor.y - ty * 22 + iy * 10 };
    const forkR = { x: anchor.x + tx * 22 + ix * 10, y: anchor.y + ty * 22 + iy * 10 };

    const activePull = isSelf && aim?.active;
    const pullX = activePull ? aim.pullX : 0;
    const pullY = activePull ? aim.pullY : 0;
    const pouch = { x: anchor.x + pullX, y: anchor.y + pullY };

    // Elastic rubber bands
    ctx.save();
    ctx.strokeStyle = activePull ? '#7c2d12' : '#92400e';
    ctx.lineWidth = activePull ? 5.5 : 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(forkL.x, forkL.y);
    ctx.lineTo(pouch.x, pouch.y);
    ctx.lineTo(forkR.x, forkR.y);
    ctx.stroke();

    // Dotted trajectory prediction line when aiming
    if (activePull) {
      const pullDist = Math.hypot(pullX, pullY);
      const ratio = Math.min(1, pullDist / MAX_PULL);
      if (ratio >= MIN_PULL_RATIO) {
        let px = anchor.x;
        let py = anchor.y;
        const speed = MIN_SHOT_SPEED + (MAX_SHOT_SPEED - MIN_SHOT_SPEED) * ratio;
        let vx = (-pullX / pullDist) * speed;
        let vy = (-pullY / pullDist) * speed;
        const stepDt = 0.042;

        ctx.fillStyle = theme.main;
        for (let i = 1; i <= 14; i++) {
          px += vx * stepDt;
          py += vy * stepDt;
          // Preview bounces off 2P hard side walls
          for (const wall of arena.wallEdges) {
            const distOut = (px - wall.mid.x) * wall.normal.x + (py - wall.mid.y) * wall.normal.y;
            if (distOut > -PELLET_RADIUS) {
              px -= wall.normal.x * (distOut + PELLET_RADIUS);
              py -= wall.normal.y * (distOut + PELLET_RADIUS);
              const vn = vx * wall.normal.x + vy * wall.normal.y;
              if (vn > 0) {
                vx -= 2 * vn * wall.normal.x;
                vy -= 2 * vn * wall.normal.y;
              }
            }
          }
          ctx.globalAlpha = Math.max(0.18, 0.85 - i * 0.05);
          ctx.beginPath();
          ctx.arc(px, py, Math.max(3.5, 7 - i * 0.25), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }

    // Wooden Y-frame
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(anchor.x - ix * 12, anchor.y - iy * 12);
    ctx.lineTo(anchor.x, anchor.y);
    ctx.lineTo(forkL.x, forkL.y);
    ctx.moveTo(anchor.x, anchor.y);
    ctx.lineTo(forkR.x, forkR.y);
    ctx.stroke();

    // Accent tips matching player color
    ctx.fillStyle = theme.main;
    ctx.beginPath();
    ctx.arc(forkL.x, forkL.y, 6, 0, Math.PI * 2);
    ctx.arc(forkR.x, forkR.y, 6, 0, Math.PI * 2);
    ctx.fill();

    // Seated stone pellet in pouch
    if (isSelf) {
      const pulse = !activePull && !reducedMotion ? 1 + Math.sin(nowSec * 5) * 0.1 : 1;
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(pouch.x, pouch.y, PELLET_RADIUS * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  function render({
    arena,
    phase,
    mySeat,
    pileBricks,
    trucks,
    castleBricks,
    pellets,
    grabTargetId,
    dragBrickId,
    aim,
    dtSec,
    nowSec,
  }) {
    if (!ctx || !arena) return;
    if (!canvas.width) resize();

    const px = canvas.width;
    const edge = mySeat !== null && mySeat !== undefined ? getZoneEdge(arena, mySeat) : arena.goalEdges[0];
    const camAngle = mySeat !== null && mySeat !== undefined ? edge.cameraAngle : 0;

    // Smooth comfortable framing: zoom into YOUR yard during build phase for effortless thumb dragging!
    let span;
    let tx = 0;
    let ty = 0;
    if (phase === 'build' && mySeat !== null && mySeat !== undefined) {
      const focusW = zoneLocalToWorld(arena, mySeat, 0, 0.46);
      tx = -focusW.x;
      ty = -focusW.y;
      span = arena.capacity === 2 ? 700 : arena.capacity === 3 ? 650 : 760;
    } else {
      span = arena.capacity === 2 ? WORLD_HALF * 1.98 : arena.capacity === 3 ? WORLD_HALF * 2.12 : WORLD_HALF * 1.96;
      if (arena.capacity === 3) ty = 42;
    }
    const scale = px / span;
    lastTransform = { px, scale, camAngle, tx, ty };

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, px);

    ctx.save();
    ctx.translate(px / 2, px / 2);
    ctx.scale(scale, scale);
    ctx.rotate(camAngle);
    ctx.translate(tx, ty);

    drawArenaBase(arena, mySeat, phase);

    // Phase 1: Scattered 50-brick center pile + trucks
    if (phase === 'gather') {
      for (const b of pileBricks) {
        if (b.taken) continue;
        drawBrickShape(b.x, b.y, b.rot, '#c87c4b', '#7c2d12', '#fdba74', 2, b.id === grabTargetId, false);
      }
      // Show collected count inside own yard subtly
      for (const t of trucks.values()) {
        if (t.seat === mySeat) continue;
        drawTruck(t, false, nowSec);
      }
      const myTruck = mySeat !== null && mySeat !== undefined ? trucks.get(mySeat) : null;
      if (myTruck) drawTruck(myTruck, true, nowSec);
    }

    // Castle bricks (visible in all phases once collected/placed!)
    for (const b of castleBricks) {
      if (b.hp <= 0) continue;
      const w = zoneLocalToWorld(arena, b.seat, b.u, b.d);
      const bAngle = Math.atan2(w.edge.tangent.y, w.edge.tangent.x);
      const theme = PLAYER_THEMES[b.seat] ?? PLAYER_THEMES[0];
      drawBrickShape(w.x, w.y, bAngle, theme.main, theme.dark, theme.light, b.hp, false, b.id === dragBrickId);
    }

    // Phase 3: Slingshots & flying stone pellets
    if (phase === 'battle') {
      for (let s = 0; s < arena.capacity; s++) {
        if (s === mySeat) continue;
        drawSlingshot(arena, s, false, null, nowSec);
      }
      if (mySeat !== null && mySeat !== undefined) {
        drawSlingshot(arena, mySeat, true, aim, nowSec);
      }

      for (const p of pellets) {
        const theme = PLAYER_THEMES[p.seat] ?? PLAYER_THEMES[0];
        ctx.save();
        ctx.fillStyle = theme.main;
        ctx.globalAlpha = 0.25;
        ctx.beginPath();
        ctx.arc(p.x - p.vx * 0.018, p.y - p.vy * 0.018, PELLET_RADIUS * 0.85, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#334155';
        ctx.strokeStyle = theme.main;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(p.x, p.y, PELLET_RADIUS, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(p.x - 3, p.y - 3, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Expanding rings
    for (let i = rings.length - 1; i >= 0; i--) {
      const rg = rings[i];
      rg.life += dtSec;
      if (rg.life >= rg.maxLife) {
        rings.splice(i, 1);
        continue;
      }
      const p = rg.life / rg.maxLife;
      ctx.save();
      ctx.strokeStyle = rg.color;
      ctx.globalAlpha = 1 - p;
      ctx.lineWidth = 4 * (1 - p * 0.6);
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, rg.maxR * p, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Brick debris shards
    for (let i = shards.length - 1; i >= 0; i--) {
      const sh = shards[i];
      sh.life += dtSec;
      if (sh.life >= sh.maxLife) {
        shards.splice(i, 1);
        continue;
      }
      sh.x += sh.vx * dtSec;
      sh.y += sh.vy * dtSec;
      sh.vx *= 0.93;
      sh.vy *= 0.93;
      sh.rot += sh.vrot * dtSec;
      const a = 1 - sh.life / sh.maxLife;
      ctx.save();
      ctx.translate(sh.x, sh.y);
      ctx.rotate(sh.rot);
      ctx.globalAlpha = a;
      ctx.fillStyle = sh.color;
      ctx.fillRect(-sh.w / 2, -sh.h / 2, sh.w, sh.h);
      ctx.restore();
    }

    // Floating labels (counter-rotated upright!)
    for (let i = floaters.length - 1; i >= 0; i--) {
      const fl = floaters[i];
      fl.life += dtSec;
      if (fl.life >= fl.maxLife) {
        floaters.splice(i, 1);
        continue;
      }
      const p = fl.life / fl.maxLife;
      ctx.save();
      ctx.translate(fl.x, fl.y);
      ctx.rotate(-camAngle);
      ctx.translate(0, -p * 34);
      ctx.globalAlpha = 1 - p * p;
      ctx.font = `800 ${phase === 'build' ? 18 : 22}px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.strokeText(fl.text, 0, 0);
      ctx.fillStyle = fl.color;
      ctx.fillText(fl.text, 0, 0);
      ctx.restore();
    }

    ctx.restore();
  }

  return {
    resize,
    clearFx,
    addShardBurst,
    addRing,
    screenToWorld,
    render,
  };
}
