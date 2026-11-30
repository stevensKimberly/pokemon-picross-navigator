export const BOARD_COLUMNS = 7;
export const trackKey = (a, b) => a < b ? `${a}:${b}` : `${b}:${a}`;

// Find the physical segments behind one advertised stage-to-stage connection.
// Intermediate empty cells are junctions. Other stage and exit cells are stops.
export function boardPath(board, from, to) {
  const start = board.cells.findIndex(id => id !== null && String(id) === from);
  const end = board.cells.findIndex(id => id !== null && String(id) === to);
  if (start === -1 || end === -1 || start === end) return [];
  const previous = new Map([[start, null]]);
  const queue = [start];
  for (const slot of queue) {
    if (slot === end) {
      const path = [];
      for (let cell = end; cell !== start; cell = previous.get(cell)) path.push(trackKey(cell, previous.get(cell)));
      return path.reverse();
    }
    for (const [a, b] of board.tracks) {
      const next = slot === a ? b : slot === b ? a : null;
      if (next === null || previous.has(next) || (next !== end && board.cells[next] !== null)) continue;
      previous.set(next, slot);
      queue.push(next);
    }
  }
  return [];
}
