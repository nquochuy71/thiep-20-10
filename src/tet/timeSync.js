import { getCountdownSnapshot } from './lunar.js';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 4000;

function parseIsoWithMicros(iso) {
  if (typeof iso !== 'string' || !iso.trim()) return NaN;
  const normalized = iso.replace(/(\.\d{3})\d+/, '$1');
  return Date.parse(normalized);
}

async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const t0 = performance.now();
  try {
    const res = await fetch(url, {
      ...options,
      cache: 'no-store',
      signal: controller.signal,
    });
    const t1 = performance.now();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return { res, rttMs: t1 - t0, perfAtReceive: t1 };
  } finally {
    clearTimeout(timer);
  }
}

async function probeTimeNow() {
  const { res, rttMs, perfAtReceive } = await fetchWithTimeout(
    'https://time.now/developer/api/timezone/Asia/Ho_Chi_Minh'
  );
  const data = await res.json();
  let epochMs = parseIsoWithMicros(data.utc_datetime);
  if (!Number.isFinite(epochMs)) epochMs = parseIsoWithMicros(data.datetime);
  if (!Number.isFinite(epochMs) && Number.isFinite(data.unixtime)) {
    epochMs = data.unixtime * 1000;
  }
  if (!Number.isFinite(epochMs)) throw new Error('Invalid time.now payload');
  return {
    id: 'time-now',
    label: 'Time.now API',
    authoritative: true,
    epochMs: epochMs + rttMs / 2,
    rttMs,
    perfAtReceive,
  };
}

async function probeTimeApiIo() {
  const { res, rttMs, perfAtReceive } = await fetchWithTimeout(
    'https://timeapi.io/api/Time/current/zone?timeZone=Asia/Ho_Chi_Minh'
  );
  const data = await res.json();
  if (
    typeof data.year !== 'number' ||
    typeof data.month !== 'number' ||
    typeof data.day !== 'number' ||
    typeof data.hour !== 'number' ||
    typeof data.minute !== 'number' ||
    typeof data.seconds !== 'number'
  ) {
    throw new Error('Invalid timeapi.io payload');
  }
  const epochMs =
    Date.UTC(
      data.year,
      data.month - 1,
      data.day,
      data.hour,
      data.minute,
      data.seconds,
      data.milliSeconds || 0
    ) - VN_OFFSET_MS;
  return {
    id: 'timeapi-io',
    label: 'TimeAPI.io',
    authoritative: true,
    epochMs: epochMs + rttMs / 2,
    rttMs,
    perfAtReceive,
  };
}

async function probeTimeApiWorld() {
  const { res, rttMs, perfAtReceive } = await fetchWithTimeout(
    'https://timeapi.world/api/timezone/Asia/Ho_Chi_Minh'
  );
  const data = await res.json();
  let epochMs = parseIsoWithMicros(data.utc_datetime);
  if (!Number.isFinite(epochMs)) epochMs = parseIsoWithMicros(data.datetime);
  if (!Number.isFinite(epochMs) && Number.isFinite(data.unixtime)) {
    epochMs = data.unixtime * 1000;
  }
  if (!Number.isFinite(epochMs)) throw new Error('Invalid timeapi.world payload');
  return {
    id: 'timeapi-world',
    label: 'TimeAPI.world',
    authoritative: true,
    epochMs: epochMs + rttMs / 2,
    rttMs,
    perfAtReceive,
  };
}

async function probeBackendApi() {
  const { res, rttMs, perfAtReceive } = await fetchWithTimeout('/api/time');
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('Non-JSON /api/time response');
  }
  const data = await res.json();
  if (!data?.ok || !Number.isFinite(data.serverEpochMs)) {
    throw new Error('Invalid /api/time payload');
  }
  const isVercel = data.source === 'vercel-api';
  return {
    id: data.source || 'server-api',
    label: isVercel ? 'Vercel Server API (/api/time)' : 'Local API (/api/time)',
    authoritative: isVercel,
    epochMs: data.serverEpochMs + rttMs / 2,
    rttMs,
    perfAtReceive,
    serverSnapshot: data,
  };
}

export function createTimeSyncService() {
  const initialPerf = performance.now();
  const state = {
    status: 'syncing', // 'syncing' | 'synced' | 'partial' | 'offline'
    sourceLabel: 'Đang xác thực API...',
    sourceId: 'pending',
    rttMs: null,
    deviceDriftMs: 0,
    serverConfirmed: false,
    serverPayload: null,
    lastSyncedAtEpochMs: null,
    anchorEpochMs: Date.now(),
    anchorPerfMs: initialPerf,
    checkedProviders: [],
  };

  let inFlightPromise = null;

  function getNowEpochMs() {
    return Math.round(state.anchorEpochMs + (performance.now() - state.anchorPerfMs));
  }

  async function sync() {
    if (inFlightPromise) return inFlightPromise;

    state.status = 'syncing';
    inFlightPromise = (async () => {
      const isLocalHost =
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1' ||
        window.location.hostname === '';

      const results = await Promise.allSettled([
        probeBackendApi(),
        probeTimeNow(),
        probeTimeApiIo(),
        probeTimeApiWorld(),
      ]);

      const backendResult = results[0].status === 'fulfilled' ? results[0].value : null;
      const externalResults = results
        .slice(1)
        .filter((r) => r.status === 'fulfilled')
        .map((r) => r.value)
        .sort((a, b) => a.rttMs - b.rttMs);

      const allSuccess = [...(backendResult ? [backendResult] : []), ...externalResults];
      state.checkedProviders = allSuccess.map((r) => ({
        id: r.id,
        label: r.label,
        rttMs: Math.round(r.rttMs),
      }));

      let chosen = null;
      if (isLocalHost) {
        // Locally, external internet API catches wrong OS clocks; fallback to local /api/time.
        chosen = externalResults[0] || backendResult;
      } else {
        // In production (Vercel), prefer fastest authoritative source (Vercel server API or external time API).
        const authoritative = allSuccess.filter((r) => r.authoritative).sort((a, b) => a.rttMs - b.rttMs);
        chosen = authoritative[0] || allSuccess[0];
      }

      if (chosen) {
        state.anchorEpochMs = chosen.epochMs;
        state.anchorPerfMs = chosen.perfAtReceive;
        state.sourceId = chosen.id;
        state.sourceLabel = chosen.label;
        state.rttMs = Math.round(chosen.rttMs);
        state.deviceDriftMs = Math.round(chosen.epochMs - Date.now());
        state.lastSyncedAtEpochMs = Math.round(chosen.epochMs);

        if (backendResult?.serverSnapshot) {
          const clientSnap = getCountdownSnapshot(chosen.epochMs);
          const srv = backendResult.serverSnapshot;
          state.serverConfirmed =
            srv.solar?.targetDateStr === clientSnap.solar.targetDateStr &&
            srv.lunar?.targetDateStr === clientSnap.lunar.targetDateStr;
          state.serverPayload = srv;
        } else {
          state.serverConfirmed = false;
          state.serverPayload = null;
        }

        state.status = chosen.authoritative ? 'synced' : 'partial';
      } else {
        state.anchorEpochMs = Date.now();
        state.anchorPerfMs = performance.now();
        state.sourceId = 'device-fallback';
        state.sourceLabel = 'Đồng hồ thiết bị (Offline)';
        state.rttMs = null;
        state.deviceDriftMs = 0;
        state.serverConfirmed = false;
        state.status = 'offline';
      }

      inFlightPromise = null;
      return getSnapshot();
    })();

    return inFlightPromise;
  }

  function getSnapshot() {
    const nowEpochMs = getNowEpochMs();
    return {
      sync: {
        status: state.status,
        sourceId: state.sourceId,
        sourceLabel: state.sourceLabel,
        rttMs: state.rttMs,
        deviceDriftMs: state.deviceDriftMs,
        serverConfirmed: state.serverConfirmed,
        lastSyncedAtEpochMs: state.lastSyncedAtEpochMs,
        checkedProviders: state.checkedProviders,
      },
      countdown: getCountdownSnapshot(nowEpochMs),
    };
  }

  return {
    sync,
    getNowEpochMs,
    getSnapshot,
  };
}
