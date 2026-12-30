import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMark, beforeReveal, revealDelay, cellClass, matchesMarks } from '../src/tet-games/marks.js';

test('independent marks can complete in either order without losing a number', () => {
  for (const order of [[8,41],[41,8]]) {
    const selection = {marked_numbers:[12,41]};
    for (const number of order) applyMark(selection,number,number === 8);
    applyMark(selection,8,true);
    assert.deepEqual(selection.marked_numbers,[12,8]);
  }
});

test('manual hints and blind mode distinguish a marked number from the last call', () => {
  assert.match(cellClass('manual',false,true,false), /callable/);
  assert.doesNotMatch(cellClass('blind',false,true,false), /callable/);
  assert.match(cellClass('blind',false,true,true), /callable latest-cell/);
  assert.doesNotMatch(cellClass('blind',true,true,true), /callable|latest-cell/);
  assert.match(cellClass('manual',true,true,true), /marked latest-cell/);
  assert.doesNotMatch(cellClass('auto',false,true,false), /callable/);
});

test('Realtime skips local echoes and refreshes on other players, devices or round events', () => {
  const ticket = {id:4, mark_mode:'manual', marked_numbers:[12,41]};
  const pending = new Map([[8,true],[41,false]]);
  assert.ok(matchesMarks(ticket,pending,{...ticket,marked_numbers:[8,12]}));
  assert.ok(matchesMarks(ticket,new Map(),{...ticket,marked_numbers:[41,12]}));
  for (const change of [{id:3},{mark_mode:'blind'},{marked_numbers:[12,25]},{is_kinh:true},
    {is_waiting:true},{reactions_used:1},{marked_numbers:null}]) {
    assert.ok(!matchesMarks(ticket,pending,{...ticket,...change}));
  }
  assert.ok(!matchesMarks(null,pending,ticket));
});

test('the spoken draw uses the server clock and conceals marks, winners and the latest number together', () => {
  const round = { id: 7, total_drawn: 2, drawn_numbers: [1, 3], last_drawn_number: 3,
    voice_call: { reveal_at: new Date(2400).toISOString() }, voiceClock: { serverMs: 2000, sampleMs: 80 },
    winner_summary: [{ ticket_id: 1 }] };
  const ticket = { selection: { id: 1, marked_numbers: [1,3], is_kinh: true, kinh_rows: [{}] } };
  assert.equal(revealDelay(round, 180), 300);
  assert.equal(revealDelay(round, 480), 0);
  assert.equal(revealDelay({ ...round, voiceClock: null }), 0);
  const view = beforeReveal({ round, ticket });
  assert.deepEqual(view.round.drawn_numbers, [1]);
  assert.equal(view.round.total_drawn, 1);
  assert.equal(view.round.last_drawn_number, 1);
  assert.deepEqual(view.round.winner_summary, []);
  assert.deepEqual(view.ticket.selection.kinh_rows, []);
  assert.deepEqual(view.ticket.selection.marked_numbers, [1]);
  assert.deepEqual(ticket.selection.marked_numbers, [1,3]);
  assert.equal(beforeReveal({ round, ticket }, { round: {id: 6}, ticket }).ticket.selection.is_kinh, false);
});
