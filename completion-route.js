import { gameMaps } from './game-map-data.js';
import { gameArea, areaLabel, isMegaStage } from './game-reference.js';
import { stageCode } from './game-save.js';
import { areaCosts, alternateWorldCost } from './game-rules-data.js';
import { megaTutorialEnergy, rareEncounters } from './game-stage-data.js';
import { megaPencilFact } from './game-planner.js';
import { canEarnMuralAwards, findMissionRoute, muralGoals, muralNeedsForGoal, projectMuralAwards } from './mission-routes.js';
import { summarizeRoute } from './planner.js';

const bothMurals = muralGoals.find(goal => goal.id === 'mural-both');
export const completionGoal = { id: 'complete-game', kind: 'Completion', label: 'Complete the game' };
const worlds = ['normal', 'alternate'];
const stagesByWorld = Object.fromEntries(worlds.map(world => [world, gameMaps[world].flatMap((_, area) =>
  gameArea(world, area).stages.filter(stage => stage.code && stage.pokemonId < 311).map(stage => ({ ...stage, area })))]));
const passwordIds = new Set([60, 303, 304, 305]);
const timedIds = new Set(rareEncounters);
const areaFact = area => `Opened ${areaLabel(area)}`;
const clearFact = (world, code) => `${world === 'alternate' ? 'Alt-World clear:' : 'Cleared stage'} ${code}`;
const stageId = (world, stage) => `${world}:${stage.code}`;

export function completionNeeds(save) {
  const recorded = new Set(save.recordedStageClears ?? []);
  return worlds.map(world => ({
    world,
    remaining: stagesByWorld[world].filter(stage => !recorded.has(stageId(world, stage))).length,
  }));
}

export function completionReached(save) {
  return completionNeeds(save).every(({ remaining }) => remaining === 0) &&
    muralNeedsForGoal(save, bothMurals).every(mural => mural.unsolved === 0);
}

const action = (id, label, kind, requires, fact, extra = {}) => ({
  id, label, kind, requires, forbids: [fact], adds: [fact], removes: [], cost: 0, reward: 0, ...extra,
});

function boardNeighbors(world, area, node) {
  return gameMaps[world][area].links.flatMap(([a, b]) => a === node ? [b] : b === node ? [a] : []);
}

function completionActions(world, modeled) {
  const moves = [];
  const alt = world === 'alternate';
  for (const stage of stagesByWorld[world]) {
    if (modeled.has(stage.code)) continue;
    const { area, code, pokemonId, pokemonName, mapStatus, energy } = stage;
    const clear = clearFact(world, code);
    const neighbors = boardNeighbors(world, area, Number(stage.id));
    const needs = [areaFact(area)];
    if (isMegaStage(stage)) needs.push(megaPencilFact);
    if (alt) needs.push('Alt-World unlocked');
    const rare = timedIds.has(pokemonId);
    const password = passwordIds.has(pokemonId);
    let access;
    if (rare || password) {
      if (alt) {
        const normal = stagesByWorld.normal.find(candidate => candidate.pokemonId === pokemonId);
        if (normal) needs.push(clearFact('normal', normal.code));
      } else {
        access = `Special encounter available: ${code}`;
      }
    }
    const paths = area === 0 ? [Number(stage.id) === 1 ? [] : [clearFact(world, stageCode(0, Number(stage.id) - 1))]] :
      neighbors.flatMap(neighbor => {
        if (typeof neighbor === 'number') return [[clearFact(world, stageCode(area, neighbor))]];
        const from = Number(neighbor.slice(1));
        if (from === area) return [];
        if (alt) return [[areaFact(from)]];
        const source = boardNeighbors('normal', from, `a${area}`).find(node => typeof node === 'number');
        return source === undefined ? [] : [[areaFact(from), clearFact(world, stageCode(from, source))]];
      });
    for (const [i, path] of paths.entries()) {
      if (access) {
        const instruction = rare ? `Enter the ${pokemonName} puzzle when its timed encounter appears in ${areaLabel(area)}` :
          `Enter the regional password for ${pokemonName}`;
        moves.push(action(`special-${code}-${i}`, instruction, 'instruction', [...needs, ...path], access,
          { timed: rare, stage: code, forbids: [access, clear] }));
      }
      const clearAction = action(`${world}-completion-${code}-${i}`,
        `Clear ${alt ? 'Alt-World ' : ''}${stage.label} · ${mapStatus}`, 'puzzle',
        [...needs, ...path, ...(access ? [access] : [])], clear, { stage: code, world, energy, timed: !alt && rare });
      if (pokemonName) clearAction.adds.push(`Pokémon ${pokemonId} captured`);
      moves.push(clearAction);
    }
  }
  return moves;
}

function supplementalGates(actions) {
  return gameMaps.normal.flatMap(({ exits }, area) => exits.flatMap(destination => {
    if (destination <= area || actions.some(step => step.mapFrom === area && step.mapTo === destination)) return [];
    const gate = boardNeighbors('normal', area, `a${destination}`).find(node => typeof node === 'number');
    return gate === undefined ? [] : [action(`completion-enter-${destination}-from-${area}`,
      `Open ${areaLabel(destination)} from ${areaLabel(area)}`, 'unlock', [clearFact('normal', stageCode(area, gate))],
      areaFact(destination), { cost: areaCosts[destination], mapFrom: area, mapTo: destination })];
  }));
}

function advanceAll(facts, available, preferPuzzle = () => true) {
  const steps = [];
  for (;;) {
    const ready = available.filter(step => step.requires.every(fact => facts.has(fact)) &&
      step.forbids.every(fact => !facts.has(fact)));
    if (!ready.length) return steps;
    // A clear is required once for every stage. Take available clears before
    // spending Picrites, and take timed opportunities as soon as they arise.
    const next = ready.find(step => step.timed && step.kind === 'puzzle') ??
      ready.find(step => step.kind === 'puzzle' && preferPuzzle(step)) ??
      ready.find(step => step.kind === 'instruction') ??
      ready.filter(step => step.kind !== 'puzzle').sort((a, b) => a.cost - b.cost)[0] ?? ready[0];
    for (const fact of next.adds) facts.add(fact);
    steps.push(next);
  }
}

function planCompletion(catalog, save, objective, deferMuralStages) {
  const completion = completionNeeds(save);
  const muralNeeds = muralNeedsForGoal(save, bothMurals);
  const facts = new Set(save.present);
  const recorded = new Set(save.recordedStageClears ?? []);
  for (const world of worlds) for (const stage of stagesByWorld[world]) {
    if (recorded.has(stageId(world, stage))) facts.add(clearFact(world, stage.code));
  }
  const normal = completionActions('normal', new Set(catalog.stages.map(stage => stage.id)));
  const awards = new Map(save.missionAwards);
  const normalSteps = advanceAll(facts, [...catalog.actions, ...supplementalGates(catalog.actions), ...normal],
    step => !deferMuralStages || canEarnMuralAwards(step, awards, facts, save.partySlots ?? 1));
  const altUnlock = [];
  if (save.alternateUnlocked) facts.add('Alt-World unlocked');
  if (!facts.has('Alt-World unlocked') && facts.has(clearFact('normal', '05-03'))) {
    let previous = clearFact('normal', '05-03');
    for (const [i, energy] of megaTutorialEnergy.entries()) {
      const code = stageCode(0, i + 6);
      const clear = clearFact('normal', code);
      altUnlock.push(action(`mega-tutorial-${code}`, `Clear Mega Picross tutorial ${code}`, 'puzzle', [previous], clear, { energy, stage: code }));
      previous = clear;
    }
    altUnlock.push(action('unlock-alt-world', 'Unlock Alt-World from Professor Tetra’s lab', 'upgrade', [previous],
      'Alt-World unlocked', { cost: alternateWorldCost }));
  }
  const altSteps = advanceAll(facts, [...altUnlock, ...completionActions('alternate', new Set())]);
  const normalRewards = projectMuralAwards(save, normalSteps);
  const murals = findMissionRoute({ ...catalog, actions: [...catalog.actions, ...normal] },
    { ...normalRewards.progress, present: [...facts] }, bothMurals, objective);
  const unavailable = worlds.flatMap(world => stagesByWorld[world].filter(stage => !facts.has(clearFact(world, stage.code)))
    .map(stage => `${world === 'alternate' ? 'Alt-World · ' : ''}${stage.label} · ${stage.mapStatus}`));
  const sections = [
    { label: 'Normal world', steps: normalRewards.steps },
    { label: 'Alt-World', steps: altSteps },
    { label: 'Murals', steps: murals.steps },
  ].filter(section => section.steps.length);
  const steps = sections.flatMap(section => section.steps);
  return { status: 'found', steps, sections, completion, muralNeeds,
    partial: unavailable.length > 0 || murals.partial, unavailable, dependencies: murals.dependencies,
    timed: steps.some(step => step.timed), ...summarizeRoute(catalog, save, steps) };
}

export function findCompletionRoute(catalog, save, objective) {
  const straightforward = planCompletion(catalog, save, objective, false);
  const fewerReplays = planCompletion(catalog, save, objective, true);
  if (straightforward.partial !== fewerReplays.partial) return straightforward.partial ? fewerReplays : straightforward;
  for (const metric of [objective, ...['gross', 'puzzles', 'actions'].filter(metric => metric !== objective), 'calendarDays']) {
    const difference = (straightforward[metric] ?? Infinity) - (fewerReplays[metric] ?? Infinity);
    if (difference) return difference < 0 ? straightforward : fewerReplays;
  }
  return straightforward;
}
