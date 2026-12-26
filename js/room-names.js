const roomNames = new Map([
  ['貓窩A室', '知足房'], ['知足', '知足房'], ['資助', '知足房'], ['資助房', '知足房'],
  ['貓窩B室', '善解房'], ['善解', '善解房'],
  ['貓窩C室', '包容房'], ['包容', '包容房'],
  ['貓窩D室', '感恩房'], ['感恩', '感恩房'],
]);

export function canonicalRoomName(name) {
  return roomNames.get(name.replace(/\s/g, '')) ?? name.trim();
}

export function migrateHistoryEntry(entry) {
  const groups = new Map();
  for (const [name, amount] of Object.entries(entry.rooms)) {
    const canonical = canonicalRoomName(name);
    const group = groups.get(canonical) ?? { primary: amount, amounts: new Set() };
    if (name === canonical) group.primary = amount;
    group.amounts.add(amount);
    groups.set(canonical, group);
  }
  for (const [name, amounts] of Object.entries(entry.conflicts ?? {})) {
    const group = groups.get(canonicalRoomName(name));
    if (group) for (const amount of amounts) group.amounts.add(amount);
  }
  const rooms = Object.fromEntries([...groups].map(([name, group]) => [name, group.primary]));
  const conflicts = Object.fromEntries([...groups]
    .filter(([, group]) => group.amounts.size > 1)
    .map(([name, group]) => [name, [...group.amounts].filter(amount => amount !== group.primary)]));
  return {
    date: entry.date,
    rooms,
    total: entry.total,
    ...(Object.keys(conflicts).length ? { conflicts } : {}),
  };
}
