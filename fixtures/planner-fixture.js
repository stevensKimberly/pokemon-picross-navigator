// Synthetic records for isolated engine tests only.
const rule = (requires = [], forbids = []) => ({ requires, forbids });
const mission = (id, label) => ({ id, label });
const attempt = (label, missions, requires = []) => ({ label, missions, ...rule(requires) });
const stage = (id, label, requires, missions, attempts) => ({
  id, label, ...rule(requires), missions, attempts, attemptsComplete: true,
});
const action = (id, label, kind, requires, adds, cost = 0, reward = 0, stage) => ({
  id, label, kind, ...rule(requires, adds), adds, removes: [], cost, reward, stage,
});

export const demoSave = { version: 1, ruleset: 'fictional-demo', picrites: 3, trainingMinimum: 2, complete: true,
  present: ['Meadow open', 'Lantern puzzle cleared'], absent: [] };

export const demoCatalog = {
  version: 1,
  ruleset: 'fictional-demo',
  label: 'Fictional demo',
  stages: [
    stage('lantern', 'Lantern Meadow', ['Meadow open'],
      [mission('Lantern puzzle cleared', 'Clear the puzzle'), mission('Lantern no skills', 'Clear without skills')],
      [attempt('Solve unaided', ['Lantern puzzle cleared', 'Lantern no skills'])]),
    stage('ridge', 'Glass Ridge', ['Ridge open'],
      [mission('Ridge cleared', 'Clear the puzzle'), mission('Ridge with glow', 'Use Glow')],
      [attempt('Solve unaided', ['Ridge cleared']), attempt('Bring a Glow companion', ['Ridge cleared', 'Ridge with glow'], ['Glow companion'])]),
    stage('fork', 'Twin Falls', ['Meadow open'],
      [mission('Falls solo', 'Finish alone'), mission('Falls duo', 'Finish with a companion')],
      [attempt('Go alone', ['Falls solo']), attempt('Bring a companion', ['Falls duo'])]),
    stage('willow', 'Willow Grove', ['Lantern no skills'],
      [mission('Glow companion', 'Find the Glow companion')],
      [attempt('Clear the grove', ['Glow companion'])]),
  ],
  mapEdges: [
    { from: 'lantern', to: 'fork', label: 'Meadow branch' },
    { from: 'willow', to: 'ridge', label: 'Glow is needed for the ridge mission' },
  ],
  actions: [
    action('lantern', 'Replay Lantern Meadow without skills', 'puzzle', ['Meadow open'], ['Lantern no skills'], 0, 2, 'lantern'),
    action('glow', 'Find the Glow companion in Willow Grove', 'puzzle', ['Lantern no skills'], ['Glow companion'], 0, 1, 'willow'),
    action('open', 'Unlock Glass Ridge', 'unlock', ['Meadow open'], ['Ridge open'], 8, 0, 'ridge'),
    action('clear', 'Clear Glass Ridge with the Glow companion', 'puzzle', ['Ridge open', 'Glow companion'], ['Ridge cleared', 'Ridge with glow', 'Echo companion'], 0, 4, 'ridge'),
    action('shortcut', 'Unlock the ridge lift to reach the Echo companion', 'upgrade', ['Meadow open'], ['Echo companion'], 12),
    action('medal', 'Claim the ridge medal', 'claim', ['Ridge with glow'], ['Ridge medal']),
    action('mural', 'Finish the lantern mural', 'instruction', ['Ridge medal', 'Lantern no skills'], ['Lantern mural']),
  ],
  goals: [
    { id: 'echo', label: 'Echo companion', kind: 'Pokémon', ...rule(['Echo companion']) },
    { id: 'glow', label: 'Glow · 20 × 15', kind: 'Skill and size', ...rule(['Glow companion']) },
    { id: 'medal', label: 'Ridge medal', kind: 'Medal', ...rule(['Ridge medal']) },
    { id: 'mural', label: 'Lantern mural', kind: 'Mural', ...rule(['Lantern mural']) },
  ],
  trainingProgressionComplete: true,
  trainingLevels: [{ id: 'level2', label: 'Training level 2', ...rule(['Glow companion']), minimum: 3 }],
};
