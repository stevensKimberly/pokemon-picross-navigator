# Picross Navigator

Picross Navigator checks whether every mission in a puzzle can be completed in one attempt and plans routes to Pokémon, skills for a puzzle size, medals, and murals. It runs as a static site and reads files locally in the browser.

## Run locally

From the checkout, run `python3 -m http.server 4173 --bind 127.0.0.1` and open `http://127.0.0.1:4173`. **Game map** opens on 31 connected areas. Use the world selector to switch to Alt-World, the zoom buttons to scale the overview, or tap an area to zoom down to its stages. Select a stage for missions or choose **Plan route** on a supported Pokémon or area marker. **Clear route** removes the current route and its highlights. Run tests with `npm test` on Node.js 20 or later.

## Data format

In **Progress data → Game save**, select an extracted `all.dat` from AzaharPlus. The app reads the 14,920-byte `20151110a` layout. The game map shows the saved Picrite balance, recorded clears and times in both worlds, and the normal-world price shown for each area marker. A clear is evidence of area access. After the opening tutorial, an empty clear-time slot leaves access **Unknown**. If you just earned a reward, return to the map and let the game save before exporting.

The built-in planner estimates routes for ordinary normal-world catches and cross-checked area gates. Routes use board connections rather than walking through special encounters. Some later gates, alternate-world routing, and detailed mission requirements remain outside this model. Area purchases are conditional when there's no clear proving the area already opened. Funding estimates use opening gifts and base Daily Training rewards, with no mission or training bonuses assumed.

### Manual save check

1. Return to the map in AzaharPlus after claiming any pending reward. From the emulator’s game list, right-click Pokémon Picross and open its save-data location. Keep a copy of `all.dat`.
2. Import the copy in **Progress data → Game save**. Compare the Picrite balance and two or three cleared stages’ best times with the game. If you have alternate-world progress, include a clear from that world.
3. Choose a supported goal on the map and compare its gate, stage numbers, and Picrite price with the game. An area you opened but never played may be shown as **Unknown** and appear as a conditional purchase. That case is especially useful to report.

The two optional custom planner inputs must be JSON, up to 8 MiB each, and declare the same `ruleset` identifier.

Stage cards show the timed, party, skill, and same-solve requirements extracted from the selected world. **Filter goals** accepts names and terms such as `Slow Time 15x15`, `First Friend`, or `Area 25`. A skill route looks for a captured or reachable Pokémon that supports at least that puzzle width and height, using the selected optimization. Built-in medal routes cover tutorial, area unlock, and Pokémon capture milestones. A milestone can be met even if the save’s medal claim state is unknown. Multi-step medal routes are estimates and can stop at partial progress when the remaining routes are outside the model.

Tap a stage card in the checklist or choose **Mark cleared** on the game map. The stage moves to **Cleared stages** and turns green. Tap its checklist card again or choose **Undo clear** on the map to remove the manual mark. Manual clears are stored in this browser and feed the game route planner without editing your save file or adding an assumed reward to your Picrite balance. When a manual clear changes your options, the checklist highlights newly available first clears and previously cleared stages whose missions can now use a newly available Pokémon, type, or compatible skill. These are replay suggestions. Other mission requirements may still apply.

A normalized save looks like this:

```json
{
  "version": 1,
  "ruleset": "example-v1",
  "present": ["first-area-open"],
  "absent": ["first-mission-done"],
  "complete": false,
  "picrites": 3,
  "trainingMinimum": 2
}
```

Facts are shared string IDs for progression and conditions. With `complete: false`, unlisted facts remain unknown. Use `complete: true` only when every unlisted fact in the ruleset is known to be false. Use `null` for an unknown Picrite balance or unknown minimum Daily Training reward.

The catalog has `version: 1`, a `ruleset` string, a display `label`, and these fields:

| Field | Contents |
| --- | --- |
| `stages` | Each stage has `id`, `label`, `requires`, `forbids`, `missions`, `attempts`, and `attemptsComplete`. Each mission has `id` (also the historical completion fact) and `label`. Each attempt has `label`, `requires`, `forbids`, and a `missions` array of IDs it can satisfy in that single attempt. Set `attemptsComplete` only after confirming coverage. |
| `actions` | Each action has `id`, `label`, `kind`, `requires`, `forbids`, `adds`, `removes`, `cost`, and `reward`. Kinds are `puzzle`, `unlock`, `upgrade`, `training`, `claim`, and `instruction`. Costs and rewards are nonnegative integers. Use prerequisites and progress changes to represent first clears, replays, and one-time rewards. Split a delayed reward into a later action to preserve timing. |
| `goals` | Each goal has `id`, `label`, `requires`, `forbids`, and a `kind` of `Pokémon`, `Skill and size`, `Medal`, or `Mural`. The conditions describe when the goal is satisfied. |
| `trainingProgressionComplete` | Boolean indicating whether all relevant Daily Training increases have been modeled. |
| `trainingLevels` | Each level has `id`, `label`, `requires`, `forbids`, and a `minimum` reward under its verified conditions. |

`requires` and `forbids` are arrays of fact IDs. Use empty arrays when no conditions apply. An action can add and remove facts. To model a mechanic such as a party restriction, represent legal attempt configurations and encode their dependencies in both the stage attempts and any corresponding route actions. The catalog author must keep those two views consistent. See [game-planner.js](game-planner.js) for a catalog built from game data.

The progress map draws a directed edge when a stage requires another stage's mission fact. Catalogs can also supply optional `mapEdges` with `from`, `to`, and `label` fields. The endpoints must be distinct existing stage IDs. Add an optional `stage` ID to an action to highlight that puzzle, with its step numbers, when a route uses the action. Map edges display relationships and do not change the planner’s rules.

See [Development](DEVELOPMENT.md) for the algorithm, metric decisions, and validation scope, and [References](REFERENCES.md) for source provenance.
