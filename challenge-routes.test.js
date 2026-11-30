import assert from 'node:assert/strict';
import test from 'node:test';
import { encounterSkill } from './game-challenges.js';
import { findChallengeRoute } from './challenge-routes.js';
import { openingCatalog, newGameSave } from './game-planner.js';
import { gameArea } from './game-reference.js';

test('mission cards decode party, skill and time requirements from the correct world', () => {
  assert.deepEqual(gameArea('normal', 0).stages[0].requirements, []);
  assert.deepEqual(gameArea('normal', 1).stages[1].requirements, [
    'Finish within 5:00.', 'Bring at least one Dark-type Pokémon.',
    'Activate Scatter Reveal at least once.', 'Meet every mission requirement in the same solve.',
  ]);
  assert.deepEqual(gameArea('alternate', 1).stages[0].requirements.slice(0, 3), [
    'Finish within 3:00.', 'Bring at most 2 Pokémon.', 'Solve without Blue Force.',
  ]);
});

test('skill routes exclude a captured provider below the requested puzzle size', () => {
  assert.deepEqual(encounterSkill(17), { skill: 10, name: 'Slow Time', width: 10, height: 10 });
  const state = { ...newGameSave, present: [...newGameSave.present, 'Pokémon 17 captured'] };
  const small = findChallengeRoute(openingCatalog, state, 'skill-10-10', 'actions');
  assert.equal(small.target, 'Pikachu (10 × 10)');
  assert.equal(small.steps.length, 0);
  const large = findChallengeRoute(openingCatalog, state, 'skill-10-15', 'puzzles');
  assert.equal(large.status, 'found');
  assert.match(large.target, /^Heliolisk \(15 × 15\)$/);
  assert.ok(large.steps.length > 0);
});

test('medal routes plan the requirement and recognize already-confirmed captures', () => {
  const first = findChallengeRoute(openingCatalog, newGameSave, 'medal-first-step', 'gross');
  assert.equal(first.status, 'found');
  assert.equal(first.steps.at(-1).stage, '00-05');
  const state = { ...newGameSave, present: [...newGameSave.present, 'Pokémon 17 captured'] };
  const friend = findChallengeRoute(openingCatalog, state, 'medal-first-friend', 'gross');
  assert.equal(friend.progress, 1);
  assert.equal(friend.steps.length, 0);
});

test('mission routes earn feasible awards on a first clear', () => {
  const route = findChallengeRoute(openingCatalog, newGameSave, 'mission-medal-0', 'puzzles');
  assert.equal(route.progress, 1);
  assert.equal(route.puzzles, 6);
  assert.equal(route.steps.at(-1).id, 'clear-01-01');
  assert.equal(route.steps.at(-1).reward, 31);
  assert(!route.steps.some(step => step.label.startsWith('Replay')));
});
