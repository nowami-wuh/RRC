import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateInventoryAvailability,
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
