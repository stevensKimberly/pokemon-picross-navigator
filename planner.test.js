import assert from 'node:assert/strict';
import test from 'node:test';
import { demoCatalog, demoSave } from './fixtures/planner-fixture.js';
import { evaluate, findRoute, summarizeRoute, validateCatalog, validateSave } from './planner.js';
import { maximumEnergyBars } from './energy-estimate.js';
import { baseTrainingRewards } from './game-rules-data.js';

test('only simultaneous stages with a known incomplete mission are ready', () => {
  const [lantern, ridge, falls] = evaluate(demoCatalog, demoSave);
  assert.equal(lantern.status, 'Feasible');
  assert.deepEqual(lantern.missions.map(m => m.historical), [true, false]);
  assert.equal(ridge.status, 'Blocked');
  assert.equal(falls.status, 'Blocked');
  assert.deepEqual(falls.missions.map(m => m.status), ['Feasible', 'Feasible']);
});

test('a historically completed mission can block a simultaneous replay', () => {
  const save = { ...demoSave, present: [...demoSave.present, 'Ridge open', 'Ridge with glow'] };
  const ridge = evaluate(demoCatalog, save)[1];
  assert.equal(ridge.status, 'Blocked');
  assert.equal(ridge.missions[1].historical, true);
  assert.equal(ridge.missions[1].status, 'Blocked');
  assert.match(ridge.missions[1].reasons.join(), /Requires Glow companion/);
});

test('partial progress preserves unknowns and known conflicts', () => {
  const save = { ...demoSave, complete: false };
  const stages = evaluate(demoCatalog, save);
  assert.equal(stages[0].status, 'Unknown');
  assert.equal(stages[1].status, 'Unknown');
  assert.equal(stages[2].status, 'Blocked');
  const catalog = structuredClone(demoCatalog);
  catalog.stages[2].attemptsComplete = false;
  assert.equal(evaluate(catalog, save)[2].status, 'Unknown');
  assert.equal(findRoute(demoCatalog, save, 'echo', 'gross').status, 'unknown');
});

test('each objective finds an optimal route under its metric', () => {
  const cheap = findRoute(demoCatalog, demoSave, 'echo', 'gross');
  assert.equal(cheap.status, 'found');
  assert.equal(cheap.gross, 8);
  assert.equal(cheap.puzzles, 3);
  assert.equal(cheap.actions, 4);
  for (const objective of ['actions', 'puzzles']) {
    const short = findRoute(demoCatalog, demoSave, 'echo', objective);
    assert.equal(short.status, 'found');
    assert.equal(short.steps[0].id, 'shortcut');
    assert.equal(short.gross, 12);
    assert.equal(short.puzzles, 0);
    assert.equal(short.actions, 1);
  }
});

test('funding checks purchase timing and training progression', () => {
  const route = findRoute(demoCatalog, demoSave, 'echo', 'gross');
  assert.equal(route.net, 1);
  assert.ok(route.minimum > route.net);
  assert.equal(route.additional, 2);
  assert.equal(route.days, 1);
  const poorer = { ...demoSave, picrites: 0 };
  assert.equal(findRoute(demoCatalog, poorer, 'echo', 'gross').days, 2);
  const unknownLevels = { ...demoCatalog, trainingProgressionComplete: false };
  assert.equal(findRoute(unknownLevels, poorer, 'echo', 'gross').days, 3);
  assert.equal(findRoute(demoCatalog, { ...poorer, trainingMinimum: null }, 'echo', 'gross').days, null);
});

test('all goal categories are routable and routine claims do not count as actions', () => {
  for (const { id } of demoCatalog.goals) assert.equal(findRoute(demoCatalog, demoSave, id, 'gross').status, 'found');
  const mural = findRoute(demoCatalog, demoSave, 'mural', 'actions');
  assert.deepEqual(mural.steps.slice(-2).map(step => step.kind), ['claim', 'instruction']);
  assert.equal(mural.actions, 4);
  assert.equal(findRoute(demoCatalog, demoSave, 'echo', 'gross', 1).status, 'limit');
  assert.equal(findRoute(demoCatalog, { ...demoSave, present: ['Echo companion'] }, 'echo', 'gross').steps.length, 0);
});

test('file validators reject invalid data and accept the demo schemas', () => {
  assert.equal(validateCatalog(demoCatalog), demoCatalog);
  assert.equal(validateSave(demoSave), demoSave);
  assert.throws(() => validateSave({ ...demoSave, absent: demoSave.present }));
  assert.throws(() => validateCatalog({ ...demoCatalog, actions: [null] }));
});
test('energy and Daily Training run on the same days and respect purchase order', () => {
  const save = { present: [], absent: [], complete: true, picrites: 0, trainingMinimum: 10, energyCapacity: 200 };
  const step = (energy, cost = 0) => ({ energy, cost, reward: 0, adds: [], removes: [] });
  const purchase = step(0, 30);
  const puzzles = [step(200), step(200), step(200)];
  assert.equal(summarizeRoute({}, save, [...puzzles, purchase]).calendarDays, 3);
  const gated = summarizeRoute({}, save, [purchase, ...puzzles]);
  assert.equal(gated.calendarDays, 5);
  assert.equal(gated.days, 3);
  assert.equal(gated.energy, 600);
  assert.equal(summarizeRoute({}, { ...save, energyBars: 2 }, [purchase, ...puzzles]).calendarDays, 4);
  assert.equal(summarizeRoute({}, { ...save, energyCapacity: 0 }, [purchase, ...puzzles]).calendarDays, 3);
  assert.deepEqual([100, 200, 300, 400].map(maximumEnergyBars), [14, 7, 4, 3]);
  assert.equal(summarizeRoute({}, { ...save, energyBars: 20 }, [step(1500)]).calendarDays, 2);
});

test('both day estimates use area progress, the payout tier and the optional time bonus', () => {
  const save = { present: ['Opened Area 01', 'Opened Area 02', 'Opened Area 03', 'Opened Area 04'],
    absent: [], complete: true, picrites: 0, trainingMinimum: 4, trainingBonus: 3, energyCapacity: 200 };
  const steps = [
    { cost: 9, reward: 0, adds: ['Opened Area 05'], removes: [] },
    { cost: 10, reward: 0, adds: [], removes: [] },
  ];
  const standard = summarizeRoute({ baseTrainingRewards }, save, steps);
  const timed = summarizeRoute({ baseTrainingRewards }, { ...save, trainingTimeBonus: 2 }, steps);
  assert.deepEqual([standard.days, standard.calendarDays, timed.days, timed.calendarDays], [3, 3, 2, 2]);
});
