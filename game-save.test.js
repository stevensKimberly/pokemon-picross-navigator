import assert from 'node:assert/strict';
import test from 'node:test';
import { GAME_SAVE_SIZE, readGameSave, editSavePicrites } from './game-save.js';
import { gameArea } from './game-reference.js';
import { openingCatalog, openingSave } from './game-planner.js';
import { findRoute, validateCatalog, validateSave } from './planner.js';
import { missionStatus } from './mission-status.js';

function checkpoint(picrites = 0, first = -1, second = -1) {
  const buffer = new ArrayBuffer(GAME_SAVE_SIZE);
  new Uint8Array(buffer).set(new TextEncoder().encode('20151110a\0'));
  const view = new DataView(buffer);
  for (let offset = 368; offset < 2880; offset += 4) view.setFloat32(offset, -1, true);
  view.setFloat32(1592, first, true);
  view.setFloat32(1596, second, true);
  view.setUint32(2880, picrites, true);
  return buffer;
}

test('verified tutorial checkpoints distinguish clear, unlock, and lock', () => {
  for (const [balance, first, second, expected] of [
    [0, -1, -1, ['Unlocked', 'Locked', 'Locked']],
    [30, 5445, -1, ['Cleared', 'Unlocked', 'Locked']],
    [60, 5445, 756, ['Cleared', 'Cleared', 'Unlocked']],
  ]) {
    const progress = readGameSave(checkpoint(balance, first, second));
    assert.equal(progress.picrites, balance);
    assert.deepEqual(gameArea('normal', 0, progress).stages.slice(0, 4).map(stage => stage.gameStatus), [...expected, 'Locked']);
    assert.equal(gameArea('alternate', 0, progress).stages[0].gameStatus, 'Unknown');
  }
});

test('time tables use encounter IDs in each world and preserve unknown access', () => {
  const buffer = checkpoint(70, 5445, 756);
  const view = new DataView(buffer);
  const alternateId = gameArea('alternate', 2).stages[0].pokemonId;
  view.setFloat32(368 + (314 + alternateId) * 4, 3000, true);
  view.setFloat32(368 + 113 * 4, 6000, true);
  const progress = readGameSave(buffer);
  assert.equal(gameArea('normal', 1, progress).stages[0].bestTimeFrames, 6000);
  assert.equal(gameArea('normal', 1, progress).stages[1].gameStatus, 'Unknown');
  assert.equal(gameArea('normal', 1, progress).stages[1].attemptStatus, 'Not attempted');
  assert.equal(gameArea('alternate', 2, progress).stages[0].bestTimeFrames, 3000);
  assert.deepEqual([...progress.openedAreas], [0, 1, 2]);
  assert.ok(progress.captured.has(113));
  assert.ok(progress.captured.has(alternateId));
});

test('imported saves drive opening routes and funding estimates', () => {
  const state = validateSave(openingSave(readGameSave(checkpoint(60, 5445, 756))));
  const route = findRoute(validateCatalog(openingCatalog), state, 'area-2', 'puzzles');
  assert.equal(route.status, 'found');
  assert.equal(route.steps[0].id, 'clear-00-03');
  assert.equal(route.steps.at(-1).id, 'enter-2');
  assert.equal(route.gross, 50);
  assert.equal(route.net, -70);
  assert.equal(route.additional, 0);
  assert.equal(route.puzzles, 6);
  const next = findRoute(openingCatalog, state, 'area-3', 'actions');
  assert.deepEqual(next.steps.slice(-4).map(step => step.id), ['clear-02-01', 'clear-02-02', 'clear-02-03', 'enter-3']);
  assert.equal(next.gross, 110);

  const lowBalance = checkpoint(4, 5445, 756);
  const view = new DataView(lowBalance);
  for (const id of [308, 309, 310, 113, 23, 227]) view.setFloat32(368 + id * 4, 3000, true);
  const funded = findRoute(openingCatalog, openingSave(readGameSave(lowBalance)), 'area-2', 'gross');
  assert.deepEqual(funded.steps.map(step => step.id), ['enter-2']);
  assert.equal(funded.additional, 46);
  assert.equal(funded.days, 12);
});

test('does not interpret malformed and contradictory saves as progress', () => {
  assert.throws(() => readGameSave(new ArrayBuffer(0)), /decrypted Pokémon Picross save/);
  assert.throws(() => readGameSave(new ArrayBuffer(GAME_SAVE_SIZE)), /decrypted Pokémon Picross save/);
  assert.throws(() => readGameSave(checkpoint(0, NaN)), /decrypted Pokémon Picross save/);
  assert.throws(() => readGameSave(checkpoint(0, -1, 756)), /disagree/);
});

test('Picrite editing exports a copy and leaves the mission mask untouched', () => {
  const original = checkpoint(9);
  const stage = gameArea('normal', 1).stages[0];
  const slot = 7232 + stage.pokemonId;
  new Uint8Array(original)[slot >> 1] = 3 << (4 * (slot % 2));
  const copy = editSavePicrites(original, 125);
  assert.equal(readGameSave(copy).picrites, 125);
  assert.equal(readGameSave(original).picrites, 9);
  assert.equal(readGameSave(copy).missionMasks.get('normal:01-01'), 3);
});

test('a mural distinguishes missing, unlocked, and solved tiles', () => {
  const buffer = checkpoint();
  const view = new DataView(buffer);
  view.setUint8(14376, 1);
  view.setUint8(14377, 2);
  view.setUint8(14440, 2);
  const { murals } = readGameSave(buffer);
  assert.deepEqual(murals.map(({ missing, unsolved }) => [missing, unsolved]), [[62, 63], [63, 63]]);
  view.setUint8(14440, 3);
  assert.throws(() => readGameSave(buffer), /decrypted Pokémon Picross save/);
});

test('energy capacity records each upgrade including unlimited energy', () => {
  const buffer = checkpoint();
  const view = new DataView(buffer);
  for (const [level, capacity] of [100, 200, 300, 400, 0].entries()) {
    view.setUint32(10816, level, true);
    assert.equal(readGameSave(buffer).energyCapacity, capacity);
  }
});

test('each world distinguishes awarded, skipped, and pending missions', () => {
  const buffer = checkpoint();
  const view = new DataView(buffer);
  for (const [world, offset] of [['normal', 0], ['alternate', 1]]) {
    const [stage, next] = gameArea(world, 4).stages;
    const slot = 7232 + offset * 306 + stage.pokemonId;
    view.setUint8(slot >> 1, view.getUint8(slot >> 1) | (1 << (4 * (slot % 2))));
    view.setFloat32(368 + (offset * 314 + stage.pokemonId) * 4, 3000, true);
    const progress = readGameSave(buffer);
    const missions = missionStatus(world, stage, progress, 1);
    assert.equal(missions.find(mission => mission.bit === 1)?.recorded, 'Completed');
    assert.ok(missions.some(mission => mission.recorded === 'Skipped'));
    assert.ok(missionStatus(world, next, progress, 1).every(mission => mission.recorded === 'Pending'));
  }
});

test('separate Area 05 branches use their own gate and the five-Picrite training rate', () => {
  const buffer = checkpoint(0, 5445, 756);
  const view = new DataView(buffer);
  view.setUint32(10788, 0b111111, true);
  for (const id of [308, 309, 310, 146]) view.setFloat32(368 + id * 4, 3000, true);
  const save = openingSave(readGameSave(buffer));
  const left = findRoute(openingCatalog, save, 'area-6', 'actions');
  const right = findRoute(openingCatalog, save, 'area-7', 'actions');
  assert.deepEqual(left.steps.map(step => step.id), ['clear-05-03', 'clear-05-04', 'enter-6']);
  assert.deepEqual(right.steps.map(step => step.id), ['clear-05-03', 'clear-05-05', 'enter-7']);
  assert.equal(left.days, 18);
  assert.equal(right.days, 20);
  view.setFloat32(368 + 185 * 4, 3000, true); // A clear in Area 07 proves its own branch is open.
  const progressed = openingSave(readGameSave(buffer));
  assert.equal(findRoute(openingCatalog, progressed, 'area-7', 'actions').steps.length, 0);
  assert.equal(findRoute(openingCatalog, progressed, 'area-6', 'actions').gross, 90);
});

test('a later save can route through Area 25 to the Area 28 gate', () => {
  const buffer = checkpoint(759, 5445, 756);
  const view = new DataView(buffer);
  view.setUint32(10788, (1 << 23) - 1, true);
  const gate = gameArea('normal', 22).stages[5].pokemonId;
  for (const id of [308, 309, 310, gate]) view.setFloat32(368 + id * 4, 3000, true);
  const save = openingSave(readGameSave(buffer));
  const route = findRoute(openingCatalog, save, 'area-28', 'gross');
  assert.equal(route.status, 'found');
  assert.equal(route.steps[0].id, 'enter-25');
  assert.equal(route.steps[0].label, 'Open Area 25');
  assert.equal(route.steps.at(-2).stage, '25-11');
  assert.equal(route.steps.at(-1).id, 'enter-28');
  view.setUint32(10788, view.getUint32(10788, true) | (1 << 25), true);
  const opened = readGameSave(buffer);
  assert(opened.openedAreas.has(25));
  assert.equal(gameArea('normal', 25, opened).stages[0].attemptStatus, 'Not attempted');
  const alreadyOpened = findRoute(openingCatalog, openingSave(opened), 'area-28', 'gross');
  assert(!alreadyOpened.steps.some(step => step.id === 'enter-25'));
  assert.equal(alreadyOpened.gross, route.gross - 250);
  assert.equal(route.gross, 480);
});

test('the Area 29 exit unlocks Area 28 next to Terrakion', () => {
  const buffer = checkpoint(759, 5445, 756);
  const view = new DataView(buffer);
  view.setUint32(10788, ((1 << 23) - 1) | (1 << 29) | (1 << 30), true);
  const chandelure = gameArea('normal', 29).stages[4].pokemonId;
  view.setFloat32(368 + chandelure * 4, 3000, true);
  const save = openingSave(readGameSave(buffer));
  for (const objective of ['gross', 'puzzles', 'actions']) {
    const route = findRoute(openingCatalog, save, 'capture-259', objective);
    assert.deepEqual(route.steps.map(step => step.stage ?? step.id), ['enter-28-from-29', '28-08']);
    assert.equal(route.gross, 230);
    assert.equal(route.energy, 133);
  }
});

test('a newly opened area can lead to an earlier area from its far entrance', () => {
  const buffer = checkpoint(759, 5445, 756);
  const view = new DataView(buffer);
  view.setUint32(10788, 1 | (1 << 29) | (1 << 30), true);
  const chandelure = gameArea('normal', 29).stages[4].pokemonId;
  view.setFloat32(368 + chandelure * 4, 3000, true);
  const route = findRoute(openingCatalog, openingSave(readGameSave(buffer)), 'area-25', 'puzzles');
  assert.equal(route.steps[0].id, 'enter-28-from-29');
  assert.equal(route.steps[1].stage, '28-08');
  assert.equal(route.steps.at(-2).stage, '28-01');
  assert.equal(route.steps.at(-1).id, 'enter-25-from-28');
  assert.equal(route.gross, 480);
});
