import { receiptBalance, bonusTime } from '../src/rut-tham/game.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { netLabel, nextAction, prizeTitle } from '../src/rut-tham/game.js';

test('one action to finish viewing the prize before another paid draw', () => {
  const wallet = {fee:5, balance:5, can_bonus:false};
  assert.equal(nextAction(wallet, true),'again');
  assert.equal(nextAction(wallet, false),'draw');
  wallet.balance = 4;
  assert.equal(nextAction(wallet, false),'wait');
  wallet.can_bonus = true;
  assert.equal(nextAction(wallet, true),'again');
  assert.equal(nextAction(wallet, false),'bonus');
});

test('show the actual net change for every tier and for free top-ups', () => {
  const values = [[1,'−4 xu'],[2,'−3 xu'],[5,'Hòa vốn'],[10,'+5 xu'],[20,'+15 xu'],[50,'+45 xu']];
  for (const [reward,label] of values) assert.equal(netLabel({reward,fee:5}),label);
  assert.equal(netLabel({fee:0,reward:15}),'+15 xu');
  assert.equal(prizeTitle({fee:0,reward:15}),'Quà tiếp sức');
});

test('receipt shows the change for this operation even if another tab has since played', () => {
  assert.equal(receiptBalance({balance:55,reward:10,fee:5}), 'Số dư lượt này · 50 → 55 xu');
  assert.equal(receiptBalance({balance:15,reward:15,fee:0}), 'Số dư lượt này · 0 → 15 xu');
  assert.equal(bonusTime(3600001), 'Quà tiếp sức sau 1 giờ 1 phút');
  assert.equal(bonusTime(1), 'Quà tiếp sức sau 1 phút');
});
