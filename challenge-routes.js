import { encounterSkill, medalGoals, skillNames, skillSizes } from './game-challenges.js';
import { pokemonNames } from './pokemon-names.js';
import { findRoute, summarizeRoute } from './planner.js';

const captureFact = id => `Pokémon ${id} captured`;
const metrics = ['gross', 'puzzles', 'actions'];
const makeGoal = (id, kind, label, requires) => ({ id, kind, label, requires, forbids: [] });

export const skillGoals = skillNames.flatMap((name, skill) => skillSizes.map(([width, height]) => ({
  id: `skill-${skill}-${width}`, kind: 'Skill and size', skill, width, height,
  label: `${name} · ${width} × ${height}`, name,
})));
export const challengeGoals = [...skillGoals, ...medalGoals];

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
        (!modeled.has(fact) && !confirmed.has(fact))) return [];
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
  const measure = medal.measure === 'areas' ? /^Opened Area (?!00$)\d{2}$/ : /^Pokémon \d+ captured$/;
  const candidates = tutorial ? [makeGoal('tutorial', 'Medal', 'Complete the tutorial', ['Cleared stage 00-05'])] :
    catalog.goals.filter(goal => goal.kind === (medal.measure === 'areas' ? 'Area' : 'Pokémon'));
  const count = state => tutorial ? Number(state.present.includes('Cleared stage 00-05')) : state.present.filter(fact => measure.test(fact)).length;
  let state = save;
  const steps = [];
  let limited = false;
  while (count(state) < medal.target) {
    const next = nearest(catalog, state, candidates.filter(goal => goal.requires.some(fact => !state.present.includes(fact))), objective, medal.measure);
    if (next.status !== 'found') {
      if (!steps.length) return { ...next, medal: medal.name, progress: count(state), targetCount: medal.target };
      return { status: 'found', steps, medal: medal.name, progress: count(state), targetCount: medal.target,
        partial: true, ...summarizeRoute(catalog, save, steps) };
    }
    steps.push(...next.steps);
    limited ||= next.limited;
    state = advance(state, next.steps);
  }
  return { status: 'found', steps, medal: medal.name, progress: count(state), targetCount: medal.target,
    limited, ...summarizeRoute(catalog, save, steps) };
}

export function findChallengeRoute(catalog, save, id, objective) {
  const skill = skillGoals.find(goal => goal.id === id);
  if (skill) return skillRoute(catalog, save, skill, objective);
  const medal = medalGoals.find(goal => goal.id === id);
  return medal ? medalRoute(catalog, save, medal, objective) : findRoute(catalog, save, id, objective);
}
