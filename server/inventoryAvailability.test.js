import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateInventoryAvailability,
  formatEquipmentStockIssues,
  getEquipmentStockIssues,
  normalizeAvailabilityRange,
} from './inventoryAvailability.js';

const inventory = [{ item_code: 'INV-1', stock: 4 }];

test('calculates remaining inventory for an overlapping date range', () => {
  const requests = [
    {
      status: 'pending',
      event_json: JSON.stringify({ date: '2026-07-10', endDate: '2026-07-12' }),
      equipment_json: JSON.stringify([{ id: 'INV-1', qty: 2 }]),
    },
    {
      status: 'approved',
      event_json: JSON.stringify({ date: '2026-07-13' }),
      equipment_json: JSON.stringify([{ id: 'INV-1', qty: 1 }]),
    },
  ];

  const sameDate = calculateInventoryAvailability(
    inventory,
    requests,
    normalizeAvailabilityRange('2026-07-11'),
  );
  const laterDate = calculateInventoryAvailability(
    inventory,
    requests,
    normalizeAvailabilityRange('2026-07-13'),
  );

  assert.equal(sameDate[0].totalStock, 7);
  assert.equal(sameDate[0].availableForDate, 5);
  assert.equal(laterDate[0].availableForDate, 6);
});

test('accounts for package equipment grouped by category and ignores inactive requests', () => {
  const requests = [
    {
      status: 'completed',
      event_json: JSON.stringify({ date: '2026-07-10' }),
      equipment_json: JSON.stringify({ SOUNDS: [{ id: 'INV-1', qty: 3 }] }),
    },
    {
      status: 'cancelled',
      event_json: JSON.stringify({ date: '2026-07-10' }),
      equipment_json: JSON.stringify([{ id: 'INV-1', qty: 2 }]),
    },
  ];
  const result = calculateInventoryAvailability(
    inventory,
    requests,
    normalizeAvailabilityRange('2026-07-10'),
  );

  assert.equal(result[0].availableForDate, 4);
});

test('rejects invalid date ranges', () => {
  assert.equal(normalizeAvailabilityRange('2026-07-15', '2026-07-10'), undefined);
  assert.equal(normalizeAvailabilityRange('not-a-date'), undefined);
});

test('reports every insufficient equipment item together and aggregates duplicate requirements', () => {
  const issues = getEquipmentStockIssues([
    { itemCode: 'INV-MIXER', name: 'Mixer', qty: 1 },
    { itemCode: 'INV-MIXER', name: 'Mixer', qty: 1 },
    { itemCode: 'INV-LIGHT', name: 'Lights', qty: 8 },
    { itemCode: 'INV-OK', name: 'Speakers', qty: 2 },
  ], [
    { item_code: 'INV-MIXER', name: 'Mixer', stock: 1, availableForDate: 1 },
    { item_code: 'INV-LIGHT', name: 'Lights', stock: 2, availableForDate: 2 },
    { item_code: 'INV-OK', name: 'Speakers', stock: 4, availableForDate: 4 },
  ]);

  assert.deepEqual(issues, [
    { name: 'Mixer', required: 2, available: 1 },
    { name: 'Lights', required: 8, available: 2 },
  ]);
  assert.equal(
    formatEquipmentStockIssues(issues),
    'Insufficient stock or inventory mapping: "Mixer" requires 2, only 1 available; "Lights" requires 8, only 2 available.',
  );
});

test('includes missing inventory mappings when reporting equipment issues', () => {
  const issues = getEquipmentStockIssues([
    { itemCode: 'INV-MISSING', name: 'Unavailable item', qty: 1 },
  ], []);

  assert.equal(issues.length, 1);
  assert.equal(issues[0].notFound, true);
  assert.match(formatEquipmentStockIssues(issues), /Unavailable item.*not in inventory/);
});
