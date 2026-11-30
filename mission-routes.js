import { gameArea } from './game-reference.js';
import { gameMaps } from './game-map-data.js';
import { missionFeasibility, missionTasks } from './game-challenges.js';
import { muralRewards } from './game-challenge-data.js';
import { missionPicrites } from './game-rules-data.js';
import { findRoute, summarizeRoute } from './planner.js';

const bits = [1, 2, 4, 8];
const countBits = mask => bits.filter(bit => mask & bit).length;
const stagesByWorld = Object.fromEntries(Object.entries(gameMaps).map(([world, areas]) => [world,
  areas.flatMap((_, area) => gameArea(world, area).stages.filter(stage => stage.code && stage.requirements.length)),
]));
const relevantMask = (world, stage, mural) => mural ? (muralRewards[stage.pokemonId] ?? 0) :
  missionTasks(world, stage.pokemonId, stage.timeGoal).reduce((mask, [bit]) => mask | bit, 0);

export function missionAwardCount(save, world, mural = false) {
  const awards = new Map(save.missionAwards);
  return stagesByWorld[world].reduce((total, stage) => total +
    countBits((awards.get(`${world}:${stage.code}`) ?? 0) & relevantMask(world, stage, mural)), 0);
}

export function totalMissionAwards(world) {
  return stagesByWorld[world].reduce((total, stage) => total + countBits(relevantMask(world, stage, false)), 0);
}

export const muralGoals = ['Primal Groudon', 'Primal Kyogre'].map((name, index) => ({
  id: `mural-${index}`, kind: 'Mural', label: `${name} mural`, mural: true,
}));

const caught = facts => new Set([...facts].flatMap(fact => /^Pokémon (\d+) captured$/.exec(fact)?.slice(1).map(Number) ?? []));
const step = (id, label, stage, repetitions = 1) => ({ id, label, stage, repetitions, kind: 'puzzle', cost: 0, reward: 0, adds: [], removes: [] });
const normalStages = new Map(stagesByWorld.normal.map(stage => [stage.code, stage]));

function possibleAwards(world, stage, facts, slots, existing, preferred) {
  const feasibility = missionFeasibility(world, stage, caught(facts), slots);
  const available = bits.reduce((mask, bit) => feasibility.get(bit) === 'Feasible' ? mask | bit : mask, 0);
  const missing = available & relevantMask(world, stage, false) & ~existing;
  if (available & 8 || (missing & 6) !== 6) return missing;
  // Party and skill can each be feasible even when no legal team can do both.
  // Take the outfit that earns more of the requested awards on this solve.
  const party = missing & 3;
  const skill = missing & 5;
  return countBits(skill & preferred) > countBits(party & preferred) ? skill : party;
}

function creditSolve(world, stage, action, awards, earned) {
  if (!earned) return action;
  const key = `${world}:${stage.code}`;
  awards.set(key, (awards.get(key) ?? 0) | earned);
  const tiles = world === 'normal' ? earned & relevantMask(world, stage, true) : 0;
  const picrites = bits.reduce((total, bit, index) => total + ((earned & ~tiles & bit) ? missionPicrites[index] : 0), 0);
  const conditions = missionTasks(world, stage.pokemonId, stage.timeGoal).filter(([bit]) => earned & bit).map(([, label]) => label);
  return { ...action, label: `${action.label}. ${conditions.join(' ')}`, reward: action.reward + picrites, muralTiles: countBits(tiles) };
}

function recordAction(action, facts, awards, slots, mural) {
  const stage = action.kind === 'puzzle' && normalStages.get(action.stage);
  let result = action;
  if (stage) {
    const preferred = relevantMask('normal', stage, mural);
    const earned = possibleAwards('normal', stage, facts, slots, awards.get(`normal:${stage.code}`) ?? 0, preferred);
    result = creditSolve('normal', stage, action, awards, earned);
  }
  for (const fact of action.removes) facts.delete(fact);
  for (const fact of action.adds) facts.add(fact);
  return result;
}

export function withMissionRewards(catalog, save, route) {
  if (route.status !== 'found') return route;
  const facts = new Set(save.present);
  const awards = new Map(save.missionAwards);
  const steps = route.steps.map(action => recordAction(action, facts, awards, save.partySlots ?? 1, false));
  return { ...route, steps, ...summarizeRoute(catalog, save, steps) };
}

export function findMissionRoute(catalog, save, goal, objective) {
  const world = goal.world ?? 'normal';
  const target = goal.mural ? 128 : goal.target;
  let awards = new Map(save.missionAwards);
  const knownClears = new Set(save.recordedStageClears ?? []);
  let facts = new Set(save.present);
  const steps = [];
  const slots = save.partySlots ?? 1;
  const count = () => missionAwardCount({ missionAwards: awards }, world, Boolean(goal.mural));
  let progress = count();
  for (const stage of stagesByWorld[world]) {
    if (progress >= target) break;
    const key = `${world}:${stage.code}`;
    const preferred = relevantMask(world, stage, Boolean(goal.mural));
    if (!(preferred & ~(awards.get(key) ?? 0))) continue;
    const clear = `Cleared stage ${stage.code}`;
    if (!knownClears.has(key) && (world !== 'normal' || !facts.has(clear))) {
      if (world !== 'normal') continue;
      const firstClear = { id: 'mural-stage', label: stage.label, kind: 'Pokémon', requires: [clear], forbids: [] };
      const route = findRoute({ ...catalog, goals: [firstClear] }, { ...save, present: [...facts] }, firstClear.id, objective, 1500);
      if (route.status !== 'found') continue;
      // Project the prerequisite solves first, so the stage's own clear can use
      // Pokémon caught on the way but can never use the Pokémon it awards.
      const projectedFacts = new Set(facts);
      const projectedAwards = new Map(awards);
      const planned = route.steps.map(action => recordAction(action, projectedFacts, projectedAwards, slots, Boolean(goal.mural)));
      const available = (projectedAwards.get(key) ?? 0) |
        possibleAwards(world, stage, projectedFacts, slots, projectedAwards.get(key) ?? 0, preferred);
      if (!(available & preferred & ~(awards.get(key) ?? 0))) continue;
      facts = projectedFacts;
      awards = projectedAwards;
      steps.push(...planned);
      progress = count();
    }
    while (progress < target) {
      const earned = possibleAwards(world, stage, facts, slots, awards.get(key) ?? 0, preferred);
      if (!(earned & preferred)) break;
      const action = step(`missions-${key}-${earned}`, `Replay ${stage.label} · ${stage.mapStatus}`,
        world === 'normal' ? stage.code : undefined);
      steps.push(creditSolve(world, stage, action, awards, earned));
      progress = count();
    }
  }
  const partial = progress < target;
  if (goal.mural && !partial) {
    const remaining = save.muralRemaining?.[goal.id] ?? 64;
    if (remaining > 0) steps.push(step(goal.id, `Solve ${remaining} remaining tiles in the ${goal.label}.`, undefined, remaining));
  }
  return { status: 'found', steps, partial, progress, targetCount: target,
    ...(goal.mural ? { mural: goal.label, muralMissing: [Math.max(0, 64 - progress), Math.min(64, 128 - progress)] } :
      { medal: goal.name }), ...summarizeRoute(catalog, save, steps) };
}
