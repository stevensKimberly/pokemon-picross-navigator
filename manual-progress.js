import { gameMaps } from './game-map-data.js';
import { gameArea } from './game-reference.js';
import { newMissionOptions } from './game-challenges.js';

export function applyManualClears(imported, manual) {
  const stages = new Map(imported?.stages);
  const times = new Map(imported?.times);
  const openedAreas = new Set(imported?.openedAreas ?? [0]);
  const captured = new Set(imported?.captured);
  for (const key of manual) {
    const areaUnlock = /^area:(\d{1,2})$/.exec(key);
    if (areaUnlock) {
      const area = Number(areaUnlock[1]);
      if (gameMaps.normal[area]) openedAreas.add(area);
      continue;
    }
    const match = /^(normal|alternate):(\d{2})-(\d{2})$/.exec(key);
    if (!match) continue;
    const [, world, area, stage] = match;
    const id = gameMaps[world][Number(area)]?.pokemon[Number(stage) - 1];
    if (id === undefined) continue;
    stages.set(key, 'Cleared');
    openedAreas.add(Number(area));
    if (Number(area) > 0) captured.add(id);
  }
  if (!imported?.areaUnlocksRecorded) {
    const lastRequiredArea = Math.min(5, Math.max(...openedAreas));
    for (let area = 1; area <= lastRequiredArea; area++) openedAreas.add(area);
  }
  return { ...imported, stages, times, openedAreas, captured, missionMasks: imported?.missionMasks ?? new Map(), picrites: imported?.picrites ?? 0 };
}

export function findRevisits(before, after, marked) {
  if (before.captured.size === after.captured.size) return [];
  const revisits = [];
  for (const world of Object.keys(gameMaps)) {
    for (let area = 1; area < gameMaps[world].length; area++) {
      for (const stage of gameArea(world, area).stages) {
        const key = `${world}:${stage.code}`;
        if (key === marked || after.stages.get(key) !== 'Cleared') continue;
        const missions = newMissionOptions(world, stage, before.captured, after.captured, after.missionMasks.get(key) ?? 0);
        if (missions.length) revisits.push({ world, area, stage, missions });
      }
    }
  }
  return revisits;
}
