import { evaluate } from './planner.js';
import { renderMap } from './map-view.js';
import { areaAccess, areaLabel, gameArea, isMegaStage } from './game-reference.js';
import { GAME_SAVE_SIZE, readGameSave, editSavePicrites } from './game-save.js';
import { openingCatalog, openingSave, megaPencilFact } from './game-planner.js';
import { dailyTrainingLevelBonuses, dailyTrainingTimeBonus, megaPencilCost } from './game-rules-data.js';
import { maximumEnergyBars } from './energy-estimate.js';
import { challengeGoals, isGoalComplete } from './challenge-routes.js';
import { renderWorldMap } from './world-map.js';
import { applyManualClears, findRevisits } from './manual-progress.js';
import { missionStatus } from './mission-status.js';
import { gameMaps } from './game-map-data.js';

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

const catalog = openingCatalog;
let save, worker, map, importedBytes, importedName;
let mapArea = null;
let worldZoom = 1;
let gameProgress;
let effectiveProgress;
let gameSaveRevision = 0;
let evaluatedStages = [];
let firstClearStatus = new Map();
let routeSteps = [];
let routeGoals = [];
const manualStorageKey = 'picross-navigator-checked-v1';
const manualChecks = new Set();
const artworkUrls = new Map();
try {
  const items = JSON.parse(localStorage.getItem(manualStorageKey) ?? '[]');
  if (Array.isArray(items)) for (const item of items) if (typeof item === 'string') manualChecks.add(item);
} catch { /* The checklist still works in-memory if storage is unavailable. */ }
function saveManualChecks() {
  try { localStorage.setItem(manualStorageKey, JSON.stringify([...manualChecks])); } catch { /* Keep current session marks. */ }
}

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
  saveManualChecks();
  const selected = $('goal').value;
  render('', selected);
  const box = $('unlocks');
  box.hidden = true;
  let announced = false;
  if (marked) {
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

function checklistEntry(stage, world = 'normal') {
  const [area, number] = stage.id.split('-').map(Number);
  const localId = world === 'normal' ? stage.id : `${world}:${stage.id}`;
  const row = element('div');
  row.className = 'checklist-entry';
  const manual = manualChecks.has(JSON.stringify([catalog.ruleset, localId]));
  const completed = manual || stage.status === 'Completed';
  row.classList.toggle('manually-checked', completed);
  const button = element('button', `${completed ? '✓ ' : ''}${stage.label}`);
  button.type = 'button';
  button.className = 'clear-card';
  button.dataset.stage = localId;
  addChecklistArtwork(button);
  button.setAttribute('aria-label', `View ${stage.label} on the map`);
  button.addEventListener('click', () => { $('map-world').value = world; focusArea(area, true, String(number)); });
  row.append(button);
  if (manual || !completed) {
    const clear = element('button', manual ? 'Undo' : 'Complete');
    clear.type = 'button';
    clear.className = 'complete-action secondary-button';
    clear.setAttribute('aria-label', `${manual ? 'Undo completion of' : 'Complete'} ${stage.label}`);
    clear.addEventListener('click', () => toggleClear(localId, stage.label, 'checklist'));
    row.append(clear);
  }
  return row;
}

function artworkImage(key, className, onError) {
  const url = artworkUrls.get(key);
  if (!url) return;
  const img = element('img');
  img.className = className;
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.addEventListener('error', () => { img.remove(); onError?.(); }, { once: true });
  img.src = url;
  return img;
}

function addChecklistArtwork(button) {
  button.querySelector('.checklist-art')?.remove();
  const key = button.dataset.stage.replace(/^(alternate:)?/, (_, alt) => alt ? 'alt-stage-' : 'stage-');
  const image = artworkImage(key, 'checklist-art');
  if (image) button.prepend(image);
}

function refreshArtwork() {
  renderPuzzleMap();
  for (const button of $('puzzles-title').parentElement.querySelectorAll('.clear-card')) addChecklistArtwork(button);
  $('clear-artwork').disabled = !artworkUrls.size;
}

$('artwork-files').addEventListener('change', event => {
  const input = event.currentTarget;
  let accepted = 0;
  for (const file of input.files) {
    const match = /^(alt-)?(area|stage)-(\d{2})(?:-(\d{2}))?\.(png|webp|jpe?g)$/i.exec(file.name);
    if (!match) continue;
    const [, alt, kind, area, stage] = match;
    const board = gameMaps[alt ? 'alternate' : 'normal'][Number(area)];
    if (!board || (kind.toLowerCase() === 'area' ? stage !== undefined : !(Number(stage) >= 1 && Number(stage) <= board.puzzles))) continue;
    const key = file.name.slice(0, file.name.lastIndexOf('.')).toLowerCase();
    if (artworkUrls.has(key)) URL.revokeObjectURL(artworkUrls.get(key));
    artworkUrls.set(key, URL.createObjectURL(file));
    accepted++;
  }
  const skipped = input.files.length - accepted;
  if (accepted) refreshArtwork();
  $('artwork-status').textContent = [
    accepted ? `${artworkUrls.size} artwork ${artworkUrls.size === 1 ? 'file' : 'files'} selected.` : '',
    skipped ? `${skipped} ${skipped === 1 ? 'file' : 'files'} skipped. Check filenames and image formats.` : '',
  ].filter(Boolean).join(' ');
  input.value = '';
});
$('clear-artwork').addEventListener('click', () => {
  for (const url of artworkUrls.values()) URL.revokeObjectURL(url);
  artworkUrls.clear();
  refreshArtwork();
  $('artwork-status').textContent = 'Local artwork cleared.';
  $('artwork-files').focus();
});

function getMissions(world, stage) {
  return missionStatus(world, stage, effectiveProgress, Number($('party-slots').value),
    world === 'normal' ? firstClearStatus.get(stage.code) : undefined);
}

function appendMissions(card, stage, world) {
  card.append(element('h3', 'Stage missions'));
  const missions = getMissions(world, stage);
  if (!missions.length) { card.append(element('p', 'This stage has no missions.')); return; }
  const items = element('ul');
  for (const { label, recorded, current, reason } of missions) {
    const item = element('li', label);
    const badge = element('span', stage.attemptStatus === 'Not attempted' ? current : `${recorded} · ${current} now`);
    badge.className = `mission-badge mission-${current.toLowerCase()}`;
    item.append(badge);
    if (reason) item.append(element('small', reason));
    items.append(item);
  }
  card.append(items);
}

function drawRoute() {
  const world = $('map-world').value;
  const steps = routeSteps.filter(step => (step.world ?? 'normal') === world);
  const area = mapArea;
  if (area === null) { map?.showRoute(steps); return; }
  const prefix = `${String(area).padStart(2, '0')}-`;
  map?.showRoute(steps.map(({ stage, mapFrom, mapTo }) => ({
    stage: stage?.startsWith(prefix) ? String(Number(stage.slice(prefix.length))) :
      mapFrom === area ? `a${mapTo}` : mapTo === area ? `a${mapFrom}` : undefined,
  })));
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

function renderPuzzleMap() {
  const area = mapArea;
  const world = $('map-world').value;
  const game = area !== null ? gameArea(world, area, effectiveProgress) : undefined;
  $('world-back').hidden = area === null;
  $('world-zoom').hidden = area !== null;
  $('game-progress').hidden = !gameProgress;
  $('game-progress').textContent = gameProgress ? `Imported balance: ${gameProgress.picrites} Picrites. ${[...gameProgress.times.values()].filter(time => time !== null).length} recorded clears across both worlds.` : '';
  $('map-help').textContent = area === null ? 'Scroll sideways along the trail and pick an area to zoom in.' : 'Select a puzzle to see its missions and progress.';
  if (game) {
    const { gameStatus, unlockCost } = areaAccess(area, effectiveProgress);
    $('map-source').textContent = `${game.label} · ${gameStatus}${gameStatus === 'Locked' ? ` · ${unlockCost} Picrites to unlock` : ''}`;
  } else {
    $('map-source').textContent = `${world === 'normal' ? 'Normal world' : 'Alternate world'} · All areas`;
  }
  map?.dispose();
  const prefix = world === 'alternate' ? 'alt-' : '';
  if (area === null) {
    map = renderWorldMap($('map-content'), world, effectiveProgress, element, focusArea, worldZoom,
      (area, onError) => artworkImage(`${prefix}area-${String(area).padStart(2, '0')}`, 'area-artwork', onError));
    drawRoute();
    return;
  }
  const referenceCard = stage => {
    const card = element('details');
    card.append(element('summary', stage.label));
    if (stage.destination === undefined) {
      const image = artworkImage(`${prefix}stage-${stage.code}`, 'inspector-artwork');
      if (image) card.append(image);
      card.append(element('p', stage.mapStatus));
      card.append(element('p', `Puzzle size: ${stage.width} × ${stage.height}`));
      if (stage.energy) card.append(element('p', `Energy for a clean solve: ${stage.energy}`));
      if (stage.skill) card.append(element('p', `${stage.skill.name} · supports ${stage.skill.width} × ${stage.skill.height}`));
      appendMissions(card, stage, world);
      if (stage.attemptStatus) card.append(element('p', `Stage progress: ${stage.attemptStatus}`));
      if (isMegaStage(stage) && !save.present.includes(megaPencilFact)) {
        card.append(element('p', `Requires the Mega Pencil from Professor Tetra (${megaPencilCost} Picrites).`));
      }
      if (stage.bestTimeFrames != null) {
        const seconds = Math.floor(stage.bestTimeFrames / 30);
        card.append(element('p', `Best time: ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`));
      }
      {
        const id = world === 'normal' ? stage.code : `${world}:${stage.code}`;
        const manual = manualChecks.has(JSON.stringify([catalog.ruleset, id]));
        if (manual || stage.gameStatus !== 'Cleared') {
          const clear = element('button', manual ? 'Undo clear' : 'Complete');
          clear.type = 'button';
          clear.addEventListener('click', () => toggleClear(id, `${stage.label} · ${stage.mapStatus}`, stage.id));
          card.append(clear);
        }
      }
    }
    if (stage.destination !== undefined && stage.destination !== area) {
      card.append(element('p', stage.gameStatus === 'Locked' ? `Locked · ${stage.unlockCost} Picrites to unlock in the Normal world` :
        stage.gameStatus));
      const button = element('button', `View ${areaLabel(stage.destination)}`);
      button.type = 'button';
      button.addEventListener('click', () => focusArea(stage.destination, true));
      card.append(button);
    }
    if (world === 'normal') {
      const id = stage.destination === undefined ? `capture-${stage.pokemonId}` : `area-${stage.destination}`;
      if (routeGoals.some(goal => goal.id === id)) {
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
  map = renderMap($('map-content'), game, game.stages, element, referenceCard, true,
    (stage, onError) => artworkImage(`${prefix}stage-${stage.code}`, 'stage-artwork', onError));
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
  $('clear-save').disabled = false;
  status.textContent = 'Reading game save…';
  try {
    if (file.size !== GAME_SAVE_SIZE) throw new Error(`A supported decrypted save should be ${GAME_SAVE_SIZE.toLocaleString()} bytes.`);
    const bytes = await file.arrayBuffer();
    const progress = readGameSave(bytes);
    if (revision !== gameSaveRevision) return;
    gameProgress = progress;
    importedBytes = bytes;
    importedName = file.name;
    $('energy-capacity').value = '';
    $('energy-bars').value = '1';
    $('party-slots').value = String(progress.partySlots);
    $('mega-pencil-owned').checked = false;
    $('export-save').hidden = false;
    $('picrite-override').value = '';
    $('picrite-override').placeholder = String(progress.picrites);
    $('goal-filter').value = '';
    $('map-world').value = 'normal';
    mapArea = null;
    $('unlocks').hidden = true;
    status.textContent = 'Save imported. The map and route planner now use your recorded progress.';
    render();
    map?.focus();
  } catch (error) {
    if (revision === gameSaveRevision) status.textContent = `Game save could not be loaded. ${error.message}`;
  } finally {
    if (revision === gameSaveRevision) {
      $('game-save').value = '';
      $('clear-save').disabled = !importedBytes;
    }
  }
});

$('clear-save').addEventListener('click', () => {
  gameSaveRevision++;
  gameProgress = importedBytes = importedName = undefined;
  $('energy-capacity').value = '';
  $('energy-bars').value = '1';
  $('party-slots').value = '1';
  $('mega-pencil-owned').checked = false;
  $('game-save').value = '';
  $('game-save-status').textContent = 'Imported save cleared.';
  $('clear-save').disabled = true;
  $('export-save').hidden = true;
  $('picrite-override').placeholder = 'Use starting balance';
  $('unlocks').hidden = true;
  render('', $('goal').value);
  $('game-save').focus();
});
$('reset-completed').addEventListener('click', () => {
  manualChecks.clear();
  saveManualChecks();
  $('unlocks').hidden = true;
  render('', $('goal').value);
  $('completed-title').focus();
});
$('reset-adjustments').addEventListener('click', () => {
  manualChecks.clear();
  saveManualChecks();
  $('route-form').reset();
  $('picrite-override').value = '';
  $('training-payout').value = '0';
  $('training-speed').checked = false;
  $('energy-capacity').value = '';
  $('energy-bars').value = '1';
  $('party-slots').value = String(gameProgress?.partySlots ?? 1);
  $('mega-pencil-owned').checked = false;
  $('map-world').value = 'normal';
  worldZoom = 1;
  $('zoom-value').textContent = '100%';
  mapArea = null;
  $('unlocks').hidden = true;
  render('All adjustments reset.');
});
$('picrite-override').addEventListener('input', () => {
  $('reset-picrites').disabled = $('picrite-override').value === '';
});
$('reset-picrites').addEventListener('click', () => {
  $('picrite-override').value = '';
  $('reset-picrites').disabled = true;
  if (routeSteps.length || worker) $('route-form').requestSubmit();
  $('picrite-override').focus();
});
$('party-slots').addEventListener('change', () => render('', $('goal').value));
$('mega-pencil-owned').addEventListener('change', () => render('', $('goal').value));

const routeEnergyCapacity = () => $('energy-capacity').value === '' ? save.energyCapacity : Number($('energy-capacity').value);

function renderEnergySettings() {
  const capacity = routeEnergyCapacity();
  const maximum = maximumEnergyBars(capacity);
  const select = $('energy-bars');
  const selected = Math.min(Number(select.value) || 1, maximum);
  select.replaceChildren(...Array.from({ length: maximum }, (_, i) => {
    const bars = i + 1;
    const option = element('option', `${bars} full ${bars === 1 ? 'bar' : 'bars'}`);
    option.value = String(bars);
    return option;
  }));
  select.value = String(selected);
  select.disabled = capacity === 0;
  const source = gameProgress?.energyCapacity !== undefined ? 'Saved capacity' : 'Starting estimate';
  $('energy-capacity').options[0].textContent = `${source} · ${save.energyCapacity ? `${save.energyCapacity} energy` : 'Unlimited energy'}`;
}

$('energy-capacity').addEventListener('change', renderEnergySettings);

function routeSave() {
  const override = $('picrite-override').value;
  return { ...save, picrites: override === '' ? save.picrites : Number(override),
    trainingBonus: Number($('training-payout').value), energyCapacity: routeEnergyCapacity(),
    trainingTimeBonus: $('training-speed').checked ? dailyTrainingTimeBonus : 0,
    energyBars: Number($('energy-bars').value) };
}

function renderTrainingPayouts() {
  const select = $('training-payout');
  const selectedBonus = select.value || '0';
  const base = save.trainingMinimum || catalog.baseTrainingRewards[1];
  const timeBonus = $('training-speed').checked ? dailyTrainingTimeBonus : 0;
  $('training-label').textContent = save.trainingMinimum ? 'Daily Training payout' : 'Daily Training payout once unlocked';
  select.replaceChildren(...[...new Set(dailyTrainingLevelBonuses)].map(bonus => {
    const option = element('option', `${base + bonus + timeBonus} Picrites per day`);
    option.value = String(bonus);
    return option;
  }));
  select.value = selectedBonus;
}
$('training-speed').addEventListener('change', renderTrainingPayouts);

$('export-save').addEventListener('click', () => {
  if (!importedBytes || !$('picrite-override').reportValidity()) return;
  const bytes = editSavePicrites(importedBytes, routeSave().picrites);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  const link = element('a');
  link.href = url;
  link.download = 'picross-edited.dat';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
});

const searchText = value => value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')
  .replace(/(\d)\s*[x×]\s*(\d)/g, '$1x$2').replace(/[^a-z0-9]+/g, ' ').trim();

function renderGoals(preferred = $('goal').value) {
  const words = searchText($('goal-filter').value).split(' ').filter(Boolean);
  const goals = routeGoals.filter(goal => {
    const terms = searchText(`${goal.label} ${goal.kind}`);
    return words.every(word => terms.includes(word));
  });
  const placeholder = element('option', goals.length ? 'Select a goal' : routeGoals.length ? 'No matching goals' : 'No unfinished supported goals');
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
  effectiveProgress.megaPencilOwned = $('mega-pencil-owned').checked;
  save = openingSave(effectiveProgress);
  renderTrainingPayouts();
  renderEnergySettings();
  save.partySlots = Number($('party-slots').value);
  $('route-scope').hidden = false;
  const local = effectiveProgress.stages.size > (gameProgress?.stages.size ?? 0) ||
    [...effectiveProgress.stages].some(([key, value]) => gameProgress?.stages.get(key) !== value);
  $('route-start').textContent = gameProgress ?
    `Estimating from ${importedName}${local ? ' and manual clears' : ''}.` :
    (local ? 'Starting from your manual clears.' : 'Starting from a new game. Import a save to use your progress.');
  $('source').textContent = message;
  const ready = [], other = [], completed = [];
  evaluatedStages = evaluate(catalog, save);
  firstClearStatus = new Map(evaluatedStages.map(stage => [stage.id, stage.status]));
  const missionsReady = [];
  const replays = [];
  for (const [world, areas] of Object.entries(gameMaps)) {
    for (const area of areas.keys()) {
      for (const stage of gameArea(world, area, effectiveProgress).stages) {
        if (!stage.code) continue;
        const label = `${stage.label} · ${stage.mapStatus}${world === 'alternate' ? ' · Alt-World' : ''}`;
        const firstClear = world === 'normal' ? firstClearStatus.get(stage.code) : undefined;
        const cleared = stage.gameStatus === 'Cleared';
        const status = cleared ? 'Completed' : firstClear ?? stage.gameStatus;
        const destination = cleared ? completed : status === 'Feasible' || status === 'Unlocked' ? ready : other;
        destination.push(checklistEntry({ id: stage.code, label, status }, world));
        if (!stage.requirements.length) continue;
        const missions = getMissions(world, stage);
        const readyAll = missions.some(mission => ['Pending', 'Skipped'].includes(mission.recorded)) &&
          missions.every(mission => mission.current === 'Feasible');
        if (readyAll || missions.some(mission => mission.recorded === 'Skipped' && mission.current === 'Feasible')) {
          (readyAll ? missionsReady : replays).push(checklistEntry({ id: stage.code, label,
            status: stage.gameStatus === 'Cleared' ? 'Completed' : 'Feasible' }, world));
        }
      }
    }
  }
  const confirmed = new Set(save.present);
  const goals = catalog.goals.filter(goal => !isGoalComplete(goal, save, confirmed));
  goals.sort((a, b) => a.kind === 'Pokémon' && b.kind === 'Pokémon' ? a.label.localeCompare(b.label, 'en') : a.kind.localeCompare(b.kind, 'en'));
  routeGoals = [...goals, ...challengeGoals.filter(goal => !isGoalComplete(goal, save, confirmed))];
  const preferred = goals.find(goal => goal.kind === 'Area')?.id;
  renderGoals(rememberGoal || preferred);
  renderPuzzleMap();
  for (const [id, cards, empty] of [
    ['mission-ready', missionsReady, 'No confirmed one-attempt missions are ready.'],
    ['mission-replay', replays, 'No additional skipped missions are ready.'],
    ['ready', ready], ['other', other], ['completed', completed],
  ]) {
    const section = $(id);
    const top = section.scrollTop;
    section.replaceChildren(...(cards.length ? cards : [element('p', empty ?? 'No puzzles in this list.')]));
    section.scrollTop = top;
  }
  $('completed-title').textContent = `Cleared stages (${completed.length})`;
  $('manual-count').textContent = manualChecks.size ? `${manualChecks.size} manually checked.` : '';
  $('reset-completed').disabled = !manualChecks.size;
  $('reset-picrites').disabled = $('picrite-override').value === '';
}

function showRoute(result) {
  const reportMedalNeed = () => {
    if (result.medal) {
      const missing = Math.max(0, result.targetCount - result.initialProgress);
      const label = result.remainingLabels[missing === 1 ? 0 : 1];
      $('route-result').append(element('p', `${result.medal} · ${missing} ${label} remaining.`));
    }
  };
  if (result.status !== 'found') {
    $('route-status').textContent = {
      limit: 'Search limit reached before a shortest route could be established.',
      unknown: 'No confirmed route. Some requirements have unknown progress.',
      unreachable: 'No supported route from this save. A gate or special encounter may be outside the route model.',
    }[result.status];
    reportMedalNeed();
    return;
  }
  $('route-status').textContent = result.partial ? 'Partial route. The remaining requirements need routes outside the current model.' : result.steps.length ?
    'Route estimate based on the game map and current progress.' :
    (result.medal ? 'Medal requirement met in this save. Check the in-game Medal List.' : result.target ? 'A qualifying Pokémon is already captured.' : 'This goal is already complete.');
  if (result.target) $('route-result').append(element('p', `Skill provider: ${result.target}`));
  reportMedalNeed();
  for (const { world, remaining } of result.completion ?? []) {
    $('route-result').append(element('p', `${world === 'normal' ? 'Normal world' : 'Alt-World'} · ${remaining} ${remaining === 1 ? 'puzzle' : 'puzzles'} left to clear.`));
  }
  for (const { name, missing, unsolved } of result.muralNeeds ?? []) {
    if (!unsolved) continue;
    $('route-result').append(element('p', `${name} · ${missing} of 64 tiles missing · ${unsolved} tile puzzles left to solve.`));
  }
  for (const dependency of result.dependencies ?? []) $('route-result').append(element('p', dependency));
  if (result.unavailable?.length) {
    const pending = element('details');
    pending.append(element('summary', `Stages outside this route (${result.unavailable.length})`), list(result.unavailable));
    $('route-result').append(pending);
  }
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
    ['Estimated days to fund this route', result.days],
    ['Puzzle energy', result.energy],
    [result.partial ? 'Estimated days for listed steps' : 'Estimated days to reach goal', result.calendarDays],
  ]) values.append(element('dt', label), element('dd', value ?? 'Unknown'));
  $('route-result').append(element('p', balance), values);
  $('route-result').append(element('p', result.timed ?
    'The estimate excludes time spent waiting for timed encounters, as well as solve time and paid refills.' :
    'The estimate starts with a full bar and assumes successful solves and one Daily Training session per day.'));
  if (result.steps.length) {
    const labels = steps => steps.map(step => {
      const rewards = [step.cost && `spend ${step.cost} Picrites`, step.reward && `earn ${step.reward} Picrites`,
        step.muralTiles && `earn ${step.muralTiles} mural ${step.muralTiles === 1 ? 'tile' : 'tiles'}`,
        step.minimumEnergyCapacity && 'Professor Tetra funds the required upgrade to 200 energy'].filter(Boolean);
      return rewards.length ? `${step.label} (${rewards.join(', ')})` : step.label;
    });
    $('route-result').append(element('h3', 'Steps'));
    if (result.sections) {
      for (const { label, steps } of result.sections) {
        const section = element('details');
        section.open = result.sections.length === 1;
        section.append(element('summary', `${label} (${steps.length} steps)`), list(labels(steps), 'ol'));
        $('route-result').append(section);
      }
    } else {
      $('route-result').append(list(labels(result.steps), 'ol'));
    }
  }
}

for (const id of ['goal', 'objective']) $(id).addEventListener('change', clearRoute);
$('goal-filter').addEventListener('input', () => { clearRoute(); renderGoals(); });
$('route-reset').addEventListener('click', () => { clearRoute(); $('route-status').textContent = 'Route cleared.'; });
for (const id of ['picrite-override', 'training-payout', 'training-speed', 'energy-capacity', 'energy-bars']) $(id).addEventListener('change', () => {
  if ((routeSteps.length || worker) && $('goal').value) $('route-form').requestSubmit();
});
$('route-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!$('goal').value) return;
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
  search.postMessage({ catalog, save: routeSave(), goal: $('goal').value, objective: $('objective').value, game: true });
});

render();
