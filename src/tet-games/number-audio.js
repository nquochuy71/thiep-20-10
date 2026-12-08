import legacyClips from './voice-clips.json';
import chantClips from './voice-clips-v2.json';

const banks = new Map();
const decodedBanks = new Map();
const scheduled = new Set();
let context;
let enabled = false;
let activeCall = '';
let revision = 0;
const rhymeClipIndex = 56;

export function canPlayRoundVoice(round) {
  return round?.voice_enabled === true && round.voice_can_play !== false && round.status !== 'cancelled';
}

export function voiceRevealAt(call) {
  if (!call?.starts_at || !Array.isArray(call.schedule) || !call.schedule.length) return null;
  const catalog = (call.bank === 2 ? chantClips : legacyClips)[call.voice];
  const [clipIndex, offset] = call.schedule.at(-1) ?? [];
  const clip = catalog?.[clipIndex];
  const timestamp = Date.parse(call.starts_at) + Number(offset) + Number(clip?.[1]);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function fetchBank(bank, voice) {
  const key = bank === 'rhyme-so' ? `rhyme-so/${voice}` : `v${bank}/${voice}`;
  if (!banks.has(key)) {
    const loading = fetch(`/loto-voice/${key}.mp3`)
      .then((response) => {
        if (!response.ok) throw new Error('voice_asset_unavailable');
        return response.arrayBuffer();
      })
      .catch((error) => { banks.delete(key); throw error; });
    banks.set(key, loading);
  }
  return banks.get(key);
}

function loadBank(bank, voice) {
  const key = `${bank}/${voice}`;
  const existing = decodedBanks.get(key);
  if (existing) {
    decodedBanks.delete(key);
    decodedBanks.set(key, existing);
    return existing;
  }
  const loading = fetchBank(bank, voice).then((data) => context.decodeAudioData(data.slice(0)));
  decodedBanks.set(key, loading);
  void loading.catch(() => { if (decodedBanks.get(key) === loading) decodedBanks.delete(key); });
  if (decodedBanks.size > 3) decodedBanks.delete(decodedBanks.keys().next().value);
  return loading;
}

export function stopNumberAudio() {
  revision += 1;
  activeCall = '';
  for (const source of scheduled) source.stop();
  scheduled.clear();
}

export async function setNumberAudio(enabledNext, bank = 2) {
  if (!enabledNext) {
    enabled = false;
    stopNumberAudio();
    return false;
  }
  const Audio = window.AudioContext ?? window.webkitAudioContext;
  if (!Audio) throw new Error('voice_not_supported');
  context ??= new Audio();
  await context.resume();
  enabled = context.state === 'running';
  if (!enabled) throw new Error('voice_not_supported');
  const clips = bank === 2 ? chantClips : legacyClips;
  clips.forEach((_, voice) => {
    void fetchBank(bank, voice).catch(() => {});
    if (bank === 2) void fetchBank('rhyme-so', voice).catch(() => {});
  });
  return true;
}

export async function syncNumberAudio(round) {
  const call = round?.voice_call;
  if (!enabled || document.hidden || !canPlayRoundVoice(round) || !call ||
      !['playing', 'finished'].includes(round.status)) {
    if (activeCall) stopNumberAudio();
    return;
  }

  const key = `${round.id}:${call.order}:${call.starts_at}`;
  if (key === activeCall) return;
  stopNumberAudio();
  activeCall = key;
  const version = revision;
  const bank = call.bank === 2 ? 2 : 1;
  const catalog = (bank === 2 ? chantClips : legacyClips)[call.voice];
  const schedule = bank === 2 ? call.schedule : Array.from({ length: call.repeats }, (_, index) => [
    call.number - 1, index * (call.duration_ms + call.gap_ms),
  ]);
  if (!catalog || !schedule?.length) return;

  const startsAt = Date.parse(call.starts_at);
  const clock = round.voiceClock;
  if (!Number.isFinite(startsAt) || !clock ||
      startsAt + schedule.at(-1)[1] + 280 < clock.serverMs) return;

  try {
    const [buffer, rhymeBuffer] = await Promise.all([
      loadBank(bank, call.voice),
      bank === 2 && schedule.some(([index]) => index === rhymeClipIndex)
        ? loadBank('rhyme-so', call.voice)
        : null,
    ]);
    if (version !== revision || context.state !== 'running' || document.hidden) return;

    const nowMs = clock.serverMs + performance.now() - clock.sampleMs;
    const clockNow = context.currentTime;
    for (const [index, cue] of schedule) {
      const delay = startsAt + cue - nowMs;
      const clip = catalog[index];
      if (delay < -280 || !clip) continue;
      const source = context.createBufferSource();
      const isRhyme = rhymeBuffer && index === rhymeClipIndex;
      source.buffer = isRhyme ? rhymeBuffer : buffer;
      source.connect(context.destination);
      source.onended = () => { scheduled.delete(source); source.disconnect(); };
      source.start(clockNow + Math.max(0, delay) / 1000, isRhyme ? 0 : clip[0] / 1000, clip[1] / 1000);
      scheduled.add(source);
    }
  } catch (error) {
    if (version === revision) {
      activeCall = '';
      throw error;
    }
  }
}
