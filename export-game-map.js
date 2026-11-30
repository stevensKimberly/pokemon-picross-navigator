// Usage: node export-game-map.js /path/to/AzaharPlus/RomFS
// Emits factual graph data. Game files stay outside the website.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function decompressLz11(input, expectedSize = 19478) {
  if (input.length < 4 || input[0] !== 0x11) throw new Error('Expected an LZ11 resource');
  const size = input.readUIntLE(1, 3);
  if (expectedSize !== null && size !== expectedSize) throw new Error('Unexpected resource size');
  const output = Buffer.alloc(size);
  let cursor = 4;
  let target = 0;
  function read() {
    if (cursor === input.length) throw new Error('Truncated resource');
    return input[cursor++];
  }
  while (target < size) {
    const flags = read();
    for (let bit = 0x80; bit && target < size; bit >>= 1) {
      if (!(flags & bit)) {
        output[target++] = read();
        continue;
      }
      const a = read(), b = read();
      const form = a >> 4;
      let length, displacement;
      if (form === 0) {
        const c = read();
        length = ((a & 15) << 4 | b >> 4) + 0x11;
        displacement = (b & 15) << 8 | c;
      } else if (form === 1) {
        const c = read(), d = read();
        length = ((a & 15) << 12 | b << 4 | c >> 4) + 0x111;
        displacement = (c & 15) << 8 | d;
      } else {
        length = form + 1;
        displacement = (a & 15) << 8 | b;
      }
      if (target <= displacement || target + length > size) throw new Error('Invalid backreference');
      const end = target + length;
      for (; target < end; target++) output[target] = output[target - displacement - 1];
    }
  }
  return output;
}

function decodeArea(data, offset, area) {
  // Three sets of four rows. Puzzle IDs and horizontal connectors are
  // interleaved in the first row of each set. Vertical connectors occupy
  // the fourth row. The third row contains area destinations at the ends.
  const read = (row, cell) => data.readInt32LE(offset + (row * 13 + cell) * 4);
  const idAt = (row, col) => row * 7 + col;
  const terminals = new Map();
  const neighbors = Array.from({ length: 21 }, () => []);
  const tracks = [];
  const connect = (a, b) => { neighbors[a].push(b); neighbors[b].push(a); tracks.push([a, b]); };
  const puzzles = [];
  const pokemon = [];
  const exits = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 7; col++) {
      const border = col === 0 || col === 6;
      const cell = idAt(row, col);
      const value = read(row * 4 + (border ? 2 : 0), col * 2);
      if (border && value >= 0) {
        if (value > 30) throw new Error(`Invalid destination in area ${area}`);
        const id = `a${value}`;
        if (exits.includes(value)) throw new Error(`Duplicate destination in area ${area}`);
        terminals.set(cell, id);
        exits.push(value);
      } else if (!border && value > 0) {
        terminals.set(cell, value);
        puzzles.push(value);
        pokemon[value - 1] = read(row * 4 + 2, col * 2);
      }
      if (col < 6 && read(row * 4, col * 2 + 1) === 1) connect(cell, idAt(row, col + 1));
      if (row < 2 && !border && read(row * 4 + 3, col * 2) === 1) connect(cell, idAt(row + 1, col));
    }
  }
  puzzles.sort((a, b) => a - b);
  if (!puzzles.length || puzzles.some((value, index) => value !== index + 1)) throw new Error(`Unexpected puzzle IDs in area ${area}`);
  const links = new Map();
  for (const [start, from] of terminals) {
    const queue = [start];
    const visited = new Set(queue);
    for (const cell of queue) {
      for (const next of neighbors[cell]) {
        if (visited.has(next)) continue;
        visited.add(next);
        if (!terminals.has(next)) {
          queue.push(next);
          continue;
        }
        const to = terminals.get(next);
        const key = [from, to].sort().join(':');
        if (!links.has(key)) links.set(key, [from, to]);
      }
    }
  }
  const cells = Array.from({ length: 21 }, (_, slot) => terminals.get(slot) ?? null);
  return { puzzles: puzzles.length, pokemon, exits, links: [...links.values()], board: { cells, tracks } };
}

export function decodeMap(input) {
  const data = decompressLz11(input);
  if (data.readUInt32LE(0) !== 132 || data.readUInt32LE(4) !== 134) throw new Error('Unexpected map offsets');
  const areas = Array.from({ length: 31 }, (_, area) => {
    const offset = data.readUInt32LE((area + 1) * 4);
    if (offset !== 134 + area * 624 || data.readUInt32LE((area + 2) * 4) !== offset + 624) {
      throw new Error(`Unexpected area ${area} record size`);
    }
    return decodeArea(data, offset, area);
  });
  for (const [area, { exits }] of areas.entries()) {
    if (exits.some(exit => !areas[exit].exits.includes(area))) throw new Error(`Unmatched exit in area ${area}`);
  }
  return areas;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const directory = process.argv[2];
  if (!directory) throw new Error('Supply an emulator RomFS dump directory');
  const files = { normal: 'IdxRes_Spot.dat', alternate: 'IdxRes_SpotAnother.dat' };
  console.log('// Generated by export-game-map.js from the Spot tables.');
  console.log('export const gameMaps = {');
  for (const [world, file] of Object.entries(files)) {
    const areas = decodeMap(readFileSync(join(directory, file)));
    console.log(`  ${world}: [`);
    for (const area of areas) console.log(`    ${JSON.stringify(area)},`);
    console.log('  ],');
  }
  console.log('};');
}
