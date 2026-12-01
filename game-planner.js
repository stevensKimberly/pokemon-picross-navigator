import { gameArea, areaLabel, isMegaStage } from './game-reference.js';
import { stageCode } from './game-save.js';
import { areaCosts, baseTrainingRewards, openingClearGifts, megaPencilCost } from './game-rules-data.js';
import { gameMaps } from './game-map-data.js';
import { rareEncounters } from './game-stage-data.js';

const ruleset = 'pokemon-picross-opening';
const clearFact = (area, stage) => `Cleared stage ${stageCode(area, stage)}`;
const areaFact = area => `Opened ${areaLabel(area)}`;
const ownedFact = id => `Pokémon ${id} captured`;
export const megaPencilFact = 'Mega Pencil owned';
// Each prerequisite and gate is a normal-world Spot connection checked against
// the published area requirements. Special encounters stay out of the model.
const opening = [
  { prerequisites: [0, 1, 2, 3, 4], exits: [[5, 1]] },
  { prerequisites: [0, 1, 2], exits: [[3, 2]] },
  { prerequisites: [0, 1, 2, 3], exits: [[3, 3]] },
  { prerequisites: [0, 1, 2, 2, 3], exits: [[3, 4]] },
  { prerequisites: [0, 1, 2, 3, 4, 2], exits: [[4, 5]] },
  { prerequisites: [0, null, 1, 3, 3, 1], exits: [[4, 6], [5, 7]] },
];
const rule = (requires = [], forbids = []) => ({ requires, forbids });
const goals = [];
const stages = [];
const actions = [];

function entranceRequirements(area, from) {
  const exit = gameMaps.normal[from].links.find(link => link.includes(`a${area}`));
  const gate = exit?.find(point => typeof point === 'number');
  return gate === undefined ? null : [areaFact(from), clearFact(from, gate)];
}

// Later exits whose guide prerequisite is the same stage that meets the exit
// on the Spot board. Disputed links and alternate-world gates are omitted.
const laterGates = [
  [6, 5, 8], [8, 4, 9], [8, 5, 10], [9, 3, 11], [12, 4, 13], [12, 3, 14],
  [14, 6, 16], [14, 8, 17], [15, 6, 18], [18, 7, 20], [20, 11, 21], [20, 12, 22],
  [21, 6, 23], [21, 7, 24], [22, 6, 25], [23, 10, 26], [24, 11, 27], [25, 11, 28], [26, 12, 29],
];

function addGate(area, gate, destination, reverse = false) {
  const open = areaFact(destination);
  actions.push({ id: reverse ? `enter-${destination}-from-${area}` : `enter-${destination}`,
    label: reverse ? `Open ${areaLabel(destination)} from ${areaLabel(area)}` : `Open ${areaLabel(destination)}`,
    kind: 'unlock', mapFrom: area, mapTo: destination, ...rule([clearFact(area, gate)], [open]),
    cost: areaCosts[destination], reward: 0, adds: [open], removes: [] });
  if (!goals.some(goal => goal.id === `area-${destination}`)) {
    goals.push({ id: `area-${destination}`, label: `Open ${areaLabel(destination)}`, kind: 'Area', ...rule([open]) });
  }
}

function addStage(area, n, encounter, paths, reward) {
  const code = stageCode(area, n);
  const label = `${encounter.label} · ${encounter.mapStatus}`;
  const cleared = clearFact(area, n);
  const capture = encounter.pokemonName ? ownedFact(encounter.pokemonId) : null;
  stages.push({ id: code, label, ...rule([areaFact(area)]), attemptsComplete: true,
    missions: [{ id: cleared, label: 'First clear' }],
    attempts: paths.map((requires, index) => ({ label: `Reach from path ${index + 1}`, ...rule(requires), missions: [cleared] })) });
  for (const [index, requires] of paths.entries()) {
    actions.push({ id: `clear-${code}${index ? `-${index}` : ''}`, label: `Clear ${label}`, stage: code, kind: 'puzzle',
      energy: encounter.energy, ...(code === '01-02' ? { minimumEnergyCapacity: 200 } : {}),
      ...rule([areaFact(area), ...requires], [cleared]), cost: 0, reward, adds: capture ? [cleared, capture] : [cleared], removes: [] });
  }
  if (capture) goals.push({ id: `capture-${encounter.pokemonId}`, label: `Catch ${encounter.pokemonName}`, kind: 'Pokémon', ...rule([capture]) });
}

for (const [area, { prerequisites, exits }] of opening.entries()) {
  const reference = gameArea('normal', area);
  for (const [index, previous] of prerequisites.entries()) {
    if (previous === null) continue;
    const n = index + 1;
    const encounter = reference.stages[n - 1];
    const reward = area === 0 ? openingClearGifts[n - 1] : area === 1 && n === 1 ? openingClearGifts[5] : 0;
    const paths = [previous ? [clearFact(area, previous)] : []];
    if (area > 0) {
      for (const [from, to] of gameMaps.normal[area].links) {
        const neighbor = from === n ? to : to === n ? from : null;
        if (typeof neighbor === 'string' && Number(neighbor.slice(1)) > area) {
          const entry = entranceRequirements(area, Number(neighbor.slice(1)));
          if (entry) paths.push(entry);
        } else if (typeof neighbor === 'number' && neighbor !== previous && prerequisites[neighbor - 1] !== undefined &&
            prerequisites[neighbor - 1] !== null) {
          paths.push([clearFact(area, neighbor)]);
        }
      }
    }
    addStage(area, n, encounter, paths, reward);
  }
  for (const [gate, destination] of exits) addGate(area, gate, destination);
}

const special = new Set([...rareEncounters, 275, 298, 303, 304, 305]);
for (let area = opening.length; area < gameMaps.normal.length; area++) {
  const reference = gameArea('normal', area);
  const { links, puzzles } = gameMaps.normal[area];
  const ordinary = new Set(reference.stages.slice(0, puzzles).filter(encounter =>
    !special.has(encounter.pokemonId) && !/^(Mega |Primal )/.test(encounter.pokemonName)).map(encounter => Number(encounter.id)));
  for (let n = 1; n <= puzzles; n++) {
    const encounter = reference.stages[n - 1];
    if (!ordinary.has(n)) continue;
    const neighbors = links.filter(link => link.includes(n)).map(link => link[0] === n ? link[1] : link[0]);
    const paths = neighbors.filter(id => ordinary.has(id)).sort((a, b) => a - b).map(id => [clearFact(area, id)]);
    for (const id of neighbors.filter(id => typeof id === 'string')) {
      const from = Number(id.slice(1));
      if (from === area) continue;
      const entry = entranceRequirements(area, from);
      if (entry) paths.push(entry);
    }
    if (!paths.length) continue;
    addStage(area, n, encounter, paths, 0);
  }
}
for (const [area, gate, destination] of laterGates) {
  const links = gameMaps.normal[area].links;
  if (!links.some(link => link.includes(gate) && link.includes(`a${destination}`))) throw new Error(`Unmatched area gate: ${destination}`);
  if (stages.some(stage => stage.id === stageCode(area, gate))) addGate(area, gate, destination);
}

// A save can already have the later area open through a different branch.
// The reciprocal exit on that board supplies an independent entrance.
for (const [area, { links }] of gameMaps.normal.entries()) {
  for (const link of links) {
    const marker = link.find(point => typeof point === 'string');
    if (!marker) continue;
    const destination = Number(marker.slice(1));
    const gate = link.find(point => typeof point === 'number');
    if (destination > 0 && destination < area && stages.some(stage => stage.id === stageCode(area, gate))) {
      addGate(area, gate, destination, true);
    }
  }
}

actions.push({ id: 'buy-mega-pencil', label: 'Buy the Mega Pencil from Professor Tetra', kind: 'upgrade',
  ...rule([areaFact(5)], [megaPencilFact]), cost: megaPencilCost, reward: 0, adds: [megaPencilFact], removes: [] });
for (const [area, { links }] of gameMaps.normal.entries()) {
  const { stages: board } = gameArea('normal', area);
  for (const encounter of board.filter(isMegaStage)) {
    const n = Number(encounter.id);
    const species = encounter.pokemonName.replace(/^Mega /, '').replace(/ [XY]$/, '');
    const base = board.find(stage => stage.pokemonName === species && links.some(link =>
      link.includes(n) && link.includes(Number(stage.id))));
    if (base) addStage(area, n, encounter, [[clearFact(area, Number(base.id)), megaPencilFact]], 0);
  }
}

export const openingCatalog = {
  ruleset, version: 1, label: 'Pokémon Picross · Normal-world routes', stages, actions, goals,
  permanentProgress: true,
  trainingProgressionComplete: true,
  baseTrainingRewards,
  trainingLevels: [1, 5].map(area => ({ id: `base-training-${area}`, label: `Daily Training in ${areaLabel(area)}`,
    ...rule([areaFact(area)]), minimum: baseTrainingRewards[area] })),
};

export function openingSave(progress) {
  const furthest = Math.max(...progress.openedAreas);
  const present = [areaFact(0)];
  let confirmedAreas = 0;
  for (const [area, record] of gameMaps.normal.entries()) {
    for (let n = 1; n <= record.puzzles; n++) {
      if (progress.stages.get(`normal:${stageCode(area, n)}`) === 'Cleared') present.push(clearFact(area, n));
    }
  }
  // Areas 01–05 are mandatory ancestors. Later branches may be open independently.
  for (let area = 1; area < gameMaps.normal.length; area++) {
    if (progress.openedAreas.has(area) || (!progress.areaUnlocksRecorded && area <= 5 && furthest >= area)) {
      present.push(areaFact(area));
      confirmedAreas++;
    }
  }
  for (const id of progress.captured) present.push(ownedFact(id));
  if (progress.megaPencilOwned || pokemonMegaIds.some(id => progress.captured.has(id))) present.push(megaPencilFact);
  return { ruleset, version: 1, complete: true, present, absent: [], picrites: progress.picrites,
    missionAwards: [...(progress.missionMasks ?? new Map())],
    murals: progress.murals ?? [{ missing: 64, unsolved: 64 }, { missing: 64, unsolved: 64 }],
    alternateUnlocked: [...progress.stages].some(([key, status]) => key.startsWith('alternate:') && status === 'Cleared'),
    recordedStageClears: [...progress.stages].filter(([, status]) => status === 'Cleared').map(([id]) => id),
    trainingMinimum: baseTrainingRewards[confirmedAreas],
    energyCapacity: progress.energyCapacity ?? (present.includes(clearFact(1, 2)) ? 200 : 100) };
}

const pokemonMegaIds = gameMaps.normal.flatMap((_, area) => gameArea('normal', area).stages.filter(isMegaStage).map(stage => stage.pokemonId));
export const newGameSave = openingSave({ openedAreas: new Set([0]), stages: new Map(), captured: new Set(), picrites: 0 });
