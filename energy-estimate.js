// The game regenerates one energy per minute.
export function maximumEnergyBars(capacity) {
  return capacity === 0 ? 1 : Math.floor(24 * 60 / capacity);
}

export function energySchedule(save) {
  if (save.energyCapacity === undefined) return;
  let capacity = save.energyCapacity;
  const requestedBars = save.energyBars ?? 1;
  const budget = () => capacity === 0 ? Infinity : capacity * Math.min(requestedBars, maximumEnergyBars(capacity));
  let left = budget();
  let day = 1;
  let balance = save.picrites;
  let trainedToday = false;

  function advance(days, reward) {
    if (balance !== null) balance += (days - Number(trainedToday)) * reward;
    day += days;
    trainedToday = false;
    left = budget();
  }

  return {
    take(step, training) {
      const reward = training ? training + (save.trainingBonus ?? 0) : 0;
      if (balance !== null && balance < step.cost) {
        if (!reward) balance = null;
        else {
          if (!trainedToday) balance += reward;
          trainedToday = true;
          const wait = Math.ceil((step.cost - balance) / reward);
          if (wait > 0) {
            advance(wait, reward);
            balance += reward;
            trainedToday = true;
          }
        }
      }
      const energy = (step.energy ?? 0) * (step.repetitions ?? 1);
      if (energy > left) {
        const extra = energy - left;
        const days = Math.ceil(extra / budget());
        advance(days, reward);
        left = days * budget() - extra;
      } else {
        left -= energy;
      }
      if (balance !== null) balance += step.reward - step.cost;
      if (capacity && step.minimumEnergyCapacity > capacity) {
        const previousBudget = budget();
        capacity = step.minimumEnergyCapacity;
        left += budget() - previousBudget;
      }
    },
    get days() { return balance === null ? null : day; },
  };
}
