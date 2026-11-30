import assert from 'node:assert/strict';
import test from 'node:test';
import { applyManualClears, findRevisits } from './manual-progress.js';
import { openingCatalog, openingSave } from './game-planner.js';
import { evaluate } from './planner.js';
import { gameMaps } from './game-map-data.js';
import { worldLayout } from './world-map.js';

test('a manual clear unlocks the next first clear without changing the imported state', () => {
  const imported = applyManualClears(undefined, []);
  const next = applyManualClears(imported, ['normal:00-01']);
  assert.equal(imported.stages.has('normal:00-01'), false);
  assert.equal(next.times.has('normal:00-01'), false);
  assert.equal(evaluate(openingCatalog, openingSave(next)).find(stage => stage.id === '00-02').status, 'Feasible');
});

test('marking Mewtwo caught makes the earlier Mew mission worth revisiting', () => {
  const before = applyManualClears(undefined, ['normal:04-07']);
  const after = applyManualClears(before, ['normal:30-05']);
  const mew = findRevisits(before, after, 'normal:30-05').find(item => item.stage.code === '04-07');
  assert.equal(mew.world, 'normal');
  assert.equal(mew.area, 4);
  assert.deepEqual(mew.missions, ['You can now bring Mewtwo.']);
  assert.deepEqual(findRevisits(after, applyManualClears(after, ['alternate:30-05']), 'alternate:30-05'), []);
});

test('the overview retains every unique cross-area connection in both worlds', () => {
  for (const areas of Object.values(gameMaps)) {
    const map = worldLayout(areas);
    assert.equal(map.positions.size, 31);
    assert.equal(map.edges.length, areas.reduce((count, { exits }, from) => count + exits.filter(to => from < to).length, 0));
    assert.equal(new Set([...map.positions.values()].map(({ x, y }) => `${x}:${y}`)).size, 31);
  }
});
