import { gameMaps } from './game-map-data.js';
import { areaAccess, areaLabel } from './game-reference.js';

const stepX = 142, stepY = 79;
const edgeKey = (from, to) => `${Math.min(from, to)}:${Math.max(from, to)}`;

export function worldLayout(areas) {
  const levels = new Map([[0, 0]]);
  const queue = [0];
  const edges = [];
  for (const area of queue) {
    for (const to of areas[area].exits) {
      if (!levels.has(to)) { levels.set(to, levels.get(area) + 1); queue.push(to); }
      if (area < to) edges.push([area, to]);
    }
  }
  const groups = new Map();
  for (const [area, level] of levels) {
    if (!groups.has(level)) groups.set(level, []);
    groups.get(level).push(area);
  }
  const stackHeight = Math.max(...[...groups.values()].map(group => group.length));
  const positions = new Map();
  for (const [level, group] of groups) {
    group.forEach((area, index) => positions.set(area, {
      x: 68 + level * stepX,
      y: 51 + (index + (stackHeight - group.length) / 2) * stepY,
    }));
  }
  return { edges, positions, width: 136 + (groups.size - 1) * stepX, height: 102 + (stackHeight - 1) * stepY };
}

export function renderWorldMap(root, world, progress, element, openArea, startingZoom = 1, areaArtwork) {
  const layout = worldLayout(gameMaps[world]);
  const scroller = element('div');
  scroller.className = 'map-scroll world-scroll';
  scroller.tabIndex = 0;
  scroller.setAttribute('role', 'region');
  scroller.setAttribute('aria-label', 'Connected world map');
  const frame = element('div');
  frame.className = 'world-frame';
  const board = element('div');
  board.className = 'world-board';
  const links = new Map();
  for (const [from, to] of layout.edges) {
    const a = layout.positions.get(from), b = layout.positions.get(to);
    const crossesPin = a.x === b.x && [...layout.positions.values()].some(point =>
      point.x === a.x && point.y > Math.min(a.y, b.y) && point.y < Math.max(a.y, b.y));
    const points = crossesPin ? [a, { x: a.x + 64, y: a.y }, { x: b.x + 64, y: b.y }, b] : [a, b];
    const roads = points.slice(1).map((end, index) => {
      const start = points[index];
      const road = element('span');
      road.className = 'world-road';
      road.setAttribute('aria-hidden', 'true');
      Object.assign(road.style, { left: `${start.x}px`, top: `${start.y}px`, width: `${Math.hypot(end.x - start.x, end.y - start.y)}px`,
        rotate: `${Math.atan2(end.y - start.y, end.x - start.x)}rad` });
      board.append(road);
      return road;
    });
    links.set(edgeKey(from, to), roads);
  }
  const pins = new Map();
  for (const [area, { x, y }] of [...layout.positions].sort((a, b) => a[0] - b[0])) {
    const pin = element('button');
    pin.type = 'button';
    pin.className = 'area-pin';
    const title = element('strong', areaLabel(area));
    const { gameStatus, unlockCost } = areaAccess(area, progress);
    const thumbnail = element('span');
    thumbnail.className = 'area-thumbnail';
    thumbnail.setAttribute('aria-hidden', 'true');
    for (const cell of gameMaps[world][area].board.cells) {
      const pixel = element('span');
      pixel.className = cell === null ? '' : typeof cell === 'number' ? 'stage-pixel' : 'exit-pixel';
      thumbnail.append(pixel);
    }
    const access = element('span', gameStatus === 'Locked' ? `Locked · ${unlockCost} Picrites` : gameStatus);
    access.className = 'area-access';
    const image = areaArtwork?.(area, () => { thumbnail.hidden = false; });
    if (image) thumbnail.hidden = true;
    pin.append(title, thumbnail);
    if (image) pin.append(image);
    pin.append(element('span', `${gameMaps[world][area].puzzles} stages`), access);
    if (gameStatus === 'Unlocked') pin.classList.add('area-visited');
    Object.assign(pin.style, { left: `${x}px`, top: `${y}px` });
    pin.addEventListener('click', () => openArea(area, true));
    board.append(pin);
    pins.set(area, pin);
  }
  frame.append(board);
  scroller.append(frame);
  root.replaceChildren(scroller);
  function zoom(value) {
    Object.assign(board.style, { width: `${layout.width}px`, height: `${layout.height}px`, transform: `scale(${value})` });
    Object.assign(frame.style, { width: `${layout.width * value}px`, height: `${layout.height * value}px` });
  }
  zoom(startingZoom);
  return {
    dispose() {}, zoom, focus: () => scroller.focus(),
    showRoute(steps) {
      const areas = new Set();
      const roads = new Set();
      for (const { stage, mapFrom, mapTo } of steps) {
        if (stage) areas.add(Number(stage.split('-')[0]));
        if (mapFrom !== undefined && mapTo !== undefined) {
          areas.add(mapFrom);
          areas.add(mapTo);
          roads.add(edgeKey(mapFrom, mapTo));
        }
      }
      for (const [area, pin] of pins) pin.classList.toggle('on-route', areas.has(area));
      for (const [key, segments] of links) for (const road of segments) road.classList.toggle('on-route', roads.has(key));
    },
  };
}
