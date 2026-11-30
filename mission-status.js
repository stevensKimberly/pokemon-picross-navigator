import { missionFeasibility, missionTasks } from './game-challenges.js';

export function missionStatus(world, stage, progress, partySlots, firstClear) {
  const key = `${world}:${stage.code}`;
  const cleared = progress.stages.get(key) === 'Cleared';
  const mask = progress.missionMasks.get(key) ?? (cleared ? null : 0);
  const access = cleared || firstClear === 'Feasible' || stage.gameStatus === 'Unlocked' ? 'Feasible' :
    firstClear === 'Blocked' || stage.gameStatus === 'Locked' ? 'Blocked' : 'Unknown';
  const readiness = missionFeasibility(world, stage, progress.captured, partySlots);
  return missionTasks(world, stage.pokemonId, stage.timeGoal).map(([bit, label]) => {
    const recorded = mask === null ? 'Unknown' : mask & bit ? 'Completed' : cleared ? 'Skipped' : 'Pending';
    const roster = readiness.get(bit) ?? 'Unknown';
    const current = access === 'Blocked' || roster === 'Blocked' ? 'Blocked' :
      access === 'Feasible' && roster === 'Feasible' ? 'Feasible' : 'Unknown';
    const reason = current === 'Blocked' ? (access === 'Blocked' ? 'Stage access is blocked.' : 'Current roster, party size, or skill limit does not satisfy this mission.') :
      current === 'Unknown' ? 'Stage access or a required condition is unverified.' : '';
    return { bit, label, recorded, current, reason, status: recorded === 'Completed' ? 'Completed' : current };
  });
}
