import { buildPuzzleGraph } from './puzzle-graph.js';
import { BOARD_COLUMNS, boardPath, trackKey } from './game-board.js';

const typeHues = { Normal: 45, Fire: 17, Water: 210, Electric: 51, Grass: 105, Ice: 176,
  Fighting: 8, Poison: 280, Ground: 34, Flying: 200, Psychic: 320, Bug: 74, Rock: 39, Ghost: 255,
  Dragon: 244, Dark: 280, Steel: 206, Fairy: 331 };

export function renderMap(root, catalog, stages, element, puzzleCard, reference = false, stageArtwork) {
  const { edges, columns } = buildPuzzleGraph(catalog);
  const board = reference ? catalog.board : undefined;
  const byId = new Map(stages.map(stage => [stage.id, stage]));
  const buttons = new Map();
  const markers = new Map();
  const scroller = element('div');
  scroller.className = 'map-scroll';
  scroller.tabIndex = 0;
  scroller.setAttribute('role', 'region');
  scroller.setAttribute('aria-label', 'Scrollable puzzle map');
  const sheet = element('div');
  sheet.className = reference ? 'map-sheet reference-map' : 'map-sheet';
  const lines = element('div');
  lines.className = 'map-lines';
  lines.setAttribute('aria-hidden', 'true');
  const inspector = element('div');
  inspector.className = 'map-inspector';
  inspector.setAttribute('role', 'region');
  inspector.setAttribute('aria-label', 'Selected puzzle');
  const linksByStage = new Map(stages.map(stage => [stage.id, []]));
  sheet.append(lines);
  const cells = new Map();
  const groups = columns.map(ids => ({ ids }));
  if (board) {
    const occupied = new Set(board.tracks.flat());
    board.cells.forEach((id, slot) => { if (id !== null) occupied.add(slot); });
    const left = Math.min(...[...occupied].map(slot => slot % BOARD_COLUMNS));
    const top = Math.min(...[...occupied].map(slot => Math.floor(slot / BOARD_COLUMNS)));
    groups.length = 0;
    for (const slot of [...occupied].sort((a, b) => a - b)) {
      const id = board.cells[slot];
      groups.push({ ids: id === null ? [] : [String(id)], slot,
        col: slot % BOARD_COLUMNS - left + 1, row: Math.floor(slot / BOARD_COLUMNS) - top + 1 });
    }
    sheet.classList.add('physical-map');
  }
  for (const { ids, slot, col, row } of groups) {
    const group = element('div');
    group.className = board ? 'map-cell' : 'map-column';
    if (board) {
      group.style.gridArea = `${row} / ${col}`;
      group.dataset.slot = String(slot);
      cells.set(slot, group);
    }
    for (const id of ids) {
      const stage = byId.get(id);
      const button = element('button');
      button.type = 'button';
      button.className = 'map-node';
      button.dataset.status = stage.status.toLowerCase();
      button.setAttribute('aria-pressed', 'false');
      const icon = element('span', reference ? stage.destination === undefined ? '■' : '›' :
        { feasible: '✓', blocked: '×', completed: '◆', unknown: '?' }[button.dataset.status]);
      icon.className = 'node-icon';
      icon.setAttribute('aria-hidden', 'true');
      if (reference && stage.destination === undefined) {
        icon.classList.add('node-art');
        icon.textContent = '';
        icon.style.setProperty('--tile-hue', String(typeHues[stage.type] ?? 44));
        const pattern = ['252', '470', '186', '273'][stage.skill ? stage.skill.skill % 4 : stage.pokemonId % 4];
        for (const [row, value] of [...pattern].entries()) {
          for (let col = 0; col < 3; col++) {
            const tile = element('span');
            tile.className = (Number(value) & (1 << col)) ? 'filled' : '';
            icon.append(tile);
          }
        }
        const fallback = [...icon.children];
        const image = stageArtwork?.(stage, () => {
          icon.classList.remove('with-artwork');
          icon.replaceChildren(...fallback);
        });
        if (image) {
          icon.classList.add('with-artwork');
          icon.replaceChildren(image);
        }
      }
      const status = element('span', reference ? stage.mapStatus : stage.status === 'Feasible' ? 'Ready' : stage.status);
      status.className = 'node-status';
      const marker = element('span');
      marker.className = 'node-route';
      marker.hidden = true;
      button.append(icon, element('strong', stage.label), status, marker);
      const progress = stage.attemptStatus ?? stage.gameStatus;
      if (progress) {
        const badge = element('span', stage.destination !== undefined && progress === 'Locked' ?
          `Locked · ${stage.unlockCost} Picrites` : progress);
        badge.className = 'node-save-status';
        badge.dataset.saveStatus = progress.toLowerCase();
        button.append(badge);
      }
      button.addEventListener('click', () => select(id));
      buttons.set(id, button);
      markers.set(id, marker);
      group.append(button);
    }
    sheet.append(group);
  }
  const logical = edges.map(edge => {
    linksByStage.get(edge.from).push({ ...edge, other: edge.to, direction: reference ? 'Connected to' : 'Leads to' });
    linksByStage.get(edge.to).push({ ...edge, other: edge.from, direction: reference ? 'Connected to' : 'From' });
    return { ...edge, tracks: board ? boardPath(board, edge.from, edge.to) : [] };
  });
  const drawable = board ? board.tracks.map(([a, b]) => ({ from: a, to: b, key: trackKey(a, b) })) : logical;
  const drawn = drawable.map(edge => {
    const line = element('span');
    line.className = 'map-line';
    lines.append(line);
    return { ...edge, line };
  });

  let selected;
  function select(id) {
    buttons.get(selected)?.setAttribute('aria-pressed', 'false');
    selected = id;
    buttons.get(id).setAttribute('aria-pressed', 'true');
    const selectedTracks = new Set(logical.filter(({ from, to }) => from === id || to === id).flatMap(edge => edge.tracks));
    for (const { from, to, key, line } of drawn) line.classList.toggle('selected-link', board ? selectedTracks.has(key) : from === id || to === id);
    const card = puzzleCard(byId.get(id));
    card.open = true;
    inspector.replaceChildren(card);
    const links = linksByStage.get(id);
    if (!links.length) return;
    const list = element('ul');
    for (const { other, direction, reasons } of links) {
      const item = element('li', `${direction} `);
      const button = element('button', byId.get(other).label);
      button.type = 'button';
      button.className = 'map-link';
      button.addEventListener('click', () => {
        select(other);
        buttons.get(other).focus();
      });
      item.append(button);
      if (!reference) item.append(` · ${reasons.join(' · ')}`);
      list.append(item);
    }
    inspector.append(list);
  }

  function positionLines() {
    const origin = sheet.getBoundingClientRect();
    for (const { from, to, line } of drawn) {
      const endpoints = board ? cells : buttons;
      const a = endpoints.get(from).getBoundingClientRect();
      const b = endpoints.get(to).getBoundingClientRect();
      const sameColumn = Math.abs(a.left - b.left) < 1;
      const right = a.left < b.left;
      const down = a.top < b.top;
      const x1 = board || sameColumn ? a.left + a.width / 2 : right ? a.right : a.left;
      const x2 = board || sameColumn ? b.left + b.width / 2 : right ? b.left : b.right;
      const y1 = !board && sameColumn ? down ? a.bottom : a.top : a.top + a.height / 2;
      const y2 = !board && sameColumn ? down ? b.top : b.bottom : b.top + b.height / 2;
      Object.assign(line.style, { left: `${x1 - origin.left}px`, top: `${y1 - origin.top}px`,
        width: `${Math.hypot(x2 - x1, y2 - y1)}px`, rotate: `${Math.atan2(y2 - y1, x2 - x1)}rad` });
    }
  }

  scroller.append(sheet);
  root.replaceChildren(scroller, inspector);
  const observer = new ResizeObserver(positionLines);
  observer.observe(sheet);
  for (const button of buttons.values()) observer.observe(button);
  positionLines();
  return {
    dispose: () => observer.disconnect(),
    focus: () => scroller.focus(),
    focusNode(id) {
      if (!buttons.has(id)) return;
      select(id);
      buttons.get(id).focus();
    },
    showRoute(steps) {
      const visits = new Map();
      for (const [index, step] of steps.entries()) {
        if (!buttons.has(step.stage)) continue;
        if (!visits.has(step.stage)) visits.set(step.stage, []);
        visits.get(step.stage).push(index + 1);
      }
      for (const [id, button] of buttons) {
        const marker = markers.get(id);
        const numbers = visits.get(id) ?? [];
        marker.hidden = numbers.length === 0;
        marker.textContent = numbers.length ? `Route ${numbers.length === 1 ? 'step' : 'steps'} ${numbers.join(', ')}` : '';
        button.classList.toggle('on-route', numbers.length > 0);
      }
      const routeTracks = new Set(logical.filter(({ from, to }) =>
        Math.abs(visits.get(from)?.[0] - visits.get(to)?.[0]) === 1).flatMap(edge => edge.tracks));
      for (const { from, to, key, line } of drawn) {
        line.classList.toggle('on-route', board ? routeTracks.has(key) : (visits.get(from)?.[0] ?? Infinity) < (visits.get(to)?.[0] ?? -Infinity));
      }
      positionLines();
    },
  };
}
