import { alternateMissions, encounterSkills, medalThresholds, normalMissions } from './game-challenge-data.js';
import { pokemonNames } from './pokemon-names.js';

const types = ['Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground',
  'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy'];
export const skillNames = ['Blue Force', 'Rising Reveal', 'Slash Reveal', 'Cross Reveal', 'Square Reveal',
  'Diamond Reveal', 'Scatter Reveal', 'Auto Fix X', 'Auto Fix', 'Hyper Scan', 'Slow Time', 'Freeze Time'];
const skillGroups = ['reveal', 'fix', 'time'];
export const skillSizes = [[10, 10], [15, 15], [20, 15]];
export const encounterType = id => types[encounterSkills[id]?.[2]];

export function encounterSkill(id) {
  const [skill, rank] = encounterSkills[id] ?? [];
  if (!skillNames[skill] || !skillSizes[rank]) return null;
  const [width, height] = skillSizes[rank];
  return { skill, name: skillNames[skill], width, height };
}

export function missionTasks(world, id, timeGoal) {
  const record = (world === 'normal' ? normalMissions : alternateMissions)[id];
  if (!record) return [];
  const [party, subject, count, activation, skill, uses] = record;
  const type = `${types[subject]}-type Pokémon`;
  const partyRule = {
    1: `Bring at most ${count} Pokémon.`,
    2: 'Solve with an empty party.',
    3: `Bring ${pokemonNames[subject]}.`,
    4: `Bring at least one ${type}.`,
    5: `Bring at most ${count} ${type}.`,
    6: `Bring only ${type}.`,
    7: `Bring at least ${count} Pokémon.`,
    8: `Bring at least ${count} ${type}.`,
    9: `Bring no ${type}.`,
    10: 'Bring at least one Mega-Evolved Pokémon.',
    12: 'Bring no Mega-Evolved Pokémon.',
    13: 'Bring at least one Legendary or Mythical Pokémon.',
    14: 'Bring only Legendary or Mythical Pokémon.',
    16: 'Bring no Legendary or Mythical Pokémon.',
  }[party];
  const skillRule = {
    17: `Activate skills at most ${uses} times.`,
    18: `Activate ${skillNames[skill]} at least once.`,
    19: `Activate ${skillNames[skill]} at most ${uses} times.`,
    20: `Use ${skillNames[skill]} as your only skill.`,
    21: `Solve without ${skillNames[skill]}.`,
    22: `Use only ${skillGroups[skill]} skills.`,
    23: 'Solve without reveal skills.',
  }[activation];
  const time = timeGoal == null ? null : `Finish within ${Math.floor(timeGoal / 60)}:${String(timeGoal % 60).padStart(2, '0')}.`;
  const items = [[1, time], [2, partyRule], [4, skillRule]].filter(([, label]) => Boolean(label));
  if (items.length) items.push([8, 'Meet every mission requirement in the same solve.']);
  return items;
}

export function missionRequirements(world, id, timeGoal) {
  return missionTasks(world, id, timeGoal).map(([, label]) => label);
}

const skillGroupById = [2, 0, 0, 0, 0, 0, 0, 1, 1, 0, 2, 2];

export function missionFeasibility(world, stage, captured, partySlots) {
  const record = (world === 'normal' ? normalMissions : alternateMissions)[stage.pokemonId];
  if (!record) return new Map();
  const [party, subject, count, activation, skill] = record;
  const owned = [...captured];
  const isType = id => encounterSkills[id]?.[2] === subject;
  const isMega = id => Boolean(encounterSkills[id]?.[3]);
  const isLegendary = id => Boolean(encounterSkills[id]?.[4]);
  const skillFits = id => {
    const provider = encounterSkill(id);
    return provider && provider.width >= stage.width && provider.height >= stage.height &&
      (activation === 22 ? skillGroupById[provider.skill] === skill : provider.skill === skill);
  };
  const requiredSkill = [18, 20, 22].includes(activation);
  const providers = requiredSkill ? owned.filter(skillFits) : [null];
  let requiredParty = 0;
  let members = owned;
  let eligible = () => true;
  let max = partySlots;
  switch (party) {
    case 1: max = Math.min(max, count); break;
    case 2: max = 0; break;
    case 3: requiredParty = 1; eligible = id => id === subject; break;
    case 4: requiredParty = 1; eligible = isType; break;
    case 5: break;
    case 6: requiredParty = 1; members = owned.filter(isType); break;
    case 7: requiredParty = count; break;
    case 8: requiredParty = count; eligible = isType; break;
    case 9: members = owned.filter(id => !isType(id)); break;
    case 10: requiredParty = 1; eligible = isMega; break;
    case 12: members = owned.filter(id => !isMega(id)); break;
    case 13: requiredParty = 1; eligible = isLegendary; break;
    case 14: requiredParty = 1; members = owned.filter(isLegendary); break;
    case 16: members = owned.filter(id => !isLegendary(id)); break;
    default: break;
  }
  const canFit = provider => {
    if (provider !== null && (!members.includes(provider) || (party === 5 && count === 0 && isType(provider)))) return false;
    const extra = provider !== null && (!requiredParty || !eligible(provider)) ? 1 : 0;
    return requiredParty + extra <= max && members.filter(eligible).length >= requiredParty;
  };
  const partyStatus = canFit(null) ? 'Feasible' : 'Blocked';
  const skillStatus = providers.length && (!requiredSkill || partySlots > 0) ? 'Feasible' : 'Blocked';
  const together = partyStatus === 'Blocked' || skillStatus === 'Blocked' ? 'Blocked' :
    providers.some(canFit) ? 'Feasible' : 'Blocked';
  return new Map([[1, 'Feasible'], [2, partyStatus], [4, skillStatus], [8, together]]);
}

// Check acquisition-dependent parts of a mission. Party slots, cooldowns,
// historical mission awards and simultaneous feasibility are not inferred.
export function newMissionOptions(world, stage, before, after, earned = 0) {
  const rules = (world === 'normal' ? normalMissions : alternateMissions)[stage.pokemonId];
  if (!rules) return [];
  const [party, subject, count, activation, skill] = rules;
  const reached = predicate => !predicate(before) && predicate(after);
  const changes = [];
  if (!(earned & 2) && party === 3 && reached(owned => owned.has(subject))) changes.push(`You can now bring ${pokemonNames[subject]}.`);
  if (!(earned & 2) && [4, 6, 8].includes(party) && reached(owned => [...owned].filter(id => encounterSkills[id]?.[2] === subject).length >= (party === 8 ? count : 1))) {
    changes.push(`Your roster now has the required ${types[subject]}-type Pokémon.`);
  }
  const canUse = owned => [...owned].some(id => {
    const provider = encounterSkill(id);
    return provider?.skill === skill && provider.width >= stage.width && provider.height >= stage.height;
  });
  if (!(earned & 4) && activation === 18 && reached(canUse)) changes.push(`You can now bring a Pokémon with ${skillNames[skill]} for this puzzle size.`);
  return changes;
}

const [five, ten, twenty, catchTen, catchFifty, catchHundred, catchTwoHundred] = medalThresholds;
export const medalGoals = [
  ['first-step', 'First Step', 'tutorial', 1],
  ['first-journey', 'First Journey', 'areas', 1],
  ['new-traveler', 'New Traveler', 'areas', five],
  ['super-traveler', 'Super Traveler', 'areas', ten],
  ['hyper-traveler', 'Hyper Traveler', 'areas', twenty],
  ['master-traveler', 'Master Traveler', 'areas', 30],
  ['first-friend', 'First Friend', 'captures', 1],
  ['novice-trainer', 'Novice Pokémon Trainer', 'captures', catchTen],
  ['intermediate-trainer', 'Intermediate Pokémon Trainer', 'captures', catchFifty],
  ['super-trainer', 'Super Pokémon Trainer', 'captures', catchHundred],
  ['hyper-trainer', 'Hyper Pokémon Trainer', 'captures', catchTwoHundred],
  ['master-trainer', 'Master Pokémon Trainer', 'captures', 304],
].map(([id, name, measure, target]) => ({ id: `medal-${id}`, name, kind: 'Medal', measure, target,
  label: `${name} · ${measure === 'tutorial' ? 'Finish the tutorial' : measure === 'areas' ? `Open ${target} ${target === 1 ? 'area' : 'areas'}` : `Catch ${target} Pokémon`}` }));
