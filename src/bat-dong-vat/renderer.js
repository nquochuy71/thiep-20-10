// Crisp DPR-aware Canvas 2D renderer for Bắt động vật.
// Features offscreen cached sunlit savanna meadow, 10 handcrafted vector animal species,
// dotted lasso aim guide, animated taut rope, pull progress ring, and catch burst FX.

import {
  getPlayerPost,
  LASSO_LOOP_RADIUS,
  MAX_LASSO_RANGE,
  MEADOW_RADIUS,
  PLAYER_THEMES,
  SPECIES_BY_ID,
  WORLD_HALF,
} from './engine.js';

const FONT_STACK = '"Be Vietnam Pro", system-ui, -apple-system, sans-serif';

export function createSafariRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  let cssSize = 420;
  let dpr = 1;
  let lastTransform = { px: 420, scale: 0.4, camAngle: 0 };

  // Offscreen static meadow + wooden ranch fence cache for locked 60 FPS on mobile
  const bgCanvas = document.createElement('canvas');
  const bgCtx = bgCanvas.getContext('2d');
  let bgKey = '';

  const sparks = [];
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
    bgKey = '';
  }

  function clearFx() {
    sparks.length = 0;
    floaters.length = 0;
    rings.length = 0;
  }

  function addRing(x, y, color, maxR = 48) {
    if (reducedMotion) return;
    rings.push({ x, y, color, maxR, life: 0, maxLife: 0.4 });
  }

  function addBurst(x, y, color, text = '', count = 14) {
    if (!reducedMotion) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 80 + Math.random() * 190;
        sparks.push({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          r: 3 + Math.random() * 4.5,
          color: i % 3 === 0 ? '#fde047' : color,
          life: 0,
          maxLife: 0.48 + Math.random() * 0.24,
        });
      }
      if (sparks.length > 200) sparks.splice(0, sparks.length - 200);
    }
    if (text) {
      floaters.push({ x, y: y - 16, text, color, life: 0, maxLife: 1.05 });
    }
  }

  function screenToWorld(clientX, clientY, cachedRect = null) {
    const rect = cachedRect || canvas.getBoundingClientRect();
    const cx = (clientX - rect.left) * dpr - lastTransform.px / 2;
    const cy = (clientY - rect.top) * dpr - lastTransform.px / 2;
    const sx = cx / lastTransform.scale;
    const sy = cy / lastTransform.scale;
    const c = Math.cos(-lastTransform.camAngle);
    const s = Math.sin(-lastTransform.camAngle);
    return {
      x: sx * c - sy * s,
      y: sx * s + sy * c,
    };
  }

  function ensureMeadowCache(arena, mySeat, px, scale, camAngle) {
    const key = `${px}|${arena.capacity}|${mySeat}|${Math.round(scale * 1000)}`;
    if (key === bgKey) return;
    bgKey = key;
    bgCanvas.width = px;
    bgCanvas.height = px;
    const b = bgCtx;
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.clearRect(0, 0, px, px);

    // Warm sunlit outer savanna soil
    const outerGrad = b.createRadialGradient(px / 2, px / 2, px * 0.12, px / 2, px / 2, px * 0.65);
    outerGrad.addColorStop(0, '#dcfce7');
    outerGrad.addColorStop(0.72, '#fef3c7');
    outerGrad.addColorStop(1, '#fde68a');
    b.fillStyle = outerGrad;
    b.fillRect(0, 0, px, px);

    b.save();
    b.translate(px / 2, px / 2);
    b.scale(scale, scale);
    b.rotate(camAngle);

    const mR = arena.meadowRadius;
    // Outer fence shadow ring
    b.fillStyle = 'rgba(20, 83, 45, 0.14)';
    b.beginPath();
    b.arc(0, 6, mR + 18, 0, Math.PI * 2);
    b.fill();

    // Lush sunlit meadow grass circle
    const grass = b.createRadialGradient(0, 0, 20, 0, 0, mR);
    grass.addColorStop(0, '#d9f99d');
    grass.addColorStop(0.68, '#bbf7d0');
    grass.addColorStop(1, '#86efac');
    b.fillStyle = grass;
    b.beginPath();
    b.arc(0, 0, mR + 4, 0, Math.PI * 2);
    b.fill();

    // Subtle concentric pasture rings & watering hole
    b.strokeStyle = 'rgba(21, 128, 61, 0.12)';
    b.lineWidth = 3;
    b.setLineDash([14, 14]);
    b.beginPath();
    b.arc(0, 0, mR * 0.56, 0, Math.PI * 2);
    b.stroke();
    b.setLineDash([]);

    // Decorative central watering hole pond (visual landmark)
    b.fillStyle = 'rgba(56, 189, 248, 0.24)';
    b.beginPath();
    b.ellipse(-42, -26, 72, 42, -0.35, 0, Math.PI * 2);
    b.fill();
    b.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    b.lineWidth = 3;
    b.beginPath();
    b.ellipse(-52, -32, 34, 16, -0.35, 0, Math.PI * 2);
    b.stroke();

    // Soft grass tufts scattered deterministically around pasture
    b.strokeStyle = 'rgba(21, 128, 61, 0.28)';
    b.lineWidth = 2.6;
    b.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      const a = (i * 2.39996) % (Math.PI * 2);
      const r = 85 + ((i * 53) % Math.round(mR - 115));
      const gx = Math.cos(a) * r;
      const gy = Math.sin(a) * r;
      b.beginPath();
      b.moveTo(gx, gy); b.lineTo(gx - 5, gy - 8);
      b.moveTo(gx, gy); b.lineTo(gx, gy - 10);
      b.moveTo(gx, gy); b.lineTo(gx + 5, gy - 7);
      b.stroke();
    }

    // Wooden ranch fence rim + equal player sector arcs (3x120° for 3P, 4x90° for 4P)
    b.strokeStyle = '#92400e';
    b.lineWidth = 10;
    b.beginPath();
    b.arc(0, 0, mR + 8, 0, Math.PI * 2);
    b.stroke();
    const arcHalf = Math.PI / arena.capacity;
    for (const post of arena.posts) {
      const theme = PLAYER_THEMES[post.seat] ?? PLAYER_THEMES[0];
      b.strokeStyle = theme.main;
      b.globalAlpha = post.seat === mySeat ? 0.82 : 0.42;
      b.lineWidth = post.seat === mySeat ? 5 : 3.5;
      b.beginPath();
      b.arc(0, 0, mR + 8, post.angle - arcHalf + 0.08, post.angle + arcHalf - 0.08);
      b.stroke();
    }
    b.globalAlpha = 1;

    const postCount = 24;
    for (let i = 0; i < postCount; i++) {
      const a = (i / postCount) * Math.PI * 2;
      const fx = Math.cos(a) * (mR + 8);
      const fy = Math.sin(a) * (mR + 8);
      b.fillStyle = '#78350f';
      b.beginPath();
      b.arc(fx, fy, 7.5, 0, Math.PI * 2);
      b.fill();
      b.fillStyle = '#f59e0b';
      b.beginPath();
      b.arc(fx - 1.5, fy - 1.5, 3, 0, Math.PI * 2);
      b.fill();
    }

    // Player wrangler pads around outside of fence
    for (const post of arena.posts) {
      const theme = PLAYER_THEMES[post.seat] ?? PLAYER_THEMES[0];
      const isSelf = post.seat === mySeat;
      b.save();
      b.translate(post.x, post.y);
      b.fillStyle = isSelf ? '#ffffff' : 'rgba(255,255,255,0.86)';
      b.strokeStyle = theme.main;
      b.lineWidth = isSelf ? 6 : 4;
      b.beginPath();
      b.arc(0, 0, isSelf ? 32 : 26, 0, Math.PI * 2);
      b.fill();
      b.stroke();
      b.restore();
    }

    b.restore();
  }

  // Handcrafted charming vector sprites for all 10 species
  function drawAnimalSprite(a, camAngle, nowSec) {
    const sp = SPECIES_BY_ID.get(a.species);
    const scale = a.radius / 20;
    const bob = reducedMotion ? 0 : Math.sin(a.bobPhase) * 2.2;
    const hooked = a.state === 'hooked';
    const shakeX = hooked && !reducedMotion ? Math.sin(nowSec * 36 + a.id) * 2.8 : 0;

    ctx.save();
    ctx.translate(a.x + shakeX, a.y);
    ctx.rotate(-camAngle); // Always keep animals upright & readable to the local player!

    // Flip horizontally based on screen-relative travel direction
    const screenHeading = a.heading + camAngle;
    const flipX = Math.cos(screenHeading) < 0 ? -1 : 1;

    // Ground shadow
    ctx.fillStyle = 'rgba(20, 83, 45, 0.24)';
    ctx.beginPath();
    ctx.ellipse(0, a.radius * 0.65, a.radius * 0.92, a.radius * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(0, bob);
    ctx.scale(flipX * scale, scale);

    if (a.species === 'elephant') {
      // Voi (50đ) - majestic gray elephant with ivory tusks & flapping ear
      ctx.fillStyle = '#475569';
      ctx.fillRect(-13, 6, 7, 11);
      ctx.fillRect(4, 6, 7, 11);
      ctx.fillStyle = '#64748b';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(-2, 0, 18, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Big head
      ctx.beginPath();
      ctx.arc(13, -4, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Flapping ear
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.ellipse(4, -3, 7.5, 10, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Trunk
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(21, -2); ctx.quadraticCurveTo(28, 5, 22, 13);
      ctx.stroke();
      // Ivory tusk
      ctx.strokeStyle = '#fef9c3';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(18, 2); ctx.quadraticCurveTo(26, 4, 28, -2);
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(17, -7, 1.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (a.species === 'rhino') {
      // Tê giác (45đ) - armored slate body + iconic sharp curved horn
      ctx.fillStyle = '#334155';
      ctx.fillRect(-13, 6, 6, 10);
      ctx.fillRect(5, 6, 6, 10);
      ctx.fillStyle = '#475569';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-18, -10, 32, 20, 9);
      ctx.fill();
      ctx.stroke();
      // Armor fold line
      ctx.strokeStyle = '#94a3b8';
      ctx.beginPath();
      ctx.moveTo(-4, -9); ctx.lineTo(-4, 9);
      ctx.stroke();
      // Head + large ivory horn
      ctx.fillStyle = '#64748b';
      ctx.strokeStyle = '#1e293b';
      ctx.beginPath();
      ctx.roundRect(8, -9, 15, 14, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.moveTo(20, -6); ctx.lineTo(29, -17); ctx.lineTo(24, -2); ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(17, -4, 1.7, 0, Math.PI * 2);
      ctx.fill();
    } else if (a.species === 'hippo') {
      // Hà mã (40đ) - chubby violet-slate body + wide snout & tiny ears
      ctx.fillStyle = '#5b21b6';
      ctx.fillRect(-13, 7, 6, 9);
      ctx.fillRect(5, 7, 6, 9);
      ctx.fillStyle = '#7c3aed';
      ctx.strokeStyle = '#4c1d95';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(-2, 1, 18, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#8b5cf6';
      ctx.beginPath();
      ctx.roundRect(8, -8, 17, 15, 7);
      ctx.fill();
      ctx.stroke();
      // Nostrils & tiny teeth
      ctx.fillStyle = '#4c1d95';
      ctx.beginPath();
      ctx.arc(21, -4, 1.6, 0, Math.PI * 2);
      ctx.arc(16, -5, 1.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(19, 4, 3, 4);
      ctx.fillStyle = '#a78bfa';
      ctx.beginPath();
      ctx.arc(10, -10, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (a.species === 'tiger') {
      // Hổ (30đ) - bright orange coat + bold black stripes
      ctx.strokeStyle = '#ea580c';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-15, 0); ctx.quadraticCurveTo(-24, -8, -19, -15);
      ctx.stroke();
      ctx.fillStyle = '#c2410c';
      ctx.fillRect(-12, 6, 5, 9);
      ctx.fillRect(5, 6, 5, 9);
      ctx.fillStyle = '#f97316';
      ctx.strokeStyle = '#9a3412';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-16, -8, 29, 17, 8);
      ctx.fill();
      ctx.stroke();
      // Black tiger stripes
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-8, -8); ctx.lineTo(-6, 1);
      ctx.moveTo(-1, -8); ctx.lineTo(1, 2);
      ctx.moveTo(5, -7); ctx.lineTo(6, 0);
      ctx.stroke();
      // Head
      ctx.fillStyle = '#f97316';
      ctx.strokeStyle = '#9a3412';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(15, -5, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff7ed';
      ctx.beginPath();
      ctx.ellipse(18, -2, 5, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(18, -7, 1.7, 0, Math.PI * 2);
      ctx.fill();
    } else if (a.species === 'lion') {
      // Sư tử (30đ) - golden body + lush chestnut mane
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-15, 1); ctx.quadraticCurveTo(-24, -4, -21, -12);
      ctx.stroke();
      ctx.fillStyle = '#92400e';
      ctx.beginPath();
      ctx.arc(-21, -12, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#b45309';
      ctx.fillRect(-12, 6, 5, 9);
      ctx.fillRect(4, 6, 5, 9);
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-16, -7, 28, 16, 8);
      ctx.fill();
      ctx.stroke();
      // Mane
      ctx.fillStyle = '#92400e';
      ctx.beginPath();
      ctx.arc(13, -5, 12.5, 0, Math.PI * 2);
      ctx.fill();
      // Face
      ctx.fillStyle = '#fcd34d';
      ctx.beginPath();
      ctx.arc(15, -5, 8.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(18, -7, 1.6, 0, Math.PI * 2);
      ctx.arc(21, -4, 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (a.species === 'bear') {
      // Gấu (25đ) - sturdy brown bear with round ears & tan muzzle
      ctx.fillStyle = '#451a03';
      ctx.fillRect(-12, 6, 6, 9);
      ctx.fillRect(5, 6, 6, 9);
      ctx.fillStyle = '#78350f';
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(-2, 1, 17, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Ears
      ctx.beginPath();
      ctx.arc(9, -13, 4.5, 0, Math.PI * 2);
      ctx.arc(18, -12, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Head + tan muzzle
      ctx.beginPath();
      ctx.arc(14, -5, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#d6a472';
      ctx.beginPath();
      ctx.ellipse(20, -3, 5, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(23, -4, 2, 0, Math.PI * 2);
      ctx.arc(16, -7, 1.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (a.species === 'buffalo') {
      // Trâu (20đ) - dark slate buffalo + wide crescent horns
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-12, 6, 5, 9);
      ctx.fillRect(5, 6, 5, 9);
      ctx.fillStyle = '#475569';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-17, -8, 31, 18, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(15, -4, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(11, -10); ctx.quadraticCurveTo(2, -20, 13, -20);
      ctx.moveTo(18, -10); ctx.quadraticCurveTo(27, -20, 17, -20);
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(18, -5, 1.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (a.species === 'cow') {
      // Bò (15đ) - cream cow with brown patches & pink snout
      ctx.fillStyle = '#451a03';
      ctx.fillRect(-12, 6, 5, 9);
      ctx.fillRect(5, 6, 5, 9);
      ctx.fillStyle = '#fffbeb';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-16, -7, 30, 17, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#92400e';
      ctx.beginPath();
      ctx.ellipse(-4, -1, 6, 4.5, 0.3, 0, Math.PI * 2);
      ctx.ellipse(6, 3, 4.5, 3.5, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fffbeb';
      ctx.beginPath();
      ctx.arc(14, -5, 8.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fda4af';
      ctx.beginPath();
      ctx.ellipse(19, -2, 4.5, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(16, -7, 1.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (a.species === 'pig') {
      // Heo (10đ) - rosy pink pig
      ctx.fillStyle = '#db2777';
      ctx.fillRect(-11, 6, 5, 8);
      ctx.fillRect(5, 6, 5, 8);
      ctx.fillStyle = '#f9a8d4';
      ctx.strokeStyle = '#be185d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(-1, 0, 15, 11.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(12, -3, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f472b6';
      ctx.beginPath();
      ctx.ellipse(19, -1, 4.5, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#831843';
      ctx.beginPath();
      ctx.arc(14, -5, 1.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Gà (5đ) - plump cream chicken with bright red comb
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-3, 7); ctx.lineTo(-3, 14);
      ctx.moveTo(4, 7); ctx.lineTo(4, 14);
      ctx.stroke();
      ctx.fillStyle = '#fef3c7';
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(-2, 1, 14, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(10, -7, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(8, -14, 3.5, 0, Math.PI * 2);
      ctx.arc(12, -13, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.moveTo(16, -8); ctx.lineTo(22, -6); ctx.lineTo(16, -4); ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(12, -8, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // Subtle species point tag on high-value animals (>= 20 pts) so players spot big prizes instantly!
    if (a.points >= 20 && a.state === 'free') {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.beginPath();
      ctx.roundRect(-16, -a.radius - 16, 32, 14, 7);
      ctx.fill();
      ctx.fillStyle = a.points >= 40 ? '#fde047' : '#ffffff';
      ctx.font = `800 9.5px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`+${a.points}`, 0, -a.radius - 9);
    }

    ctx.restore();
  }

  function drawLasso(arena, lasso, animals, camAngle, nowSec, isSelf) {
    const post = getPlayerPost(arena, lasso.seat);
    const theme = PLAYER_THEMES[lasso.seat] ?? PLAYER_THEMES[0];

    // Draw wrangler avatar on the post
    ctx.save();
    ctx.translate(post.x, post.y);
    ctx.rotate(-camAngle);
    ctx.fillStyle = theme.main;
    ctx.beginPath();
    ctx.arc(0, 0, isSelf ? 19 : 15, 0, Math.PI * 2);
    ctx.fill();
    // Cowboy/safari hat silhouette
    ctx.fillStyle = '#92400e';
    ctx.beginPath();
    ctx.ellipse(0, -4, isSelf ? 17 : 13, isSelf ? 6 : 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#d97706';
    ctx.beginPath();
    ctx.arc(0, -7, isSelf ? 9 : 7, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${isSelf ? 11 : 10}px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isSelf ? 'BẠN' : `P${lasso.seat + 1}`, 0, 8);
    ctx.restore();

    if (lasso.state === 'idle') return;

    // Braided rope line from wrangler post to tip/animal
    ctx.save();
    const dx = lasso.x - post.x;
    const dy = lasso.y - post.y;
    const len = Math.hypot(dx, dy) || 1;
    const perpX = -dy / len;
    const perpY = dx / len;
    const waveAmp =
      lasso.state === 'throwing'
        ? 10
        : lasso.state === 'hooked'
          ? 2 + lasso.tugFlash * 7
          : 4;

    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = lasso.state === 'hooked' ? 6.5 : 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(post.x, post.y);
    const segs = 12;
    for (let i = 1; i <= segs; i++) {
      const t = i / segs;
      const env = Math.sin(t * Math.PI);
      const w = Math.sin(t * Math.PI * 3 - nowSec * 18) * waveAmp * env;
      ctx.lineTo(post.x + dx * t + perpX * w, post.y + dy * t + perpY * w);
    }
    ctx.stroke();

    // Inner bright golden rope highlight
    ctx.strokeStyle = lasso.tugFlash > 0.2 ? '#fef08a' : '#f59e0b';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([8, 6]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Lasso loop at the tip (or cinched around the hooked animal!)
    const hookedAnimal = lasso.animalId !== null ? animals.find((a) => a.id === lasso.animalId) : null;
    const loopR = hookedAnimal ? hookedAnimal.radius + 5 : LASSO_LOOP_RADIUS;

    ctx.strokeStyle = theme.main;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(lasso.x, lasso.y, loopR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(lasso.x, lasso.y, loopR - 2, 0, Math.PI * 2);
    ctx.stroke();

    // Progress ring & tap count directly over the hooked animal!
    if (lasso.state === 'hooked' && lasso.pullsNeeded > 0) {
      const frac = Math.min(1, lasso.pullsDone / lasso.pullsNeeded);
      ctx.save();
      ctx.translate(lasso.x, lasso.y);
      ctx.rotate(-camAngle);
      // Outer progress arc
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, 0, loopR + 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#ea580c';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, loopR + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.stroke();

      // Pill showing pullsDone / pullsNeeded
      const label = `${lasso.pullsDone}/${lasso.pullsNeeded}`;
      ctx.fillStyle = isSelf ? '#ea580c' : theme.main;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-24, -loopR - 28, 48, 19, 9.5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 11px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, -loopR - 18.5);
      ctx.restore();
    }

    ctx.restore();
  }

  function drawAimGuide(arena, seat, aim, nowSec) {
    if (!aim?.active) return;
    const post = getPlayerPost(arena, seat);
    const theme = PLAYER_THEMES[seat] ?? PLAYER_THEMES[0];
    const rangeLimit = arena.maxRange || MAX_LASSO_RANGE;
    const endX = post.x + aim.dirX * (rangeLimit * 0.94);
    const endY = post.y + aim.dirY * (rangeLimit * 0.94);

    ctx.save();
    // Crisp high-contrast dotted aim line
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.setLineDash([12, 12]);
    ctx.lineDashOffset = reducedMotion ? 0 : -nowSec * 90;
    ctx.beginPath();
    ctx.moveTo(post.x, post.y);
    ctx.lineTo(endX, endY);
    ctx.stroke();

    ctx.strokeStyle = theme.main;
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.setLineDash([]);

    // Target spinning lasso preview at finger/cursor aim point
    const previewDist = Math.max(90, Math.min(MAX_LASSO_RANGE * 0.9, aim.dist || 260));
    const px = post.x + aim.dirX * previewDist;
    const py = post.y + aim.dirY * previewDist;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(px, py, LASSO_LOOP_RADIUS + 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ea580c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(px, py, LASSO_LOOP_RADIUS + 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function render({ arena, mySeat, animals, lassos, aim, dtSec, nowSec }) {
    if (!ctx || !arena) return;
    if (!canvas.width) resize();

    const px = canvas.width;
    const post = mySeat !== null && mySeat !== undefined ? getPlayerPost(arena, mySeat) : arena.posts[0];
    const camAngle = mySeat !== null && mySeat !== undefined ? post.cameraAngle : 0;
    const span = Math.max(WORLD_HALF * 2.02, (arena.postRadius + 46) * 2);
    const scale = px / span;
    lastTransform = { px, scale, camAngle };

    ensureMeadowCache(arena, mySeat, px, scale, camAngle);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(bgCanvas, 0, 0);

    ctx.save();
    ctx.translate(px / 2, px / 2);
    ctx.scale(scale, scale);
    ctx.rotate(camAngle);

    // Dotted aim guide drawn cleanly under animals so you see exact target intersection!
    if (mySeat !== null && mySeat !== undefined && aim?.active) {
      drawAimGuide(arena, mySeat, aim, nowSec);
    }

    // Draw all 68 roaming/hooked animals (smaller animals first so big elephants/rhinos stand out!)
    for (let i = animals.length - 1; i >= 0; i--) {
      const a = animals[i];
      if (a.state === 'caught') continue;
      drawAnimalSprite(a, camAngle, nowSec);
    }

    // Draw all player lassos & wrangler posts (draw self last on top)
    for (const lasso of lassos.values()) {
      if (lasso.seat === mySeat) continue;
      drawLasso(arena, lasso, animals, camAngle, nowSec, false);
    }
    if (mySeat !== null && mySeat !== undefined && lassos.has(mySeat)) {
      drawLasso(arena, lassos.get(mySeat), animals, camAngle, nowSec, true);
    }

    // Expanding rings
    for (let i = rings.length - 1; i >= 0; i--) {
      const rg = rings[i];
      rg.life += dtSec;
      if (rg.life >= rg.maxLife) { rings.splice(i, 1); continue; }
      const p = rg.life / rg.maxLife;
      ctx.save();
      ctx.strokeStyle = rg.color;
      ctx.globalAlpha = 1 - p;
      ctx.lineWidth = 4.5 * (1 - p * 0.5);
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, rg.maxR * p, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Sparks
    for (let i = sparks.length - 1; i >= 0; i--) {
      const sp = sparks[i];
      sp.life += dtSec;
      if (sp.life >= sp.maxLife) { sparks.splice(i, 1); continue; }
      sp.x += sp.vx * dtSec;
      sp.y += sp.vy * dtSec;
      sp.vx *= 0.92;
      sp.vy *= 0.92;
      ctx.save();
      ctx.globalAlpha = 1 - sp.life / sp.maxLife;
      ctx.fillStyle = sp.color;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Upright floating score popups
    for (let i = floaters.length - 1; i >= 0; i--) {
      const fl = floaters[i];
      fl.life += dtSec;
      if (fl.life >= fl.maxLife) { floaters.splice(i, 1); continue; }
      const p = fl.life / fl.maxLife;
      ctx.save();
      ctx.translate(fl.x, fl.y);
      ctx.rotate(-camAngle);
      ctx.translate(0, -p * 40);
      ctx.globalAlpha = 1 - p * p;
      ctx.font = `800 22px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = '#ffffff';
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
    addRing,
    addBurst,
    screenToWorld,
    render,
  };
}
