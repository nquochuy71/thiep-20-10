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
