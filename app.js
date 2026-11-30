import { evaluate, validateCatalog, validateSave } from './planner.js';
import { renderMap } from './map-view.js';
import { areaLabel, gameArea } from './game-reference.js';
import { GAME_SAVE_SIZE, readGameSave } from './game-save.js';
import { openingCatalog, openingSave, newGameSave } from './game-planner.js';
import { challengeGoals } from './challenge-routes.js';
import { renderWorldMap } from './world-map.js';
import { applyManualClears, findRevisits } from './manual-progress.js';

const $ = id => document.getElementById(id);
const element = (tag, text) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
};
const list = (items, tag = 'ul') => {
  const node = element(tag);
  for (const item of items) node.append(element('li', item));
  return node;
};

let catalog = openingCatalog, save = newGameSave, worker, map;
let sourceMode = 'game';
let mapMode = 'game';
let mapArea = null;
let worldZoom = 1;
let gameProgress;
let effectiveProgress;
let gameSaveRevision = 0;
let evaluatedStages = [];
let routeSteps = [];
let importRevision = 0;
const fileRevisions = { catalog: 0, save: 0 };
let routeGoals = [];
const manualStorageKey = 'picross-navigator-checked-v1';
const manualChecks = new Set();
try {
  const items = JSON.parse(localStorage.getItem(manualStorageKey) ?? '[]');
  if (Array.isArray(items)) for (const item of items) if (typeof item === 'string') manualChecks.add(item);
} catch { /* The checklist still works in-memory if storage is unavailable. */ }
const showManualCount = () => { $('manual-count').textContent = manualChecks.size ? `${manualChecks.size} manually checked.` : ''; };

function readLocalProgress() {
  const keys = [];
  for (const saved of manualChecks) {
    try {
      const [rules, id] = JSON.parse(saved);
      if (rules === openingCatalog.ruleset && typeof id === 'string') keys.push(id.includes(':') ? id : `normal:${id}`);
    } catch { /* Ignore invalid keys from storage. */ }
  }
  return applyManualClears(gameProgress, keys);
}

function focusArea(area, focus = false, stage) {
  mapArea = area;
  mapMode = 'game';
  renderPuzzleMap();
  if (stage) map?.focusNode?.(stage);
  else if (focus) map?.focus();
}

function showUnlocks(marked, ready, revisits) {
  const box = $('unlocks');
  box.replaceChildren(element('h3', 'Stage cleared!'), element('p', marked));
  for (const [heading, items] of [['Newly ready for a first clear', ready], ['Go back for missions', revisits]]) {
    if (!items.length) continue;
    box.append(element('h4', `${heading} (${items.length})`));
    const itemsList = element('ul');
    for (const { world, area, stage, missions } of items) {
      const item = element('li');
      const link = element('button', `${stage.label} · ${stage.pokemonName ?? stage.mapStatus}${world === 'alternate' ? ' · Alt-World' : ''}`);
      link.type = 'button';
      link.className = 'map-link';
      link.addEventListener('click', () => {
        $('map-world').value = world;
        focusArea(area, true, stage.id);
      });
      item.append(link);
      if (missions) item.append(element('p', missions.join(' ')));
      itemsList.append(item);
    }
    box.append(itemsList);
  }
  if (revisits.length) box.append(element('p', 'These roster changes help with the listed missions. Review party slots and the other requirements before replaying.'));
  if (!ready.length && !revisits.length) box.append(element('p', 'No new first clears or mission dependencies detected.'));
  box.hidden = false;
  box.tabIndex = -1;
  if (ready.length || revisits.length) box.focus();
}

function toggleClear(id, label, focus) {
  const key = JSON.stringify([catalog.ruleset, id]);
  const marked = !manualChecks.has(key);
  const before = effectiveProgress;
  const readyBefore = new Set(evaluatedStages.filter(stage => stage.status === 'Feasible').map(stage => stage.id));
  if (marked) manualChecks.add(key);
  else manualChecks.delete(key);
  try { localStorage.setItem(manualStorageKey, JSON.stringify([...manualChecks])); } catch { /* Keep current session marks. */ }
  const selected = $('goal').value;
  render('', selected);
  const box = $('unlocks');
  box.hidden = true;
  let announced = false;
  if (sourceMode === 'game' && marked) {
    const ready = evaluatedStages.filter(stage => stage.status === 'Feasible' && !readyBefore.has(stage.id)).map(({ id }) => {
      const [area, number] = id.split('-').map(Number);
      return { world: 'normal', area, stage: gameArea('normal', area).stages[number - 1] };
    });
    const revisits = findRevisits(before, effectiveProgress, id.includes(':') ? id : `normal:${id}`);
    showUnlocks(label, ready, revisits);
    announced = Boolean(ready.length || revisits.length);
  }
  if (announced) return;
  if (focus === 'checklist') {
    if (marked) $('completed-list').open = true;
    [...$('puzzles-title').parentElement.querySelectorAll('.clear-card')].find(button => button.dataset.stage === id)?.focus();
  } else map?.focusNode?.(focus);
}

function checklistEntry(stage) {
  const row = element('div');
  row.className = 'checklist-entry';
  const manual = manualChecks.has(JSON.stringify([catalog.ruleset, stage.id]));
  const completed = manual || stage.status === 'Completed';
  row.classList.toggle('manually-checked', completed);
  const button = element('button', `${completed ? '✓ ' : ''}${stage.label}`);
  button.type = 'button';
  button.className = 'clear-card';
  button.dataset.stage = stage.id;
  button.setAttribute('aria-label', `${manual ? 'Undo clear for' : completed ? 'Cleared' : 'Mark cleared'} ${stage.label}`);
  button.disabled = completed && !manual;
  button.addEventListener('click', () => toggleClear(stage.id, stage.label, 'checklist'));
  const details = puzzleCard(stage);
  details.querySelector('summary').textContent = 'Stage details';
  row.append(button, details);
  return row;
}

function appendMissions(card, stage) {
  card.append(element('h3', 'Stage missions'));
  card.append(stage.requirements.length ? list(stage.requirements) : element('p', 'No missions recorded for this stage.'));
}

function drawRoute() {
  if (mapMode === 'progress') map?.showRoute(routeSteps);
  else if (sourceMode === 'game' && $('map-world').value === 'normal') {
    const area = mapArea;
    if (area === null) { map?.showRoute(routeSteps); return; }
    const prefix = `${String(area).padStart(2, '0')}-`;
    map?.showRoute(routeSteps.map(({ stage, mapFrom, mapTo }) => ({
      stage: stage?.startsWith(prefix) ? String(Number(stage.slice(prefix.length))) :
        mapFrom === area ? `a${mapTo}` : mapTo === area ? `a${mapFrom}` : undefined,
    })));
  }
}

function clearRoute() {
  worker?.terminate();
  worker = undefined;
  $('route-result').replaceChildren();
  $('route-status').textContent = '';
  $('plan').disabled = !$('goal').value;
  routeSteps = [];
  map?.showRoute([]);
}

function puzzleCard(stage) {
  const card = element('details');
  card.append(element('summary', `${stage.label} · ${stage.status}`));
  card.append(element('p', `${sourceMode === 'game' ? 'First clear' : 'All missions in one attempt'}: ${stage.simultaneous.status}`));
  if (stage.reasons.length) card.append(list(stage.reasons));
  const missions = element('ul');
  for (const mission of stage.missions) {
    const history = mission.historical === true ? 'Completed' : mission.historical === false ? 'Incomplete' : 'Unknown';
    const row = element('li', `${mission.label} · History: ${history} · Now: ${mission.status}`);
    if (mission.reasons.length) row.append(list(mission.reasons));
    missions.append(row);
  }
  card.append(missions);
  if (sourceMode === 'game') {
    const [area, number] = stage.id.split('-').map(Number);
    card.addEventListener('toggle', () => {
      const details = gameArea('normal', area).stages[number - 1];
      appendMissions(card, details);
    }, { once: true });
  }
  return card;
}

function renderPuzzleMap() {
  const reference = mapMode === 'game';
  const area = mapArea;
  const world = $('map-world').value;
  const game = reference && area !== null ? gameArea(world, area, effectiveProgress) : undefined;
  const matching = catalog && save && catalog.ruleset === save.ruleset;
  $('progress-map').setAttribute('aria-pressed', String(!reference));
  $('game-map').setAttribute('aria-pressed', String(reference));
  $('reference-controls').hidden = !reference;
  $('world-back').hidden = !reference || area === null;
  $('world-zoom').hidden = !reference || area !== null;
  $('game-progress').hidden = !reference || !gameProgress;
  $('game-progress').textContent = gameProgress ? `Imported balance: ${gameProgress.picrites} Picrites. ${[...gameProgress.times.values()].filter(time => time !== null).length} recorded clears across both worlds.` : '';
  $('map-help').textContent = reference ? (area === null ? 'Follow the trails and tap an area to zoom in.' : 'Tap a puzzle to see its missions and mark it cleared.') :
    'Select a puzzle to inspect its missions and connections.';
  $('map-source').textContent = game?.label ?? (reference ? `${world === 'normal' ? 'Normal world' : 'Alternate world'} · All areas` : matching ? catalog.label : '');
  map?.dispose();
  if (reference && area === null) {
    map = renderWorldMap($('map-content'), world, effectiveProgress, element, focusArea, worldZoom);
    drawRoute();
    return;
  }
  const stages = reference ? game.stages : evaluatedStages;
  const referenceCard = stage => {
    const card = element('details');
    card.append(element('summary', stage.label));
    if (stage.destination === undefined) {
      card.append(element('p', stage.mapStatus));
      card.append(element('p', `Puzzle size: ${stage.width} × ${stage.height}`));
      if (stage.skill) card.append(element('p', `${stage.skill.name} · supports ${stage.skill.width} × ${stage.skill.height}`));
      appendMissions(card, stage);
      if (stage.gameStatus) card.append(element('p', `Stage progress: ${stage.gameStatus}`));
      if (stage.bestTimeFrames != null) {
        const seconds = Math.floor(stage.bestTimeFrames / 30);
        card.append(element('p', `Best time: ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`));
      }
      if (sourceMode === 'game') {
        const id = world === 'normal' ? stage.code : `${world}:${stage.code}`;
        const manual = manualChecks.has(JSON.stringify([catalog.ruleset, id]));
        if (manual || stage.gameStatus !== 'Cleared') {
          const clear = element('button', manual ? 'Undo clear' : 'Mark cleared');
          clear.type = 'button';
          clear.addEventListener('click', () => toggleClear(id, `${stage.label} · ${stage.mapStatus}`, stage.id));
          card.append(clear);
        }
      }
    }
    if (stage.destination !== undefined && stage.destination !== area) {
      if ($('map-world').value === 'normal') card.append(element('p', `Normal-world unlock price: ${stage.unlockCost} Picrites`));
      if (stage.gameStatus) card.append(element('p', `Imported access: ${stage.gameStatus}`));
      const button = element('button', `View ${areaLabel(stage.destination)}`);
      button.type = 'button';
      button.addEventListener('click', () => focusArea(stage.destination, true));
      card.append(button);
    }
    if (sourceMode === 'game' && $('map-world').value === 'normal') {
      const id = stage.destination === undefined ? `capture-${stage.pokemonId}` : `area-${stage.destination}`;
      if (catalog.goals.some(goal => goal.id === id)) {
        const button = element('button', 'Plan route');
        button.type = 'button';
        button.addEventListener('click', () => {
          $('goal-filter').value = '';
          renderGoals(id);
          $('goal').focus();
          $('route-form').requestSubmit();
        });
        card.append(button);
      }
    }
    return card;
  };
  map = stages.length ? renderMap($('map-content'), game ?? catalog, stages, element,
    reference ? referenceCard : puzzleCard, reference) : undefined;
  if (!map) $('map-content').replaceChildren(element('p', matching ? 'This catalog lists no puzzles.' : 'Load matching progress data to see the puzzle map.'));
  drawRoute();
}

$('map-world').addEventListener('change', () => focusArea(null));
$('world-back').addEventListener('click', () => focusArea(null, true));
for (const [id, delta] of [['zoom-out', -.25], ['zoom-in', .25]]) {
  $(id).addEventListener('click', () => {
    worldZoom = Math.min(1.75, Math.max(.5, worldZoom + delta));
    $('zoom-value').textContent = `${worldZoom * 100}%`;
    map?.zoom?.(worldZoom);
  });
}

$('game-save').addEventListener('change', async () => {
  const file = $('game-save').files[0];
  if (!file) return;
  const revision = ++gameSaveRevision;
  const status = $('game-save-status');
  status.textContent = 'Reading game save…';
  try {
    if (file.size !== GAME_SAVE_SIZE) throw new Error(`An extracted all.dat save should be ${GAME_SAVE_SIZE.toLocaleString()} bytes.`);
    const progress = readGameSave(await file.arrayBuffer());
    if (revision !== gameSaveRevision) return;
    gameProgress = progress;
    importRevision++;
    $('catalog').value = $('save').value = '';
    catalog = openingCatalog;
    sourceMode = 'game';
    $('goal-filter').value = '';
    mapMode = 'game';
    $('map-world').value = 'normal';
    mapArea = null;
    $('unlocks').hidden = true;
    status.textContent = 'Save imported. The map and route planner now use your recorded progress.';
    render();
    $('game-map').focus();
  } catch (error) {
    if (revision === gameSaveRevision) status.textContent = `Game save could not be loaded. ${error.message}`;
  } finally {
    if (revision === gameSaveRevision) $('game-save').value = '';
  }
});

for (const [id, mode] of [['progress-map', 'progress'], ['game-map', 'game']]) {
  $(id).addEventListener('click', () => {
    if (mapMode === mode) return;
    mapMode = mode;
    renderPuzzleMap();
  });
}

const searchText = value => value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')
  .replace(/(\d)\s*[x×]\s*(\d)/g, '$1x$2').replace(/[^a-z0-9]+/g, ' ').trim();

function renderGoals(preferred = $('goal').value) {
  const words = searchText($('goal-filter').value).split(' ').filter(Boolean);
  const goals = routeGoals.filter(goal => {
    const terms = searchText(`${goal.label} ${goal.kind}`);
    return words.every(word => terms.includes(word));
  });
  const placeholder = element('option', goals.length ? 'Select a goal' : routeGoals.length ? 'No matching goals' : 'Load progress data');
  placeholder.value = '';
  $('goal').replaceChildren(placeholder);
  const groups = new Map();
  for (const goal of goals) {
    if (!groups.has(goal.kind)) {
      const group = element('optgroup');
      group.label = goal.kind;
      groups.set(goal.kind, group);
      $('goal').append(group);
    }
    const option = element('option', goal.label);
    option.value = goal.id;
    groups.get(goal.kind).append(option);
  }
  $('goal').value = (goals.find(goal => goal.id === preferred) ?? goals[0])?.id ?? '';
  $('goal').disabled = !goals.length;
  $('plan').disabled = !goals.length;
  $('goal-count').textContent = words.length ? `${goals.length} matching ${goals.length === 1 ? 'goal' : 'goals'}.` : '';
}

function render(message = '', rememberGoal) {
  clearRoute();
  effectiveProgress = readLocalProgress();
  if (sourceMode === 'game') save = openingSave(effectiveProgress);
  const matching = catalog && save && catalog.ruleset === save.ruleset;
  $('ready-title').textContent = sourceMode === 'game' ? 'Ready for first clear' : 'Ready for one attempt';
  $('route-scope').hidden = sourceMode !== 'game';
  const local = effectiveProgress.stages.size > (gameProgress?.stages.size ?? 0) ||
    [...effectiveProgress.stages].some(([key, value]) => gameProgress?.stages.get(key) !== value);
  $('route-start').textContent = sourceMode !== 'game' ? '' : gameProgress ?
    (local ? 'Starting from your imported save and manual clears.' : 'Starting from your imported save.') :
    (local ? 'Starting from your manual clears.' : 'Starting from a new game. Import a save to use your progress.');
  $('source').textContent = message || (matching ?
    `${catalog.label} loaded. Picrites: ${save.picrites ?? 'unknown'}.` :
    catalog && save ? 'The rules catalog and save use different ruleset IDs.' :
    catalog ? 'Catalog loaded. Select a matching normalized save.' :
    save ? 'Save loaded. Select a matching rules catalog.' : '');
  const ready = [], other = [], completed = [];
  evaluatedStages = matching ? evaluate(catalog, save) : [];
  for (const stage of evaluatedStages) {
    const done = stage.status === 'Completed' || manualChecks.has(JSON.stringify([catalog.ruleset, stage.id]));
    (done ? completed : stage.status === 'Feasible' ? ready : other).push(checklistEntry(stage));
  }
  renderPuzzleMap();
  const empty = matching ? 'No puzzles in this list.' : 'Load matching progress data to see puzzles.';
  $('ready').replaceChildren(...(ready.length ? ready : [element('p', empty)]));
  $('other').replaceChildren(...(other.length ? other : [element('p', empty)]));
  $('completed').replaceChildren(...(completed.length ? completed : [element('p', empty)]));
  $('completed-title').textContent = `Cleared stages (${completed.length})`;
  showManualCount();
  const goals = matching ? catalog.goals : [];
  routeGoals = sourceMode === 'game' && matching ? [...goals, ...challengeGoals] : goals;
  let preferred;
  if (sourceMode === 'game' && goals.length) {
    const present = new Set(save.present);
    const pending = goals.filter(goal => goal.requires.some(fact => !present.has(fact)));
    preferred = (pending.find(goal => goal.kind === 'Area') ?? pending[0] ?? goals[0]).id;
  }
  renderGoals(rememberGoal || preferred);
}

for (const [id, validate] of [['catalog', validateCatalog], ['save', validateSave]]) {
  $(id).addEventListener('change', async () => {
    const file = $(id).files[0];
    if (!file) return;
    if (sourceMode !== 'custom') {
      catalog = save = undefined;
      sourceMode = 'custom';
      $('goal-filter').value = '';
      $('unlocks').hidden = true;
    }
    const revision = ++fileRevisions[id];
    const epoch = importRevision;
    const current = () => epoch === importRevision && revision === fileRevisions[id];
    if (id === 'catalog') catalog = undefined;
    else save = undefined;
    render(`Reading ${id}…`);
    try {
      if (file.size > 8 * 1024 * 1024) throw new Error('JSON files must be 8 MiB or smaller.');
      const value = validate(JSON.parse(await file.text()));
      if (!current()) return;
      if (id === 'catalog') catalog = value;
      else save = value;
      render();
    } catch (error) {
      if (current()) render(`${id === 'save' ? 'Save' : 'Catalog'} could not be loaded. ${error instanceof SyntaxError ? 'Choose a valid JSON file.' : error.message}`);
    }
  });
}

function showRoute(result) {
  if (result.status !== 'found') {
    $('route-status').textContent = {
      limit: 'Search limit reached before a shortest route could be established.',
      unknown: 'No confirmed route. Some requirements have unknown progress.',
      unreachable: sourceMode === 'game' ? 'No supported route from this save. A gate or special encounter may be outside the route model.' : 'No route exists in the supplied rules catalog for this progress.',
    }[result.status];
    if (result.medal) $('route-result').append(element('p', `${result.medal}: ${result.progress} of ${result.targetCount} confirmed.`));
    return;
  }
  $('route-status').textContent = result.partial ? 'Partial route. The remaining medal progress needs routes outside the current model.' : result.steps.length ?
    (sourceMode === 'game' ? 'Route estimate based on the game map and current progress.' : 'Shortest route in the supplied catalog using confirmed progress.') :
    (result.medal ? 'Medal requirement met in this save. Check the in-game Medal List.' : result.target ? 'A qualifying Pokémon is already captured.' : 'This goal is already complete.');
  if (result.target) $('route-result').append(element('p', `Skill provider: ${result.target}`));
  if (result.medal) $('route-result').append(element('p', `${result.medal}: ${result.progress} of ${result.targetCount} ${result.steps.length ? 'after this route' : 'confirmed'}.`));
  if (result.limited) $('route-result').append(element('p', 'Some alternatives reached the search limit. This route is the best one found.'));
  routeSteps = result.steps;
  drawRoute();
  const balance = result.additional === null ? 'Affordability unknown.' : result.additional ?
    'Currently unaffordable.' : 'Affordable with the starting balance.';
  const values = element('dl');
  for (const [label, value] of [
    ['Gross Picrites spent', result.gross], ['Net Picrites spent', result.net],
    ['Minimum starting balance', result.minimum], ['Additional Picrites needed', result.additional],
    ['Puzzle completions', result.puzzles], ['Counted actions', result.actions],
    ['Estimated Daily Training days for funding', result.days],
  ]) values.append(element('dt', label), element('dd', value ?? 'Unknown'));
  $('route-result').append(element('p', balance), values);
  if (result.steps.length) {
    $('route-result').append(element('h3', 'Steps'), list(result.steps.map(step => {
      const money = [step.cost && `spend ${step.cost}`, step.reward && `earn ${step.reward}`].filter(Boolean);
      return money.length ? `${step.label} (${money.join(', ')})` : step.label;
    }), 'ol'));
  }
}

for (const id of ['goal', 'objective']) $(id).addEventListener('change', clearRoute);
$('goal-filter').addEventListener('input', () => { clearRoute(); renderGoals(); });
$('route-reset').addEventListener('click', () => { clearRoute(); $('route-status').textContent = 'Route cleared.'; });
$('route-form').addEventListener('submit', event => {
  event.preventDefault();
  clearRoute();
  $('route-status').textContent = 'Searching…';
  $('plan').disabled = true;
  let search;
  try {
    search = new Worker(new URL('./route-worker.js', import.meta.url), { type: 'module' });
  } catch {
    clearRoute();
    $('route-status').textContent = 'The route engine could not start. Open the site over HTTP and try again.';
    return;
  }
  worker = search;
  const finish = callback => {
    if (worker !== search) return;
    clearRoute();
    callback();
  };
  search.onmessage = ({ data }) => finish(() => showRoute(data));
  search.onerror = () => finish(() => { $('route-status').textContent = 'Route search failed.'; });
  search.onmessageerror = () => finish(() => { $('route-status').textContent = 'The route result could not be read.'; });
  search.postMessage({ catalog, save, goal: $('goal').value, objective: $('objective').value, game: sourceMode === 'game' });
});

render();
