import { supabase } from '../../utils/supabase.ts';

export { supabase };

function value(result) {
  if (result.error) throw result.error;
  return result.data;
}

export async function signIn(username, password) {
  return value(await supabase.auth.signInWithPassword({ email: `${username}@tet.local`, password })).session;
}

export async function loadAccount(userId) {
  const [profile, games] = await Promise.all([
    supabase.from('profiles').select('id, username, display_name, role, is_active').eq('id', userId).maybeSingle(),
    supabase.from('games').select('id, code, name, status').order('sort_order'),
  ]);
  return { profile: value(profile), games: value(games) };
}

async function rpc(name, args) {
  return value(await supabase.rpc(name, args));
}

export async function loadRound({ isAdmin, profileId, gameId, previousRound }) {
  const [roundsResult, permissionResult] = await Promise.all([
    supabase.from('loto_sessions')
      .select('id, session_code, title, status, draw_interval_ms, auto_draw_enabled, allow_multiple_winners, total_drawn, drawn_numbers, last_drawn_number, winner_summary')
      .order('id', { ascending: false }).limit(24),
    isAdmin || gameId == null ? null : supabase.from('user_game_permissions')
      .select('can_access, can_pick_ticket').eq('user_id', profileId).eq('game_id', gameId).maybeSingle(),
  ]);
  const rounds = value(roundsResult);
  const permission = isAdmin ? null : (permissionResult && value(permissionResult))
    ?? { can_access: false, can_pick_ticket: false };
  const active = rounds.find((round) => round.status === 'playing' || round.status === 'paused');
  const round = isAdmin
    ? active ?? rounds.find((item) => item.status === 'waiting') ?? rounds[0]
    : rounds.find((item) => item.id === previousRound && ['playing', 'paused', 'waiting'].includes(item.status))
      ?? active ?? rounds.find((item) => item.status === 'waiting') ?? rounds[0];

  if (!round) return { round: null, permission, covers: [], board: [], waitingHints: [], ticket: null };

  const args = { p_session_id: round.id };
  const [covers, board, live] = await Promise.all([
    isAdmin ? [] : rpc('loto_ticket_catalog', args),
    isAdmin ? rpc('loto_board', args) : [],
    rpc('loto_live_status', args),
  ]);
  const mine = covers.find((cover) => cover.is_mine);
  const ticket = mine ? await rpc('loto_ticket_detail', { ...args, p_ticket_id: mine.ticket_id }) : null;
  if (!live) return { round: null, permission, covers: [], board: [], waitingHints: [], ticket: null };
  const { waiting_hints: waitingHints, ...progress } = live;
  return { round: { ...round, ...progress }, permission, covers, board, waitingHints, ticket };
}

export async function loadPlayers(gameId) {
  const [profiles, permissions] = await Promise.all([
    supabase.from('profiles').select('id, username, display_name, is_active').eq('role', 'player').order('username'),
    supabase.from('user_game_permissions').select('user_id, can_access, can_pick_ticket').eq('game_id', gameId),
  ]);
  const byUser = new Map(value(permissions).map((item) => [item.user_id, item]));
  return value(profiles).map((profile) => ({ ...profile,
    can_access: byUser.get(profile.id)?.can_access ?? false,
    can_pick_ticket: byUser.get(profile.id)?.can_pick_ticket ?? false,
  }));
}

export async function createPlayer(account) {
  const result = await supabase.functions.invoke('admin-create-tet-player', { body: account });
  if (result.error?.context instanceof Response) {
    const details = await result.error.context.json().catch(() => ({}));
    throw new Error(details.error || 'account_creation_failed');
  }
  return value(result);
}

export const changeTicket = (roundId, ticketId) => rpc('loto_change_ticket', { p_session_id: roundId, p_ticket_id: ticketId });
export const releaseTicket = (roundId, ticketId) => rpc('loto_release_ticket', { p_session_id: roundId, p_ticket_id: ticketId });
export const markCell = (selectionId, number, marked) => rpc('loto_set_mark', {
  p_session_ticket_id: selectionId, p_number: number, p_marked: marked,
});
export const setMarkMode = (selectionId, mode) => rpc('loto_set_mark_mode', {
  p_session_ticket_id: selectionId, p_mark_mode: mode,
});
export const createRound = (title, drawInterval, stopOnWin) => rpc('admin_create_loto_session', {
  p_title: title, p_draw_interval_ms: drawInterval, p_auto_stop_on_kinh: stopOnWin,
});
export const roundAction = (roundId, action, drawInterval = null) => rpc('admin_control_loto_session', {
  p_session_id: roundId, p_action: action, p_draw_interval_ms: drawInterval,
});
export const drawNumber = (roundId) => rpc('loto_draw_next_number', { p_session_id: roundId, p_force: true });
export const setPlayerPermission = (playerId, canAccess, canPick) => rpc('admin_set_user_game_permission', {
  p_user_id: playerId, p_game_code: 'loto_60', p_can_access: canAccess, p_can_pick_ticket: canPick,
});
export const setPlayerActive = (playerId, active) => rpc('admin_set_player_active', {
  p_user_id: playerId, p_is_active: active,
});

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
