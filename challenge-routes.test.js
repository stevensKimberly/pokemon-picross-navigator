import assert from 'node:assert/strict';
import test from 'node:test';
import { encounterSkill } from './game-challenges.js';
import { findChallengeRoute } from './challenge-routes.js';
import { openingCatalog, newGameSave } from './game-planner.js';
import { gameArea } from './game-reference.js';
import { muralTileMissions } from './game-mural-data.js';
import { muralRewards } from './game-challenge-data.js';
import { completionGoal, completionReached } from './completion-route.js';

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

test('the two murals partition mission awards and only Kyogre needs Jolteon’s tile', () => {
  const masks = Array(muralRewards.length).fill(0);
  for (const tiles of muralTileMissions) {
    assert.equal(tiles.length, 64);
    for (const [id, bit] of tiles) {
      assert.equal(masks[id] & bit, 0);
      masks[id] |= bit;
    }
  }
  assert.deepEqual(masks, muralRewards);
  const tiles = muralTileMissions.map(group => group.map(([id]) => id === 46 ? 0 : 2));
  const state = { ...newGameSave, present: ['Pokémon 47 captured', 'Cleared stage 20-07'], murals:
    tiles.map(group => ({ tiles: group, missing: group.filter(tile => tile === 0).length, unsolved: group.filter(tile => tile < 2).length })) };
  for (const [goal, needsJolteon] of [['mural-0', false], ['mural-1', true], ['mural-both', true]]) {
    const route = findChallengeRoute(openingCatalog, state, goal, 'actions');
    assert.equal(route.partial, false);
    assert.equal(route.steps.some(step => step.stage === '20-07'), needsJolteon);
    assert.equal(route.steps.some(step => step.id === 'solve-mural-1'), needsJolteon);
  }
});

test('a Mega capture includes the one-time pencil purchase when required', () => {
  const state = { ...newGameSave, present: ['Opened Area 05', 'Cleared stage 05-01'] };
  const route = findChallengeRoute(openingCatalog, state, 'capture-147', 'gross');
  assert.deepEqual(route.steps.map(step => step.id), ['buy-mega-pencil', 'clear-05-02']);
  assert.equal(route.gross, 500);
  state.present.push('Mega Pencil owned');
  const owned = findChallengeRoute(openingCatalog, state, 'capture-147', 'gross');
  assert.deepEqual(owned.steps.map(step => step.id), ['clear-05-02']);
});

test('full completion covers each world, both murals and required purchases', () => {
  const route = findChallengeRoute(openingCatalog, newGameSave, completionGoal.id, 'puzzles');
  assert.equal(route.partial, false);
  assert.deepEqual(route.completion.map(item => item.remaining), [309, 309]);
  const [normal, alternate, murals] = route.sections;
  assert.equal(normal.steps.filter(step => step.kind === 'puzzle').length, 309);
  assert.equal(alternate.steps.filter(step => step.world === 'alternate').length, 309);
  assert.equal(alternate.steps.filter(step => step.id.startsWith('mega-tutorial-')).length, 3);
  assert.equal(route.steps.filter(step => step.id === 'buy-mega-pencil').length, 1);
  assert.equal(route.steps.filter(step => step.id === 'unlock-alt-world').length, 1);
  assert.equal(murals.steps.filter(step => step.id.startsWith('solve-mural-')).reduce((total, step) => total + step.repetitions, 0), 128);
  const facts = new Set(newGameSave.present);
  for (const step of [...normal.steps, ...alternate.steps]) {
    assert(step.requires.every(fact => facts.has(fact)), step.id);
    assert(step.forbids.every(fact => !facts.has(fact)), step.id);
    step.adds.forEach(fact => facts.add(fact));
  }
  const completedSave = {
    ...newGameSave, present: [...facts], alternateUnlocked: true,
    recordedStageClears: [...normal.steps, ...alternate.steps].filter(step => step.kind === 'puzzle')
      .map(step => `${step.world ?? 'normal'}:${step.stage}`),
    murals: [0, 1].map(() => ({ missing: 0, unsolved: 0, tiles: Array(64).fill(2) })),
  };
  assert(completionReached(completedSave));
  assert.deepEqual(findChallengeRoute(openingCatalog, completedSave, completionGoal.id, 'puzzles').steps, []);
});
