import { findRoute } from './planner.js';

self.onmessage = ({ data: { catalog, save, goal, objective } }) => {
  self.postMessage(findRoute(catalog, save, goal, objective));
};
