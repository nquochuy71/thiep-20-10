import test from 'node:test';
import assert from 'node:assert/strict';
import { bounded } from '../src/tet-games/network.js';

test('a stalled request is aborted once without retrying a possible write', async () => {
  let sent = 0;
  const operation = {
    abortSignal(signal) {
      sent++;
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once:true });
      });
    },
  };
  await assert.rejects(bounded(operation, 5), { name:'AbortError' });
  assert.equal(sent, 1);
});

test('completing a request cancels its timeout', async () => {
  const signal = await bounded({ abortSignal: value => value }, 5);
  await new Promise(resolve => setTimeout(resolve, 12));
  assert.equal(signal.aborted, false);
});
