import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANIMAL_SPECIES,
  clampAimDirection,
  countRemainingBySpecies,
  createLassoState,
  createSafariArena,
  generateAnimals,
  getPlayerPost,
  MATCH_MS,
  pullLasso,
  rankPlayers,
  releaseLasso,
  SPECIES_BY_ID,
  stepAnimals,
  stepLassos,
  throwLasso,
  TOTAL_ANIMALS,
} from '../src/bat-dong-vat/engine.js';

test('exact 10 species spec: counts=68, pulls/points match hierarchy, speeds decrease monotonically', () => {
  assert.equal(MATCH_MS, 120_000);
  assert.equal(ANIMAL_SPECIES.length, 10);
  assert.equal(TOTAL_ANIMALS, 68);

  const expected = [
    ['elephant', 1, 50, 50],
    ['rhino', 1, 45, 45],
    ['hippo', 2, 40, 40],
    ['tiger', 4, 30, 30],
    ['lion', 4, 30, 30],
    ['bear', 5, 25, 25],
    ['buffalo', 6, 20, 20],
    ['cow', 10, 15, 15],
    ['pig', 15, 10, 10],
    ['chicken', 20, 5, 5],
  ];
  expected.forEach(([id, count, pulls, points], i) => {
    const sp = ANIMAL_SPECIES[i];
    assert.equal(sp.id, id);
    assert.equal(sp.count, count);
    assert.equal(sp.pulls, pulls);
    assert.equal(sp.points, points);
    if (i > 0) {
      assert.ok(ANIMAL_SPECIES[i - 1].speed > sp.speed, `speed must decrease from ${ANIMAL_SPECIES[i - 1].id} to ${sp.id}`);
    }
  });
});

test('68 deterministic animals roam continuously inside meadow across 2P, 3P, 4P arenas', () => {
  for (const cap of [2, 3, 4]) {
    const arena = createSafariArena(cap);
    assert.equal(arena.posts.length, cap);
    const a1 = generateAnimals(arena, 777);
    const a2 = generateAnimals(arena, 777);
    assert.equal(a1.length, 68);
    assert.deepEqual(a1, a2);
    for (let step = 0; step < 30; step++) {
      stepAnimals(arena, a1, 1 / 60);
    }
    for (const a of a1) {
      const dist = Math.hypot(a.x, a.y);
      assert.ok(dist <= arena.meadowRadius - a.radius, `animal ${a.species} stayed inside meadow fence`);
    }
  }
});

test('lasso hooks aimed animal, requires exact taps to auto-reel & score, decreases species count, and supports release', () => {
  const arena = createSafariArena(2);
  const post0 = getPlayerPost(arena, 0);
  const animals = generateAnimals(arena, 42);
  const chicken = animals.find((a) => a.species === 'chicken');
  assert.ok(chicken);

  // Place chicken directly ahead of player 0
  chicken.x = post0.x + post0.inward.x * 180;
  chicken.y = post0.y + post0.inward.y * 180;
  // Move other animals out of the direct line so our throw cleanly hooks this chicken
  for (const other of animals) {
    if (other.id !== chicken.id) {
      other.x = 320;
      other.y = 0;
    }
  }

  const lasso = createLassoState(arena, 0);
  const lassos = new Map([[0, lasso]]);
  assert.equal(throwLasso(arena, lasso, post0.inward.x, post0.inward.y), true);
  assert.equal(lasso.state, 'throwing');

  // Step until lasso hooks the chicken
  let hooked = false;
  for (let i = 0; i < 40; i++) {
    const evs = stepLassos(arena, lassos, animals, 1 / 60, i / 60);
    if (evs.some((e) => e.type === 'hook' && e.animalId === chicken.id)) {
      hooked = true;
      break;
    }
  }
  assert.equal(hooked, true);
  assert.equal(lasso.state, 'hooked');
  assert.equal(lasso.pullsNeeded, SPECIES_BY_ID.get('chicken').pulls);

  // Test release button frees the animal back to roaming!
  assert.equal(releaseLasso(lasso, animals), true);
  assert.equal(chicken.state, 'free');
  assert.equal(chicken.hookedBy, null);
  assert.equal(lasso.state, 'retracting');

  // Retract back to idle, then hook again and tap 5 times to auto-reel & score!
  for (let i = 0; i < 40 && lasso.state !== 'idle'; i++) {
    stepLassos(arena, lassos, animals, 1 / 60, i / 60);
  }
  assert.equal(lasso.state, 'idle');

  throwLasso(arena, lasso, post0.inward.x, post0.inward.y);
  for (let i = 0; i < 40 && lasso.state !== 'hooked'; i++) {
    stepLassos(arena, lassos, animals, 1 / 60, i / 60);
  }
  assert.equal(lasso.state, 'hooked');

  // 4 taps are not enough for chicken (needs 5)
  for (let t = 0; t < 4; t++) {
    const r = pullLasso(lasso, animals);
    assert.equal(r.completed, false);
  }
  assert.equal(lasso.state, 'hooked');

  // 5th tap completes & starts automatic reel-in!
  const finalTap = pullLasso(lasso, animals);
  assert.equal(finalTap.completed, true);
  assert.equal(lasso.state, 'reeling');

  let caughtEvent = null;
  for (let i = 0; i < 50; i++) {
    const evs = stepLassos(arena, lassos, animals, 1 / 60, i / 60);
    const ce = evs.find((e) => e.type === 'catch');
    if (ce) {
      caughtEvent = ce;
      break;
    }
  }
  assert.ok(caughtEvent);
  assert.equal(caughtEvent.points, 5);
  assert.equal(chicken.state, 'caught');
  assert.equal(lasso.state, 'idle');

  // Species count decreased from 20 -> 19 and total from 68 -> 67
  const rem = countRemainingBySpecies(animals);
  assert.equal(rem.bySpecies.get('chicken'), 19);
  assert.equal(rem.total, 67);
});

test('aim direction clamps into forward hemisphere and rankPlayers detects winner & ties', () => {
  const arena = createSafariArena(3);
  const post = getPlayerPost(arena, 1);
  // Aiming directly backward gets clamped to forward hemisphere
  const clamped = clampAimDirection(post, -post.inward.x, -post.inward.y);
  const forwardDot = clamped.x * post.inward.x + clamped.y * post.inward.y;
  assert.ok(forwardDot > 0.19, `clamped aim must stay in forward hemisphere (dot=${forwardDot})`);

  const scores = new Map([[0, 85], [1, 120], [2, 85]]);
  const caught = new Map([[0, 5], [1, 4], [2, 7]]);
  const ranked = rankPlayers(scores, caught, 3);
  assert.equal(ranked.tied, false);
  assert.equal(ranked.ordered[0].seat, 1);

  const tiedScores = new Map([[0, 90], [1, 90]]);
  assert.equal(rankPlayers(tiedScores, caught, 2).tied, true);
});
