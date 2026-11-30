import { gameMaps } from './game-map-data.js';
import { pokemonNames } from './pokemon-names.js';
import { areaCosts } from './game-rules-data.js';
import { stageData, stageEnergy } from './game-stage-data.js';
import { encounterSkill, encounterType, missionRequirements } from './game-challenges.js';

export const areaLabel = area => `Area ${String(area).padStart(2, '0')}`;
export const isMegaStage = stage => stage.pokemonName?.startsWith('Mega ') ?? false;
export const areaAccess = (area, progress) => ({
  gameStatus: progress ? (progress.openedAreas.has(area) ? 'Unlocked' : 'Locked') : undefined,
  unlockCost: areaCosts[area],
});
const tutorialNames = { '00-01': 'Poké Ball tutorial', '00-02': 'Potion tutorial', '00-03': 'Egg tutorial',
  '00-04': 'Repel tutorial', '00-05': 'Poké Doll tutorial' };

export function gameArea(world, area, progress) {
  const { puzzles, pokemon, exits, links, board } = gameMaps[world][area];
  const stage = (id, label, mapStatus, destination) => ({
    id: String(id), label, mapStatus, destination, requires: [], missions: [], status: 'Unknown',
  });
  const stages = Array.from({ length: puzzles }, (_, i) => {
    const code = `${String(area).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
    const pokemonName = pokemonNames[pokemon[i]];
    const [width, height, normalTime, alternateTime] = stageData[pokemon[i]];
    const gameStatus = progress?.stages.get(`${world}:${code}`) ?? (progress ? 'Unknown' : undefined);
    const title = (world === 'normal' && tutorialNames[code]) || 'Tutorial puzzle';
    const timeGoal = world === 'normal' ? normalTime : alternateTime;
    const attemptStatus = progress ? (gameStatus === 'Cleared' ? 'Cleared' : 'Not attempted') : undefined;
    return { ...stage(i + 1, `Stage ${code}`, pokemonName ?? title), code, gameStatus, attemptStatus, pokemonName, pokemonId: pokemon[i],
      bestTimeFrames: progress?.times.get(`${world}:${code}`), width, height, energy: stageEnergy[pokemon[i]] ?? 0,
      timeGoal, type: encounterType(pokemon[i]), skill: encounterSkill(pokemon[i]), requirements: missionRequirements(world, pokemon[i], timeGoal) };
  });
  for (const exit of exits) stages.push({ ...stage(`a${exit}`, areaLabel(exit), 'Area marker', exit),
    ...areaAccess(exit, progress) });
  return {
    label: `${world === 'normal' ? 'Normal world' : 'Alternate world'} · ${areaLabel(area)}`,
    stages,
    board,
    mapEdges: links.map(([from, to]) => ({ from: String(from), to: String(to), label: 'Map connection' })),
  };
}
