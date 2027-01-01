// Crisp DPR-aware Canvas 2D renderer for Xây lâu đài bắn ná.
// Renders beveled 3D masonry bricks (with crack states), trucks carrying bricks,
// zoomed build camera, wooden Y-slingshot with elastic bands & dotted aim line.

import {
  BRICK_H,
  BRICK_W,
  getSlingshotAnchor,
  getZoneEdge,
  isTruckFullyInOwnZone,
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

  // Offscreen static arena cache (huge mobile FPS win: 1 drawImage vs full polygon + dashed lines!)
  const arenaCacheCanvas = document.createElement('canvas');
  const arenaCacheCtx = arenaCacheCanvas.getContext('2d');
  let arenaCacheKey = '';

  // Offscreen First-Person sky/ground backdrop cache
  const fpBgCanvas = document.createElement('canvas');
  const fpBgCtx = fpBgCanvas.getContext('2d');
  let fpBgPx = 0;

  // Pre-rendered beveled 3D brick sprites (eliminates 300+ roundRect calls/frame on mobile!)
  const brickSprites = new Map();
  const SPRITE_SCALE = 2;
  const SPRITE_PAD = 10;
  const SPRITE_W = (BRICK_W + SPRITE_PAD * 2) * SPRITE_SCALE;
  const SPRITE_H = (BRICK_H + SPRITE_PAD * 2) * SPRITE_SCALE;

  const shards = [];
  const floaters = [];
  const rings = [];
  const wobbles = new Map(); // id -> { dx, dy, life, maxLife }
  const slingRecoils = new Map(); // seat -> { life, maxLife }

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
    arenaCacheKey = '';
  }

  function clearFx() {
    shards.length = 0;
    floaters.length = 0;
    rings.length = 0;
    wobbles.clear();
    slingRecoils.clear();
  }

  function addImpactWobble(id, vx = 0, vy = 0) {
    if (reducedMotion || !id) return;
    const mag = Math.hypot(vx, vy) || 1;
    wobbles.set(id, {
      dx: (vx / mag) * 7.5,
      dy: (vy / mag) * 7.5,
      life: 0,
      maxLife: 0.28,
    });
  }

  function triggerSlingRecoil(seat) {
    if (reducedMotion || seat === null || seat === undefined) return;
    slingRecoils.set(seat, { life: 0, maxLife: 0.24 });
  }

  function addDustPuff(x, y, intensity = 0.6) {
    if (reducedMotion) return;
    const k = Math.max(0.3, Math.min(1, intensity));
    rings.push({ x, y, color: '#b45309', maxR: 22 + k * 24, life: 0, maxLife: 0.34 });
    const n = Math.round(4 + k * 4);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 45 + Math.random() * 90 * k;
      shards.push({
        x,
        y,
        z: 4,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: 70 + Math.random() * 95 * k,
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 8,
        w: 4 + Math.random() * 3.5,
        h: 3.5 + Math.random() * 3,
        color: i % 2 === 0 ? '#d6c39f' : '#a8a29e',
        life: 0,
        maxLife: 0.34 + Math.random() * 0.16,
      });
    }
    if (shards.length > 220) shards.splice(0, shards.length - 220);
  }

  function addShardBurst(x, y, color, text = '', count = 10, impactVx = 0, impactVy = 0) {
    if (!reducedMotion) {
      const impSpd = Math.hypot(impactVx, impactVy);
      const biasX = impSpd > 10 ? (impactVx / impSpd) * 145 : 0;
      const biasY = impSpd > 10 ? (impactVy / impSpd) * 145 : 0;
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 75 + Math.random() * 190;
        shards.push({
          x,
          y,
          z: 10 + Math.random() * 14,
          vx: Math.cos(a) * spd + biasX * (0.4 + Math.random() * 0.7),
          vy: Math.sin(a) * spd + biasY * (0.4 + Math.random() * 0.7),
          vz: 110 + Math.random() * 170,
          rot: Math.random() * Math.PI,
          vrot: (Math.random() - 0.5) * 11,
          w: 7 + Math.random() * 7,
          h: 5 + Math.random() * 5,
          color: i % 4 === 0 ? '#fef3c7' : color,
          life: 0,
          maxLife: 0.52 + Math.random() * 0.28,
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

  function addRewardBurst(x, y, label, color = '#d97706') {
    if (!reducedMotion) {
      rings.push({ x, y, color: '#facc15', maxR: 68, life: 0, maxLife: 0.52 });
      rings.push({ x, y, color, maxR: 48, life: 0, maxLife: 0.42 });
      for (let i = 0; i < 16; i++) {
        const a = (Math.PI * 2 * i) / 16 + Math.random() * 0.25;
        const spd = 95 + Math.random() * 140;
        shards.push({
          x,
          y,
          z: 18,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          vz: 150 + Math.random() * 140,
          rot: Math.random() * Math.PI,
          vrot: (Math.random() - 0.5) * 12,
          w: 7.5,
          h: 7.5,
          color: i % 2 === 0 ? '#fde047' : color,
          life: 0,
          maxLife: 0.68 + Math.random() * 0.22,
        });
      }
      if (shards.length > 220) shards.splice(0, shards.length - 220);
    }
    if (label) {
      floaters.push({ x, y: y - 28, text: `★ ${label}!`, color, life: 0, maxLife: 1.3 });
    }
  }

  function addExplosionFx(x, y, radius = 78) {
    if (!reducedMotion) {
      rings.push({ x, y, color: '#ea580c', maxR: radius, life: 0, maxLife: 0.42 });
      rings.push({ x, y, color: '#fde047', maxR: radius * 0.65, life: 0, maxLife: 0.3 });
      for (let i = 0; i < 20; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 90 + Math.random() * 230;
        shards.push({
          x,
          y,
          z: 12,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          vz: 120 + Math.random() * 190,
          rot: Math.random() * Math.PI,
          vrot: (Math.random() - 0.5) * 14,
          w: 8 + Math.random() * 6,
          h: 6 + Math.random() * 5,
          color: i % 3 === 0 ? '#fde047' : i % 3 === 1 ? '#f97316' : '#dc2626',
          life: 0,
          maxLife: 0.5 + Math.random() * 0.28,
        });
      }
      if (shards.length > 220) shards.splice(0, shards.length - 220);
    }
    floaters.push({ x, y: y - 18, text: 'BÙM!', color: '#dc2626', life: 0, maxLife: 0.9 });
  }

  // Convert screen pointer coordinates (clientX, clientY) back to centered world coords
  function screenToWorld(clientX, clientY, cachedRect = null) {
    const rect = cachedRect || canvas.getBoundingClientRect();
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
      x: anchor.x - edge.inward.x * (arena.capacity >= 3 ? 98 : 78),
      y: anchor.y - edge.inward.y * (arena.capacity >= 3 ? 98 : 78),
      ix: edge.inward.x,
      iy: edge.inward.y,
      tx: edge.tangent.x,
      ty: edge.tangent.y,
      latShift: aimNormX * (arena.capacity >= 3 ? 155 : 85),
    };
    const horizonY = px * 0.34;
    const focal = arena.capacity >= 3 ? px * 0.68 : px * 0.88;
    const camHeight = arena.capacity >= 3 ? 162 : 148;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (fpBgPx !== px) {
      fpBgPx = px;
      fpBgCanvas.width = px;
      fpBgCanvas.height = px;
      const sky = fpBgCtx.createLinearGradient(0, 0, 0, horizonY);
      sky.addColorStop(0, '#7dd3fc');
      sky.addColorStop(1, '#fef3c7');
      fpBgCtx.fillStyle = sky;
      fpBgCtx.fillRect(0, 0, px, horizonY + 2);
      fpBgCtx.fillStyle = 'rgba(255, 251, 235, 0.82)';
      fpBgCtx.beginPath();
      fpBgCtx.arc(px * 0.78, horizonY * 0.42, px * 0.08, 0, Math.PI * 2);
      fpBgCtx.fill();
      const ground = fpBgCtx.createLinearGradient(0, horizonY, 0, px);
      ground.addColorStop(0, '#fde68a');
      ground.addColorStop(0.28, '#fef9eb');
      ground.addColorStop(1, '#e7dcc5');
      fpBgCtx.fillStyle = ground;
      fpBgCtx.fillRect(0, horizonY, px, px - horizonY);
    }
    ctx.drawImage(fpBgCanvas, 0, 0);

    // Advance damped impact wobbles & sling recoils
    stepVisualEffects(dtSec);

    // Projected territory floor patches with near-plane clipping so ALL 3P/4P flank yards show cleanly!
    const nearZ = 38;
    function clipWorldPolyToNearPlane(pts) {
      const out = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        const fa = (a.x - cam.x) * cam.ix + (a.y - cam.y) * cam.iy;
        const fb = (b.x - cam.x) * cam.ix + (b.y - cam.y) * cam.iy;
        const inA = fa >= nearZ;
        const inB = fb >= nearZ;
        if (inA) out.push(a);
        if (inA !== inB) {
          const t = (nearZ - fa) / (fb - fa);
          out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        }
      }
      return out;
    }

    for (const e of arena.goalEdges) {
      const theme = PLAYER_THEMES[e.seat] ?? PLAYER_THEMES[0];
      const worldPoly = [];
      if (arena.isCircle) {
        const segs = 8;
        const innerR = arena.circleRadius - arena.zoneDepth;
        for (let k = 0; k <= segs; k++) {
          const th = e.arcStart + ((e.arcEnd - e.arcStart) * k) / segs;
          worldPoly.push({ x: arena.circleRadius * Math.cos(th), y: arena.circleRadius * Math.sin(th) });
        }
        for (let k = segs; k >= 0; k--) {
          const th = e.arcStart + ((e.arcEnd - e.arcStart) * k) / segs;
          worldPoly.push({ x: innerR * Math.cos(th), y: innerR * Math.sin(th) });
        }
      } else if (arena.capacity === 4) {
        const innerHalf = e.halfLen - arena.zoneDepth;
        worldPoly.push(
          { x: e.mid.x - e.tangent.x * e.halfLen, y: e.mid.y - e.tangent.y * e.halfLen },
          { x: e.mid.x + e.tangent.x * e.halfLen, y: e.mid.y + e.tangent.y * e.halfLen },
          { x: e.mid.x + e.tangent.x * innerHalf + e.inward.x * arena.zoneDepth, y: e.mid.y + e.tangent.y * innerHalf + e.inward.y * arena.zoneDepth },
          { x: e.mid.x - e.tangent.x * innerHalf + e.inward.x * arena.zoneDepth, y: e.mid.y - e.tangent.y * innerHalf + e.inward.y * arena.zoneDepth }
        );
      } else {
        worldPoly.push(
          e.a,
          e.b,
          { x: e.b.x + e.inward.x * arena.zoneDepth, y: e.b.y + e.inward.y * arena.zoneDepth },
          { x: e.a.x + e.inward.x * arena.zoneDepth, y: e.a.y + e.inward.y * arena.zoneDepth }
        );
      }
      const clipped = clipWorldPolyToNearPlane(worldPoly);
      if (clipped.length < 3) continue;
      const proj = clipped.map((pt) => projectFP(pt.x, pt.y, 0, cam, px, horizonY, focal, camHeight)).filter(Boolean);
      if (proj.length < 3) continue;
      ctx.fillStyle = theme.soft;
      ctx.beginPath();
      proj.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = theme.main;
      ctx.lineWidth = Math.max(1.5, 3 * (px / 600));
      ctx.stroke();
    }

    // Back-to-front Z-sorted drawables (obstacles + bricks + 3D parabolic pellets)
    const items = [];
    for (const o of obstacles) {
      if (o.hp <= 0) continue;
      const w = zoneLocalToWorld(arena, o.seat, o.u, o.d);
      const wb = getWobbleOffset(o.id);
      const p = projectFP(w.x + wb.x, w.y + wb.y, 0, cam, px, horizonY, focal, camHeight);
      if (p) items.push({ kind: 'obs', z: p.z, p, o });
    }
    for (const b of castleBricks) {
      if (b.hp <= 0) continue;
      const w = zoneLocalToWorld(arena, b.seat, b.u, b.d);
      const wb = getWobbleOffset(b.id);
      const p = projectFP(w.x + wb.x, w.y + wb.y, 0, cam, px, horizonY, focal, camHeight);
      if (p) items.push({ kind: 'brick', z: p.z, p, b });
    }
    for (const pl of pellets) {
      const rx = pl.x + (pl.errX || 0);
      const ry = pl.y + (pl.errY || 0);
      const rz = Math.max(4, pl.z ?? 24);
      const p = projectFP(rx, ry, rz, cam, px, horizonY, focal, camHeight);
      const shadow = projectFP(rx, ry, 0, cam, px, horizonY, focal, camHeight);
      if (p) items.push({ kind: 'pellet', z: p.z, p, shadow, pl });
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
        const trailCol = it.pl.destroyer ? '#dc2626' : it.pl.bomb ? '#f97316' : it.pl.pierce ? '#06b6d4' : it.pl.x2dmg ? '#f59e0b' : theme.main;
        // Ground shadow projected at floor height = 0
        if (it.shadow) {
          const sr = Math.max(2.5, PELLET_RADIUS * 1.45 * it.shadow.persp * Math.max(0.45, 1 - (it.pl.z || 0) / 260));
          ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
          ctx.beginPath();
          ctx.ellipse(it.shadow.x, it.shadow.y, sr, sr * 0.42, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        // Tapered 3D motion trail ribbon
        if (Array.isArray(it.pl.trail) && it.pl.trail.length > 1) {
          for (let ti = 1; ti < it.pl.trail.length; ti++) {
            const tp0 = projectFP(it.pl.trail[ti - 1].x, it.pl.trail[ti - 1].y, it.pl.trail[ti - 1].z ?? 24, cam, px, horizonY, focal, camHeight);
            const tp1 = projectFP(it.pl.trail[ti].x, it.pl.trail[ti].y, it.pl.trail[ti].z ?? 24, cam, px, horizonY, focal, camHeight);
            if (!tp0 || !tp1) continue;
            const frac = ti / it.pl.trail.length;
            ctx.strokeStyle = trailCol;
            ctx.globalAlpha = frac * (it.pl.destroyer ? 0.65 : 0.4);
            ctx.lineWidth = Math.max(1.5, PELLET_RADIUS * (it.pl.destroyer ? 2.2 : 1.6) * tp1.persp * frac);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(tp0.x, tp0.y);
            ctx.lineTo(tp1.x, tp1.y);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }
        const r = Math.max(3.5, PELLET_RADIUS * (it.pl.destroyer ? 2.1 : it.pl.bomb ? 1.85 : 1.65) * it.p.persp);
        ctx.fillStyle = it.pl.destroyer ? '#dc2626' : it.pl.bomb ? '#ea580c' : it.pl.pierce ? '#0e7490' : '#1e293b';
        ctx.strokeStyle = it.pl.destroyer || it.pl.x2dmg ? '#fde047' : trailCol;
        ctx.lineWidth = Math.max(1.5, 2.8 * it.p.persp);
        ctx.beginPath();
        ctx.arc(it.p.x, it.p.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.beginPath();
        ctx.arc(it.p.x - r * 0.32, it.p.y - r * 0.32, Math.max(1.2, r * 0.3), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3D bouncing FX rubble shards & floaters projected cleanly
    for (let i = shards.length - 1; i >= 0; i--) {
      const sh = shards[i];
      sh.life += dtSec;
      if (sh.life >= sh.maxLife) { shards.splice(i, 1); continue; }
      stepShard(sh, dtSec);
      const p = projectFP(sh.x, sh.y, Math.max(3, sh.z || 10), cam, px, horizonY, focal, camHeight);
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
    const snapFP = !aim?.active ? getSlingSnapAmount(mySeat) * px * 0.08 : 0;
    const pouchX = px * 0.5 + pullRatioLat * px * 0.28;
    const pouchY = forkY + px * 0.04 + pullRatioBack * px * 0.18 - snapFP;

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

  function stepVisualEffects(dtSec) {
    for (const [id, wb] of wobbles.entries()) {
      wb.life += dtSec;
      if (wb.life >= wb.maxLife) wobbles.delete(id);
    }
    for (const [seat, sr] of slingRecoils.entries()) {
      sr.life += dtSec;
      if (sr.life >= sr.maxLife) slingRecoils.delete(seat);
    }
  }

  function getWobbleOffset(id) {
    const wb = wobbles.get(id);
    if (!wb) return { x: 0, y: 0 };
    const t = wb.life / wb.maxLife;
    // Damped physical spring recoil
    const amp = Math.exp(-5.5 * t) * Math.cos(t * Math.PI * 4.5);
    return { x: wb.dx * amp, y: wb.dy * amp };
  }

  function getSlingSnapAmount(seat) {
    const sr = slingRecoils.get(seat);
    if (!sr) return 0;
    const t = sr.life / sr.maxLife;
    return Math.exp(-6.5 * t) * Math.sin(t * Math.PI * 3.5);
  }

  function stepShard(sh, dtSec) {
    sh.x += sh.vx * dtSec;
    sh.y += sh.vy * dtSec;
    sh.vx *= Math.exp(-2.8 * dtSec);
    sh.vy *= Math.exp(-2.8 * dtSec);
    if (typeof sh.z === 'number') {
      sh.vz -= 640 * dtSec;
      sh.z += sh.vz * dtSec;
      if (sh.z <= 0) {
        sh.z = 0;
        if (Math.abs(sh.vz) > 45) {
          sh.vz = -sh.vz * 0.45;
          sh.vx *= 0.72;
          sh.vy *= 0.72;
        } else {
          sh.vz = 0;
        }
      }
    }
    sh.rot += sh.vrot * dtSec;
  }

  function getBrickSprite(mainColor, darkColor, lightColor, hp) {
    const key = `${mainColor}|${darkColor}|${hp}`;
    let sp = brickSprites.get(key);
    if (sp) return sp;
    sp = document.createElement('canvas');
    sp.width = SPRITE_W;
    sp.height = SPRITE_H;
    const sctx = sp.getContext('2d');
    sctx.scale(SPRITE_SCALE, SPRITE_SCALE);
    sctx.translate(BRICK_W / 2 + SPRITE_PAD, BRICK_H / 2 + SPRITE_PAD);

    // Drop shadow
    sctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
    sctx.beginPath();
    sctx.roundRect(-BRICK_W / 2, -BRICK_H / 2 + 4, BRICK_W, BRICK_H, 5);
    sctx.fill();

    // Base brick body (deep underside)
    sctx.fillStyle = darkColor;
    sctx.beginPath();
    sctx.roundRect(-BRICK_W / 2, -BRICK_H / 2, BRICK_W, BRICK_H, 5);
    sctx.fill();

    // Raised top face
    sctx.fillStyle = mainColor;
    sctx.beginPath();
    sctx.roundRect(-BRICK_W / 2 + 1.5, -BRICK_H / 2 + 1.5, BRICK_W - 3, BRICK_H - 6, 4);
    sctx.fill();

    // Specular glaze bar
    sctx.fillStyle = lightColor;
    sctx.globalAlpha = 0.42;
    sctx.beginPath();
    sctx.roundRect(-BRICK_W / 2 + 4, -BRICK_H / 2 + 3, BRICK_W - 8, 5, 2.5);
    sctx.fill();
    sctx.globalAlpha = 1;

    // Classic masonry dimples
    sctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    sctx.beginPath();
    sctx.roundRect(-12, -2, 8, 5, 2);
    sctx.roundRect(4, -2, 8, 5, 2);
    sctx.fill();

    // Crisp outer rim
    sctx.strokeStyle = darkColor;
    sctx.lineWidth = 2;
    sctx.beginPath();
    sctx.roundRect(-BRICK_W / 2, -BRICK_H / 2, BRICK_W, BRICK_H, 5);
    sctx.stroke();

    // Jagged dark cracks when damaged (hp === 1)
    if (hp === 1) {
      sctx.strokeStyle = '#0f172a';
      sctx.lineWidth = 2.6;
      sctx.lineJoin = 'round';
      sctx.beginPath();
      sctx.moveTo(-9, -BRICK_H / 2 + 1);
      sctx.lineTo(-3, -2);
      sctx.lineTo(4, 3);
      sctx.lineTo(-1, BRICK_H / 2 - 2);
      sctx.moveTo(-3, -2);
      sctx.lineTo(9, -6);
      sctx.moveTo(4, 3);
      sctx.lineTo(14, 1);
      sctx.stroke();

      sctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      sctx.lineWidth = 1.2;
      sctx.beginPath();
      sctx.moveTo(-7, -BRICK_H / 2 + 2);
      sctx.lineTo(-2, -2);
      sctx.stroke();
    }

    brickSprites.set(key, sp);
    return sp;
  }

  // Blit pre-rendered beveled 3D brick sprite (fast path on mobile!)
  function drawBrickShape(x, y, angle, mainColor, darkColor, lightColor, hp = 2, highlight = false, isDragging = false) {
    const sp = getBrickSprite(mainColor, darkColor, lightColor, hp);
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

    ctx.drawImage(sp, -(BRICK_W / 2 + SPRITE_PAD), -(BRICK_H / 2 + SPRITE_PAD), BRICK_W + SPRITE_PAD * 2, BRICK_H + SPRITE_PAD * 2);
    ctx.restore();
  }

  function ensureArenaCache(arena, mySeat, phase, px, scale, camAngle, tx, ty) {
    const key = `${px}|${arena.capacity}|${mySeat}|${phase}|${Math.round(scale * 1000)}|${Math.round(tx)}|${Math.round(ty)}`;
    if (key === arenaCacheKey) return;
    arenaCacheKey = key;
    arenaCacheCanvas.width = px;
    arenaCacheCanvas.height = px;
    arenaCacheCtx.setTransform(1, 0, 0, 1, 0, 0);
    arenaCacheCtx.clearRect(0, 0, px, px);
    arenaCacheCtx.save();
    arenaCacheCtx.translate(px / 2, px / 2);
    arenaCacheCtx.scale(scale, scale);
    arenaCacheCtx.rotate(camAngle);
    arenaCacheCtx.translate(tx, ty);
    drawArenaBase(arenaCacheCtx, arena, mySeat, phase, camAngle);
    arenaCacheCtx.restore();
  }

  function drawArenaBase(tctx, arena, mySeat, phase, camAngle = 0) {
    tctx.save();
    tctx.beginPath();
    if (arena.isCircle) {
      tctx.arc(0, 0, arena.circleRadius, 0, Math.PI * 2);
    } else {
      arena.vertices.forEach((v, i) => (i === 0 ? tctx.moveTo(v.x, v.y) : tctx.lineTo(v.x, v.y)));
      tctx.closePath();
    }
    const groundGrad = tctx.createRadialGradient(0, 0, 30, 0, 0, arena.isCircle ? arena.circleRadius : 590);
    groundGrad.addColorStop(0, '#fffdf7');
    groundGrad.addColorStop(0.68, '#fef8e7');
    groundGrad.addColorStop(1, '#f5ead2');
    tctx.fillStyle = groundGrad;
    tctx.fill();
    tctx.clip();

    // Subtle courtyard paving circle at center
    tctx.fillStyle = phase === 'gather' ? 'rgba(217, 119, 6, 0.11)' : 'rgba(148, 163, 184, 0.08)';
    tctx.beginPath();
    tctx.arc(0, 0, arena.pileRadius + 16, 0, Math.PI * 2);
    tctx.fill();
    tctx.strokeStyle = 'rgba(180, 83, 9, 0.24)';
    tctx.lineWidth = 3;
    tctx.setLineDash([12, 10]);
    tctx.beginPath();
    tctx.arc(0, 0, arena.pileRadius + 16, 0, Math.PI * 2);
    tctx.stroke();
    tctx.setLineDash([]);

    // Player territory zones (3 equal 120° curved yards on 3P circle, 4 crisp 45°-mitered trapezoids on 4P square!)
    for (const edge of arena.goalEdges) {
      const theme = PLAYER_THEMES[edge.seat] ?? PLAYER_THEMES[0];
      const isSelf = edge.seat === mySeat;
      tctx.save();
      tctx.fillStyle = theme.soft;
      tctx.globalAlpha = isSelf ? 1.05 : 0.64;
      if (arena.isCircle) {
        const innerR = arena.circleRadius - arena.zoneDepth;
        tctx.beginPath();
        tctx.arc(0, 0, arena.circleRadius, edge.arcStart, edge.arcEnd);
        tctx.arc(0, 0, innerR, edge.arcEnd, edge.arcStart, true);
        tctx.closePath();
        tctx.fill();

        tctx.strokeStyle = theme.main;
        tctx.globalAlpha = isSelf ? 0.8 : 0.36;
        tctx.lineWidth = isSelf ? 4.5 : 2.5;
        tctx.setLineDash([14, 10]);
        tctx.beginPath();
        tctx.arc(0, 0, innerR, edge.arcStart, edge.arcEnd);
        tctx.stroke();
      } else if (arena.capacity === 4) {
        // Non-overlapping 45°-mitered trapezoid yard!
        const innerHalf = edge.halfLen - arena.zoneDepth;
        const pOutA = { x: edge.mid.x - edge.tangent.x * edge.halfLen, y: edge.mid.y - edge.tangent.y * edge.halfLen };
        const pOutB = { x: edge.mid.x + edge.tangent.x * edge.halfLen, y: edge.mid.y + edge.tangent.y * edge.halfLen };
        const pInB = {
          x: edge.mid.x + edge.tangent.x * innerHalf + edge.inward.x * arena.zoneDepth,
          y: edge.mid.y + edge.tangent.y * innerHalf + edge.inward.y * arena.zoneDepth,
        };
        const pInA = {
          x: edge.mid.x - edge.tangent.x * innerHalf + edge.inward.x * arena.zoneDepth,
          y: edge.mid.y - edge.tangent.y * innerHalf + edge.inward.y * arena.zoneDepth,
        };
        tctx.beginPath();
        tctx.moveTo(pOutA.x, pOutA.y);
        tctx.lineTo(pOutB.x, pOutB.y);
        tctx.lineTo(pInB.x, pInB.y);
        tctx.lineTo(pInA.x, pInA.y);
        tctx.closePath();
        tctx.fill();

        tctx.strokeStyle = theme.main;
        tctx.globalAlpha = isSelf ? 0.78 : 0.34;
        tctx.lineWidth = isSelf ? 4.5 : 2.5;
        tctx.setLineDash([14, 10]);
        tctx.beginPath();
        tctx.moveTo(pInA.x, pInA.y);
        tctx.lineTo(pInB.x, pInB.y);
        tctx.stroke();
      } else {
        tctx.beginPath();
        tctx.moveTo(edge.a.x, edge.a.y);
        tctx.lineTo(edge.b.x, edge.b.y);
        tctx.lineTo(edge.b.x + edge.inward.x * arena.zoneDepth, edge.b.y + edge.inward.y * arena.zoneDepth);
        tctx.lineTo(edge.a.x + edge.inward.x * arena.zoneDepth, edge.a.y + edge.inward.y * arena.zoneDepth);
        tctx.closePath();
        tctx.fill();

        tctx.strokeStyle = theme.main;
        tctx.globalAlpha = isSelf ? 0.72 : 0.3;
        tctx.lineWidth = isSelf ? 4.5 : 2.5;
        tctx.setLineDash([14, 10]);
        tctx.beginPath();
        tctx.moveTo(edge.a.x + edge.inward.x * arena.zoneDepth, edge.a.y + edge.inward.y * arena.zoneDepth);
        tctx.lineTo(edge.b.x + edge.inward.x * arena.zoneDepth, edge.b.y + edge.inward.y * arena.zoneDepth);
        tctx.stroke();
      }
      tctx.restore();
    }

    // Crisp yard boundary divider seams on 3P circular & 4P square arenas
    if (arena.isCircle) {
      const innerR = arena.circleRadius - arena.zoneDepth;
      tctx.strokeStyle = 'rgba(120, 53, 15, 0.3)';
      tctx.lineWidth = 3.5;
      tctx.setLineDash([10, 8]);
      for (const v of arena.vertices) {
        const len = Math.hypot(v.x, v.y) || 1;
        tctx.beginPath();
        tctx.moveTo((v.x / len) * innerR, (v.y / len) * innerR);
        tctx.lineTo(v.x, v.y);
        tctx.stroke();
      }
      tctx.setLineDash([]);
    } else if (arena.capacity === 4) {
      const h = arena.vertices[1].x;
      const innerH = h - arena.zoneDepth;
      tctx.strokeStyle = 'rgba(120, 53, 15, 0.28)';
      tctx.lineWidth = 3.5;
      tctx.setLineDash([10, 8]);
      for (const v of arena.vertices) {
        const sx = Math.sign(v.x);
        const sy = Math.sign(v.y);
        tctx.beginPath();
        tctx.moveTo(sx * innerH, sy * innerH);
        tctx.lineTo(v.x, v.y);
        tctx.stroke();
      }
      tctx.setLineDash([]);
    }
    tctx.restore();

    // Borders
    tctx.save();
    tctx.lineCap = 'round';
    for (const wall of arena.wallEdges) {
      tctx.strokeStyle = '#334155';
      tctx.lineWidth = 14;
      tctx.beginPath();
      tctx.moveTo(wall.a.x, wall.a.y);
      tctx.lineTo(wall.b.x, wall.b.y);
      tctx.stroke();
      tctx.strokeStyle = '#94a3b8';
      tctx.lineWidth = 4;
      tctx.beginPath();
      tctx.moveTo(wall.a.x, wall.a.y);
      tctx.lineTo(wall.b.x, wall.b.y);
      tctx.stroke();
    }

    for (const edge of arena.goalEdges) {
      const theme = PLAYER_THEMES[edge.seat] ?? PLAYER_THEMES[0];
      const isSelf = edge.seat === mySeat;
      tctx.strokeStyle = theme.main;
      tctx.lineWidth = isSelf ? 15 : 10;
      tctx.beginPath();
      if (arena.isCircle) tctx.arc(0, 0, arena.circleRadius, edge.arcStart, edge.arcEnd);
      else { tctx.moveTo(edge.a.x, edge.a.y); tctx.lineTo(edge.b.x, edge.b.y); }
      tctx.stroke();

      if (isSelf) {
        const bx = edge.mid.x + edge.normal.x * 24;
        const by = edge.mid.y + edge.normal.y * 24;
        const angle = Math.atan2(edge.inward.y, edge.inward.x);
        tctx.save();
        tctx.translate(bx, by);
        tctx.rotate(angle);
        tctx.fillStyle = '#fde047';
        tctx.beginPath();
        tctx.moveTo(11, 0);
        tctx.lineTo(-9, -10);
        tctx.lineTo(-5, 0);
        tctx.lineTo(-9, 10);
        tctx.closePath();
        tctx.fill();
        tctx.restore();
      } else if (arena.capacity >= 3) {
        const lx = edge.mid.x + edge.normal.x * 22;
        const ly = edge.mid.y + edge.normal.y * 22;
        tctx.save();
        tctx.translate(lx, ly);
        tctx.rotate(-camAngle);
        tctx.fillStyle = theme.main;
        tctx.strokeStyle = '#ffffff';
        tctx.lineWidth = 2.5;
        tctx.beginPath();
        tctx.roundRect(-20, -11, 40, 22, 11);
        tctx.fill();
        tctx.stroke();
        tctx.fillStyle = '#ffffff';
        tctx.font = `800 13px ${FONT_STACK}`;
        tctx.textAlign = 'center';
        tctx.textBaseline = 'middle';
        tctx.fillText(`P${edge.seat + 1}`, 0, 0.5);
        tctx.restore();
      }
    }

    // Timber corner posts at 3P/4P yard junctions so yard boundaries pop cleanly
    if (arena.capacity >= 3) {
      for (const v of arena.vertices) {
        tctx.fillStyle = '#fffbeb';
        tctx.beginPath();
        tctx.arc(v.x, v.y, 15, 0, Math.PI * 2);
        tctx.fill();
        tctx.fillStyle = '#78350f';
        tctx.beginPath();
        tctx.arc(v.x, v.y, 11.5, 0, Math.PI * 2);
        tctx.fill();
        tctx.fillStyle = '#f59e0b';
        tctx.beginPath();
        tctx.arc(v.x - 2.5, v.y - 2.5, 4.5, 0, Math.PI * 2);
        tctx.fill();
      }
    }
    tctx.restore();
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

    // Carried brick perched prominently on the front lifting forks (distinct terracotta + crisp highlight so it NEVER blends into truck color!)
    if (truck.carrying) {
      ctx.save();
      ctx.translate(21, 0);
      ctx.rotate(Math.PI / 2);
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(-BRICK_W / 2 - 3, -BRICK_H / 2 - 3, BRICK_W + 6, BRICK_H + 6, 6);
      ctx.stroke();
      ctx.restore();
      drawBrickShape(21, 0, Math.PI / 2, '#ea580c', '#7c2d12', '#fed7aa', 2, false, false);
    }

    ctx.restore();
  }

  function drawObstacleSprite(obs) {
    const ownerTheme = PLAYER_THEMES[obs.seat] ?? PLAYER_THEMES[0];
    // Protective pedestal halo marking each of the 5 valuable items to defend!
    ctx.fillStyle = ownerTheme.soft;
    ctx.beginPath();
    ctx.ellipse(0, 14, 24, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = obs.hp === 1 ? '#e11d48' : '#f59e0b';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(0, 14, 23, 9.5, 0, 0, Math.PI * 2);
    ctx.stroke();

    if (obs.hp === 1) {
      ctx.globalAlpha = 0.88;
    }

    if (obs.type === 'tree') {
      ctx.fillStyle = '#78350f';
      ctx.fillRect(-5, -2, 10, 18);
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
      ctx.fillStyle = '#7c2d12';
      ctx.beginPath();
      ctx.ellipse(0, 2, 18, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#9a3412';
      ctx.beginPath();
      ctx.ellipse(-4, 0, 10, 12, -0.2, 0, Math.PI * 2);
      ctx.fill();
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
      ctx.fillStyle = '#92400e';
      ctx.beginPath();
      ctx.ellipse(-5, -1, 7, 5, 0.4, 0, Math.PI * 2);
      ctx.ellipse(8, 3, 5, 4, -0.2, 0, Math.PI * 2);
      ctx.fill();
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
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(-13, 6, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(13, 6, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#0d9488';
      ctx.lineWidth = 3.2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-13, 6); ctx.lineTo(-2, -6); ctx.lineTo(10, -6); ctx.lineTo(13, 6);
      ctx.moveTo(-2, -6); ctx.lineTo(-1, 6); ctx.lineTo(-13, 6);
      ctx.moveTo(10, -6); ctx.lineTo(8, -13); ctx.lineTo(15, -13);
      ctx.stroke();
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-7, -9); ctx.lineTo(2, -9);
      ctx.stroke();
    } else if (obs.type === 'pig') {
      // Con heo hồng mũm mĩm
      ctx.fillStyle = '#db2777';
      ctx.fillRect(-12, 7, 5, 8);
      ctx.fillRect(6, 7, 5, 8);
      ctx.fillStyle = '#f9a8d4';
      ctx.strokeStyle = '#be185d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(-2, 0, 17, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(13, -3, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Snout
      ctx.fillStyle = '#f472b6';
      ctx.beginPath();
      ctx.ellipse(20, -1, 5, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#831843';
      ctx.beginPath();
      ctx.arc(18.5, -1, 1.1, 0, Math.PI * 2);
      ctx.arc(21.5, -1, 1.1, 0, Math.PI * 2);
      ctx.arc(15, -6, 1.5, 0, Math.PI * 2);
      ctx.fill();
      // Ears
      ctx.fillStyle = '#f472b6';
      ctx.beginPath();
      ctx.ellipse(9, -11, 4, 5, -0.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (obs.type === 'chicken') {
      // Con gà mào đỏ
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-4, 8); ctx.lineTo(-4, 15);
      ctx.moveTo(4, 8); ctx.lineTo(4, 15);
      ctx.stroke();
      ctx.fillStyle = '#fef3c7';
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(-2, 1, 15, 11, -0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Tail feathers
      ctx.fillStyle = '#d97706';
      ctx.beginPath();
      ctx.moveTo(-14, -2); ctx.quadraticCurveTo(-24, -14, -14, -16); ctx.quadraticCurveTo(-11, -8, -11, 2); ctx.fill();
      // Head + comb + beak
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.arc(11, -8, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(9, -16, 3.5, 0, Math.PI * 2);
      ctx.arc(13, -15, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.moveTo(17, -9); ctx.lineTo(24, -7); ctx.lineTo(17, -4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(13, -9, 1.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (obs.type === 'duck') {
      // Con vịt đồng mỏ cam
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(-6, 10, 6, 4);
      ctx.fillRect(3, 10, 6, 4);
      ctx.fillStyle = '#fde047';
      ctx.strokeStyle = '#ca8a04';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(-2, 2, 16, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(11, -9, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ea580c';
      ctx.beginPath();
      ctx.ellipse(20, -8, 6, 3, 0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(13, -11, 1.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (obs.type === 'ball') {
      // Trái banh đá
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, -1, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1e293b';
      const spots = [[0, -1, 5.5], [-10, -8, 4], [10, -8, 4], [-10, 8, 4], [10, 8, 4]];
      for (const [sx, sy, sr] of spots) {
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (obs.type === 'dog') {
      // Con chó vàng giữ nhà
      ctx.fillStyle = '#92400e';
      ctx.fillRect(-13, 6, 5, 9);
      ctx.fillRect(6, 6, 5, 9);
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-16, -6, 29, 16, 8);
      ctx.fill();
      ctx.stroke();
      // Wagging tail
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-15, -2); ctx.quadraticCurveTo(-24, -10, -18, -16);
      ctx.stroke();
      // Red collar
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(8, -6); ctx.lineTo(14, 2);
      ctx.stroke();
      // Head + floppy ear + nose
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(14, -8, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#92400e';
      ctx.beginPath();
      ctx.ellipse(9, -8, 3.5, 6, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(21, -7, 2.2, 0, Math.PI * 2);
      ctx.arc(16, -10, 1.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (obs.type === 'cat') {
      // Con mèo mướp dễ thương
      ctx.strokeStyle = '#ea580c';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-12, 4); ctx.quadraticCurveTo(-23, -8, -14, -16);
      ctx.stroke();
      ctx.fillStyle = '#fdba74';
      ctx.strokeStyle = '#c2410c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 4, 13, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(4, -9, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Pointy ears
      ctx.beginPath();
      ctx.moveTo(-3, -15); ctx.lineTo(-5, -24); ctx.lineTo(2, -18); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(6, -18); ctx.lineTo(13, -24); ctx.lineTo(12, -15); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(1, -10, 1.6, 0, Math.PI * 2);
      ctx.arc(8, -10, 1.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.arc(4.5, -7, 1.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (obs.type === 'motorbike') {
      // Xe máy miền Tây
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(-14, 7, 8, 0, Math.PI * 2);
      ctx.arc(14, 7, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.arc(-14, 7, 3.5, 0, Math.PI * 2);
      ctx.arc(14, 7, 3.5, 0, Math.PI * 2);
      ctx.fill();
      // Red body + white leg shield + black seat
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.roundRect(-16, -5, 28, 10, 4);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(4, -12); ctx.lineTo(12, -12); ctx.lineTo(15, 5); ctx.lineTo(6, 5); ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.roundRect(-13, -9, 16, 5, 2.5);
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(14, -11, 3.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (obs.type === 'car') {
      // Xe hơi con
      ctx.fillStyle = '#2563eb';
      ctx.strokeStyle = '#1e3a8a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-22, -4, 44, 14, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#3b82f6';
      ctx.beginPath();
      ctx.moveTo(-13, -4); ctx.lineTo(-7, -15); ctx.lineTo(9, -15); ctx.lineTo(15, -4); ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#bae6fd';
      ctx.beginPath();
      ctx.moveTo(-9, -5); ctx.lineTo(-5, -12); ctx.lineTo(7, -12); ctx.lineTo(11, -5); ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(-13, 10, 6, 0, Math.PI * 2);
      ctx.arc(13, 10, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(-13, 10, 2.5, 0, Math.PI * 2);
      ctx.arc(13, 10, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (obs.type === 'house') {
      // Ngôi nhà mái ngói đỏ miền Tây
      ctx.fillStyle = '#fef3c7';
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 2;
      ctx.fillRect(-16, -4, 32, 19);
      ctx.strokeRect(-16, -4, 32, 19);
      // Roof
      ctx.fillStyle = '#dc2626';
      ctx.strokeStyle = '#7f1d1d';
      ctx.beginPath();
      ctx.moveTo(-22, -3); ctx.lineTo(0, -21); ctx.lineTo(22, -3); ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Door & window
      ctx.fillStyle = '#78350f';
      ctx.fillRect(-5, 3, 10, 12);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(7, 0, 6, 6);
    } else if (obs.type === 'pole') {
      // Cột điện bê tông có sứ cách điện
      ctx.fillStyle = '#94a3b8';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-4, 15); ctx.lineTo(-2.5, -21); ctx.lineTo(2.5, -21); ctx.lineTo(4, 15); ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.fillRect(-16, -17, 32, 4);
      ctx.fillRect(-12, -10, 24, 3);
      ctx.fillStyle = '#0284c7';
      for (const ix of [-13, 0, 13]) {
        ctx.beginPath();
        ctx.arc(ix, -19, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (obs.type === 'flowerpot') {
      // Chậu hoa mai / cúc vàng
      ctx.fillStyle = '#b45309';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-12, 15); ctx.lineTo(-15, 0); ctx.lineTo(15, 0); ctx.lineTo(12, 15); ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#16a34a';
      ctx.beginPath();
      ctx.arc(-7, -6, 8, 0, Math.PI * 2);
      ctx.arc(7, -6, 8, 0, Math.PI * 2);
      ctx.arc(0, -12, 9, 0, Math.PI * 2);
      ctx.fill();
      // Yellow blossoms
      ctx.fillStyle = '#facc15';
      for (const [fx, fy] of [[-7, -11], [7, -10], [0, -17], [0, -6]]) {
        ctx.beginPath();
        ctx.arc(fx, fy, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ea580c';
      ctx.beginPath();
      ctx.arc(0, -17, 1.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (obs.type === 'computer') {
      // Máy tính để bàn
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.roundRect(-17, -19, 34, 23, 4);
      ctx.fill();
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-14, -16, 28, 17);
      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(-11, -13, 10, 4);
      ctx.fillStyle = '#64748b';
      ctx.fillRect(-4, 4, 8, 5);
      ctx.fillRect(-12, 9, 24, 4);
      // Keyboard
      ctx.fillStyle = '#cbd5e1';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(-16, 11, 32, 6, 2);
      ctx.fill();
      ctx.stroke();
    } else if (obs.type === 'table') {
      // Cái bàn gỗ
      ctx.fillStyle = '#78350f';
      ctx.fillRect(-17, -4, 4.5, 19);
      ctx.fillRect(12.5, -4, 4.5, 19);
      ctx.fillRect(-11, 0, 3.5, 12);
      ctx.fillRect(7.5, 0, 3.5, 12);
      ctx.fillStyle = '#b45309';
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-21, -10, 42, 9, 3);
      ctx.fill();
      ctx.stroke();
    } else if (obs.type === 'chair') {
      // Cái ghế gỗ tựa lưng
      ctx.fillStyle = '#92400e';
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 1.8;
      ctx.fillRect(-11, -20, 4, 35);
      ctx.fillRect(7, 1, 4, 14);
      ctx.fillRect(-11, -18, 18, 9);
      ctx.strokeRect(-11, -18, 18, 9);
      ctx.fillStyle = '#b45309';
      ctx.beginPath();
      ctx.roundRect(-13, -3, 26, 6, 2);
      ctx.fill();
      ctx.stroke();
    } else if (obs.type === 'hammock') {
      // Cái võng miền Tây căng trên khung
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-22, 13); ctx.lineTo(-17, -11);
      ctx.moveTo(22, 13); ctx.lineTo(17, -11);
      ctx.moveTo(-20, 13); ctx.lineTo(20, 13);
      ctx.stroke();
      ctx.fillStyle = '#10b981';
      ctx.strokeStyle = '#047857';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-17, -10);
      ctx.quadraticCurveTo(0, 14, 17, -10);
      ctx.quadraticCurveTo(0, 2, -17, -10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (obs.type === 'pot') {
      // Cái nồi có nắp & 2 quai
      ctx.strokeStyle = '#57534e';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(-15, 0, 4.5, Math.PI * 0.5, Math.PI * 1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(15, 0, 4.5, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.stroke();
      ctx.fillStyle = '#a8a29e';
      ctx.strokeStyle = '#44403c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-14, -5, 28, 19, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#d6d3d1';
      ctx.beginPath();
      ctx.ellipse(0, -6, 15, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1c1917';
      ctx.beginPath();
      ctx.arc(0, -12, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (obs.type === 'fridge') {
      // Cái tủ lạnh 2 cánh
      ctx.fillStyle = '#e0f2fe';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-12, -21, 24, 36, 4);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-12, -7); ctx.lineTo(12, -7);
      ctx.stroke();
      ctx.strokeStyle = '#0369a1';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(7, -16); ctx.lineTo(7, -11);
      ctx.moveTo(7, -2); ctx.lineTo(7, 8);
      ctx.stroke();
    } else if (obs.type === 'boat') {
      // Xuồng ba lá miền Tây
      ctx.fillStyle = '#92400e';
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-24, -1);
      ctx.quadraticCurveTo(0, 18, 24, -1);
      ctx.quadraticCurveTo(0, 6, -24, -1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Wooden oar
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-8, -14); ctx.lineTo(10, 8);
      ctx.stroke();
    } else if (obs.type === 'fan') {
      // Quạt máy
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(-3, 2, 6, 11);
      ctx.beginPath();
      ctx.ellipse(0, 13, 11, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e0f2fe';
      ctx.strokeStyle = '#0369a1';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, -8, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.ellipse(Math.cos(a) * 5.5, -8 + Math.sin(a) * 5.5, 5, 2.5, a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(0, -8, 2.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (obs.type === 'tv') {
      // Tivi cổ có ăng-ten
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -14); ctx.lineTo(-9, -23);
      ctx.moveTo(0, -14); ctx.lineTo(9, -23);
      ctx.stroke();
      ctx.fillStyle = '#92400e';
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-17, -14, 34, 26, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#7dd3fc';
      ctx.beginPath();
      ctx.roundRect(-14, -10, 21, 18, 3);
      ctx.fill();
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(12, -5, 2.2, 0, Math.PI * 2);
      ctx.arc(12, 2, 2.2, 0, Math.PI * 2);
      ctx.fill();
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

  function drawObstacle(arena, obs, camAngle, isDragging = false) {
    if (obs.hp <= 0) return;
    const w = zoneLocalToWorld(arena, obs.seat, obs.u, obs.d);
    const wb = getWobbleOffset(obs.id);
    ctx.save();
    ctx.translate(w.x + wb.x, w.y + wb.y);
    ctx.rotate(-camAngle);
    if (isDragging) {
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.scale(0.92, 0.92);
    } else {
      ctx.scale(0.8, 0.8);
    }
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
    const snap = !activePull ? getSlingSnapAmount(seat) * 26 : 0;
    const pullX = activePull ? aim.pullX : ix * snap;
    const pullY = activePull ? aim.pullY : iy * snap;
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
    dragObstacleId = null,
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

    // Spacious edge-to-edge framing for 2P rect, 3P full circle, and wider 4P square
    let span;
    let tx = 0;
    let ty = 0;
    if (phase === 'battle') {
      span = arena.capacity === 2 ? 1055 : arena.capacity === 3 ? 1068 : 1064;
    } else {
      span = arena.capacity === 2 ? 1010 : arena.capacity === 3 ? 1052 : 1048;
    }
    const scale = px / span;
    lastTransform = { px, scale, camAngle, tx, ty };

    stepVisualEffects(dtSec);
    ensureArenaCache(arena, mySeat, phase, px, scale, camAngle, tx, ty);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, px);
    ctx.drawImage(arenaCacheCanvas, 0, 0);

    ctx.save();
    ctx.translate(px / 2, px / 2);
    ctx.scale(scale, scale);
    ctx.rotate(camAngle);
    ctx.translate(tx, ty);

    // Phase 1: Scattered 50-brick center pile + live drop-zone highlight + trucks
    if (phase === 'gather') {
      const myTruck = mySeat !== null && mySeat !== undefined ? trucks.get(mySeat) : null;
      if (myTruck?.carrying) {
        const readyToDrop = isTruckFullyInOwnZone(arena, mySeat, myTruck.x, myTruck.y);
        const pulse = reducedMotion ? 0.72 : 0.52 + 0.3 * Math.sin(nowSec * 7);
        const myEdge = getZoneEdge(arena, mySeat);
        ctx.save();
        ctx.strokeStyle = readyToDrop ? '#16a34a' : '#f59e0b';
        ctx.globalAlpha = readyToDrop ? 0.88 : pulse;
        ctx.lineWidth = readyToDrop ? 7 : 5;
        ctx.setLineDash(readyToDrop ? [] : [14, 10]);
        if (arena.isCircle) {
          const innerR = arena.circleRadius - arena.zoneDepth;
          ctx.beginPath();
          ctx.arc(0, 0, innerR, myEdge.arcStart + 0.02, myEdge.arcEnd - 0.02);
          ctx.stroke();
        } else if (arena.capacity === 4) {
          const innerHalf = myEdge.halfLen - arena.zoneDepth;
          const pOutA = { x: myEdge.mid.x - myEdge.tangent.x * myEdge.halfLen, y: myEdge.mid.y - myEdge.tangent.y * myEdge.halfLen };
          const pOutB = { x: myEdge.mid.x + myEdge.tangent.x * myEdge.halfLen, y: myEdge.mid.y + myEdge.tangent.y * myEdge.halfLen };
          const pInB = {
            x: myEdge.mid.x + myEdge.tangent.x * innerHalf + myEdge.inward.x * arena.zoneDepth,
            y: myEdge.mid.y + myEdge.tangent.y * innerHalf + myEdge.inward.y * arena.zoneDepth,
          };
          const pInA = {
            x: myEdge.mid.x - myEdge.tangent.x * innerHalf + myEdge.inward.x * arena.zoneDepth,
            y: myEdge.mid.y - myEdge.tangent.y * innerHalf + myEdge.inward.y * arena.zoneDepth,
          };
          ctx.beginPath();
          ctx.moveTo(pOutA.x, pOutA.y);
          ctx.lineTo(pInA.x, pInA.y);
          ctx.lineTo(pInB.x, pInB.y);
          ctx.lineTo(pOutB.x, pOutB.y);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(myEdge.a.x + myEdge.inward.x * arena.zoneDepth, myEdge.a.y + myEdge.inward.y * arena.zoneDepth);
          ctx.lineTo(myEdge.b.x + myEdge.inward.x * arena.zoneDepth, myEdge.b.y + myEdge.inward.y * arena.zoneDepth);
          ctx.stroke();
        }
        ctx.restore();
      }

      for (const b of pileBricks) {
        if (b.taken) continue;
        drawBrickShape(b.x, b.y, b.rot, '#c87c4b', '#7c2d12', '#fdba74', 2, b.id === grabTargetId, false);
      }
      for (const t of trucks.values()) {
        if (t.seat === mySeat) continue;
        drawTruck(t, false, nowSec);
      }
      if (myTruck) drawTruck(myTruck, true, nowSec);
    }

    // Village yard obstacles (cây, đống rơm, lu nước, con bò, con trâu, xe đạp)
    for (const o of obstacles) {
      if (o.hp > 0) drawObstacle(arena, o, camAngle, o.id === dragObstacleId);
    }

    // Castle bricks (visible in all phases once collected/placed!)
    for (const b of castleBricks) {
      if (b.hp <= 0) continue;
      const w = zoneLocalToWorld(arena, b.seat, b.u, b.d);
      const wb = getWobbleOffset(b.id);
      const bAngle = Math.atan2(w.edge.tangent.y, w.edge.tangent.x);
      const theme = PLAYER_THEMES[b.seat] ?? PLAYER_THEMES[0];
      const isDrag = b.id === dragBrickId;
      if (isDrag) {
        ctx.save();
        ctx.strokeStyle = '#facc15';
        ctx.fillStyle = 'rgba(250, 204, 21, 0.22)';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(w.x, w.y, 26, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      drawBrickShape(w.x + wb.x, w.y + wb.y, bAngle, theme.main, theme.dark, theme.light, b.hp, false, isDrag);
    }

    // Phase 3: Slingshots & 3D parabolic flying stone pellets
    if (phase === 'battle') {
      for (let s = 0; s < arena.capacity; s++) {
        if (s === mySeat) continue;
        drawSlingshot(arena, s, false, null, nowSec, 1, false);
      }
      if (mySeat !== null && mySeat !== undefined) {
        drawSlingshot(arena, mySeat, true, aim, nowSec, cooldownFrac, showPullHint);
      }

      // Screen-up unit vector in world space so stone elevation visually arcs upward for EVERY seat!
      const upX = -Math.sin(camAngle);
      const upY = -Math.cos(camAngle);

      for (const p of pellets) {
        const theme = PLAYER_THEMES[p.seat] ?? PLAYER_THEMES[0];
        const rx = p.x + (p.errX || 0);
        const ry = p.y + (p.errY || 0);
        const z = Math.max(0, p.z ?? 24);
        const elev = z * 0.32;
        const pxAir = rx + upX * elev;
        const pyAir = ry + upY * elev;
        const stoneScale = 1 + Math.min(0.45, z * 0.0026);
        const shadowScale = Math.max(0.48, 1 - z * 0.0028);

        ctx.save();
        // Ground shadow beneath the flying stone (converges on bounce!)
        ctx.fillStyle = `rgba(15, 23, 42, ${(0.3 * shadowScale).toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(rx, ry, PELLET_RADIUS * 1.08 * shadowScale, PELLET_RADIUS * 0.72 * shadowScale, -camAngle, 0, Math.PI * 2);
        ctx.fill();

        // Smooth tapered parabolic motion ribbon (colored by special reward trait!)
        const trailCol = p.destroyer ? '#dc2626' : p.bomb ? '#f97316' : p.pierce ? '#06b6d4' : p.x2dmg ? '#f59e0b' : theme.main;
        if (Array.isArray(p.trail) && p.trail.length > 1) {
          ctx.lineCap = 'round';
          for (let ti = 1; ti < p.trail.length; ti++) {
            const t0 = p.trail[ti - 1];
            const t1 = p.trail[ti];
            const e0 = (t0.z ?? 24) * 0.32;
            const e1 = (t1.z ?? 24) * 0.32;
            const frac = ti / p.trail.length;
            ctx.strokeStyle = trailCol;
            ctx.globalAlpha = frac * (p.destroyer ? 0.65 : 0.4);
            ctx.lineWidth = Math.max(2, PELLET_RADIUS * (p.destroyer ? 2.2 : 1.55) * frac);
            ctx.beginPath();
            ctx.moveTo(t0.x + upX * e0, t0.y + upY * e0);
            ctx.lineTo(t1.x + upX * e1, t1.y + upY * e1);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }

        // Tumbling stone pellet elevated along its parabolic arc (distinct glowing aura for special buffs!)
        ctx.translate(pxAir, pyAir);
        ctx.scale(stoneScale * (p.destroyer ? 1.28 : p.bomb ? 1.14 : 1), stoneScale * (p.destroyer ? 1.28 : p.bomb ? 1.14 : 1));
        if (p.destroyer || p.bomb || p.pierce || p.x2dmg) {
          ctx.fillStyle = p.destroyer ? 'rgba(220, 38, 38, 0.36)' : p.bomb ? 'rgba(249, 115, 22, 0.34)' : p.pierce ? 'rgba(6, 182, 212, 0.32)' : 'rgba(245, 158, 11, 0.32)';
          ctx.beginPath();
          ctx.arc(0, 0, PELLET_RADIUS + 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.rotate(p.rot || 0);
        ctx.fillStyle = p.destroyer ? '#dc2626' : p.bomb ? '#ea580c' : p.pierce ? '#0e7490' : '#334155';
        ctx.strokeStyle = p.destroyer || p.x2dmg ? '#fde047' : trailCol;
        ctx.lineWidth = p.destroyer ? 3.4 : 2.8;
        ctx.beginPath();
        ctx.arc(0, 0, PELLET_RADIUS, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Faceted rock highlight rotating with spin
        ctx.fillStyle = p.destroyer || p.bomb ? '#fef08a' : '#cbd5e1';
        ctx.beginPath();
        ctx.arc(-2.6, -2.4, 2.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.globalAlpha = 0.28;
        ctx.beginPath();
        ctx.arc(2.5, 2.4, 2.2, 0, Math.PI * 2);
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

    // 3D bouncing brick/obstacle debris shards
    const upXSh = -Math.sin(camAngle);
    const upYSh = -Math.cos(camAngle);
    for (let i = shards.length - 1; i >= 0; i--) {
      const sh = shards[i];
      sh.life += dtSec;
      if (sh.life >= sh.maxLife) {
        shards.splice(i, 1);
        continue;
      }
      stepShard(sh, dtSec);
      const a = 1 - sh.life / sh.maxLife;
      const sz = Math.max(0, sh.z || 0) * 0.3;
      ctx.save();
      ctx.globalAlpha = a * 0.3;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(sh.x - sh.w * 0.35, sh.y - sh.h * 0.35, sh.w * 0.7, sh.h * 0.7);
      ctx.globalAlpha = a;
      ctx.translate(sh.x + upXSh * sz, sh.y + upYSh * sz);
      ctx.rotate(sh.rot);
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
    addDustPuff,
    addImpactWobble,
    triggerSlingRecoil,
    addRing,
    addRewardBurst,
    addExplosionFx,
    screenToWorld,
    isFirstPerson: () => activeViewIsFP,
    render,
  };
}
