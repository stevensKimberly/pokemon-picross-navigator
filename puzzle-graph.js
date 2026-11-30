export function buildPuzzleGraph(catalog) {
  const owners = new Map();
  for (const stage of catalog.stages) {
    for (const mission of stage.missions) {
      if (!owners.has(mission.id)) owners.set(mission.id, []);
      owners.get(mission.id).push(stage.id);
    }
  }
  const links = new Map();
  const link = (from, to, reason) => {
    if (from === to) return;
    const key = JSON.stringify([from, to]);
    if (!links.has(key)) links.set(key, { from, to, reasons: [] });
    const reasons = links.get(key).reasons;
    if (!reasons.includes(reason)) reasons.push(reason);
  };
  for (const stage of catalog.stages) {
    for (const fact of stage.requires) {
      for (const from of owners.get(fact) ?? []) link(from, stage.id, `Requires ${fact}`);
    }
  }
  for (const { from, to, label } of catalog.mapEdges ?? []) link(from, to, label);

  const outgoing = new Map(catalog.stages.map(stage => [stage.id, []]));
  const remaining = new Map(catalog.stages.map(stage => [stage.id, 0]));
  for (const edge of links.values()) {
    outgoing.get(edge.from).push(edge.to);
    remaining.set(edge.to, remaining.get(edge.to) + 1);
  }
  const queue = [...remaining.keys()].filter(id => remaining.get(id) === 0);
  const depths = new Map(queue.map(id => [id, 0]));
  for (const id of queue) {
    for (const target of outgoing.get(id)) {
      depths.set(target, Math.max(depths.get(target) ?? 0, depths.get(id) + 1));
      remaining.set(target, remaining.get(target) - 1);
      if (remaining.get(target) === 0) queue.push(target);
    }
  }
  const processed = new Set(queue);
  const columns = [];
  for (const { id } of catalog.stages) {
    const depth = processed.has(id) ? depths.get(id) : 0;
    (columns[depth] ??= []).push(id);
  }
  return { edges: [...links.values()], columns };
}
