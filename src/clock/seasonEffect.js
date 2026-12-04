export const SEASON_IDS = ['none', 'spring', 'summer', 'autumn', 'winter'];

const TWO_PI = Math.PI * 2;
const SPRITE_SIZE = 96;

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function makeCanvas(w = SPRITE_SIZE, h = SPRITE_SIZE) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function drawRoundedPetalPath(ctx, len, width) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-width, -len * 0.34, -width * 0.92, -len * 0.92, 0, -len);
  ctx.bezierCurveTo(width * 0.92, -len * 0.92, width, -len * 0.34, 0, 0);
  ctx.closePath();
}

function drawNotchedPetalPath(ctx, len, width) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-width * 1.05, -len * 0.32, -width * 0.98, -len * 0.88, -width * 0.22, -len);
  ctx.lineTo(0, -len * 0.85);
  ctx.lineTo(width * 0.22, -len);
  ctx.bezierCurveTo(width * 0.98, -len * 0.88, width * 1.05, -len * 0.32, 0, 0);
  ctx.closePath();
}

function drawBlossomPath(ctx, r, notched) {
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = (i * TWO_PI) / 5 - Math.PI / 2;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const px = -sin;
    const py = cos;
    const w = r * (notched ? 0.44 : 0.42);

    ctx.moveTo(0, 0);
    if (notched) {
      ctx.bezierCurveTo(
        cos * r * 0.32 + px * w,
        sin * r * 0.32 + py * w,
        cos * r * 0.88 + px * w * 0.92,
        sin * r * 0.88 + py * w * 0.92,
        cos * r + px * w * 0.22,
        sin * r + py * w * 0.22
      );
      ctx.lineTo(cos * r * 0.84, sin * r * 0.84);
      ctx.lineTo(cos * r - px * w * 0.22, sin * r - py * w * 0.22);
      ctx.bezierCurveTo(
        cos * r * 0.88 - px * w * 0.92,
        sin * r * 0.88 - py * w * 0.92,
        cos * r * 0.32 - px * w,
        sin * r * 0.32 - py * w,
        0,
        0
      );
    } else {
      ctx.bezierCurveTo(
        cos * r * 0.35 + px * w,
        sin * r * 0.35 + py * w,
        cos * r * 0.94 + px * w * 0.86,
        sin * r * 0.94 + py * w * 0.86,
        cos * r,
        sin * r
      );
      ctx.bezierCurveTo(
        cos * r * 0.94 - px * w * 0.86,
        sin * r * 0.94 - py * w * 0.86,
        cos * r * 0.35 - px * w,
        sin * r * 0.35 - py * w,
        0,
        0
      );
    }
  }
  ctx.closePath();
}

function drawSummerLeafPath(ctx, rx, ry, slender = false) {
  const w = slender ? rx * 0.62 : rx;
  ctx.beginPath();
  ctx.moveTo(0, ry * 0.94);
  ctx.lineTo(0, ry * 0.72);
  ctx.bezierCurveTo(-w * 1.15, ry * 0.35, -w * 0.95, -ry * 0.45, 0, -ry * 0.94);
  ctx.bezierCurveTo(w * 0.95, -ry * 0.45, w * 1.15, ry * 0.35, 0, ry * 0.72);
  ctx.closePath();
}

function drawCanadianMaplePath(ctx, r) {
  // Hình lá phong Canada cân đối 5 thùy nhọn + cuống ngắn
  const pts = [
    [0, 0.98],
    [-0.03, 0.56],
    [-0.42, 0.62],
    [-0.36, 0.42],
    [-0.86, 0.24],
    [-0.72, 0.08],
    [-0.95, -0.14],
    [-0.64, -0.22],
    [-0.68, -0.44],
    [-0.34, -0.32],
    [-0.4, -0.74],
    [-0.18, -0.66],
    [0, -0.96],
    [0.18, -0.66],
    [0.4, -0.74],
    [0.34, -0.32],
    [0.68, -0.44],
    [0.64, -0.22],
    [0.95, -0.14],
    [0.72, 0.08],
    [0.86, 0.24],
    [0.36, 0.42],
    [0.42, 0.62],
    [0.03, 0.56],
  ];
  ctx.beginPath();
  ctx.moveTo(pts[0][0] * r, pts[0][1] * r);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i][0] * r, pts[i][1] * r);
  }
  ctx.closePath();
}

function renderLiquidGlassSprite(drawPath, drawDetails, palette, digitFrost, isDark) {
  const canvas = makeCanvas();
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const half = SPRITE_SIZE / 2;
  const r = SPRITE_SIZE * 0.36;
  const frost = clamp(digitFrost, 0, 1);

  // Đồng bộ dải độ đục với công thức kính chữ số (--digit-frost)
  const topA = (isDark ? 0.38 : 0.46) + frost * 0.48;
  const midA = (isDark ? 0.16 : 0.22) + frost * 0.58;
  const botA = (isDark ? 0.28 : 0.38) + frost * 0.52;

  ctx.save();
  ctx.translate(half, half);

  // 1. Đổ bóng tách lớp kính dịu nhẹ
  ctx.save();
  ctx.shadowColor = isDark ? 'rgba(15, 23, 42, 0.3)' : 'rgba(15, 23, 42, 0.16)';
  ctx.shadowBlur = 7;
  ctx.shadowOffsetY = 3;
  drawPath(ctx, r);
  const bodyGrad = ctx.createLinearGradient(-r * 0.9, -r * 0.95, r * 0.85, r * 0.95);
  bodyGrad.addColorStop(0, `rgba(${palette.topRgb}, ${topA.toFixed(3)})`);
  bodyGrad.addColorStop(0.48, `rgba(${palette.midRgb}, ${midA.toFixed(3)})`);
  bodyGrad.addColorStop(1, `rgba(${palette.botRgb}, ${botA.toFixed(3)})`);
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  ctx.restore();

  // 2. Lớp vệt sáng khúc xạ lỏng bên trong đường bao
  ctx.save();
  drawPath(ctx, r);
  ctx.clip();

  const sheenGrad = ctx.createLinearGradient(-r, -r, r, r);
  sheenGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.5 + frost * 0.36).toFixed(3)})`);
  sheenGrad.addColorStop(0.32, 'rgba(255, 255, 255, 0.12)');
  sheenGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
  sheenGrad.addColorStop(0.84, 'rgba(255, 255, 255, 0)');
  sheenGrad.addColorStop(1, `rgba(255, 255, 255, ${(0.22 + frost * 0.24).toFixed(3)})`);
  ctx.fillStyle = sheenGrad;
  ctx.fillRect(-half, -half, SPRITE_SIZE, SPRITE_SIZE);

  // Chi tiết gân lá / nhị hoa kính mờ bên trong
  if (drawDetails) {
    drawDetails(ctx, r, frost, isDark);
  }
  ctx.restore();

  // 3. Viền mép cắt pha lê sáng
  drawPath(ctx, r);
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = isDark
    ? `rgba(255, 255, 255, ${(0.56 + frost * 0.3).toFixed(3)})`
    : palette.lightRim;
  ctx.stroke();

  ctx.restore();
  return canvas;
}

function buildSnowflakeCrystalSprite(digitFrost, isDark) {
  const canvas = makeCanvas();
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const half = SPRITE_SIZE / 2;
  const r = SPRITE_SIZE * 0.36;
  const frost = clamp(digitFrost, 0, 1);
  const strokeAlpha = (isDark ? 0.44 : 0.54) + frost * 0.46;
  const coreRgb = isDark ? '240, 249, 255' : '148, 197, 245';

  ctx.save();
  ctx.translate(half, half);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = isDark ? 'rgba(255, 255, 255, 0.35)' : 'rgba(15, 23, 42, 0.2)';
  ctx.shadowBlur = 5;
  ctx.strokeStyle = `rgba(${coreRgb}, ${strokeAlpha.toFixed(3)})`;

  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 3);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r);
    ctx.stroke();

    // Nhánh tinh thể 2 tầng
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(-r * 0.22, -r * 0.56);
    ctx.lineTo(0, -r * 0.38);
    ctx.lineTo(r * 0.22, -r * 0.56);
    ctx.moveTo(-r * 0.16, -r * 0.82);
    ctx.lineTo(0, -r * 0.68);
    ctx.lineTo(r * 0.16, -r * 0.82);
    ctx.stroke();
    ctx.restore();
  }

  // Tâm lục giác pha lê
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.16, 0, TWO_PI);
  ctx.fillStyle = `rgba(255, 255, 255, ${(0.5 + frost * 0.42).toFixed(3)})`;
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.85)' : 'rgba(100,145,205,0.75)';
  ctx.stroke();

  ctx.restore();
  return canvas;
}

function buildSpritesForSeason(season, digitFrost, isDark) {
  if (season === 'spring') {
    const maiPalette = {
      topRgb: '255, 250, 210',
      midRgb: isDark ? '253, 224, 118' : '250, 204, 65',
      botRgb: isDark ? '254, 240, 165' : '245, 185, 45',
      lightRim: 'rgba(217, 152, 16, 0.65)',
    };
    const daoPalette = {
      topRgb: '255, 240, 246',
      midRgb: isDark ? '253, 186, 212' : '249, 148, 188',
      botRgb: isDark ? '255, 214, 232' : '244, 114, 162',
      lightRim: 'rgba(219, 86, 138, 0.6)',
    };
    const drawStamen = (color) => (ctx, r, frost) => {
      const a = 0.45 + frost * 0.4;
      ctx.strokeStyle = `rgba(${color}, ${a.toFixed(2)})`;
      ctx.fillStyle = `rgba(${color}, ${a.toFixed(2)})`;
      ctx.lineWidth = 1.1;
      for (let i = 0; i < 6; i++) {
        const ang = (i * TWO_PI) / 6;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(ang) * r * 0.24, Math.sin(ang) * r * 0.24);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(Math.cos(ang) * r * 0.26, Math.sin(ang) * r * 0.26, 1.5, 0, TWO_PI);
        ctx.fill();
      }
    };

    return [
      {
        canvas: renderLiquidGlassSprite(
          (ctx, r) => drawBlossomPath(ctx, r * 0.96, false),
          drawStamen('245, 178, 35'),
          maiPalette,
          digitFrost,
          isDark
        ),
        minSize: 22,
        maxSize: 34,
        flutter: false,
      },
      {
        canvas: renderLiquidGlassSprite(
          (ctx, r) => drawBlossomPath(ctx, r * 0.96, true),
          drawStamen('244, 114, 162'),
          daoPalette,
          digitFrost,
          isDark
        ),
        minSize: 22,
        maxSize: 34,
        flutter: false,
      },
      {
        canvas: renderLiquidGlassSprite(
          (ctx, r) => {
            ctx.save();
            ctx.translate(0, r * 0.48);
            drawRoundedPetalPath(ctx, r * 1.18, r * 0.56);
            ctx.restore();
          },
          null,
          maiPalette,
          digitFrost,
          isDark
        ),
        minSize: 14,
        maxSize: 22,
        flutter: true,
      },
      {
        canvas: renderLiquidGlassSprite(
          (ctx, r) => {
            ctx.save();
            ctx.translate(0, r * 0.48);
            drawNotchedPetalPath(ctx, r * 1.18, r * 0.56);
            ctx.restore();
          },
          null,
          daoPalette,
          digitFrost,
          isDark
        ),
        minSize: 14,
        maxSize: 22,
        flutter: true,
      },
    ];
  }

  if (season === 'summer') {
    const jadePalette = {
      topRgb: '220, 252, 234',
      midRgb: isDark ? '134, 239, 172' : '74, 222, 128',
      botRgb: isDark ? '187, 247, 208' : '34, 197, 94',
      lightRim: 'rgba(21, 158, 72, 0.58)',
    };
    const mintPalette = {
      topRgb: '224, 249, 244',
      midRgb: isDark ? '110, 231, 196' : '45, 212, 168',
      botRgb: isDark ? '167, 243, 222' : '20, 184, 140',
      lightRim: 'rgba(13, 148, 120, 0.58)',
    };
    const drawLeafVeins = (ctx, r, frost) => {
      ctx.strokeStyle = `rgba(255, 255, 255, ${(0.36 + frost * 0.3).toFixed(2)})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(0, r * 0.72);
      ctx.lineTo(0, -r * 0.78);
      for (const yOff of [0.22, -0.1, -0.4]) {
        ctx.moveTo(0, r * yOff);
        ctx.lineTo(-r * 0.28, r * (yOff - 0.18));
        ctx.moveTo(0, r * yOff);
        ctx.lineTo(r * 0.28, r * (yOff - 0.18));
      }
      ctx.stroke();
    };

    return [
      {
        canvas: renderLiquidGlassSprite(
          (ctx, r) => drawSummerLeafPath(ctx, r * 0.56, r * 0.96, false),
          drawLeafVeins,
          jadePalette,
          digitFrost,
          isDark
        ),
        minSize: 22,
        maxSize: 34,
        flutter: true,
      },
      {
        canvas: renderLiquidGlassSprite(
          (ctx, r) => drawSummerLeafPath(ctx, r * 0.52, r * 1.0, true),
          drawLeafVeins,
          mintPalette,
          digitFrost,
          isDark
        ),
        minSize: 20,
        maxSize: 32,
        flutter: true,
      },
    ];
  }

  if (season === 'autumn') {
    const autumnPalettes = [
      {
        topRgb: '255, 236, 214',
        midRgb: isDark ? '251, 146, 86' : '234, 88, 32',
        botRgb: isDark ? '253, 186, 116' : '245, 130, 32',
        lightRim: 'rgba(194, 65, 12, 0.62)',
      },
      {
        topRgb: '255, 228, 232',
        midRgb: isDark ? '248, 113, 133' : '225, 45, 72',
        botRgb: isDark ? '253, 164, 175' : '244, 63, 94',
        lightRim: 'rgba(190, 18, 60, 0.62)',
      },
      {
        topRgb: '254, 246, 210',
        midRgb: isDark ? '252, 211, 77' : '234, 179, 8',
        botRgb: isDark ? '253, 224, 118' : '217, 119, 6',
        lightRim: 'rgba(180, 83, 9, 0.62)',
      },
    ];
    const drawMapleVeins = (ctx, r, frost) => {
      ctx.strokeStyle = `rgba(255, 255, 255, ${(0.34 + frost * 0.3).toFixed(2)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, r * 0.56);
      ctx.lineTo(0, -r * 0.82);
      ctx.moveTo(0, r * 0.35);
      ctx.lineTo(-r * 0.66, -r * 0.14);
      ctx.moveTo(0, r * 0.35);
      ctx.lineTo(r * 0.66, -r * 0.14);
      ctx.moveTo(0, r * 0.44);
      ctx.lineTo(-r * 0.54, r * 0.34);
      ctx.moveTo(0, r * 0.44);
      ctx.lineTo(r * 0.54, r * 0.34);
      ctx.stroke();
    };

    return autumnPalettes.map((palette) => ({
      canvas: renderLiquidGlassSprite(
        (ctx, r) => drawCanadianMaplePath(ctx, r * 1.04),
        drawMapleVeins,
        palette,
        digitFrost,
        isDark
      ),
      minSize: 26,
      maxSize: 40,
      flutter: true,
    }));
  }

  if (season === 'winter') {
    const iceOrbPalette = {
      topRgb: '255, 255, 255',
      midRgb: isDark ? '224, 242, 254' : '165, 210, 252',
      botRgb: isDark ? '240, 249, 255' : '125, 186, 246',
      lightRim: 'rgba(100, 152, 216, 0.68)',
    };
    return [
      {
        canvas: buildSnowflakeCrystalSprite(digitFrost, isDark),
        minSize: 20,
        maxSize: 32,
        flutter: false,
      },
      {
        canvas: renderLiquidGlassSprite(
          (ctx, r) => {
            ctx.beginPath();
            ctx.arc(0, 0, r * 0.62, 0, TWO_PI);
            ctx.closePath();
          },
          null,
          iceOrbPalette,
          digitFrost,
          isDark
        ),
        minSize: 10,
        maxSize: 18,
        flutter: false,
      },
    ];
  }

  return [];
}

export function createSeasonEffect(canvasEl) {
  const ctx = canvasEl?.getContext('2d');
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  let activeSeason = 'none';
  let themeState = { digitFrost: 0.2, isDark: true };
  let lastThemeKey = '';
  let sprites = [];
  let particles = [];
  let width = 0;
  let height = 0;
  let dpr = 1;
  let rafId = null;
  let lastTimeMs = 0;
  let spawnCarry = 0;

  // Trạng thái luồng gió & các xoáy gió cuốn tròn họa tiết
  const windState = {
    active: false,
    dir: 1, // 1: Trái -> Phải, -1: Phải -> Trái
    elapsed: 0,
    duration: 5.4,
    vortices: [],
    ribbons: [],
  };

  function getWindEnvelope(u) {
    if (u <= 0 || u >= 1) return 0;
    return Math.sin(Math.PI * Math.pow(u, 0.72));
  }

  function triggerWind(direction = 1) {
    if (reducedMotionQuery.matches || !width || !height) return;
    const dir = direction >= 0 ? 1 : -1;
    windState.active = true;
    windState.dir = dir;
    windState.elapsed = 0;

    const travelSpeed = (width * 1.28) / windState.duration;
    windState.vortices = [
      {
        x: dir > 0 ? -width * 0.1 : width * 1.1,
        y: height * (0.28 + Math.random() * 0.14),
        baseY: height * (0.28 + Math.random() * 0.14),
        vx: dir * travelSpeed,
        radius: Math.min(280, Math.max(175, width * 0.22)),
        swirlSign: dir,
        waveAmp: 26,
        waveFreq: 1.5,
        phase: 0,
      },
      {
        x: dir > 0 ? -width * 0.26 : width * 1.26,
        y: height * (0.6 + Math.random() * 0.14),
        baseY: height * (0.6 + Math.random() * 0.14),
        vx: dir * travelSpeed * 1.08,
        radius: Math.min(260, Math.max(165, width * 0.2)),
        swirlSign: -dir,
        waveAmp: 22,
        waveFreq: 1.75,
        phase: Math.PI * 0.75,
      },
    ];

    // 3 dải xoáy khí mỏng trong suốt uốn nhẹ cuốn tròn theo gió
    windState.ribbons = [0.28, 0.52, 0.74].map((yRatio, idx) => ({
      yRatio,
      amp: 28 + idx * 10,
      loopRadius: 24 + idx * 8,
      loopCenterT: 0.42 + (idx % 2) * 0.18,
      phase: idx * 1.3,
      width: 1.35 + (idx === 1 ? 0.35 : 0),
    }));
  }

  function drawWindSwirlRibbons(windEnv) {
    if (!windState.ribbons.length || windEnv <= 0.02) return;
    const u = windState.elapsed / windState.duration;
    const dir = windState.dir;
    const baseAlpha = (themeState.isDark ? 0.15 : 0.11) * windEnv;

    for (const rb of windState.ribbons) {
      const spanStart = clamp(u * 1.35 - 0.35, 0, 1);
      const spanEnd = clamp(u * 1.35, 0, 1);
      if (spanEnd <= spanStart + 0.01) continue;

      const steps = 42;
      const pts = [];
      for (let s = 0; s <= steps; s++) {
        const t = spanStart + ((spanEnd - spanStart) * s) / steps;
        const baseX = dir > 0 ? width * (-0.06 + t * 1.12) : width * (1.06 - t * 1.12);
        const baseY =
          height * rb.yRatio +
          Math.sin(t * Math.PI * 2.2 + rb.phase) * rb.amp;

        // Vòng xoáy tròn nhẹ quanh tâm quỹ đạo của dải gió
        const distT = (t - rb.loopCenterT) / 0.13;
        const loopWeight = Math.exp(-distT * distT);
        const loopAngle = distT * Math.PI * 1.65 * dir;
        const px = baseX + Math.sin(loopAngle) * rb.loopRadius * loopWeight;
        const py = baseY + (1 - Math.cos(loopAngle)) * rb.loopRadius * 0.75 * loopWeight;
        pts.push([px, py]);
      }

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = rb.width;
      const first = pts[0];
      const last = pts[pts.length - 1];
      const grad = ctx.createLinearGradient(first[0], first[1], last[0], last[1]);
      const colorRgb = themeState.isDark ? '255, 255, 255' : '125, 165, 212';
      grad.addColorStop(0, `rgba(${colorRgb}, 0)`);
      grad.addColorStop(0.45, `rgba(${colorRgb}, ${baseAlpha.toFixed(3)})`);
      grad.addColorStop(0.85, `rgba(${colorRgb}, ${(baseAlpha * 1.15).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${colorRgb}, 0)`);
      ctx.strokeStyle = grad;

      ctx.beginPath();
      ctx.moveTo(first[0], first[1]);
      for (let k = 1; k < pts.length; k++) {
        ctx.lineTo(pts[k][0], pts[k][1]);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  function resize() {
    if (!canvasEl || !ctx) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvasEl.width = Math.max(1, Math.floor(width * dpr));
    canvasEl.height = Math.max(1, Math.floor(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function rebuildSpritesIfNeeded(force = false) {
    if (activeSeason === 'none') {
      sprites = [];
      return;
    }
    const frostBucket = Math.round(clamp(themeState.digitFrost, 0, 1) * 25);
    const key = `${activeSeason}|${frostBucket}|${themeState.isDark ? 1 : 0}`;
    if (!force && key === lastThemeKey) return;
    lastThemeKey = key;
    sprites = buildSpritesForSeason(activeSeason, themeState.digitFrost, themeState.isDark);
  }

  function createParticle(startY = null, windEnv = 0) {
    if (!sprites.length || !width) return null;
    const spec = sprites[Math.floor(Math.random() * sprites.length)];
    const size = (spec.minSize + Math.random() * (spec.maxSize - spec.minSize)) * 1.32;
    const isWinter = activeSeason === 'winter';

    let x = Math.random() * (width + 40) - 20;
    let y = startY !== null ? startY : -size - Math.random() * 24;

    // Khi đang có gió thổi mạnh, bổ sung một phần họa tiết từ mép đón gió
    if (startY === null && windEnv > 0.18 && Math.random() < 0.36) {
      x = windState.dir > 0 ? -size - Math.random() * 20 : width + size + Math.random() * 20;
      y = Math.random() * height * 0.78;
    }

    return {
      spec,
      size,
      x,
      y,
      vy: (isWinter ? 58 : 74) + Math.random() * (isWinter ? 46 : 56),
      vxBase: (Math.random() - 0.5) * (isWinter ? 18 : 26),
      windBias: 0.78 + Math.random() * 0.48,
      swayAmp: (isWinter ? 18 : 26) + Math.random() * 24,
      swayFreq: 0.8 + Math.random() * 1.1,
      swayPhase: Math.random() * TWO_PI,
      angle: Math.random() * TWO_PI,
      spin: (Math.random() - 0.5) * (isWinter ? 0.65 : 1.05),
      flutterPhase: Math.random() * TWO_PI,
      flutterSpeed: 1.5 + Math.random() * 1.8,
      age: startY !== null ? 0.8 + Math.random() * 1.2 : 0,
      opacity: 0.72 + Math.random() * 0.28,
    };
  }

  function seedInitialParticles() {
    particles = [];
    if (!sprites.length || !width || !height) return;
    // Khởi tạo sẵn một lượt rơi nhẹ ở phần trên màn hình khi vừa chọn mùa (-20% số lượng)
    const initialCount = width < 600 ? 14 : 22;
    for (let i = 0; i < initialCount; i++) {
      const p = createParticle(Math.random() * height * 0.72);
      if (p) particles.push(p);
    }
  }

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastTimeMs = 0;
    spawnCarry = 0;
  }

  function renderFrame(nowMs) {
    if (!ctx || activeSeason === 'none') {
      stopLoop();
      return;
    }

    if (!lastTimeMs) lastTimeMs = nowMs;
    const dt = Math.min(0.05, Math.max(0, (nowMs - lastTimeMs) / 1000));
    lastTimeMs = nowMs;

    let windEnv = 0;
    if (windState.active && !reducedMotionQuery.matches) {
      windState.elapsed += dt;
      if (windState.elapsed >= windState.duration) {
        windState.active = false;
        windState.vortices = [];
        windState.ribbons = [];
      } else {
        windEnv = getWindEnvelope(windState.elapsed / windState.duration);
        for (const v of windState.vortices) {
          v.x += v.vx * dt;
          v.phase += v.waveFreq * dt;
          v.y = v.baseY + Math.sin(v.phase) * v.waveAmp;
        }
      }
    }

    const spawnRate = width < 600 ? 8.8 : 12; // Giảm 20% mật độ so với 11-15/giây trước đó
    if (!reducedMotionQuery.matches) {
      spawnCarry += dt * spawnRate;
      while (spawnCarry >= 1) {
        spawnCarry -= 1;
        if (particles.length < 152) {
          const p = createParticle(null, windEnv);
          if (p) particles.push(p);
        }
      }
    }

    ctx.clearRect(0, 0, width, height);

    if (windEnv > 0.01) {
      drawWindSwirlRibbons(windEnv);
    }

    const fadeZoneTop = 36;
    const fadeZoneBottom = Math.max(80, height * 0.14);

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];

      if (!reducedMotionQuery.matches) {
        p.age += dt;

        let windVx = 0;
        let windVy = 0;
        let windSpin = 0;
        if (windEnv > 0.001) {
          windVx = windState.dir * (165 * windEnv * p.windBias);
          windVy = -26 * windEnv * p.windBias;
          windSpin = windState.dir * 1.35 * windEnv;

          for (const v of windState.vortices) {
            const dx = p.x - v.x;
            const dy = p.y - v.y;
            const distSq = dx * dx + dy * dy;
            const rSq = v.radius * v.radius;
            if (distSq > 4 && distSq < rSq) {
              const dist = Math.sqrt(distSq);
              const falloff = 1 - dist / v.radius;
              const strength = falloff * falloff * windEnv;
              const tx = -dy / dist;
              const ty = dx / dist;
              const swirlSpeed = 235 * strength * v.swirlSign;
              const radialSpeed = 48 * strength * (dist > v.radius * 0.35 ? -1 : 0.45);
              windVx += tx * swirlSpeed + (dx / dist) * radialSpeed;
              windVy += ty * swirlSpeed + (dy / dist) * radialSpeed;
              windSpin += v.swirlSign * 2.4 * strength;
            }
          }
        }

        p.y += (p.vy + windVy) * dt;
        p.x += (p.vxBase + Math.sin(p.age * p.swayFreq + p.swayPhase) * p.swayAmp + windVx) * dt;
        p.angle += (p.spin + windSpin) * dt;
        p.flutterPhase += (p.flutterSpeed + windEnv * 1.4) * dt;
      }

      if (p.y > height + p.size * 1.5 || p.x < -140 || p.x > width + 140) {
        particles.splice(i, 1);
        continue;
      }

      let alpha = p.opacity;
      if (p.age < 0.45) alpha *= p.age / 0.45;
      if (p.y < fadeZoneTop) alpha *= clamp((p.y + p.size) / (fadeZoneTop + p.size), 0, 1);
      if (p.y > height - fadeZoneBottom) {
        alpha *= clamp((height - p.y) / fadeZoneBottom, 0, 1);
      }

      if (alpha <= 0.01) continue;

      const scaleX = p.spec.flutter ? 0.58 + 0.42 * Math.abs(Math.cos(p.flutterPhase)) : 1;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.scale(scaleX, 1);
      ctx.drawImage(p.spec.canvas, -p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    }

    if (!reducedMotionQuery.matches) {
      rafId = requestAnimationFrame(renderFrame);
    } else {
      rafId = null;
    }
  }

  function startLoopIfNeeded() {
    if (activeSeason === 'none' || !ctx) {
      if (ctx) ctx.clearRect(0, 0, width, height);
      stopLoop();
      return;
    }
    if (rafId === null) {
      lastTimeMs = 0;
      rafId = requestAnimationFrame(renderFrame);
    }
  }

  function setSeason(nextSeason) {
    const normalized = SEASON_IDS.includes(nextSeason) ? nextSeason : 'none';
    if (normalized === activeSeason && (normalized === 'none' || sprites.length)) return;
    const wasEmpty = particles.length === 0;
    activeSeason = normalized;
    lastThemeKey = '';
    rebuildSpritesIfNeeded(true);
    if (activeSeason === 'none') {
      particles = [];
      stopLoop();
      if (ctx) ctx.clearRect(0, 0, width, height);
    } else {
      // Nếu đang chuyển mùa trực tiếp theo chu kỳ thì giữ hạt cũ rơi hết màn hình rồi hòa dần sang mùa mới
      if (wasEmpty) {
        seedInitialParticles();
      }
      startLoopIfNeeded();
    }
  }

  function setTheme({ digitFrost, isDark }) {
    themeState = {
      digitFrost: Number.isFinite(digitFrost) ? digitFrost : themeState.digitFrost,
      isDark: Boolean(isDark),
    };
    rebuildSpritesIfNeeded(false);
    if (reducedMotionQuery.matches && activeSeason !== 'none') {
      startLoopIfNeeded();
    }
  }

  resize();
  window.addEventListener('resize', resize, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && activeSeason !== 'none') {
      lastTimeMs = 0;
      startLoopIfNeeded();
    }
  });

  return {
    setSeason,
    setTheme,
    triggerWind,
  };
}
