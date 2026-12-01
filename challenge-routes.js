import { encounterSkill, medalGoals, skillNames, skillSizes } from './game-challenges.js';
import { pokemonNames } from './pokemon-names.js';
import { findRoute, summarizeRoute } from './planner.js';
import { findMissionRoute, missionAwardCount, muralGoals, muralNeedsForGoal, totalMissionAwards, withMissionRewards } from './mission-routes.js';
import { completionGoal, completionReached, findCompletionRoute } from './completion-route.js';

const captureFact = id => `Pokémon ${id} captured`;
const metrics = ['gross', 'puzzles', 'actions'];
const makeGoal = (id, kind, label, requires) => ({ id, kind, label, requires, forbids: [] });

export const skillGoals = skillNames.flatMap((name, skill) => skillSizes.map(([width, height]) => ({
  id: `skill-${skill}-${width}`, kind: 'Skill and size', skill, width, height,
  label: `${name} · ${width} × ${height}`, name,
})));
const missionMedals = [
  ['normal', 'First Trial', 1], ['normal', 'Path of Trials: Just Started', 10],
  ['normal', 'Path of Trials: Finally Halfway', 600], ['normal', 'Path of Trials: Almost There', 999],
  ['normal', 'Ruler of the Path of Trials', totalMissionAwards('normal')],
  ['alternate', 'First Challenge in Alt-World', 1], ['alternate', 'Alt-World: Endless Road', 10],
  ['alternate', 'Alt-World: Second Half', 600],
].map(([world, name, target], index) => ({ id: `mission-medal-${index}`, kind: 'Medal', world, name, target,
  label: `${name} · Earn ${target} ${world === 'normal' ? 'normal-world' : 'alternate-world'} mission awards` }));
export const challengeGoals = [completionGoal, ...skillGoals, ...medalGoals, ...missionMedals, ...muralGoals];

const medalCount = (save, measure) => measure === 'tutorial' ? Number(save.present.includes('Cleared stage 00-05')) :
  save.present.filter(fact => (measure === 'areas' ? /^Opened Area (?!00$)\d{2}$/ : /^Pokémon \d+ captured$/).test(fact)).length;

export function isGoalComplete(goal, save, confirmed = new Set(save.present)) {
  if (goal.id === completionGoal.id) return completionReached(save);
  if (goal.murals) return muralNeedsForGoal(save, goal).every(mural => mural.unsolved === 0);
  if (goal.world) return missionAwardCount(save, goal.world) >= goal.target;
  if (goal.measure) return medalCount(save, goal.measure) >= goal.target;
  if (goal.skill !== undefined) return pokemonNames.some((_, id) => {
    if (!confirmed.has(captureFact(id))) return false;
    const provider = encounterSkill(id);
    return provider?.skill === goal.skill && provider.width >= goal.width && provider.height >= goal.height;
  });
  return goal.requires?.every(fact => confirmed.has(fact)) && !goal.forbids?.some(fact => confirmed.has(fact));
}

function better(candidate, best, order) {
  if (!best) return true;
  for (const metric of order) if (candidate[metric] !== best[metric]) return candidate[metric] < best[metric];
  return candidate.steps.length < best.steps.length;
}

function nearest(catalog, save, candidates, objective, mode) {
  const order = [objective, ...metrics.filter(metric => metric !== objective)];
  const confirmed = new Set(save.present);
  const owned = candidates.find(goal => goal.requires.every(fact => confirmed.has(fact)));
  if (owned) return { status: 'found', steps: [], target: owned.label, ...summarizeRoute(catalog, save, []) };

  let best;
  const relevantFact = new Set(candidates.flatMap(goal => goal.requires));
  const candidateByFact = new Map(candidates.map(goal => [goal.requires[0], goal]));
  const direct = catalog.actions.filter(action => action.adds.some(fact => relevantFact.has(fact)) &&
    action.requires.every(fact => confirmed.has(fact)) && action.forbids.every(fact => !confirmed.has(fact)));
  for (const action of direct) {
    const target = candidateByFact.get(action.adds.find(fact => relevantFact.has(fact))).label;
    const candidate = { status: 'found', steps: [action], target, ...summarizeRoute(catalog, save, [action]) };
    if (better(candidate, best, order)) best = candidate;
  }
  // Capture goals require at least one puzzle. A free immediate clear is optimal.
  if (mode === 'captures' && best?.gross === 0 && best.puzzles === 1 && best.actions === 1) return best;

  let limited = false;
  for (const goal of candidates) {
    const candidate = findRoute({ ...catalog, goals: [goal] }, save, goal.id, objective, 2500);
    limited ||= candidate.status === 'limit';
    if (candidate.status === 'found' && better(candidate, best, order)) best = { ...candidate, target: goal.label };
  }
  return best ? { ...best, limited } : { status: limited ? 'limit' : 'unreachable' };
}

function skillRoute(catalog, save, goal, objective) {
  const modeled = new Set(catalog.goals.filter(item => item.kind === 'Pokémon').flatMap(item => item.requires));
  const confirmed = new Set(save.present);
  const candidates = pokemonNames.flatMap((name, id) => {
    const skill = encounterSkill(id);
    const fact = captureFact(id);
    if (skill?.skill !== goal.skill || skill.width < goal.width || skill.height < goal.height ||
        (!confirmed.has(fact) && (!modeled.has(fact) || name.startsWith('Mega ')))) return [];
    return [makeGoal(`provider-${id}`, 'Pokémon', `${name} (${skill.width} × ${skill.height})`, [fact])];
  });
  return nearest(catalog, save, candidates, objective, 'captures');
}

function advance(save, steps) {
  const present = new Set(save.present);
  const absent = new Set(save.absent);
  for (const step of steps) {
    for (const fact of step.removes) { present.delete(fact); absent.add(fact); }
    for (const fact of step.adds) { absent.delete(fact); present.add(fact); }
  }
  return { ...save, present: [...present], absent: [...absent] };
}

function medalRoute(catalog, save, medal, objective) {
  const tutorial = medal.measure === 'tutorial';
  const remainingLabels = tutorial ? ['tutorial clear', 'tutorial clears'] :
    medal.measure === 'areas' ? ['area unlock', 'area unlocks'] : ['Pokémon catch', 'Pokémon catches'];
  const candidates = tutorial ? [makeGoal('tutorial', 'Medal', 'Complete the tutorial', ['Cleared stage 00-05'])] :
    catalog.goals.filter(goal => goal.kind === (medal.measure === 'areas' ? 'Area' : 'Pokémon'));
  const count = state => medalCount(state, medal.measure);
  let state = save;
  const steps = [];
  let limited = false;
  while (count(state) < medal.target) {
    const next = nearest(catalog, state, candidates.filter(goal => goal.requires.some(fact => !state.present.includes(fact))), objective, medal.measure);
    if (next.status !== 'found') {
      if (!steps.length) return { ...next, medal: medal.name, remainingLabels, initialProgress: count(save), targetCount: medal.target };
      return { status: 'found', steps, medal: medal.name, progress: count(state), targetCount: medal.target,
        remainingLabels, initialProgress: count(save), partial: true, ...summarizeRoute(catalog, save, steps) };
    }
    steps.push(...next.steps);
    limited ||= next.limited;
    state = advance(state, next.steps);
  }
  return { status: 'found', steps, medal: medal.name, progress: count(state), targetCount: medal.target,
    remainingLabels, initialProgress: count(save), limited, ...summarizeRoute(catalog, save, steps) };
}

export function findChallengeRoute(catalog, save, id, objective) {
  if (id === completionGoal.id) return findCompletionRoute(catalog, save, objective);
  const skill = skillGoals.find(goal => goal.id === id);
  if (skill) return withMissionRewards(catalog, save, skillRoute(catalog, save, skill, objective));
  const mission = [...missionMedals, ...muralGoals].find(goal => goal.id === id);
  if (mission) return findMissionRoute(catalog, save, mission, objective);
  const medal = medalGoals.find(goal => goal.id === id);
  const route = medal ? medalRoute(catalog, save, medal, objective) : findRoute(catalog, save, id, objective);
  return withMissionRewards(catalog, save, route);
}
