export const TRANSITION_LIST = [
  { id: 'fade', label: 'Mờ dần (Fade)' },
  { id: 'slide-left', label: 'Trượt ngang (Push)' },
  { id: 'float-up', label: 'Trôi nổi lên (Float)' },
  { id: 'wipe-right', label: 'Quét lụa ngang (Wipe)' },
  { id: 'circle-bloom', label: 'Cuộn tròn (Circle)' },
  { id: 'wheel-sweep', label: 'Xoay vòng (Wheel)' },
  { id: 'zoom-drift', label: 'Thu phóng êm (Zoom)' },
  { id: 'split-open', label: 'Tách đôi (Split)' },
  { id: 'swivel-glide', label: 'Xoay 3D nhẹ (Swivel)' },
  { id: 'curtain-blur', label: 'Sương tan (Blur)' },
];

const VALID_TRANSITIONS = new Set(TRANSITION_LIST.map((item) => item.id));
const MAX_CACHE_SIZE = 5;
const MAX_RENDER_W = 1920;
const MAX_RENDER_H = 1200;
const TRANSITION_TIMEOUT_MS = 2050;
const BRIGHTNESS_SYNC_DELAY_MS = 650;

function sampleImageBrightness(img) {
  try {
    const sample = document.createElement('canvas');
    sample.width = 16;
    sample.height = 16;
    const ctx = sample.getContext('2d');
    if (!ctx) return true;
    ctx.drawImage(img, 0, 0, 16, 16);
    const px = ctx.getImageData(0, 0, 16, 16).data;
    let lumSum = 0;
    for (let i = 0; i < px.length; i += 4) {
      lumSum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    }
    return lumSum / (px.length / 4) < 145;
  } catch {
    return true;
  }
}

function optimizeImageForGpu(img, fallbackUrl) {
  const nw = img.naturalWidth || img.width;
  const nh = img.naturalHeight || img.height;
  if (!nw || !nh || (nw <= MAX_RENDER_W && nh <= MAX_RENDER_H)) {
    return Promise.resolve({ renderUrl: fallbackUrl, isObjectUrl: false });
  }

  const ratio = Math.min(MAX_RENDER_W / nw, MAX_RENDER_H / nh);
  const w = Math.max(1, Math.round(nw * ratio));
  const h = Math.max(1, Math.round(nh * ratio));

  try {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return Promise.resolve({ renderUrl: fallbackUrl, isObjectUrl: false });

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);

    return new Promise((resolve) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve({ renderUrl: fallbackUrl, isObjectUrl: false });
            return;
          }
          const objectUrl = URL.createObjectURL(blob);
          const warmImg = new Image();
          warmImg.decoding = 'sync';
          warmImg.onload = () => {
            if (typeof warmImg.decode === 'function') {
              warmImg.decode()
                .then(() => resolve({ renderUrl: objectUrl, isObjectUrl: true }))
                .catch(() => resolve({ renderUrl: objectUrl, isObjectUrl: true }));
            } else {
              resolve({ renderUrl: objectUrl, isObjectUrl: true });
            }
          };
          warmImg.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            resolve({ renderUrl: fallbackUrl, isObjectUrl: false });
          };
          warmImg.src = objectUrl;
        },
        'image/jpeg',
        0.91
      );
    });
  } catch {
    return Promise.resolve({ renderUrl: fallbackUrl, isObjectUrl: false });
  }
}

function waitNextFrame() {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

export function createBgSlideshow({ bgLayer, wallpapers, onBrightnessResolved, onSlideChange }) {
  const cache = new Map();
  let activeSlideEl = null;
  let activeIndex = null;
  let activeUrl = null;
  let lastSlot = null;
  let manualOffset = 0;
  let autoCursor = -1;
  let transitionToken = 0;
  let cleanupTimers = [];

  function clearCleanupTimers() {
    for (const id of cleanupTimers) clearTimeout(id);
    cleanupTimers = [];
  }

  function getMountedSlideSrcs() {
    const urls = new Set();
    bgLayer.querySelectorAll('.bg-slide').forEach((el) => {
      if (el.src) urls.add(el.src);
    });
    return urls;
  }

  function evictCacheIfNeeded(keepUrls) {
    if (cache.size <= MAX_CACHE_SIZE) return;
    const mounted = getMountedSlideSrcs();
    for (const [key, entry] of cache.entries()) {
      if (cache.size <= MAX_CACHE_SIZE) break;
      if (!keepUrls.has(key) && (!entry.renderUrl || !mounted.has(entry.renderUrl))) {
        if (entry.isObjectUrl && entry.renderUrl) {
          URL.revokeObjectURL(entry.renderUrl);
        }
        cache.delete(key);
      }
    }
  }

  function preloadUrl(url, keepUrls = new Set()) {
    if (!url) return Promise.resolve({ url: '', renderUrl: '', isDark: true, ok: false });
    const existing = cache.get(url);
    if (existing) {
      cache.delete(url);
      cache.set(url, existing);
      return existing.promise;
    }

    const entry = { url, renderUrl: url, isObjectUrl: false, isDark: true, promise: null };
    entry.promise = new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';

      const finalize = async (ok) => {
        if (!ok) {
          resolve({ url, renderUrl: url, isDark: true, ok: false });
          return;
        }
        entry.isDark = sampleImageBrightness(img);
        const opt = await optimizeImageForGpu(img, url);
        entry.renderUrl = opt.renderUrl;
        entry.isObjectUrl = opt.isObjectUrl;
        resolve({ url, renderUrl: entry.renderUrl, isDark: entry.isDark, ok: true });
      };

      img.onload = () => {
        if (typeof img.decode === 'function') {
          img.decode().then(() => finalize(true)).catch(() => finalize(true));
        } else {
          finalize(true);
        }
      };

      img.onerror = () => finalize(false);
      img.src = url;
    });

    cache.set(url, entry);
    evictCacheIfNeeded(keepUrls);
    return entry.promise;
  }

  function pickTransitionId(mode) {
    if (mode !== 'auto' && VALID_TRANSITIONS.has(mode)) {
      return mode;
    }
    autoCursor = (autoCursor + 1) % TRANSITION_LIST.length;
    return TRANSITION_LIST[autoCursor].id;
  }

  function removeStaleSlides(exceptEl) {
    bgLayer.querySelectorAll('.bg-slide').forEach((el) => {
      if (el !== exceptEl) el.remove();
    });
  }

  async function showIndex(targetIndex, transitionMode, animate) {
    if (!wallpapers.length) return;
    const total = wallpapers.length;
    const normalizedIdx = ((targetIndex % total) + total) % total;
    const nextUrl = wallpapers[normalizedIdx];
    const nextPreloadIdx = (normalizedIdx + 1) % total;
    const nextPreloadUrl = wallpapers[nextPreloadIdx];

    if (normalizedIdx === activeIndex && activeSlideEl && activeSlideEl.parentElement === bgLayer) {
      preloadUrl(nextPreloadUrl, new Set([nextUrl, nextPreloadUrl]));
      return;
    }

    const token = ++transitionToken;
    const keep = new Set([activeUrl, nextUrl, nextPreloadUrl].filter(Boolean));
    const result = await preloadUrl(nextUrl, keep);
    if (token !== transitionToken || !result.ok) return;

    const incomingEl = document.createElement('img');
    incomingEl.className = 'bg-slide is-staged';
    incomingEl.alt = '';
    incomingEl.draggable = false;
    incomingEl.decoding = 'sync';
    incomingEl.src = result.renderUrl;

    if (typeof incomingEl.decode === 'function') {
      try {
        await incomingEl.decode();
      } catch {
        // Proceed cleanly even if decode rejects
      }
    }
    if (token !== transitionToken) return;

    const prevSlideEl = activeSlideEl;
    const txId = animate && prevSlideEl ? pickTransitionId(transitionMode) : null;

    if (txId) {
      clearCleanupTimers();
      removeStaleSlides(prevSlideEl);

      // Gắn trước ở trạng thái chờ để GPU nạp bitmap hoàn chỉnh, tránh giật khung hình đầu
      bgLayer.appendChild(incomingEl);
      await waitNextFrame();
      if (token !== transitionToken) {
        incomingEl.remove();
        return;
      }

      prevSlideEl.className = `bg-slide tx-${txId} is-exiting`;
      incomingEl.className = `bg-slide tx-${txId} is-entering`;

      activeSlideEl = incomingEl;
      activeIndex = normalizedIdx;
      activeUrl = nextUrl;

      const finishExit = () => {
        if (prevSlideEl.parentElement === bgLayer && prevSlideEl !== activeSlideEl) {
          prevSlideEl.remove();
        }
      };

      const finishEnter = () => {
        if (incomingEl === activeSlideEl) {
          incomingEl.className = 'bg-slide';
        }
      };

      prevSlideEl.addEventListener('animationend', finishExit, { once: true });
      incomingEl.addEventListener('animationend', finishEnter, { once: true });

      cleanupTimers.push(setTimeout(finishExit, TRANSITION_TIMEOUT_MS));
      cleanupTimers.push(setTimeout(finishEnter, TRANSITION_TIMEOUT_MS));
      cleanupTimers.push(
        setTimeout(() => {
          if (token === transitionToken) onBrightnessResolved?.(result.isDark);
        }, BRIGHTNESS_SYNC_DELAY_MS)
      );
    } else {
      clearCleanupTimers();
      removeStaleSlides(null);
      incomingEl.className = 'bg-slide';
      bgLayer.appendChild(incomingEl);

      activeSlideEl = incomingEl;
      activeIndex = normalizedIdx;
      activeUrl = nextUrl;

      onBrightnessResolved?.(result.isDark);
    }

    onSlideChange?.(normalizedIdx, total, txId);
    preloadUrl(nextPreloadUrl, new Set([nextUrl, nextPreloadUrl]));
  }

  function syncToSlot(slot, transitionMode, animate = true) {
    if (!wallpapers.length) return;
    const changed = lastSlot !== null && slot !== lastSlot;
    lastSlot = slot;
    const targetIdx = slot + manualOffset;
    showIndex(targetIdx, transitionMode, animate && changed);
  }

  function ensureIndex(fallbackIndex, transitionMode) {
    if (!wallpapers.length) return;
    lastSlot = null;
    if (activeIndex !== null && activeSlideEl && activeSlideEl.parentElement === bgLayer) {
      return;
    }
    showIndex(fallbackIndex || 0, transitionMode, false);
  }

  function nextNow(transitionMode) {
    if (!wallpapers.length) return;
    const nextIdx = activeIndex !== null ? activeIndex + 1 : 0;
    if (lastSlot !== null) {
      manualOffset = nextIdx - lastSlot;
    }
    showIndex(nextIdx, transitionMode, true);
  }

  function clear() {
    transitionToken += 1;
    clearCleanupTimers();
    removeStaleSlides(null);
    activeSlideEl = null;
    activeIndex = null;
    activeUrl = null;
    lastSlot = null;
  }

  return {
    syncToSlot,
    ensureIndex,
    nextNow,
    clear,
    getTotal: () => wallpapers.length,
  };
}
