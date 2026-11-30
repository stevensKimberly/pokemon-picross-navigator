import { gameArea } from './game-reference.js';
import { gameMaps } from './game-map-data.js';
import { missionFeasibility, missionTasks } from './game-challenges.js';
import { muralRewards } from './game-challenge-data.js';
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

export function findMissionRoute(catalog, save, goal, objective) {
  const world = goal.world ?? 'normal';
  const target = goal.mural ? 128 : goal.target;
  const awards = new Map(save.missionAwards);
  const knownClears = new Set(save.recordedStageClears ?? []);
  const facts = new Set(save.present);
  const steps = [];
  let progress = missionAwardCount(save, world, Boolean(goal.mural));
  for (const stage of stagesByWorld[world]) {
    if (progress >= target) break;
    const key = `${world}:${stage.code}`;
    const missing = relevantMask(world, stage, Boolean(goal.mural)) & ~(awards.get(key) ?? 0);
    if (!missing) continue;
    const roster = caught(facts);
    const feasibility = missionFeasibility(world, stage, roster, save.partySlots ?? 1);
    const doable = bits.filter(bit => missing & bit && feasibility.get(bit) === 'Feasible');
    if (!doable.length) continue;
    const clear = `Cleared stage ${stage.code}`;
    if (!knownClears.has(key) && (world !== 'normal' || !facts.has(clear))) {
      if (world !== 'normal') continue;
      const firstClear = { id: 'mural-stage', label: stage.label, kind: 'Pokémon', requires: [clear], forbids: [] };
      const route = findRoute({ ...catalog, goals: [firstClear] }, { ...save, present: [...facts] }, firstClear.id, objective, 1500);
      if (route.status !== 'found') continue;
      steps.push(...route.steps);
      for (const action of route.steps) {
        for (const fact of action.removes) facts.delete(fact);
        for (const fact of action.adds) facts.add(fact);
      }
    }
    const canCombine = feasibility.get(8) === 'Feasible';
    const selected = canCombine ? doable : doable.slice(0, Math.max(1, target - progress));
    const labels = missionTasks(world, stage.pokemonId, stage.timeGoal).filter(([bit]) => selected.includes(bit)).map(([, label]) => label);
    steps.push(step(`missions-${key}`, `Replay ${stage.label} · ${stage.mapStatus} for ${goal.mural ? 'mural tiles' : 'missions'}. ${labels.join(' ')}`,
      world === 'normal' ? stage.code : undefined, canCombine ? 1 : selected.length));
    progress += selected.length;
  }
  const partial = progress < target;
  if (goal.mural && !partial) {
    const remaining = save.muralRemaining?.[goal.id] ?? 64;
    if (remaining > 0) steps.push(step(goal.id, `Solve ${remaining} remaining tiles in the ${goal.label}.`, undefined, remaining));
  }
  return { status: 'found', steps, partial, progress, targetCount: target,
    ...(goal.mural ? { mural: goal.label } : { medal: goal.name }), ...summarizeRoute(catalog, save, steps) };
}
