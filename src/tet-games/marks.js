// Merge only the touched number. Parallel calls may complete in either order.
export function applyMark(selection, number, value) {
  const marks = new Set(selection.marked_numbers);
  if (value) marks.add(number);
  else marks.delete(number);
  selection.marked_numbers = [...marks];
}

export function cellClass(mode, marked, called, latest) {
  const hint = !marked && (mode === 'manual' && called || mode === 'blind' && latest);
  return 'ticket-cell filled' + (marked ? ' marked' : '') + (hint ? ' callable' : '')
    + (latest && (mode !== 'blind' || !marked) ? ' latest-cell' : '');
}

// Ignore only echoes of our own manual marks. Other devices can change the ticket.
export function matchesMarks(selection, pending, row) {
  if (!selection || row?.id !== selection.id || row.mark_mode !== selection.mark_mode
      || !['manual','blind'].includes(row.mark_mode) || !Array.isArray(row.marked_numbers)) return false;
  for (const key of ['ticket_id','user_id','session_id','is_kinh','is_waiting','reactions_used']) {
    if (row[key] !== selection[key]) return false;
  }
  const local = new Set(selection.marked_numbers);
  const remote = new Set(row.marked_numbers);
  for (const n of pending.keys()) {
    local.delete(n);
    remote.delete(n);
  }
  return local.size === remote.size && [...local].every(n => remote.has(n));
}

// The server records the draw before the last voice clip has finished.
export function revealDelay(round, sample = performance.now()) {
  const clock = round?.voiceClock;
  if (!clock || !round.drawn_numbers?.length) return 0;
  const delay = Date.parse(round.voice_call?.reveal_at) - clock.serverMs - (sample - clock.sampleMs);
  return delay > 0 && delay < 120000 ? delay : 0;
}

export function beforeReveal(state, previous) {
  const { round, ticket } = state;
  const drawn = round.drawn_numbers.slice(0, -1);
  const prior = previous?.round?.id === round.id && previous.round.total_drawn === drawn.length ? previous : null;
  const selection = ticket?.selection;
  const old = prior?.ticket?.selection;
  const same = !!old && old.id === selection?.id;
  return {
    ...state,
    round: { ...round, calling: true, drawn_numbers: drawn, last_drawn_number: drawn.at(-1) ?? null,
      total_drawn: drawn.length, winner_summary: prior?.round.winner_summary ?? [] },
    ticket: selection ? { ...ticket, selection: { ...selection,
      marked_numbers: (selection.marked_numbers ?? []).filter(n => n !== round.last_drawn_number),
      is_kinh: same && old.is_kinh, kinh_rows: same ? old.kinh_rows : [], is_waiting: same && old.is_waiting,
    } } : ticket,
  };
}
