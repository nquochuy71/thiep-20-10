import test from 'node:test';
import assert from 'node:assert/strict';
import { motionSettings, spinMotion, spinProgress } from '../src/wheel/motion.js';

test('templates created before timing settings use the defaults', () => {
  assert.deepEqual(motionSettings({}), {duration:5,speed:1});
  assert.deepEqual(motionSettings({duration:0,speed:2.1}), {duration:5,speed:1});
  assert.deepEqual(motionSettings({duration:30,speed:0.5}), {duration:30,speed:0.5});
});

test('motion advances smoothly and stops at the server deadline', () => {
  assert.equal(spinProgress(-1),0);
  assert.equal(spinProgress(0),0);
  for (let i=1;i<=1000;i++) {
    const step = spinProgress(i/1000) - spinProgress((i-1)/1000);
    assert.ok(step>0 && step<0.002);
  }
  assert.equal(spinProgress(1),1);
  assert.equal(spinProgress(2),1);
});

test('every winner stays centered for all wheel sizes and timing extremes', () => {
  for (let size=2;size<=100;size++) {
    const labels = Array(size);
    for (let winner=0;winner<size;winner++) {
      for (const duration of [3,5,30]) {
        for (const speed of [0.5,1,1.5,2,2.5,3]) {
          const {durationMs,stopDegrees} = spinMotion({duration,speed,labels,winner});
          const aligned = stopDegrees/360 + winner/size;
          assert.ok(Math.abs(aligned - Math.round(aligned)) < 1e-10);
          assert.equal(durationMs,1000*duration);
          assert.ok(Math.abs(stopDegrees/360-duration*speed) <= 0.50000001);
        }
      }
    }
  }
});
