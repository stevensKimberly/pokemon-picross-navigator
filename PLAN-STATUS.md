# Plan coverage

This review uses the original Plan.md and later decisions in chat. The website uses the built-in game data and decrypted save import. The fictional demo and custom file inputs have been retired.

| Goal | Coverage |
| --- | --- |
| Identify incomplete missions that can be finished together | Both worlds’ recorded mission masks are decoded. The primary checklist evaluates party size, roster, eligible skill capacity, known stage access, and same-attempt requirements. Timing assumes a capable solver. The separate replay list identifies skipped missions ready on their own. |
| Shortest routes and selectable goals | All three objectives are available. Standard searches optimize across the modeled transitions. Skills compare modeled providers. Medal milestones and mural tile planning can return partial estimates. Some special encounters, gates, alternate-world progression, and medal types still lack verified route transitions. |
| Route costs and training | Gross, net, minimum starting balance, and additional Picrites are shown. The user can set their current level and enter a what-if starting balance. Funding uses the minimum training payout, opening gifts, feasible mission rewards, and modeled base-reward progression. Real-world elapsed play and recovery time are outside the estimate. |
| Mural goals | Each mural can be selected. The planner identifies tile-awarding missions and shows both the combined award total and the missing-tile range for the selected mural. Until per-mural tile allocation is verified, routes that need more tiles conservatively use all 128 awards. The user sets how many tiles are left to solve in each mural. |
| Static website and documentation | GitHub Pages uses `main`. Lighthouse 13.0.3 against a local static server scored 97 mobile and 100 desktop for performance, and 100 on both for accessibility, best practices, and SEO. The [development notes](DEVELOPMENT.md) and [reference log](REFERENCES.md) describe game data and assumptions. |
| Stretch goal: save editor | Export a copied save with a changed Picrite balance. Other fields are read-only. |
| Stretch goal: route on the game map | The world map uses the CIA’s area edges and each area uses its original board positions. Routes highlight the relevant connections and stage numbers. Node visuals use game-derived positions, encounter types, and skills with original artwork. |

The unverified route transitions and exact mural allocation mean universal shortest paths and full coverage of every medal are still open.
