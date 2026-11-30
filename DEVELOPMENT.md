# Development notes

The first implementation separates game data, progress import, mission evaluation, route search, and the browser interface. The site uses native ES modules, accessible HTML controls, and a Web Worker for route search. The fixture and normalized JSON format let the mission and route logic be checked while game extraction and save validation are pending. The site makes no network requests to process a user file.

## Mission feasibility

The engine evaluates each legal attempt against stage access and the current progress facts. An individual mission needs one qualifying attempt. A ready puzzle needs one qualifying attempt that covers every mission and must have at least one known incomplete mission. Historical completion is displayed separately and does not relax the current attempt’s conditions. A known blocker takes precedence over unknown information. A stage with no confirming attempt stays Unknown if the catalog's attempt coverage is incomplete. Fully completed stages remain inspectable, including their current replay feasibility.

Temporary conditions such as skill recovery can be represented by explicit facts and by uncounted instruction actions. Waiting or recovery is only included when the catalog models it. Time targets assume a capable solver. The catalog still has to encode any mechanical timing restrictions.

## Route search

Each state records true and known-false progression facts. An action checks its prerequisites, changes facts, and carries its costs and rewards. Dijkstra’s algorithm compares scores lexicographically. It uses the selected objective first, then the remaining objectives in gross spending, puzzle completions, and counted actions order, then total listed steps. The scores only increase, so a worse route to the same state cannot improve the objective later. Results cover modeled actions with confirmed prerequisites. Search stops at 100,000 expanded states and reports when it reaches that limit. Catalog size and state growth will need measurement with real rules.

The spending objective uses gross Picrites. Puzzle count includes every completion, including replays. Actions count puzzle completions, area unlocks, upgrades, and explicit Daily Training entries. Claims, including medal claims, and routine instructions count as zero. A catalog should only include a Daily Training transition when it changes relevant progress. Repeatable funding is covered by the estimate.

Affordability is calculated after route selection so the app can return an unaffordable route. Gross spending is the sum of purchases. Net spending subtracts rewards. Minimum starting balance is the greatest shortfall across the route when each step’s purchase precedes its reward. Additional Picrites compare that minimum with the imported balance. Equal objective scores can yield different funding requirements. Funding is outside the tie-break policy.

The Daily Training estimate inserts enough training days at each otherwise unfundable purchase, using the verified minimum reward at that point. A catalog can list predictable nondecreasing increases. With incomplete progression data, the estimate uses the starting reward throughout. Unknown balance or a missing usable reward when money is needed yields an unknown estimate. The estimate assumes one opportunity per day and excludes recovery, timed events, and real-money purchases. It estimates funding days only.

## Validation scope

The seven engine tests exercise all goal categories, conflicting missions, replays, incomplete progress, one-time rewards, purchase timing, Daily Training increases, and route objectives. A Chromium smoke run exercised the demo, blocked mission details, two route objectives, file import, ruleset mismatch, and a mural route at a 390-pixel viewport.

Lighthouse 13.0.3 with Chromium 156 measured the initial page over a local HTTP server. Both Lighthouse mobile defaults and the desktop preset scored 100 in Performance, Accessibility, Best Practices, and SEO. These scores cover initial page load under those conditions. Imported data and search runtime require separate measurements with a real catalog and save.

The progress graph layers catalog-authored links and direct mission dependencies over the evaluated stages. It uses native buttons and keeps its connectors decorative. Direction and reasons are also available as text in the selected stage inspector.

The game reference graph uses original pixel tiles positioned on the 7×3 Spot board. To reproduce the data, use AzaharPlus's **Dump RomFS** on the installed title, then run `node export-game-map.js /path/to/romfs/000400000017C100`. The exporter validates record offsets, contiguous puzzle IDs, and reciprocal exits. It retains board slots and physical track segments, including empty junctions. The browser uses those tracks for the visual and the collapsed node links for keyboard-accessible connection details. The opening chain matches the emulator tutorial. Later connections come from the decoded tables.

Run `node export-pokemon-names.js ROMFS SPECIES_NAMES_CSV FORM_NAMES_CSV` with the PokéAPI `pokemon_species_names.csv` and `pokemon_form_names.csv` inputs. It resolves the game’s Japanese table entries to English names, with explicit translations for form labels that use a different spelling in the PokéAPI CSVs.

### Binary save validation

An isolated emulator profile supplied three checkpoints: initial tutorial access, after the first tutorial and reward, and after the second tutorial and reward. The title showed 0, 30, and 60 Picrites respectively. The corresponding little-endian balance changed at byte 2880. The untouched checkpoint has 628 consecutive little-endian float slots initialized to `-1` from byte 368 through 2876, directly before that balance. The two 314-slot halves match the encounter ID space of the two worlds. The 00-01 and 00-02 encounters have IDs 306 and 307 in the Spot table, predicting offsets 1592 and 1596 in the first half. Those exact slots changed to 5445 and 756 when cleared, matching displayed times at 30 frames per second. A tap on 00-03 before the second clear left 00-02 selected. After the second clear, 00-03 was selectable. The main tutorial sequence through 00-05 is also present in the Spot connections and the published Area 00 guide.

The decoder treats timestamps as evidence of a clear and inferred access, and applies the documented first-clear catch rule to encounters. The alternate table and later IDs are covered by structural and synthetic checks. The available emulator checkpoints only directly validate the first two normal IDs. Empty time slots do not establish stage access beyond the main tutorial, and an area without clears may already have been bought. File length, signature, finite timing values, and contradictory opening clears are checked on import. Raw emulator saves are excluded from the repository.

Run `node export-game-rules.js ROMFS` to reproduce area prices, opening gifts, and base Daily Training rewards. Run `node export-stage-data.js ROMFS` to reproduce puzzle dimensions, time goals, and rare-encounter IDs. The planner models regular normal-world stages from board links and includes later area gates when the published prerequisite matches the Spot exit. Unknown area entry is conditional. Special encounters, unconfirmed gates, alternate-world routing, mission flags, and wallet purchases remain outside the route model. Search follows dependencies back from the selected goal before exploring routes.
