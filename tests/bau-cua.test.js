import { adjustStake } from '../src/bau-cua/game.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { empty, practice, shakeSolo, nextSolo, roll, score } from '../src/bau-cua/game.js';

test('each match pays once and absent symbols cost their stake', () => {
  assert.equal(score([0,5,0,0,0,0], [2,2,3]), 10);
  assert.equal(score([5,0,1,0,0,9], [6,6,6]), 21);
  assert.equal(score([5,0,0,3,0,0], [2,5,6]), -8);
  assert.equal(score(empty(), [1,1,1]), 0);
});

test('the random draw skips the four values that would bias the dice', t => {
  const bytes = [252,253,254,255,0,251,8];
  t.mock.method(globalThis.crypto, 'getRandomValues', buffer => {
    assert.ok(bytes.length);
    buffer[0] = bytes.shift();
    return buffer;
  });
  assert.deepEqual(roll(), [1,6,3]);
});

test('solo rounds keep the last eight outcomes and replenish only an empty balance', () => {
  let state = practice();
  assert.equal(state.points,100);
  const stake = [1,1,1,1,1,1];
  for (let n=1; n<=10; n++) {
    const done = shakeSolo(state,stake,300);
    assert.equal(done.reveal,4300);
    assert.equal(done.points,state.points+score(stake,done.faces));
    assert.equal(done.history.length,Math.min(n,8));
    assert.deepEqual(done.history[0],done.faces);
    state = nextSolo(done);
    assert.equal(state.round,n+1);
    assert.equal(state.points,done.points);
    assert.deepEqual(state.stake,empty());
    assert.equal(state.faces,null);
  }
  assert.equal(nextSolo({...state,points:0}).points,20);
});

test('adjust one animal without changing other stakes or undo history', () => {
  const draft = [5,10,0,0,0,0];
  assert.deepEqual(adjustStake(draft,0,-20,15),[0,10,0,0,0,0]);
  assert.deepEqual(adjustStake(draft,1,-1,15),[5,9,0,0,0,0]);
  assert.equal(adjustStake(draft,2,1,15),null);
  assert.equal(adjustStake([95,0,0,0,0,0],0,10,200),null);
  assert.deepEqual(draft,[5,10,0,0,0,0]);
});
