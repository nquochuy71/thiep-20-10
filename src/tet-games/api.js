import { bounded } from './network.js';
import { supabase } from '../../utils/supabase.ts';
import { voiceRevealAt } from './number-audio.js';

export { supabase };

function value(result) {
  if (result.error) throw result.error;
  return result.data;
}

export async function loadAccount(userId) {
  const [profile, games] = await Promise.all([
    bounded(supabase.from('profiles').select('id, username, display_name, role, is_active').eq('id', userId).maybeSingle()),
    bounded(supabase.from('games').select('id, code, name, status').order('sort_order')),
  ]);
  return { profile: value(profile), games: value(games) };
}

async function rpc(name, args) {
  return value(await bounded(supabase.rpc(name, args)));
}

export async function loadRound({ catalog }) {
  const requestedAt = performance.now();
  const { round, permission, live, ticket, covers, participants, presence } =
    await rpc('tet_loto_snapshot', { p_catalog: catalog });
  const sampleMs = (requestedAt + performance.now()) / 2;
  if (!round || !live) return {
    round: null, permission, covers: [], board: [], unselectedCount: 0,
    waitingHints: [], ticket: null, roster: presence?.players ?? [], selectedCount: 0,
  };
  const { waiting_hints: waitingHints, server_now: serverNow, ...progress } = live;
  if (progress.voice_call) progress.voice_call = { ...progress.voice_call, reveal_at: voiceRevealAt(progress.voice_call) };
  const voiceClock = serverNow ? { serverMs: Date.parse(serverNow), sampleMs } : null;
  return { round: { ...round, ...progress, voiceClock }, permission, covers: covers ?? [], waitingHints: waitingHints ?? [], ticket,
    board: participants?.holders ?? [], unselectedCount: participants?.unselected_count ?? 0,
    roster: presence?.players ?? [], selectedCount: presence?.selected_count ?? 0 };
}

export const revokeParticipantTicket = (roundId, selectionId) => rpc('admin_revoke_loto_ticket', {
  p_session_id: roundId, p_selection_id: selectionId,
});

export const loadHistory = () => rpc('loto_recent_history');

export const changeTicket = (roundId, ticketId) => rpc('loto_change_ticket', { p_session_id: roundId, p_ticket_id: ticketId });
export const releaseTicket = (roundId, ticketId) => rpc('loto_release_ticket', { p_session_id: roundId, p_ticket_id: ticketId });
export const markCell = (selectionId, number, marked) => rpc('loto_set_mark', {
  p_session_ticket_id: selectionId, p_number: number, p_marked: marked,
});
export const setMarkMode = (selectionId, mode) => rpc('loto_set_mark_mode', {
  p_session_ticket_id: selectionId, p_mark_mode: mode,
});
export const createRound = (title, drawInterval, stopOnWin, voice) => rpc('admin_create_loto_chant_round', {
  p_title: title, p_draw_interval_ms: drawInterval, p_auto_stop_on_kinh: stopOnWin,
  p_voice_enabled: voice.enabled, p_voice_admin_only: voice.adminOnly, p_voice_script: voice.script,
});
export const setVoiceAudience = (roundId, adminOnly) => rpc('admin_set_loto_voice_audience', {
  p_session_id: roundId, p_voice_admin_only: adminOnly,
});
export const saveRoundVoice = (roundId, voice) => rpc('admin_configure_loto_chant', {
  p_session_id: roundId, p_voice_enabled: voice.enabled, p_voice_script: voice.script,
  p_draw_interval_ms: voice.enabled ? null : voice.speed,
});
export const setBackgroundMusic = (roundId, enabled) => rpc('admin_set_loto_background_music', {
  p_session_id: roundId, p_enabled: enabled,
});
export const setBackgroundMusicVolume = (roundId, volume) => rpc('admin_set_loto_background_volume', {
  p_session_id: roundId, p_volume: volume,
});
export const roundAction = (roundId, action, drawInterval = null) => rpc('admin_control_loto_session', {
  p_session_id: roundId, p_action: action, p_draw_interval_ms: drawInterval,
});
export const drawNumber = (roundId) => rpc('loto_draw_next_number', { p_session_id: roundId, p_force: true });
async function sendLive(body) {
  const result = await supabase.functions.invoke('loto-live', { body });
  if (result.error?.context instanceof Response) {
    const details = await result.error.context.json().catch(() => ({}));
    throw new Error(details.error || 'broadcast_failed');
  }
  return value(result);
}

export const sendReaction = (roundId, index) => sendLive({ action: 'reaction', roundId: Number(roundId), index });
export const announce = (roundId, message) => sendLive({ action: 'announcement', roundId: Number(roundId), message });
