import { findRoute } from './planner.js';
import { findChallengeRoute } from './challenge-routes.js';

self.onmessage = ({ data: { catalog, save, goal, objective, game } }) => {
  self.postMessage((game ? findChallengeRoute : findRoute)(catalog, save, goal, objective));
};
