# Picross Navigator

Picross Navigator checks whether every mission in a puzzle can be completed in one attempt and plans routes to Pokémon, skills for a puzzle size, medals, and murals. It runs as a static site and reads files locally in the browser.

## Run locally

From the checkout, run `python3 -m http.server 4173 --bind 127.0.0.1` and open `http://127.0.0.1:4173`. **Game map** opens on 31 connected areas. Use the world selector to switch to Alt-World, the zoom buttons to scale the overview, or tap an area to zoom down to its stages. Select a stage for missions or choose **Plan route** on a supported Pokémon or area marker. **Clear route** removes the current route and its highlights. Run tests with `npm test` on Node.js 20 or later.

## Data format

In **Progress data**, select any decrypted Pokémon Picross save with the supported 14,920-byte `20151110a` layout. The route planner names the active file. Use **Clear imported save** to unload it, or **Reset all adjustments** to start over with that save’s original progress. The map shows balance, clears, mission awards, best times, and normal-world access and prices. Return to the game map after claiming rewards before exporting a save.

The planner uses board connections for ordinary catches and cross-checked gates. It can enter from either side, including Area 29 into Area 28, and skips purchases already recorded in the save. Enter a **Starting Picrites** override to compare affordability. Select your minimum **Daily Training payout** in Picrites per day and set your **Available party slots**. Funding estimates include feasible mission rewards and modeled increases to the training payout.

The goal estimate starts with a full energy bar at the capacity in your save. You can change the capacity and the number of full bars you plan to spend per day. The default is one bar, and the maximum uses the game’s refill rate of one energy per minute. The estimate allows Daily Training on the same days and accounts for the order of purchases. It excludes puzzle-solving time, failed attempts, cooldowns, and paid refills.

### Manual save check

1. Return to the map in AzaharPlus after claiming any pending reward. From the emulator’s game list, right-click Pokémon Picross and open its save-data location. Keep a copy of `all.dat`.
2. Import the copy in **Progress data**. Compare the Picrite balance and a few stages’ mission awards and best times with the game. If you have alternate-world progress, include a clear from that world.
3. Choose a supported goal on the map and compare its gate, stage numbers, and Picrite price with the game. An area you opened but never played may be shown as **Unknown** and appear as a conditional purchase. That case is especially useful to report.

Stage cards jump to the map. Use the separate **Complete** button or **Undo** for browser-local clears. Mission cards show saved history and current readiness independently, and the checklist separates ready one-attempt missions from other replayable skipped missions. Readiness assumes you can solve timed puzzles and wait for skills to recover.

**Filter goals** accepts `Slow Time 15x15`, `First Friend`, `Area 25`, or `mural`. Choose either mural or both together. The imported save supplies the missing and unsolved tile counts, and routes use the specific missions that award the selected tiles. Completed goals are hidden. Medal and mural routes can return partial plans when a dependency is outside the model. Mega stages appear in both worlds, and the planner includes the Mega Pencil purchase when required. If you already bought the pencil without clearing a Mega stage, record that in **Progress data**.

To edit saved Picrites, import a decrypted save, enter a starting balance, and choose **Download save with edited Picrites**. Keep the original as a backup. The download is a separate copy and only the balance field is edited.

See [Plan coverage](PLAN-STATUS.md), [Development](DEVELOPMENT.md), and [References](REFERENCES.md).
