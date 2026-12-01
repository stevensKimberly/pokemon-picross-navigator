import { gameArea, isMegaStage } from './game-reference.js';
import { gameMaps } from './game-map-data.js';
import { missionFeasibility, missionTasks } from './game-challenges.js';
import { muralRewards, normalMissions } from './game-challenge-data.js';
import { muralTileMissions } from './game-mural-data.js';
import { alternateWorldCost, missionPicrites, partySlotCosts } from './game-rules-data.js';
import { megaPencilFact } from './game-planner.js';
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

const muralNames = ['Primal Groudon mural', 'Primal Kyogre mural'];
export const muralGoals = [
  ...muralNames.map((label, index) => ({ id: `mural-${index}`, kind: 'Mural', label, murals: [index] })),
  { id: 'mural-both', kind: 'Mural', label: 'Finish both murals', murals: [0, 1] },
];

export function muralNeedsForGoal(save, goal) {
  return goal.murals.map(index => ({
    index, name: muralNames[index], missing: 64, unsolved: 64, ...save.murals?.[index],
  }));
}

const caught = facts => new Set([...facts].flatMap(fact => /^Pokémon (\d+) captured$/.exec(fact)?.slice(1).map(Number) ?? []));
const step = (id, label, stage, repetitions = 1) => ({ id, label, stage, repetitions, kind: 'puzzle', cost: 0, reward: 0, adds: [], removes: [] });
const normalStages = new Map(stagesByWorld.normal.map(stage => [stage.code, stage]));
const megaStages = stagesByWorld.normal.filter(isMegaStage);
const normalStagesByEncounter = new Map(stagesByWorld.normal.map(stage => [stage.pokemonId, stage]));
const routeMetrics = ['gross', 'puzzles', 'actions'];

function findMegaDependency(catalog, save, stage, facts, slots, preferred, objective) {
  const needsMega = normalMissions[stage.pokemonId]?.[0] === 10;
  if (!needsMega || !(preferred & 10) || (possibleAwards('normal', stage, facts, slots, 0, preferred) & preferred & 10)) return;
  const order = [objective, ...routeMetrics.filter(metric => metric !== objective)];
  let best;
  for (const mega of megaStages) {
    const fact = `Pokémon ${mega.pokemonId} captured`;
    if (facts.has(fact) || !(possibleAwards('normal', stage, new Set([...facts, fact]), slots, 0, preferred) & preferred & 10)) continue;
    const id = `capture-${mega.pokemonId}`;
    if (!catalog.goals.some(goal => goal.id === id)) continue;
    const route = findRoute(catalog, { ...save, present: [...facts] }, id, objective, 1500);
    if (route.status !== 'found') continue;
    const changed = best && order.find(metric => best[metric] !== route[metric]);
    if (!best || (changed && route[changed] < best[changed])) best = route;
    // A single clear plus the one-time purchase is the minimum when the pencil is missing.
    if (best.puzzles === 1 && best.actions === (facts.has(megaPencilFact) ? 1 : 2)) break;
  }
  return best;
}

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
  const picrites = world === 'normal' ?
    bits.reduce((total, bit, index) => total + ((earned & ~tiles & bit) ? missionPicrites[index] : 0), 0) : 0;
  const conditions = missionTasks(world, stage.pokemonId, stage.timeGoal).filter(([bit]) => earned & bit).map(([, label]) => label);
  return { ...action, label: `${action.label}. ${conditions.join(' ')}`, reward: action.reward + picrites, muralTiles: countBits(tiles) };
}

function recordAction(action, facts, awards, slots, muralMasks) {
  const stage = action.kind === 'puzzle' && normalStages.get(action.stage);
  let result = action;
  if (stage) {
    const preferred = muralMasks?.get(stage.pokemonId) ?? relevantMask('normal', stage, false);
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
  const steps = route.steps.map(action => recordAction(action, facts, awards, save.partySlots ?? 1));
  return { ...route, steps, ...summarizeRoute(catalog, save, steps) };
}

export function projectMuralAwards(save, actions) {
  const facts = new Set(save.present);
  const awards = new Map(save.missionAwards);
  const preferred = new Map();
  muralTileMissions.forEach((entries, mural) => entries.forEach(([id, bit], tile) => {
    if (!save.murals?.[mural]?.tiles?.[tile]) preferred.set(id, (preferred.get(id) ?? 0) | bit);
  }));
  const steps = actions.map(action => recordAction(action, facts, awards, save.partySlots ?? 1, preferred));
  const murals = muralTileMissions.map((entries, mural) => {
    const tiles = entries.map(([id, bit], tile) => {
      const current = save.murals?.[mural]?.tiles?.[tile] ?? 0;
      const stage = normalStagesByEncounter.get(id);
      return current || Number(Boolean((awards.get(`normal:${stage.code}`) ?? 0) & bit));
    });
    return { tiles, missing: tiles.filter(state => !state).length, unsolved: tiles.filter(state => state !== 2).length };
  });
  return { steps, progress: { ...save, present: [...facts], missionAwards: [...awards], murals } };
}

export function canEarnMuralAwards(step, awards, facts, slots) {
  const stage = normalStages.get(step.stage);
  if (!stage) return true;
  const missing = (muralRewards[stage.pokemonId] ?? 0) & ~(awards.get(`normal:${stage.code}`) ?? 0);
  return !missing || (possibleAwards('normal', stage, facts, slots, 0, missing) & missing) === missing;
}

export function findMissionRoute(catalog, save, goal, objective) {
  const world = goal.world ?? 'normal';
  const muralNeeds = goal.murals && muralNeedsForGoal(save, goal);
  const muralMasks = muralNeeds && new Map();
  for (const { index, tiles } of muralNeeds ?? []) {
    muralTileMissions[index].forEach(([id, bit], tile) => {
      if (!tiles?.[tile]) muralMasks.set(id, (muralMasks.get(id) ?? 0) | bit);
    });
  }
  const target = muralNeeds ? muralNeeds.reduce((total, mural) => total + mural.missing, 0) : goal.target;
  let awards = new Map(save.missionAwards);
  const knownClears = new Set(save.recordedStageClears ?? []);
  let facts = new Set(save.present);
  const steps = [];
  const dependencies = new Set();
  if (world === 'alternate' && !save.alternateUnlocked) {
    dependencies.add(`Clear Stage 05-03 and Professor Tetra’s three Mega Picross tutorials, then unlock Alt-World for ${alternateWorldCost} Picrites.`);
  }
  let slots = save.partySlots ?? 1;
  const preferredFor = stage => muralMasks ? (muralMasks.get(stage.pokemonId) ?? 0) : relevantMask(world, stage, false);
  const count = () => stagesByWorld[world].reduce((total, stage) => total +
    countBits((awards.get(`${world}:${stage.code}`) ?? 0) & preferredFor(stage)), 0);
  let progress = count();
  const initialProgress = progress;
  for (const stage of stagesByWorld[world]) {
    if (progress >= target) break;
    const key = `${world}:${stage.code}`;
    const preferred = preferredFor(stage);
    const missingBits = preferred & ~(awards.get(key) ?? 0);
    if (!missingBits) continue;
    if (muralNeeds) {
      const megaRoute = findMegaDependency(catalog, save, stage, facts, slots, missingBits, objective);
      if (megaRoute) {
        steps.push(...megaRoute.steps.map(action => recordAction(action, facts, awards, slots, muralMasks)));
        progress = count();
      }
    }
    const clear = `Cleared stage ${stage.code}`;
    if (!knownClears.has(key) && (world !== 'normal' || !facts.has(clear))) {
      if (world !== 'normal') continue;
      const firstClear = { id: 'mission-stage', label: stage.label, kind: 'Pokémon', requires: [clear], forbids: [] };
      const route = findRoute({ ...catalog, goals: [firstClear] }, { ...save, present: [...facts] }, firstClear.id, objective, 1500);
      if (route.status !== 'found') continue;
      // Project the prerequisite solves first, so the stage's own clear can use
      // Pokémon caught on the way but can never use the Pokémon it awards.
      const projectedFacts = new Set(facts);
      const projectedAwards = new Map(awards);
      const planned = route.steps.map(action => recordAction(action, projectedFacts, projectedAwards, slots, muralMasks));
      const available = (projectedAwards.get(key) ?? 0) |
        possibleAwards(world, stage, projectedFacts, slots, projectedAwards.get(key) ?? 0, preferred);
      if (!(available & preferred & ~(awards.get(key) ?? 0))) continue;
      facts = projectedFacts;
      awards = projectedAwards;
      steps.push(...planned);
      progress = count();
    }
    while (progress < target) {
      const existing = awards.get(key) ?? 0;
      const earned = possibleAwards(world, stage, facts, slots, existing, preferred);
      if (!(earned & preferred) && world === 'normal') {
        const neededSlots = [2, 3, 4, 5].find(size => size > slots &&
          (possibleAwards(world, stage, facts, size, existing, preferred) & preferred));
        if (neededSlots) {
          while (slots < neededSlots) {
            const cost = partySlotCosts[slots - 1];
            slots++;
            steps.push({ ...step(`party-slots-${slots}`, `Buy a party slot to bring up to ${slots} Pokémon`),
              kind: 'upgrade', cost });
          }
          continue;
        }
      }
      if (!(earned & preferred)) break;
      const action = step(`missions-${key}-${earned}`, `Replay ${stage.label} · ${stage.mapStatus}`,
        world === 'normal' ? stage.code : undefined);
      steps.push(creditSolve(world, stage, { ...action, energy: stage.energy }, awards, earned));
      progress = count();
    }
    const unresolved = missingBits & ~(awards.get(key) ?? 0);
    if (muralNeeds && unresolved) {
      const pending = missionTasks(world, stage.pokemonId, stage.timeGoal).filter(([bit]) => bit & unresolved).map(([, label]) => label);
      dependencies.add(`${stage.label} · ${stage.mapStatus} still requires: ${pending.join(' ')}`);
    }
  }
  const partial = progress < target;
  for (const mural of muralNeeds ?? []) {
    const available = muralTileMissions[mural.index].reduce((total, [id, bit], tile) => {
      const stage = normalStagesByEncounter.get(id);
      return total + Number(mural.tiles?.[tile] === 1 ||
        (!mural.tiles?.[tile] && Boolean((awards.get(`normal:${stage.code}`) ?? 0) & bit)));
    }, 0);
    if (available) steps.push(step(`solve-mural-${mural.index}`,
      `Solve ${available} tile ${available === 1 ? 'puzzle' : 'puzzles'} in the ${mural.name}.`, undefined, available));
  }
  return { status: 'found', steps, partial, progress, targetCount: target, initialProgress,
    ...(muralNeeds ? { muralNeeds } : { medal: goal.name, remainingLabels: ['mission award', 'mission awards'] }),
    dependencies: [...dependencies],
    ...summarizeRoute(catalog, save, steps) };
}
