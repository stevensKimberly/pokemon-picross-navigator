import assert from 'node:assert/strict';
import test from 'node:test';
import { demoCatalog } from './fixtures/planner-fixture.js';
import { gameArea } from './game-reference.js';
import { gameMaps } from './game-map-data.js';
import { boardPath, BOARD_COLUMNS } from './game-board.js';
import { validateCatalog } from './planner.js';
import { buildPuzzleGraph } from './puzzle-graph.js';

test('combines direct mission prerequisites with authored map links', () => {
  const graph = buildPuzzleGraph(demoCatalog);
  assert.deepEqual(graph.columns, [['lantern'], ['fork', 'willow'], ['ridge']]);
  assert.deepEqual(graph.edges.find(edge => edge.to === 'willow').reasons, ['Requires Lantern no skills']);
  assert.deepEqual(graph.edges.find(edge => edge.to === 'ridge').reasons, ['Glow is needed for the ridge mission']);
});

test('cycles preserve nodes and connections without looping', () => {
  const catalog = { ...demoCatalog, mapEdges: [...demoCatalog.mapEdges, { from: 'ridge', to: 'lantern', label: 'Return' }] };
  const graph = buildPuzzleGraph(validateCatalog(catalog));
  assert.equal(graph.columns.flat().length, catalog.stages.length);
  assert.equal(graph.edges.length, 4);
});

test('rejects dangling stage references', () => {
  const catalog = { ...demoCatalog, mapEdges: [{ from: 'lantern', to: 'missing', label: 'Missing' }] };
  assert.throws(() => validateCatalog(catalog));
  assert.throws(() => validateCatalog({ ...demoCatalog, actions: [{ ...demoCatalog.actions[0], stage: 'missing' }] }));
});

test('the extracted opening segment matches the six markers observed in the emulator', () => {
  const graph = buildPuzzleGraph(gameArea('normal', 0));
  assert.deepEqual(graph.edges.slice(0, 5).map(({ from, to }) => [from, to]),
    [['1', '2'], ['2', '3'], ['3', '4'], ['4', '5'], ['5', 'a1']]);
  assert.equal(graph.columns.flat().length, 9);
});

test('both map tables supply 31 areas with navigable links and reciprocal exits', () => {
  for (const [world, areas] of Object.entries(gameMaps)) {
    assert.equal(areas.length, 31);
    for (const [index, area] of areas.entries()) {
      const view = gameArea(world, index);
      const graph = buildPuzzleGraph(view);
      assert.equal(graph.columns.flat().length, area.puzzles + area.exits.length);
      if (index !== 0) assert.ok(view.stages.slice(0, area.puzzles).every(stage => stage.pokemonName));
      assert.ok(area.exits.every(exit => areas[exit].exits.includes(index)));
      assert.ok(graph.edges.length > 0);
    }
  }
  assert.equal(gameArea('alternate', 0).stages.length, 6);
});

test('Area 01 card labels follow the Spot table encounter IDs', () => {
  assert.deepEqual(gameArea('normal', 1).stages.slice(0, 3).map(stage => [stage.label, stage.pokemonName]), [
    ['Stage 01-01', 'Poochyena'], ['Stage 01-02', 'Oddish'], ['Stage 01-03', 'Oshawott'],
  ]);
});

test('metadata is available for every stage placement', () => {
  let placements = 0;
  for (const [world, areas] of Object.entries(gameMaps)) {
    for (const [area, { puzzles }] of areas.entries()) {
      const stages = gameArea(world, area).stages.slice(0, puzzles);
      assert.ok(stages.every(stage => stage.width > 0 && stage.height > 0));
      placements += stages.length;
    }
  }
  assert.equal(placements, 621);
  const first = gameArea('normal', 1).stages[0];
  assert.deepEqual([first.width, first.height, first.timeGoal], [10, 10, 300]);
});

test('physical boards preserve actual junctions and exits in both worlds', () => {
  for (const world of Object.values(gameMaps)) {
    for (const { board, links } of world) {
      assert.equal(board.cells.length, 21);
      for (const [a, b] of board.tracks) {
        assert.ok(b - a === BOARD_COLUMNS || (b - a === 1 && Math.floor(a / BOARD_COLUMNS) === Math.floor(b / BOARD_COLUMNS)));
      }
      for (const [from, to] of links) assert.ok(boardPath(board, String(from), String(to)).length > 0);
    }
  }
  const { board } = gameArea('normal', 5);
  assert.ok(board.cells.indexOf('a6') < BOARD_COLUMNS);
  assert.ok(board.cells.indexOf('a7') >= 2 * BOARD_COLUMNS);
  assert.ok(boardPath(board, '1', '3').length > 1);
});
