const FIREWORK_PALETTES = [
  ['#e11d48', '#fb7185', '#d97706'], // Ruby & Imperial Gold
  ['#be185d', '#f472b6', '#eab308'], // Đào hồng & Gold
  ['#2563eb', '#06b6d4', '#7c3aed'], // Sapphire & Violet
  ['#059669', '#10b981', '#eab308'], // Emerald & Gold
  ['#c026d3', '#ec4899', '#f59e0b'], // Magenta & Amber
  ['#dc2626', '#ea580c', '#eab308'], // Vermilion & Tangerine
  ['#7c3aed', '#2563eb', '#ec4899'], // Royal Amethyst
  ['#0891b2', '#059669', '#e11d48'], // Jewel Peacock
  ['#ca8a04', '#d97706', '#94a3b8'], // Gold & Platinum
  ['#e11d48', '#2563eb', '#10b981'], // Ngũ sắc lễ hội
];

const CONFETTI_COLORS = [
  '#dc2626', // Red
  '#e11d48', // Crimson
  '#d97706', // Gold
  '#eab308', // Bright Gold
  '#94a3b8', // Platinum
  '#2563eb', // Cobalt
  '#059669', // Emerald
  '#c026d3', // Magenta
  '#7c3aed', // Violet
  '#ea580c', // Orange
  '#0891b2', // Cyan
];

const CONFETTI_SHAPES = ['rect', 'ribbon', 'circle', 'diamond', 'triangle'];
const BURST_TYPES = [
  'peony',
  'chrysanthemum',
  'doubleRing',
  'willow',
  'blossom',
  'heart',
  'spiral',
  'crossette',
];

const rand = (min, max) => Math.random() * (max - min) + min;
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function makeSpriteCanvas(size, drawFn) {
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = size * scale;
  canvas.height = size * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.translate(size / 2, size / 2);
  drawFn(ctx, size);
  return canvas;
}

function createBlossomSprites() {
  const maiPetal = makeSpriteCanvas(32, (ctx) => {
    const grad = ctx.createRadialGradient(0, -3, 1, 0, 0, 12);
    grad.addColorStop(0, '#fef08a');
    grad.addColorStop(0.55, '#facc15');
    grad.addColorStop(1, '#ca8a04');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 11);
    ctx.bezierCurveTo(-10, 4, -10, -8, 0, -12);
    ctx.bezierCurveTo(10, -8, 10, 4, 0, 11);
    ctx.fill();
    ctx.strokeStyle = 'rgba(180, 83, 9, 0.28)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  });

  const daoPetal = makeSpriteCanvas(32, (ctx) => {
    const grad = ctx.createRadialGradient(0, 4, 1, 0, -2, 13);
    grad.addColorStop(0, '#be185d');
    grad.addColorStop(0.35, '#f472b6');
    grad.addColorStop(1, '#fbcfe8');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 11);
    ctx.bezierCurveTo(-10, 4, -10, -7, -3, -11);
    ctx.lineTo(0, -8);
    ctx.lineTo(3, -11);
    ctx.bezierCurveTo(10, -7, 10, 4, 0, 11);
    ctx.fill();
    ctx.strokeStyle = 'rgba(190, 24, 93, 0.25)';
    ctx.lineWidth = 0.75;
    ctx.stroke();
  });

  const maiFlower = makeSpriteCanvas(48, (ctx) => {
    for (let i = 0; i < 5; i++) {
      ctx.save();
      ctx.rotate((Math.PI * 2 * i) / 5);
      const grad = ctx.createRadialGradient(0, -4, 1, 0, -11, 13);
      grad.addColorStop(0, '#fde047');
      grad.addColorStop(0.6, '#facc15');
      grad.addColorStop(1, '#eab308');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, -2);
      ctx.bezierCurveTo(-9, -6, -9, -18, 0, -20);
      ctx.bezierCurveTo(9, -18, 9, -6, 0, -2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(161, 98, 7, 0.28)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = '#b45309';
    ctx.beginPath();
    ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 10; i++) {
      const a = (Math.PI * 2 * i) / 10;
      const r = 6.2;
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.stroke();
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r, Math.sin(a) * r, 1.15, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  const daoFlower = makeSpriteCanvas(48, (ctx) => {
    for (let i = 0; i < 5; i++) {
      ctx.save();
      ctx.rotate((Math.PI * 2 * i) / 5);
      const grad = ctx.createRadialGradient(0, -3, 1, 0, -11, 13);
      grad.addColorStop(0, '#db2777');
      grad.addColorStop(0.45, '#f472b6');
      grad.addColorStop(1, '#fce7f3');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, -2);
      ctx.bezierCurveTo(-9, -6, -9, -17, -2.6, -20);
      ctx.lineTo(0, -17.5);
      ctx.lineTo(2.6, -20);
      ctx.bezierCurveTo(9, -17, 9, -6, 0, -2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(190, 24, 93, 0.24)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = '#9d174d';
    ctx.beginPath();
    ctx.arc(0, 0, 3.1, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 10; i++) {
      const a = (Math.PI * 2 * i) / 10;
      const r = 6.0;
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r, Math.sin(a) * r, 1.15, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  return { maiPetal, daoPetal, maiFlower, daoFlower };
}

export function createFestiveEffects(canvas, options = {}) {
  const { onLaunch, onBurst, ambient = true } = options;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { launchSalvo() {}, destroy() {} };
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sprites = ambient ? createBlossomSprites() : null;

  let width = window.innerWidth;
  let height = window.innerHeight;
  let dpr = 1;
  let rafId = 0;
  let lastTime = performance.now();
  let lastLaunchAt = lastTime - 800;
  let destroyed = false;

  const rockets = [];
  const sparks = [];
  const confetti = [];
  const blossoms = [];

  function targetCounts() {
    const isNarrow = width < 700;
    if (reducedMotion) {
      return { confetti: 14, blossoms: 16, launchInterval: 2200, minBurst: 1, maxBurst: 2 };
    }
    return {
      confetti: isNarrow ? 30 : 52,
      blossoms: isNarrow ? 28 : 48,
      launchInterval: 1000,
      minBurst: 2,
      maxBurst: 3,
    };
  }

  function spawnConfettiPiece(initial = false) {
    return {
      x: rand(0, width),
      y: initial ? rand(-height, height) : rand(-40, -10),
      vx: rand(-0.24, 0.24),
      vy: rand(0.52, 1.15),
      size: rand(6, 11),
      color: pick(CONFETTI_COLORS),
      shape: pick(CONFETTI_SHAPES),
      rot: rand(0, Math.PI * 2),
      rotSpeed: rand(-0.032, 0.032),
      tilt: rand(0, Math.PI * 2),
      tiltSpeed: rand(0.022, 0.052),
      swayPhase: rand(0, Math.PI * 2),
      alpha: rand(0.56, 0.82),
    };
  }

  function spawnBlossom(initial = false) {
    const types = ['maiPetal', 'daoPetal', 'maiFlower', 'daoFlower'];
    // Weight slightly toward delicate petals while keeping plenty of full mai & dao blossoms
    const roll = Math.random();
    const kind =
      roll < 0.28 ? types[0] : roll < 0.56 ? types[1] : roll < 0.78 ? types[2] : types[3];
    const isFlower = kind === 'maiFlower' || kind === 'daoFlower';
    return {
      kind,
      x: rand(-20, width + 20),
      y: initial ? rand(-height, height) : rand(-60, -15),
      vy: isFlower ? rand(0.38, 0.78) : rand(0.45, 0.88),
      drift: rand(-0.18, 0.24),
      scale: isFlower ? rand(0.52, 0.88) : rand(0.42, 0.8),
      rot: rand(0, Math.PI * 2),
      rotSpeed: rand(-0.014, 0.014),
      flutter: rand(0, Math.PI * 2),
      flutterSpeed: rand(0.012, 0.026),
      swayPhase: rand(0, Math.PI * 2),
      alpha: isFlower ? rand(0.74, 0.92) : rand(0.68, 0.88),
    };
  }

  function explodeFirework(x, y, forcedType = null) {
    const palette = pick(FIREWORK_PALETTES);
    const type = forcedType || pick(BURST_TYPES);
    const maxSparks = 960;
    if (sparks.length > maxSparks) return;

    if (typeof onBurst === 'function') {
      onBurst(type, x / Math.max(1, width));
    }

    const addSpark = (angle, speed, color, opts = {}) => {
      sparks.push({
        x,
        y,
        trail: [{ x, y }],
        maxTrail: opts.maxTrail ?? 5,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color,
        tipColor: opts.tipColor ?? '#fffbeb',
        size: opts.size ?? rand(2.2, 3.4),
        life: 1,
        decay: opts.decay ?? rand(0.0066, 0.011),
        gravity: opts.gravity ?? 0.025,
        drag: opts.drag ?? 0.976,
        strobe: opts.strobe ?? Math.random() < 0.22,
        phase: rand(0, Math.PI * 2),
        splitAt: opts.splitAt ?? 0,
        splitPalette: opts.splitPalette ?? palette,
      });
    };

    if (type === 'peony') {
      const count = 42;
      for (let i = 0; i < count; i++) {
        const a = (Math.PI * 2 * i) / count + rand(-0.07, 0.07);
        const speed = rand(2.1, 4.1);
        addSpark(a, speed, i % 3 === 0 ? palette[1] : palette[0], { maxTrail: 5 });
      }
      for (let i = 0; i < 18; i++) {
        const a = (Math.PI * 2 * i) / 18 + rand(-0.08, 0.08);
        addSpark(a, rand(1.0, 1.9), palette[2], {
          size: rand(2.0, 2.7),
          decay: rand(0.0085, 0.0125),
          maxTrail: 4,
        });
      }
    } else if (type === 'chrysanthemum') {
      const spokes = 34;
      for (let i = 0; i < spokes; i++) {
        const a = (Math.PI * 2 * i) / spokes + rand(-0.025, 0.025);
        const speed = rand(2.9, 4.4);
        addSpark(a, speed, palette[i % palette.length], {
          size: rand(2.1, 3.1),
          drag: 0.981,
          decay: rand(0.0058, 0.0088),
          maxTrail: 8,
        });
      }
    } else if (type === 'doubleRing') {
      const outerCount = 34;
      const outerSpeed = rand(3.1, 3.9);
      for (let i = 0; i < outerCount; i++) {
        const a = (Math.PI * 2 * i) / outerCount;
        addSpark(a, outerSpeed + rand(-0.1, 0.1), palette[0], {
          size: 2.6,
          gravity: 0.019,
          decay: 0.008,
          maxTrail: 5,
        });
      }
      const innerCount = 22;
      for (let i = 0; i < innerCount; i++) {
        const a = (Math.PI * 2 * i) / innerCount + 0.12;
        addSpark(a, outerSpeed * 0.56, palette[1], {
          size: 2.3,
          gravity: 0.018,
          decay: 0.0088,
          maxTrail: 4,
        });
      }
      for (let i = 0; i < 10; i++) {
        addSpark((Math.PI * 2 * i) / 10, outerSpeed * 0.24, palette[2], {
          size: 2.1,
          gravity: 0.015,
          decay: 0.01,
          strobe: true,
        });
      }
    } else if (type === 'willow') {
      const willowPalette = ['#ca8a04', '#d97706', '#94a3b8', '#b45309'];
      for (let i = 0; i < 36; i++) {
        const a = rand(0, Math.PI * 2);
        addSpark(a, rand(1.6, 3.6), pick(willowPalette), {
          size: rand(2.0, 2.8),
          gravity: 0.042,
          drag: 0.969,
          decay: rand(0.005, 0.008),
          strobe: true,
          maxTrail: 9,
        });
      }
    } else if (type === 'blossom') {
      // Pháo hoa hình bông hoa mai / hoa đào 5 cánh nở trong không trung
      const petals = 5;
      const points = 50;
      const rotOffset = rand(0, Math.PI * 2);
      const scale = rand(2.5, 3.4);
      for (let i = 0; i < points; i++) {
        const theta = (Math.PI * 2 * i) / points;
        const r = scale * (0.52 + 0.48 * Math.cos(petals * theta));
        addSpark(theta + rotOffset, r, i % 2 === 0 ? palette[0] : palette[1], {
          size: 2.5,
          gravity: 0.017,
          drag: 0.976,
          decay: 0.0076,
          maxTrail: 5,
        });
      }
      for (let i = 0; i < 12; i++) {
        addSpark((Math.PI * 2 * i) / 12, rand(0.6, 1.25), palette[2], {
          size: 2.2,
          gravity: 0.014,
          decay: 0.0095,
          strobe: true,
        });
      }
    } else if (type === 'heart') {
      const heartColors = ['#e11d48', '#db2777', '#f43f5e', '#d97706'];
      const points = 38;
      const scale = rand(0.18, 0.24);
      for (let i = 0; i < points; i++) {
        const t = (Math.PI * 2 * i) / points;
        const hx = 16 * Math.pow(Math.sin(t), 3);
        const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
        const angle = Math.atan2(hy, hx);
        const speed = Math.hypot(hx, hy) * scale;
        addSpark(angle, speed, heartColors[i % heartColors.length], {
          size: 2.5,
          gravity: 0.018,
          drag: 0.975,
          decay: 0.0078,
          maxTrail: 5,
        });
      }
    } else if (type === 'spiral') {
      const arms = 3;
      const total = 45;
      const baseSpin = rand(0, Math.PI * 2);
      for (let i = 0; i < total; i++) {
        const arm = i % arms;
        const step = Math.floor(i / arms);
        const progress = step / (total / arms);
        const angle = baseSpin + (Math.PI * 2 * arm) / arms + progress * 1.45;
        const speed = 1.2 + progress * 2.9;
        addSpark(angle, speed, palette[arm % palette.length], {
          size: 2.0 + progress * 0.9,
          gravity: 0.02,
          drag: 0.977,
          decay: 0.0075,
          maxTrail: 6,
        });
      }
    } else {
      // crossette: chùm tia bay ra rồi nở tách thành các đóa hoa nhỏ
      const heads = 8;
      const baseAngle = rand(0, Math.PI * 2);
      for (let i = 0; i < heads; i++) {
        const a = baseAngle + (Math.PI * 2 * i) / heads + rand(-0.08, 0.08);
        addSpark(a, rand(2.9, 3.8), palette[i % palette.length], {
          size: 3.1,
          gravity: 0.022,
          drag: 0.982,
          decay: 0.011,
          maxTrail: 7,
          splitAt: 0.56,
          splitPalette: palette,
        });
      }
    }
  }

  function launchRocket(targetX = null, targetY = null) {
    // Favor left/right/upper zones so bursts stay richly visible around the card
    let tx = targetX;
    if (tx === null) {
      const zone = Math.random();
      if (zone < 0.36) tx = rand(width * 0.06, width * 0.26);
      else if (zone < 0.72) tx = rand(width * 0.74, width * 0.94);
      else tx = rand(width * 0.26, width * 0.74);
    }
    const ty = targetY ?? rand(height * 0.1, height * 0.44);
    const startX = tx + rand(-70, 70);
    const startY = height + 12;
    const palette = pick(FIREWORK_PALETTES);
    const dx = tx - startX;
    const dy = ty - startY;
    const steps = rand(62, 86);

    rockets.push({
      x: startX,
      y: startY,
      prevX: startX,
      prevY: startY,
      vx: dx / steps,
      vy: dy / steps,
      targetY: ty,
      color: palette[0],
      trail: [],
      age: 0,
      maxAge: steps,
    });

    if (typeof onLaunch === 'function') {
      onLaunch(startX / Math.max(1, width));
    }
  }

  function launchVolley(count) {
    const slots = [
      () => rand(width * 0.06, width * 0.27),
      () => rand(width * 0.73, width * 0.94),
      () => rand(width * 0.28, width * 0.72),
    ];
    // Shuffle slots so 2 or 3 simultaneous rockets spread across distinct sky zones
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [slots[i], slots[j]] = [slots[j], slots[i]];
    }
    for (let i = 0; i < count; i++) {
      const tx = slots[i % slots.length]();
      const ty = rand(height * 0.09, height * 0.42);
      launchRocket(tx, ty);
    }
  }

  function launchSalvo(x, y, bursts = 3) {
    if (destroyed) return;
    if (reducedMotion) {
      explodeFirework(x, y, 'peony');
      wake();
      return;
    }
    for (let i = 0; i < bursts; i++) {
      setTimeout(() => {
        if (destroyed) return;
        const bx = Math.max(40, Math.min(width - 40, x + rand(-110, 110)));
        const by = Math.max(50, Math.min(height * 0.75, y + rand(-90, 60)));
        explodeFirework(bx, by);
        wake();
      }, i * 140);
    }
  }

  function syncPopulation() {
    const counts = targetCounts();
    while (confetti.length < counts.confetti) {
      confetti.push(spawnConfettiPiece(true));
    }
    if (confetti.length > counts.confetti) {
      confetti.length = counts.confetti;
    }
    while (blossoms.length < counts.blossoms) {
      blossoms.push(spawnBlossom(true));
    }
    if (blossoms.length > counts.blossoms) {
      blossoms.length = counts.blossoms;
    }
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (ambient) syncPopulation();
  }

  function wake() {
    if (rafId || destroyed) return;
    lastTime = performance.now();
    rafId = requestAnimationFrame(frame);
  }

  function frame(now) {
    rafId = 0;
    const dt = Math.min((now - lastTime) / 16.6667, 2.5);
    lastTime = now;

    ctx.clearRect(0, 0, width, height);

    const { launchInterval, minBurst, maxBurst } = targetCounts();
    if (ambient && now - lastLaunchAt >= launchInterval) {
      lastLaunchAt = now;
      const count = minBurst + Math.floor(Math.random() * (maxBurst - minBurst + 1));
      launchVolley(count);
    }

    // 1. Rockets
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.prevX = r.x;
      r.prevY = r.y;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.age += dt;
      r.trail.push({ x: r.x, y: r.y });
      if (r.trail.length > 9) r.trail.shift();

      ctx.save();
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.62;
      ctx.beginPath();
      for (let t = 0; t < r.trail.length; t++) {
        const pt = r.trail[t];
        if (t === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(r.x, r.y, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (r.age >= r.maxAge || r.y <= r.targetY) {
        explodeFirework(r.x, r.y);
        rockets.splice(i, 1);
      }
    }

    // 2. Firework Sparks (đuôi lụa mượt + hào quang nhẹ + tách chùm crossette)
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      const dragFactor = Math.pow(s.drag, dt);
      s.vx *= dragFactor;
      s.vy = s.vy * dragFactor + s.gravity * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= s.decay * dt;

      s.trail.push({ x: s.x, y: s.y });
      if (s.trail.length > s.maxTrail) {
        s.trail.shift();
      }

      if (s.splitAt > 0 && s.life <= s.splitAt) {
        s.splitAt = 0;
        if (sparks.length < 960) {
          const subCount = 9;
          for (let j = 0; j < subCount; j++) {
            const subA = (Math.PI * 2 * j) / subCount + rand(-0.15, 0.15);
            const subSpeed = rand(1.1, 2.0);
            sparks.push({
              x: s.x,
              y: s.y,
              trail: [{ x: s.x, y: s.y }],
              maxTrail: 4,
              vx: s.vx * 0.35 + Math.cos(subA) * subSpeed,
              vy: s.vy * 0.35 + Math.sin(subA) * subSpeed,
              color: s.splitPalette[(j + 1) % s.splitPalette.length],
              tipColor: '#fffbeb',
              size: 1.9,
              life: 0.78,
              decay: rand(0.01, 0.014),
              gravity: 0.024,
              drag: 0.968,
              strobe: true,
              phase: rand(0, Math.PI * 2),
              splitAt: 0,
              splitPalette: s.splitPalette,
            });
          }
        }
        sparks.splice(i, 1);
        continue;
      }

      if (s.life <= 0) {
        sparks.splice(i, 1);
        continue;
      }

      const blink = s.strobe ? 0.58 + 0.42 * Math.sin(now * 0.012 + s.phase) : 1;
      const alpha = Math.max(0, Math.min(0.92, s.life)) * blink;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (s.trail.length >= 2) {
        // Lớp hào quang mềm phía ngoài
        ctx.globalAlpha = alpha * 0.28;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.size * 2.55;
        ctx.beginPath();
        for (let t = 0; t < s.trail.length; t++) {
          const pt = s.trail[t];
          if (t === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();

        // Lõi tia lụa sắc nét
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.size * 1.12;
        ctx.beginPath();
        for (let t = 0; t < s.trail.length; t++) {
          const pt = s.trail[t];
          if (t === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
      }

      // Hạt sáng ở đầu tia
      ctx.globalAlpha = alpha;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size * 0.78, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = alpha * 0.75;
      ctx.fillStyle = s.tipColor;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 3. Confetti (pháo giấy đa sắc rơi chậm rãi, nhẹ nhàng)
    for (let i = 0; i < confetti.length; i++) {
      const c = confetti[i];
      c.swayPhase += 0.015 * dt;
      c.rot += c.rotSpeed * dt;
      c.tilt += c.tiltSpeed * dt;
      c.x += (c.vx + Math.sin(c.swayPhase) * 0.32) * dt;
      c.y += c.vy * dt;

      if (c.y > height + 24) {
        confetti[i] = spawnConfettiPiece(false);
        continue;
      }

      const flipY = Math.cos(c.tilt);
      ctx.save();
      ctx.globalAlpha = c.alpha;
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.scale(1, Math.abs(flipY) < 0.18 ? 0.18 : flipY);
      ctx.fillStyle = c.color;

      if (c.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, c.size * 0.4, 0, Math.PI * 2);
        ctx.fill();
      } else if (c.shape === 'diamond') {
        ctx.beginPath();
        ctx.moveTo(0, -c.size * 0.55);
        ctx.lineTo(c.size * 0.42, 0);
        ctx.lineTo(0, c.size * 0.55);
        ctx.lineTo(-c.size * 0.42, 0);
        ctx.closePath();
        ctx.fill();
      } else if (c.shape === 'triangle') {
        ctx.beginPath();
        ctx.moveTo(0, -c.size * 0.5);
        ctx.lineTo(c.size * 0.45, c.size * 0.45);
        ctx.lineTo(-c.size * 0.45, c.size * 0.45);
        ctx.closePath();
        ctx.fill();
      } else if (c.shape === 'ribbon') {
        ctx.fillRect(-c.size * 0.22, -c.size * 0.72, c.size * 0.44, c.size * 1.44);
      } else {
        ctx.fillRect(-c.size * 0.48, -c.size * 0.28, c.size * 0.96, c.size * 0.56);
      }
      ctx.restore();
    }

    // 4. Mai & Đào (cánh mai vàng, cánh đào hồng, bông mai, bông đào bay nhẹ)
    for (let i = 0; i < blossoms.length; i++) {
      const b = blossoms[i];
      b.swayPhase += 0.011 * dt;
      b.rot += b.rotSpeed * dt;
      b.flutter += b.flutterSpeed * dt;
      b.x += (b.drift + Math.sin(b.swayPhase) * 0.42) * dt;
      b.y += b.vy * dt;

      if (b.y > height + 36 || b.x < -50 || b.x > width + 50) {
        blossoms[i] = spawnBlossom(false);
        continue;
      }

      const sprite = sprites[b.kind];
      const w = (sprite.width / 2) * b.scale;
      const h = (sprite.height / 2) * b.scale;
      const tiltScale = 0.72 + 0.28 * Math.cos(b.flutter);

      ctx.save();
      ctx.globalAlpha = b.alpha;
      ctx.translate(b.x, b.y);
      ctx.rotate(b.rot);
      ctx.scale(1, tiltScale);
      ctx.drawImage(sprite, -w / 2, -h / 2, w, h);
      ctx.restore();
    }

    if (ambient || rockets.length || sparks.length) rafId = requestAnimationFrame(frame);
  }

  resize();
  window.addEventListener('resize', resize, { passive: true });
  if (ambient) {
    setTimeout(() => {
      if (destroyed) return;
      explodeFirework(width * 0.19, height * 0.25, 'blossom');
      explodeFirework(width * 0.81, height * 0.23, 'doubleRing');
    }, 150);
    wake();
  }

  return {
    launchSalvo,
    destroy() {
      destroyed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    },
  };
}
