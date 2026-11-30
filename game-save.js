import { gameMaps } from './game-map-data.js';

export const GAME_SAVE_SIZE = 14_920;
const SIGNATURE = '20151110a\0';
const TIME_TABLE_OFFSET = 368;
const WORLD_SLOTS = 314;
const PICRITE_BALANCE = 2880;
const AWARD_NIBBLE = 7232;
const MISSION_SLOTS = 306;
const OPENED_AREA_FLAGS = 10788;
const PARTY_SLOTS_OFFSET = 10784;
const ENERGY_LEVEL_OFFSET = 10816;
const energyCapacities = [100, 200, 300, 400, 0];
const MURAL_OFFSET = 14376;
const MURAL_SIZE = 64;
export const stageCode = (area, stage) => `${String(area).padStart(2, '0')}-${String(stage).padStart(2, '0')}`;

export function readGameSave(buffer) {
  const invalid = () => new Error('Expected a decrypted Pokémon Picross save (20151110a layout).');
  if (buffer.byteLength !== GAME_SAVE_SIZE) throw invalid();
  const signature = String.fromCharCode(...new Uint8Array(buffer, 0, SIGNATURE.length));
  if (signature !== SIGNATURE) throw invalid();

  const data = new DataView(buffer);
  const stages = new Map();
  const times = new Map();
  const openedAreas = new Set([0]);
  const areaFlags = data.getUint32(OPENED_AREA_FLAGS, true);
  for (let area = 1; area < gameMaps.normal.length; area++) {
    if (areaFlags & (1 << area)) openedAreas.add(area);
  }
  const captured = new Set();
  const missionMasks = new Map();
  for (const [worldIndex, world] of ['normal', 'alternate'].entries()) {
    for (const [area, { pokemon }] of gameMaps[world].entries()) {
      for (const [index, id] of pokemon.entries()) {
        const offset = TIME_TABLE_OFFSET + (worldIndex * WORLD_SLOTS + id) * 4;
        const time = data.getFloat32(offset, true);
        if (time !== -1 && (!Number.isFinite(time) || time < 0)) throw invalid();
        const key = `${world}:${stageCode(area, index + 1)}`;
        if (id < MISSION_SLOTS) {
          const slot = AWARD_NIBBLE + worldIndex * MISSION_SLOTS + id;
          missionMasks.set(key, (data.getUint8(slot >> 1) >> (4 * (slot % 2))) & 15);
        }
        times.set(key, time === -1 ? null : time);
        if (time === -1) continue;
        stages.set(key, 'Cleared');
        openedAreas.add(area);
        if (area > 0) captured.add(id);
      }
    }
  }
  let previous = true;
  for (let stage = 1; stage <= 5; stage++) {
    const key = `normal:${stageCode(0, stage)}`;
    const cleared = times.get(key) !== null;
    if (cleared && !previous) throw new Error('The opening tutorial records disagree.');
    if (!cleared) stages.set(key, previous ? 'Unlocked' : 'Locked');
    previous = cleared;
  }
  const murals = [0, 1].map(index => {
    const tiles = new Uint8Array(buffer, MURAL_OFFSET + index * MURAL_SIZE, MURAL_SIZE);
    if (tiles.some(state => state > 2)) throw invalid();
    return { tiles: [...tiles], missing: tiles.filter(state => state === 0).length, unsolved: tiles.filter(state => state < 2).length };
  });
  const slots = data.getUint32(PARTY_SLOTS_OFFSET, true);
  const partySlots = slots >= 1 && slots <= 5 ? slots : 1;
  const energyCapacity = energyCapacities[data.getUint32(ENERGY_LEVEL_OFFSET, true)];
  return { picrites: data.getUint32(PICRITE_BALANCE, true), stages, times, openedAreas, captured, missionMasks, murals,
    partySlots, energyCapacity, areaUnlocksRecorded: true };
}

export function editSavePicrites(buffer, amount) {
  readGameSave(buffer);
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > 0xffffffff) throw new Error('Enter a valid whole Picrite balance.');
  const copy = buffer.slice(0);
  new DataView(copy).setUint32(PICRITE_BALANCE, amount, true);
  return copy;
}
