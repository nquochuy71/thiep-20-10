import test from 'node:test';
import assert from 'node:assert/strict';
import { beats, bySuit, cardName, combination, selection, turnDeadline } from '../src/tien-len/game.js';

const canBeat = (a,b)=>beats(combination(a),combination(b));

test('52 distinct card labels, with 3 spades lowest and 2 hearts highest', () => {
  const deck = Array.from({length:52},(_,i)=>i);
  assert.equal(new Set(deck.map(id=>cardName(id))).size,52);
  assert.equal(cardName(0),'3 bích');
  assert.equal(cardName(51),'2 cơ');
  assert.deepEqual([51,9,44,0,3].sort(bySuit),[0,44,9,3,51]);
  for (const x of deck) for (const y of deck) assert.equal(canBeat([x],[y]),x>y);
});

test('65 cards, goat is strongest within the rank and 2 goat is highest', () => {
  const deck = Array.from({length:65},(_,i)=>i);
  assert.equal(new Set(deck.map(id=>cardName(id,5))).size,65);
  assert.equal(cardName(0,5),'3 bích');
  assert.equal(cardName(4,5),'3 dê');
  assert.equal(cardName(63,5),'2 cơ');
  assert.equal(cardName(64,5),'2 dê');
  assert.deepEqual([64,3,14,30,62,51,4].sort((a,b)=>bySuit(a,b,5)),[30,51,62,3,4,14,64]);
  const moves = deck.map(x=>combination([x],5));
  for (const x of deck) for (const y of deck) assert.equal(beats(moves[x],moves[y]),x>y);
  assert.equal(combination([65],5),null);
  assert.equal(combination([0,1,2,3,4],4),null);
  assert.equal(combination([49,54,59],5).kind,'Sảnh');
  assert.equal(combination([54,59,64],5),null);
  assert.equal(combination([0,4,5,9,10,14],5).kind,'Đôi thông');
  assert.equal(combination([53,54,58,59,63,64],5),null);
});

test('five of a kind beats bombs and up to three twos, but cannot beat arbitrary cards', () => {
  const c = ids=>combination(ids,5);
  const five = c([0,1,2,3,4]);
  assert.equal(five.label,'Ngũ quý 3');
  assert.equal(c([0,1,2,3,3]),null);
  for (const cards of [[64],[63,64],[60,62,64],[20,21,22,23],[10,11,15,16,20,21,25,26]])
    assert.ok(beats(five,c(cards)));
  assert.ok(!beats(five,c([59])));
  assert.ok(!beats(c([0,1,2,3]),c([59])));
  assert.ok(!beats(c([60,61,62,63]),five));
  assert.ok(beats(c([5,6,7,8,9]),five));
  assert.ok(!beats(five,c([5,6,7,8,9])));
  const room = {me:4,turn:4,capacity:5,opening:true,pile:[]};
  assert.ok(selection([0,1,2,3,4],room).valid);
  assert.ok(!selection([4],room).valid);
  assert.ok(selection([64],{...room,opening:false,pile:[63]}).valid);
});

test('classifies unsorted groups and rejects gaps, 2 in runs, repeats and invalid cards', () => {
  for (const bad of [[],[4,4],[-1],[52],[null],[3,5,6],[0,4,12],[40,44,48],
    [0,1,4,5,6,8],[40,41,44,45,48,49]]) assert.equal(combination(bad),null);
  assert.equal(combination([50,48,49]).kind,'Sám');
  assert.equal(combination([4,6,7,5]).kind,'Tứ quý');
  assert.equal(combination([43,36,45]).label,'Sảnh 3 lá');
  assert.equal(combination([9,5,0,6,8,3]).label,'3 đôi thông');
  assert.equal(canBeat([9,15,18],[3,6,10]),true);
  assert.equal(canBeat([9,15,18,23],[3,6,10]),false);
  assert.equal(canBeat([0,3],[1,2]),true);
});

test('bomb rules match table rules and compare same-length runs by highest card', () => {
  const three = [0,1,4,5,8,9];
  const four = [...three,12,13];
  const quad = [4,5,6,7];
  assert.ok(canBeat(three,[51]));
  assert.ok(!canBeat(three,[48,49]));
  assert.ok(canBeat([0,1,5,6,8,10],three));
  assert.ok(canBeat(quad,[49,50]));
  assert.ok(canBeat(quad,three));
  assert.ok(canBeat(four,quad));
  assert.ok(!canBeat(quad,four));
  assert.ok(!canBeat(four,[48,49,50]));
  assert.ok(!canBeat(quad,[47]));
});

test('opening, preselection and passing are reflected in action availability', () => {
  const state = {me:0,turn:0,opening:true,pile:[],passed:[],places:[],hint:[0]};
  assert.equal(selection([1],state).valid,false);
  assert.equal(selection([1,0],state).valid,true);
  state.turn = 2;
  assert.equal(selection([0],state).valid,false);
  state.turn = 0;
  state.opening = false;
  state.pile = [3];
  assert.equal(selection([0],state).valid,false);
  assert.equal(selection([4],state).valid,true);
  state.turn = 1;
  state.passed = [0];
  assert.match(selection([],state).message,/bỏ lượt/);
});

test('time left accounts for transit, repeated snapshots and a new turn', () => {
  const room = { id:1, phase:'playing', revision:2, ms:60000 };
  const end = turnDeadline(room,null,0,0,200);
  assert.equal(end,60100);
  assert.equal(turnDeadline({...room,ms:59000},room,end,1000,1400), end);
  assert.equal(turnDeadline({...room,revision:3},room,end,2000,2200),62100);
  assert.equal(turnDeadline({...room,ms:5},room,end,59900,60000),60000);
  assert.equal(turnDeadline(null,room,end,59900,60000),0);
});
