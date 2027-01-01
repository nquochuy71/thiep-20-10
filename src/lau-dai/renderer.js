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
  let activeViewIsFP = false;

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

  // First-person / Over-the-shoulder perspective projection from behind local player's slingshot
  function projectFP(wx, wy, heightOffset, cam, px, horizonY, focal, camHeight) {
    const rx = wx - cam.x;
    const ry = wy - cam.y;
    const forward = rx * cam.ix + ry * cam.iy;
    if (forward < 32) return null;
    const lateral = rx * cam.tx + ry * cam.ty - cam.latShift;
    const persp = focal / forward;
    return {
      x: px / 2 + lateral * persp,
      y: horizonY + (camHeight - heightOffset) * persp,
      persp,
      z: forward,
    };
  }

  function drawFPBrick(p, theme, hp) {
    const bw = Math.max(8, BRICK_W * 1.15 * p.persp);
    const bh = Math.max(5, BRICK_H * 1.05 * p.persp);
    const topH = Math.max(2, bh * 0.42);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.2)';
    ctx.fillRect(-bw / 2 + 2, -2, bw, 4);
    ctx.fillStyle = theme.main;
    ctx.strokeStyle = theme.dark;
    ctx.lineWidth = Math.max(1, 1.8 * p.persp);
    ctx.fillRect(-bw / 2, -bh, bw, bh);
    ctx.strokeRect(-bw / 2, -bh, bw, bh);
    ctx.fillStyle = theme.light;
    ctx.fillRect(-bw / 2, -bh - topH, bw, topH);
    ctx.strokeRect(-bw / 2, -bh - topH, bw, topH);
    if (hp === 1) {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = Math.max(1.2, 2.2 * p.persp);
      ctx.beginPath();
      ctx.moveTo(-bw * 0.22, -bh);
      ctx.lineTo(0, -bh * 0.5);
      ctx.lineTo(bw * 0.2, -bh * 0.12);
      ctx.stroke();
    }
    ctx.restore();
  }

  function renderFirstPerson({
    arena,
    mySeat,
    castleBricks,
    obstacles,
    pellets,
    aim,
    cooldownFrac,
    dtSec,
    nowSec,
  }) {
    const px = canvas.width;
    const edge = getZoneEdge(arena, mySeat);
    const anchor = getSlingshotAnchor(arena, mySeat);
    const aimNormX = aim?.active
      ? Math.max(-1, Math.min(1, -(aim.pullX * edge.tangent.x + aim.pullY * edge.tangent.y) / MAX_PULL))
      : 0;
    const cam = {
      x: anchor.x - edge.inward.x * 78,
      y: anchor.y - edge.inward.y * 78,
      ix: edge.inward.x,
      iy: edge.inward.y,
      tx: edge.tangent.x,
      ty: edge.tangent.y,
      latShift: aimNormX * 85,
    };
    const horizonY = px * 0.34;
    const focal = px * 0.88;
    const camHeight = 148;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Warm sunlit sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, '#7dd3fc');
    sky.addColorStop(1, '#fef3c7');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, px, horizonY + 2);

    ctx.fillStyle = 'rgba(255, 251, 235, 0.82)';
    ctx.beginPath();
    ctx.arc(px * 0.78, horizonY * 0.42, px * 0.08, 0, Math.PI * 2);
    ctx.fill();

    // Courtyard ground
    const ground = ctx.createLinearGradient(0, horizonY, 0, px);
    ground.addColorStop(0, '#fde68a');
    ground.addColorStop(0.28, '#fef9eb');
    ground.addColorStop(1, '#e7dcc5');
    ctx.fillStyle = ground;
    ctx.fillRect(0, horizonY, px, px - horizonY);

    // Projected territory floor patches
    for (const e of arena.goalEdges) {
      const theme = PLAYER_THEMES[e.seat] ?? PLAYER_THEMES[0];
      const corners = [
        projectFP(e.a.x, e.a.y, 0, cam, px, horizonY, focal, camHeight),
        projectFP(e.b.x, e.b.y, 0, cam, px, horizonY, focal, camHeight),
        projectFP(e.b.x + e.inward.x * arena.zoneDepth, e.b.y + e.inward.y * arena.zoneDepth, 0, cam, px, horizonY, focal, camHeight),
        projectFP(e.a.x + e.inward.x * arena.zoneDepth, e.a.y + e.inward.y * arena.zoneDepth, 0, cam, px, horizonY, focal, camHeight),
      ];
      if (corners.some((pt) => !pt)) continue;
      ctx.fillStyle = theme.soft;
      ctx.beginPath();
      corners.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = theme.main;
      ctx.lineWidth = Math.max(1.5, 3 * (px / 600));
      ctx.stroke();
    }

    // Back-to-front Z-sorted drawables (obstacles + bricks + pellets)
    const items = [];
    for (const o of obstacles) {
      if (o.hp <= 0) continue;
      const w = zoneLocalToWorld(arena, o.seat, o.u, o.d);
      const p = projectFP(w.x, w.y, 0, cam, px, horizonY, focal, camHeight);
      if (p) items.push({ kind: 'obs', z: p.z, p, o });
    }
    for (const b of castleBricks) {
      if (b.hp <= 0) continue;
      const w = zoneLocalToWorld(arena, b.seat, b.u, b.d);
      const p = projectFP(w.x, w.y, 0, cam, px, horizonY, focal, camHeight);
      if (p) items.push({ kind: 'brick', z: p.z, p, b });
    }
    for (const pl of pellets) {
      const p = projectFP(pl.x, pl.y, 26, cam, px, horizonY, focal, camHeight);
      if (p) items.push({ kind: 'pellet', z: p.z, p, pl });
    }
    items.sort((a, b) => b.z - a.z);

    for (const it of items) {
      if (it.kind === 'obs') {
        ctx.save();
        ctx.translate(it.p.x, it.p.y - 10 * it.p.persp);
        const s = Math.max(0.28, Math.min(2.2, it.p.persp * 1.15));
        ctx.scale(s, s);
        drawObstacleSprite(it.o);
        ctx.restore();
      } else if (it.kind === 'brick') {
        drawFPBrick(it.p, PLAYER_THEMES[it.b.seat] ?? PLAYER_THEMES[0], it.b.hp);
      } else {
        const theme = PLAYER_THEMES[it.pl.seat] ?? PLAYER_THEMES[0];
        const r = Math.max(3, PELLET_RADIUS * 1.65 * it.p.persp);
        ctx.fillStyle = '#1e293b';
        ctx.strokeStyle = theme.main;
        ctx.lineWidth = Math.max(1.5, 2.5 * it.p.persp);
        ctx.beginPath();
        ctx.arc(it.p.x, it.p.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // FX particles & floaters projected cleanly
    for (let i = shards.length - 1; i >= 0; i--) {
      const sh = shards[i];
      sh.life += dtSec;
      if (sh.life >= sh.maxLife) { shards.splice(i, 1); continue; }
      sh.x += sh.vx * dtSec; sh.y += sh.vy * dtSec;
      sh.vx *= 0.93; sh.vy *= 0.93;
      const p = projectFP(sh.x, sh.y, 18, cam, px, horizonY, focal, camHeight);
      if (!p) continue;
      ctx.save();
      ctx.globalAlpha = 1 - sh.life / sh.maxLife;
      ctx.fillStyle = sh.color;
      const sz = Math.max(3, sh.w * p.persp * 1.1);
      ctx.fillRect(p.x - sz / 2, p.y - sz / 2, sz, sz);
      ctx.restore();
    }
    for (let i = floaters.length - 1; i >= 0; i--) {
      const fl = floaters[i];
      fl.life += dtSec;
      if (fl.life >= fl.maxLife) { floaters.splice(i, 1); continue; }
      const p = projectFP(fl.x, fl.y, 28, cam, px, horizonY, focal, camHeight);
      if (!p) continue;
      const prog = fl.life / fl.maxLife;
      ctx.save();
      ctx.globalAlpha = 1 - prog * prog;
      ctx.font = `800 ${Math.round(Math.max(14, 24 * dpr))}px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 5 * dpr;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(fl.text, p.x, p.y - prog * 36 * dpr);
      ctx.fillStyle = fl.color;
      ctx.fillText(fl.text, p.x, p.y - prog * 36 * dpr);
      ctx.restore();
    }

    // Foreground wooden Y-slingshot (NO aim line — player aims manually!)
    const theme = PLAYER_THEMES[mySeat] ?? PLAYER_THEMES[0];
    const baseY = px * 0.99;
    const forkY = px * 0.72;
    const forkSpread = px * 0.16;
    const pullRatioLat = aim?.active
      ? Math.max(-1, Math.min(1, (aim.pullX * edge.tangent.x + aim.pullY * edge.tangent.y) / MAX_PULL))
      : 0;
    const pullRatioBack = aim?.active
      ? Math.max(0, Math.min(1, -(aim.pullX * edge.inward.x + aim.pullY * edge.inward.y) / MAX_PULL))
      : 0;
    const pouchX = px * 0.5 + pullRatioLat * px * 0.28;
    const pouchY = forkY + px * 0.04 + pullRatioBack * px * 0.18;

    ctx.strokeStyle = '#7c2d12';
    ctx.lineWidth = Math.max(6, px * 0.018);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px * 0.5 - forkSpread, forkY);
    ctx.lineTo(pouchX, pouchY);
    ctx.lineTo(px * 0.5 + forkSpread, forkY);
    ctx.stroke();

    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = Math.max(14, px * 0.042);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(px * 0.5, baseY);
    ctx.lineTo(px * 0.5, px * 0.84);
    ctx.lineTo(px * 0.5 - forkSpread, forkY);
    ctx.moveTo(px * 0.5, px * 0.84);
    ctx.lineTo(px * 0.5 + forkSpread, forkY);
    ctx.stroke();

    ctx.fillStyle = theme.main;
    ctx.beginPath();
    ctx.arc(px * 0.5 - forkSpread, forkY, px * 0.025, 0, Math.PI * 2);
    ctx.arc(px * 0.5 + forkSpread, forkY, px * 0.025, 0, Math.PI * 2);
    ctx.fill();

    const pr = px * 0.042;
    ctx.fillStyle = cooldownFrac >= 1 ? '#334155' : '#94a3b8';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3 * dpr;
    ctx.beginPath();
    ctx.arc(pouchX, pouchY, pr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (aim?.active) {
      const pct = Math.round(Math.min(1, Math.hypot(aim.pullX, aim.pullY) / MAX_PULL) * 100);
      ctx.font = `800 ${Math.round(17 * dpr)}px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 4 * dpr;
      ctx.strokeText(`Lực ${pct}%`, px * 0.5, px * 0.64);
      ctx.fillStyle = '#fde047';
      ctx.fillText(`Lực ${pct}%`, px * 0.5, px * 0.64);
    } else if (cooldownFrac >= 1 && !reducedMotion) {
      const bob = Math.sin(nowSec * 4) * 3 * dpr;
      ctx.font = `800 ${Math.round(12 * dpr)}px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.beginPath();
      ctx.roundRect(px * 0.5 - 66 * dpr, px * 0.61 + bob, 132 * dpr, 26 * dpr, 13 * dpr);
      ctx.fill();
      ctx.fillStyle = '#fef3c7';
      ctx.fillText('Kéo ↓ để tự nhắm bắn', px * 0.5, px * 0.61 + 17 * dpr + bob);
    }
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

  function drawObstacleSprite(obs) {
    // Ground shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.2)';
    ctx.beginPath();
    ctx.ellipse(0, 14, 24, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    if (obs.hp === 1) {
      ctx.globalAlpha = 0.88;
    }

    if (obs.type === 'tree') {
      // Trunk
      ctx.fillStyle = '#78350f';
      ctx.fillRect(-5, -2, 10, 18);
      // Layered emerald foliage
      ctx.fillStyle = '#15803d';
      ctx.beginPath();
      ctx.arc(0, -6, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(-8, -11, 12, 0, Math.PI * 2);
      ctx.arc(9, -9, 11, 0, Math.PI * 2);
      ctx.arc(0, -17, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#86efac';
      ctx.beginPath();
      ctx.arc(-5, -18, 5, 0, Math.PI * 2);
      ctx.fill();
    } else if (obs.type === 'hay') {
      // Golden haystack (đống rơm)
      ctx.fillStyle = '#ca8a04';
      ctx.beginPath();
      ctx.moveTo(-24, 14);
      ctx.quadraticCurveTo(-20, -20, 0, -22);
      ctx.quadraticCurveTo(20, -20, 24, 14);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(-18, 12);
      ctx.quadraticCurveTo(-14, -14, 0, -16);
      ctx.quadraticCurveTo(14, -14, 18, 12);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#a16207';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-12, -2); ctx.lineTo(-16, 12);
      ctx.moveTo(0, -10); ctx.lineTo(0, 12);
      ctx.moveTo(12, -2); ctx.lineTo(16, 12);
      ctx.stroke();
    } else if (obs.type === 'jar') {
      // Classic terracotta water jar (lu nước)
      ctx.fillStyle = '#7c2d12';
      ctx.beginPath();
      ctx.ellipse(0, 2, 18, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#9a3412';
      ctx.beginPath();
      ctx.ellipse(-4, 0, 10, 12, -0.2, 0, Math.PI * 2);
      ctx.fill();
      // Mouth & shimmering blue water
      ctx.fillStyle = '#451a03';
      ctx.beginPath();
      ctx.ellipse(0, -11, 14, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.ellipse(0, -11, 11, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      ctx.ellipse(-3, -12, 4, 1.5, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (obs.type === 'cow') {
      // Adorable spotted village cow (con bò)
      ctx.fillStyle = '#451a03';
      ctx.fillRect(-13, 6, 5, 10);
      ctx.fillRect(6, 6, 5, 10);
      ctx.fillStyle = '#fffbeb';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-18, -8, 34, 20, 9);
      ctx.fill();
      ctx.stroke();
      // Brown spots
      ctx.fillStyle = '#92400e';
      ctx.beginPath();
      ctx.ellipse(-5, -1, 7, 5, 0.4, 0, Math.PI * 2);
      ctx.ellipse(8, 3, 5, 4, -0.2, 0, Math.PI * 2);
      ctx.fill();
      // Head & horns
      ctx.fillStyle = '#fffbeb';
      ctx.strokeStyle = '#78350f';
      ctx.beginPath();
      ctx.arc(16, -6, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fda4af';
      ctx.beginPath();
      ctx.ellipse(21, -3, 5, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d97706';
      ctx.beginPath();
      ctx.moveTo(12, -13); ctx.lineTo(9, -20); ctx.lineTo(15, -14); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(18, -13); ctx.lineTo(21, -20); ctx.lineTo(22, -13); ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(18, -8, 1.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (obs.type === 'buffalo') {
      // Sturdy Vietnamese water buffalo (con trâu)
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-14, 7, 5, 10);
      ctx.fillRect(6, 7, 5, 10);
      ctx.fillStyle = '#475569';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-20, -9, 36, 21, 9);
      ctx.fill();
      ctx.stroke();
      // Head + iconic curved horns
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(16, -5, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(12, -11);
      ctx.quadraticCurveTo(2, -23, 14, -23);
      ctx.moveTo(19, -11);
      ctx.quadraticCurveTo(29, -23, 18, -23);
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(19, -6, 1.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (obs.type === 'bike') {
      // Classic village bicycle (xe đạp)
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(-13, 6, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(13, 6, 9, 0, Math.PI * 2);
      ctx.stroke();
      // Teal frame
      ctx.strokeStyle = '#0d9488';
      ctx.lineWidth = 3.2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-13, 6); ctx.lineTo(-2, -6); ctx.lineTo(10, -6); ctx.lineTo(13, 6);
      ctx.moveTo(-2, -6); ctx.lineTo(-1, 6); ctx.lineTo(-13, 6);
      ctx.moveTo(10, -6); ctx.lineTo(8, -13); ctx.lineTo(15, -13);
      ctx.stroke();
      // Seat
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-7, -9); ctx.lineTo(2, -9);
      ctx.stroke();
    }

    // Cracked/half-broken visual indicator (1 hit left!)
    if (obs.hp === 1) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-10, -10); ctx.lineTo(-2, -1); ctx.lineTo(5, 6);
      ctx.moveTo(8, -8); ctx.lineTo(1, 0);
      ctx.stroke();
      ctx.fillStyle = '#be123c';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(-14, -30, 28, 13, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = `800 9px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('1/2', 0, -23.5);
    }
  }

  function drawObstacle(arena, obs, camAngle) {
    if (obs.hp <= 0) return;
    const w = zoneLocalToWorld(arena, obs.seat, obs.u, obs.d);
    ctx.save();
    ctx.translate(w.x, w.y);
    ctx.rotate(-camAngle);
    ctx.scale(0.8, 0.8);
    drawObstacleSprite(obs);
    ctx.restore();
  }

  function drawSlingshot(arena, seat, isSelf, aim, nowSec, cooldownFrac = 1, showPullHint = false) {
    const anchor = getSlingshotAnchor(arena, seat);
    const theme = PLAYER_THEMES[seat] ?? PLAYER_THEMES[0];
    const tx = anchor.edge.tangent.x;
    const ty = anchor.edge.tangent.y;
    const ix = anchor.edge.inward.x;
    const iy = anchor.edge.inward.y;

    const forkL = { x: anchor.x - tx * 20 + ix * 10, y: anchor.y - ty * 20 + iy * 10 };
    const forkR = { x: anchor.x + tx * 20 + ix * 10, y: anchor.y + ty * 20 + iy * 10 };

    const activePull = isSelf && aim?.active;
    const pullX = activePull ? aim.pullX : 0;
    const pullY = activePull ? aim.pullY : 0;
    const pouch = { x: anchor.x + pullX, y: anchor.y + pullY };

    // Elastic rubber bands ONLY (aim line removed so player aims manually!)
    ctx.save();
    ctx.strokeStyle = activePull ? '#7c2d12' : '#92400e';
    ctx.lineWidth = activePull ? 5.5 : 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(forkL.x, forkL.y);
    ctx.lineTo(pouch.x, pouch.y);
    ctx.lineTo(forkR.x, forkR.y);
    ctx.stroke();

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

    // Seated stone pellet in pouch + power/cooldown/pull hint
    if (isSelf) {
      const pulse = !activePull && !reducedMotion && cooldownFrac >= 1 ? 1 + Math.sin(nowSec * 5) * 0.1 : 1;
      if (cooldownFrac < 1) {
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(anchor.x, anchor.y, 24, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * cooldownFrac);
        ctx.stroke();
      }
      ctx.fillStyle = cooldownFrac >= 1 ? '#334155' : '#94a3b8';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(pouch.x, pouch.y, PELLET_RADIUS * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (activePull) {
        const pct = Math.round(Math.min(1, Math.hypot(pullX, pullY) / MAX_PULL) * 100);
        ctx.save();
        ctx.translate(pouch.x, pouch.y);
        ctx.rotate(-anchor.edge.cameraAngle);
        ctx.font = `800 16px ${FONT_STACK}`;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 4;
        ctx.strokeText(`${pct}%`, 0, 30);
        ctx.fillText(`${pct}%`, 0, 30);
        ctx.restore();
      } else if (showPullHint && !reducedMotion) {
        const bob = Math.sin(nowSec * 4) * 6;
        ctx.save();
        ctx.translate(anchor.x - ix * (36 + bob), anchor.y - iy * (36 + bob));
        ctx.rotate(-anchor.edge.cameraAngle);
        ctx.fillStyle = '#f59e0b';
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(-42, -11, 84, 22, 11);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = `800 11px ${FONT_STACK}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Kéo ↓ để bắn', 0, 0.5);
        ctx.restore();
      }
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
    obstacles = [],
    pellets,
    grabTargetId,
    dragBrickId,
    aim,
    cooldownFrac = 1,
    showPullHint = false,
    viewMode = 'auto',
    dtSec,
    nowSec,
  }) {
    if (!ctx || !arena) return;
    if (!canvas.width) resize();

    const useFP =
      phase === 'battle' &&
      mySeat !== null &&
      mySeat !== undefined &&
      (viewMode === 'fp' || (viewMode === 'auto' && aim?.active));
    activeViewIsFP = useFP;

    if (useFP) {
      renderFirstPerson({ arena, mySeat, castleBricks, obstacles, pellets, aim, cooldownFrac, dtSec, nowSec });
      return;
    }

    const px = canvas.width;
    const edge = mySeat !== null && mySeat !== undefined ? getZoneEdge(arena, mySeat) : arena.goalEdges[0];
    const camAngle = mySeat !== null && mySeat !== undefined ? edge.cameraAngle : 0;

    // Larger battle framing + zoomed build framing
    let span;
    let tx = 0;
    let ty = 0;
    if (phase === 'build' && mySeat !== null && mySeat !== undefined) {
      const focusW = zoneLocalToWorld(arena, mySeat, 0, 0.46);
      tx = -focusW.x;
      ty = -focusW.y;
      span = arena.capacity === 2 ? 680 : arena.capacity === 3 ? 640 : 740;
    } else if (phase === 'battle') {
      span = arena.capacity === 2 ? WORLD_HALF * 2.12 : arena.capacity === 3 ? WORLD_HALF * 2.26 : WORLD_HALF * 2.1;
      if (arena.capacity === 3) ty = 42;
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

    // Village yard obstacles (cây, đống rơm, lu nước, con bò, con trâu, xe đạp)
    for (const o of obstacles) {
      if (o.hp > 0) drawObstacle(arena, o, camAngle);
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
        drawSlingshot(arena, s, false, null, nowSec, 1, false);
      }
      if (mySeat !== null && mySeat !== undefined) {
        drawSlingshot(arena, mySeat, true, aim, nowSec, cooldownFrac, showPullHint);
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
    isFirstPerson: () => activeViewIsFP,
    render,
  };
}
