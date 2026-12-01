import { energySchedule } from './energy-estimate.js';

const has = (object, key) => Object.hasOwn(object, key);
const count = value => Number.isSafeInteger(value) && value >= 0;
const identifier = value => typeof value === 'string' && value.trim() !== '';

export function validateSave(save) {
  if (!save || save.version !== 1 || !identifier(save.ruleset) || !Array.isArray(save.present) ||
      !Array.isArray(save.absent) || ![...save.present, ...save.absent].every(x => typeof x === 'string' && x) ||
      new Set([...save.present, ...save.absent]).size !== save.present.length + save.absent.length ||
      (save.picrites !== null && !count(save.picrites)) || typeof save.complete !== 'boolean' ||
      (save.trainingMinimum !== null && !count(save.trainingMinimum))) {
    throw new Error('Expected a version 1 normalized save. See the data format in the README.');
  }
  return save;
}

export function validateCatalog(catalog) {
  const strings = list => Array.isArray(list) && list.every(x => typeof x === 'string' && x);
  const named = item => item && typeof item.id === 'string' && item.id && typeof item.label === 'string' && item.label;
  const unique = items => new Set(items.map(item => item.id)).size === items.length;
  const requirements = item => strings(item.requires) && strings(item.forbids);
  const validStages = stages => Array.isArray(stages) && stages.every(stage => named(stage) && requirements(stage) &&
    typeof stage.attemptsComplete === 'boolean' && Array.isArray(stage.missions) && stage.missions.length > 0 &&
    stage.missions.every(named) && unique(stage.missions) && Array.isArray(stage.attempts) &&
    stage.attempts.every(attempt => attempt && typeof attempt.label === 'string' && requirements(attempt) &&
      strings(attempt.missions) && attempt.missions.every(id => stage.missions.some(mission => mission.id === id))));
  const kinds = ['puzzle', 'unlock', 'upgrade', 'training', 'claim', 'instruction'];
  const mapDataValid = () => {
    const ids = new Set(catalog.stages.map(stage => stage.id));
    return (catalog.mapEdges === undefined || (Array.isArray(catalog.mapEdges) && catalog.mapEdges.every(edge =>
      edge && edge.from !== edge.to && ids.has(edge.from) && ids.has(edge.to) && identifier(edge.label)))) &&
      catalog.actions.every(action => action.stage === undefined || ids.has(action.stage));
  };
  if (!catalog || catalog.version !== 1 || !identifier(catalog.ruleset) || !identifier(catalog.label) || !validStages(catalog.stages) ||
      !unique(catalog.stages) || !Array.isArray(catalog.goals) || !catalog.goals.every(goal => named(goal) &&
        ['Pokémon', 'Skill and size', 'Medal', 'Mural', 'Area'].includes(goal.kind) && requirements(goal)) || !unique(catalog.goals) ||
      !Array.isArray(catalog.actions) || !catalog.actions.every(action => named(action) && requirements(action) &&
        kinds.includes(action.kind) && count(action.cost) && count(action.reward) && strings(action.adds) &&
        strings(action.removes) && !action.adds.some(fact => action.removes.includes(fact))) || !unique(catalog.actions) ||
      !Array.isArray(catalog.trainingLevels) || !catalog.trainingLevels.every(level => named(level) &&
        requirements(level) && count(level.minimum)) || typeof catalog.trainingProgressionComplete !== 'boolean' || !mapDataValid()) {
    throw new Error('Expected a version 1 rules catalog. See the data format in the README.');
  }
  return catalog;
}

function progress(save) {
  return new Map([...save.present.map(fact => [fact, true]), ...(save.complete ? [] : save.absent.map(fact => [fact, false]))]);
}

function check(rule, facts, complete) {
  const blocked = [];
  const unknown = [];
  for (const [list, expected] of [[rule.requires, true], [rule.forbids, false]]) {
    for (const fact of list) {
      const value = facts.get(fact) ?? (complete ? false : undefined);
      if (value === undefined) unknown.push(`Progress unknown: ${fact}`);
      else if (value !== expected) blocked.push(expected ? `Requires ${fact}` : `Conflicts with ${fact}`);
    }
  }
  return { status: blocked.length ? 'Blocked' : unknown.length ? 'Unknown' : 'Feasible', reasons: [...blocked, ...unknown] };
}

function combineAttempts(attempts, needed, stage) {
  const candidates = attempts.filter(attempt => needed.every(id => attempt.missions.includes(id)));
  if (candidates.some(attempt => attempt.status === 'Feasible')) return { status: 'Feasible', reasons: [] };
  const unknown = candidates.some(attempt => attempt.status === 'Unknown') || !stage.attemptsComplete;
  const reasons = candidates.flatMap(attempt => attempt.reasons.map(reason => `${attempt.label}: ${reason}`));
  if (!stage.attemptsComplete) reasons.push('Attempt coverage is incomplete.');
  else if (!candidates.length) reasons.push('No modeled legal attempt satisfies these missions together.');
  return { status: unknown ? 'Unknown' : 'Blocked', reasons: [...new Set(reasons)] };
}

export function evaluate(catalog, save) {
  const facts = progress(save);
  return catalog.stages.map(stage => {
    const access = check(stage, facts, save.complete);
    const attempts = stage.attempts.map(attempt => ({ ...attempt, ...check(attempt, facts, save.complete) }));
    const current = ids => {
      const attempt = combineAttempts(attempts, ids, stage);
      const statuses = [access.status, attempt.status];
      const status = ['Blocked', 'Unknown', 'Feasible'].find(value => statuses.includes(value));
      return { status, reasons: [...access.reasons, ...attempt.reasons] };
    };
    const missions = stage.missions.map(mission => {
      const historical = facts.get(mission.id) ?? (save.complete ? false : undefined);
      return { ...mission, historical, ...current([mission.id]) };
    });
    const simultaneous = current(missions.map(mission => mission.id));
    const allDone = missions.every(mission => mission.historical === true);
    const anyIncomplete = missions.some(mission => mission.historical === false);
    const status = allDone ? 'Completed' : simultaneous.status === 'Feasible' && !anyIncomplete ? 'Unknown' : simultaneous.status;
    return { id: stage.id, label: stage.label, missions, simultaneous, status,
      reasons: status === 'Unknown' && simultaneous.status === 'Feasible' ? ['Mission history is incomplete.'] : simultaneous.reasons };
  });
}

const metrics = ['gross', 'puzzles', 'actions'];
const counted = new Set(['puzzle', 'unlock', 'upgrade', 'training']);
const stateKey = facts => JSON.stringify([...facts].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));

class Heap {
  items = [];
  constructor(compare) { this.compare = compare; }
  push(item) {
    let i = this.items.length;
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);
      if (this.compare(this.items[parent], item) <= 0) break;
      this.items[i] = this.items[parent];
      i = parent;
    }
    this.items[i] = item;
  }
  pop() {
    const first = this.items[0];
    const last = this.items.pop();
    if (!this.items.length) return first;
    let i = 0;
    while (i * 2 + 1 < this.items.length) {
      let child = i * 2 + 1;
      if (child + 1 < this.items.length && this.compare(this.items[child + 1], this.items[child]) < 0) child++;
      if (this.compare(last, this.items[child]) <= 0) break;
      this.items[i] = this.items[child];
      i = child;
    }
    this.items[i] = last;
    return first;
  }
}

// The game catalog adds facts permanently. Searching backward from the target
// avoids exploring unrelated clear orders when a board has several entrances.
function findPermanentRoute(catalog, save, goal, compare, limit) {
  const initial = new Set(save.present);
  if (goal.forbids.some(fact => initial.has(fact))) return { status: 'unreachable' };
  const reachable = new Set(initial);
  const pending = catalog.actions.filter(action => !action.forbids.some(fact => initial.has(fact) || goal.forbids.includes(fact)));
  const producers = new Map();
  let changed;
  do {
    changed = false;
    for (let i = pending.length - 1; i >= 0; i--) {
      const action = pending[i];
      if (!action.requires.every(fact => reachable.has(fact))) continue;
      pending.splice(i, 1);
      for (const fact of action.adds) {
        reachable.add(fact);
        if (!producers.has(fact)) producers.set(fact, []);
        producers.get(fact).push(action);
      }
      changed = true;
    }
  } while (changed);
  if (!goal.requires.every(fact => reachable.has(fact))) return { status: 'unreachable' };

  const available = [...new Set([...producers.values()].flat())];
  const lowerBounds = Object.fromEntries(['gross', 'puzzles', 'actions', 'steps'].map(metric => {
    const estimates = new Map([...initial].map(fact => [fact, 0]));
    do {
      changed = false;
      for (const action of available) {
        const cost = metric === 'gross' ? action.cost : metric === 'puzzles' ? Number(action.kind === 'puzzle') :
          metric === 'actions' ? Number(counted.has(action.kind)) : 1;
        const estimate = cost + Math.max(0, ...action.requires.map(fact => estimates.get(fact) ?? Infinity));
        for (const fact of action.adds) {
          if (estimate >= (estimates.get(fact) ?? Infinity)) continue;
          estimates.set(fact, estimate);
          changed = true;
        }
      }
    } while (changed);
    return [metric, estimates];
  }));
  // A prerequisite may help several goals. Using the largest lower bound
  // for each metric avoids charging for shared prerequisites more than once.
  const project = node => Object.fromEntries(Object.entries(lowerBounds).map(([metric, estimates]) =>
    [metric, node[metric] + Math.max(0, ...[...node.needed].map(fact => estimates.get(fact)))]));
  const needed = new Set(goal.requires.filter(fact => !initial.has(fact)));
  const keyFor = facts => JSON.stringify([...facts].sort());
  const root = { needed, key: keyFor(needed), gross: 0, puzzles: 0, actions: 0, steps: 0 };
  root.estimate = project(root);
  const queue = new Heap((a, b) => compare(a.estimate, b.estimate) || compare(b, a));
  const best = new Map([[root.key, root]]);
  queue.push(root);
  let explored = 0;
  while (queue.items.length) {
    const node = queue.pop();
    if (best.get(node.key) !== node) continue;
    if (++explored > limit) return { status: 'limit' };
    if (!node.needed.size) {
      const steps = [];
      for (let cursor = node; cursor.action; cursor = cursor.previous) steps.push(cursor.action);
      return { status: 'found', steps, ...summarizeRoute(catalog, save, steps) };
    }
    for (const action of new Set([...node.needed].flatMap(fact => producers.get(fact) ?? []))) {
      const needed = new Set(node.needed);
      for (const fact of action.adds) needed.delete(fact);
      for (const fact of action.requires) if (!initial.has(fact)) needed.add(fact);
      const key = keyFor(needed);
      const next = { needed, key, action, previous: node, gross: node.gross + action.cost,
        puzzles: node.puzzles + Number(action.kind === 'puzzle'),
        actions: node.actions + Number(counted.has(action.kind)), steps: node.steps + 1 };
      if (best.has(key) && compare(best.get(key), next) <= 0) continue;
      next.estimate = project(next);
      best.set(key, next);
      queue.push(next);
    }
  }
  return { status: 'unreachable' };
}

export function findRoute(catalog, save, goalId, objective, limit = 100_000) {
  const goal = catalog.goals.find(item => item.id === goalId);
  if (!goal || !metrics.includes(objective)) throw new Error('Select a valid goal and objective.');
  const order = [objective, ...metrics.filter(metric => metric !== objective), 'steps'];
  const compare = (a, b) => {
    for (const metric of order) if (a[metric] !== b[metric]) return a[metric] - b[metric];
    return 0;
  };
  if (catalog.permanentProgress && save.complete) return findPermanentRoute(catalog, save, goal, compare, limit);
  const initial = progress(save);
  const removable = new Set(catalog.actions.flatMap(action => action.removes));
  const required = new Set(), forbidden = new Set();
  const addRequirements = rule => {
    for (const fact of rule.requires) if (initial.get(fact) !== true || removable.has(fact)) required.add(fact);
    for (const fact of rule.forbids) forbidden.add(fact);
  };
  addRequirements(goal);
  const relevant = new Set();
  let grew;
  do {
    grew = false;
    for (const action of catalog.actions) {
      if (relevant.has(action) || (!action.adds.some(fact => required.has(fact)) && !action.removes.some(fact => forbidden.has(fact)))) continue;
      relevant.add(action);
      grew = true;
      addRequirements(action);
    }
  } while (grew);
  const actions = catalog.actions.filter(action => relevant.has(action));
  const start = { facts: initial, key: stateKey(initial), gross: 0, puzzles: 0, actions: 0, steps: 0 };
  const queue = new Heap(compare);
  const best = new Map([[start.key, start]]);
  queue.push(start);
  let explored = 0;
  let unknown = false;
  while (queue.items.length) {
    const node = queue.pop();
    if (best.get(node.key) !== node) continue;
    if (++explored > limit) return { status: 'limit' };
    const goalStatus = check(goal, node.facts, save.complete).status;
    if (goalStatus === 'Feasible') {
      const steps = [];
      for (let cursor = node; cursor.action; cursor = cursor.previous) steps.push(cursor.action);
      steps.reverse();
      return { status: 'found', steps, ...summarizeRoute(catalog, save, steps) };
    }
    unknown ||= goalStatus === 'Unknown';
    for (const action of actions) {
      const status = check(action, node.facts, save.complete).status;
      unknown ||= status === 'Unknown';
      if (status !== 'Feasible') continue;
      const facts = new Map(node.facts);
      for (const fact of action.adds) facts.set(fact, true);
      for (const fact of action.removes) {
        if (save.complete) facts.delete(fact);
        else facts.set(fact, false);
      }
      const key = stateKey(facts);
      const next = { facts, key, action, previous: node, gross: node.gross + action.cost,
        puzzles: node.puzzles + Number(action.kind === 'puzzle'),
        actions: node.actions + Number(counted.has(action.kind)), steps: node.steps + 1 };
      if (best.has(key) && compare(best.get(key), next) <= 0) continue;
      best.set(key, next);
      queue.push(next);
    }
  }
  return { status: unknown ? 'unknown' : 'unreachable' };
}

export function summarizeRoute(catalog, save, steps) {
  let gross = 0, earned = 0, minimum = 0, funds = save.picrites, days = 0;
  let training = save.trainingMinimum;
  const facts = progress(save);
  const bonus = (save.trainingBonus ?? 0) + (save.trainingTimeBonus ?? 0);
  const schedule = energySchedule(save);
  let energy = 0;
  for (const step of steps) {
    const reward = training ? training + bonus : 0;
    schedule?.take(step, reward);
    energy += (step.energy ?? 0) * (step.repetitions ?? 1);
    gross += step.cost;
    minimum = Math.max(minimum, gross - earned);
    earned += step.reward;
    if (funds !== null) {
      if (funds < step.cost) {
        if (!reward) funds = days = null;
        else {
          const needed = Math.ceil((step.cost - funds) / reward);
          days += needed;
          funds += needed * reward;
        }
      }
      if (funds !== null) funds += step.reward - step.cost;
    }
    for (const fact of step.adds) facts.set(fact, true);
    for (const fact of step.removes) facts.set(fact, false);
    if (catalog.baseTrainingRewards && training !== null) {
      const count = [...facts].filter(([fact, value]) => value && /^Opened Area (?!00$)\d{2}$/.test(fact)).length;
      training = Math.max(training, catalog.baseTrainingRewards[count] ?? 0);
    } else if (catalog.trainingProgressionComplete && training !== null) {
      for (const level of catalog.trainingLevels) {
        if (check(level, facts, save.complete).status === 'Feasible') training = Math.max(training, level.minimum);
      }
    }
  }
  return { gross, net: gross - earned, minimum, additional: save.picrites === null ? null : Math.max(0, minimum - save.picrites),
    puzzles: steps.filter(step => step.kind === 'puzzle').reduce((n, step) => n + (step.repetitions ?? 1), 0),
    actions: steps.filter(step => counted.has(step.kind)).reduce((n, step) => n + (step.repetitions ?? 1), 0),
    days: save.picrites === null ? null : days, energy, calendarDays: steps.length ? schedule?.days : 0 };
}
