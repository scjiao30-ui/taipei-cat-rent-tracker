import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDemoState } from '../js/demo-data.js';
import { parseImportedJson } from '../js/storage.js';

test('older and newer names share the same columns and preserve the original totals', () => {
  const state = createDemoState();
  state.rooms[0].name = '資助房';
  state.history = [
    { date: '2026-11-28', rooms: { '貓窩 A 室': 8040, '貓窩B室': 9180, '貓窩 C 室': 9450, '貓窩 D 室': 8605 }, total: 35275 },
    { date: '2026-12-26', rooms: { '知足房': 8103, '善解房': 8900, '包容房': 9415, '感恩房': 8430 }, total: 34848 },
  ];
  const migrated = parseImportedJson(JSON.stringify(state));
  assert.deepEqual(migrated.rooms.map(room => room.name), ['知足房', '善解房', '包容房', '感恩房']);
  assert.deepEqual(migrated.history, [
    { date: '2026-11-28', rooms: { '知足房': 8040, '善解房': 9180, '包容房': 9450, '感恩房': 8605 }, total: 35275 },
    state.history[1],
  ]);
  assert.deepEqual(parseImportedJson(JSON.stringify(migrated)), migrated);
});

test('conflicting aliases preserve distinct amounts without changing the bill total', () => {
  const state = createDemoState();
  state.history = [{ date: '2026-11-28', rooms: { '貓窩 A 室': 8040, '知足房': 8103, '資助房': 8103 }, total: 8103 }];
  const migrated = parseImportedJson(JSON.stringify(state));
  assert.deepEqual(migrated.history[0], {
    date: '2026-11-28', rooms: { '知足房': 8103 }, total: 8103, conflicts: { '知足房': [8040] },
  });
  assert.deepEqual(parseImportedJson(JSON.stringify(migrated)), migrated);
});
