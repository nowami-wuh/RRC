import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateInventoryAvailability,
  formatEquipmentStockIssues,
  getEquipmentInUseCounts,
  getEquipmentStockIssues,
  normalizeAvailabilityRange,
} from './inventoryAvailability.js';

const inventory = [{ item_code: 'INV-1', stock: 4 }];

test('calculates remaining inventory for an overlapping date range', () => {
  const requests = [
    {
      status: 'approved',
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

test('pending requests do not reserve equipment, while approved requests reserve only overlapping dates', () => {
  const result = calculateInventoryAvailability(
    [{ item_code: 'INV-1', stock: 1 }],
    [
      {
        status: 'pending',
        event_json: JSON.stringify({ date: '2026-07-10' }),
        equipment_json: JSON.stringify([{ id: 'INV-1', qty: 2 }]),
      },
      {
        status: 'approved',
        event_json: JSON.stringify({ date: '2026-07-11' }),
        equipment_json: JSON.stringify([{ id: 'INV-1', qty: 2 }]),
      },
    ],
    normalizeAvailabilityRange('2026-07-10'),
  );
  const approvedDate = calculateInventoryAvailability(
    [{ item_code: 'INV-1', stock: 1 }],
    [
      {
        status: 'pending',
        event_json: JSON.stringify({ date: '2026-07-10' }),
        equipment_json: JSON.stringify([{ id: 'INV-1', qty: 2 }]),
      },
      {
        status: 'approved',
        event_json: JSON.stringify({ date: '2026-07-11' }),
        equipment_json: JSON.stringify([{ id: 'INV-1', qty: 2 }]),
      },
    ],
    normalizeAvailabilityRange('2026-07-11'),
  );

  assert.equal(result[0].totalStock, 3);
  assert.equal(result[0].availableForDate, 3);
  assert.equal(approvedDate[0].availableForDate, 1);
});

test('accounts for unreleased completed reservations and ignores released or inactive requests', () => {
  const requests = [
    {
      status: 'completed',
      inventory_released_at: null,
      event_json: JSON.stringify({ date: '2026-07-10' }),
      equipment_json: JSON.stringify({ SOUNDS: [{ id: 'INV-1', qty: 3 }] }),
    },
    {
      status: 'completed',
      inventory_released_at: '2026-07-11 00:00:00',
      event_json: JSON.stringify({ date: '2026-07-10' }),
      equipment_json: JSON.stringify([{ id: 'INV-1', qty: 2 }]),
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
  assert.equal(normalizeAvailabilityRange('2026-07-10', '2026-07-10', '10:00', 'invalid'), undefined);
});

test('availability only subtracts reservations that overlap the requested event time', () => {
  const requests = [
    {
      status: 'approved',
      event_json: JSON.stringify({
        date: '2026-07-10',
        timeStart: '12:00',
        timeEnd: '14:00',
      }),
      equipment_json: JSON.stringify([{ id: 'INV-1', qty: 3 }]),
    },
  ];
  const beforeReservation = calculateInventoryAvailability(
    inventory,
    requests,
    normalizeAvailabilityRange('2026-07-10', '2026-07-10', '10:00', '12:00'),
  );
  const overlapping = calculateInventoryAvailability(
    inventory,
    requests,
    normalizeAvailabilityRange('2026-07-10', '2026-07-10', '13:00', '15:00'),
  );

  assert.equal(beforeReservation[0].availableForDate, 7);
  assert.equal(overlapping[0].availableForDate, 4);
});

test('resolves legacy numeric inventory IDs when calculating availability', () => {
  const result = calculateInventoryAvailability(
    [{ id: 1, item_code: 'INV-1', stock: 4, name: 'Speaker' }],
    [{
      status: 'approved',
      event_json: JSON.stringify({ date: '2026-07-10' }),
      equipment_json: JSON.stringify([{ id: 1, qty: 2 }]),
    }],
    normalizeAvailabilityRange('2026-07-10'),
  );

  assert.equal(result[0].totalStock, 6);
  assert.equal(result[0].availableForDate, 4);
});

test('preserves physical stock when non-overlapping reservations drive the stock ledger below zero', () => {
  const result = calculateInventoryAvailability(
    [{ item_code: 'INV-1', stock: -4, name: 'Speaker' }],
    [
      {
        status: 'approved',
        event_json: JSON.stringify({ date: '2026-07-10', timeStart: '12:00', timeEnd: '14:00' }),
        equipment_json: JSON.stringify([{ id: 'INV-1', qty: 8 }]),
      },
      {
        status: 'approved',
        event_json: JSON.stringify({ date: '2026-07-10', timeStart: '15:00', timeEnd: '17:00' }),
        equipment_json: JSON.stringify([{ id: 'INV-1', qty: 6 }]),
      },
    ],
    normalizeAvailabilityRange('2026-07-10', '2026-07-10', '13:00', '14:00'),
  );

  assert.equal(result[0].totalStock, 10);
  assert.equal(result[0].availableForDate, 2);
});

test('uses operational unit records as physical stock without adding reservations twice', () => {
  const units = [
    ...Array.from({ length: 14 }, (_, index) => ({ id: `OP-${index + 1}`, condition: 'Operational' })),
    ...Array.from({ length: 2 }, (_, index) => ({ id: `INOP-${index + 1}`, condition: 'Inoperational' })),
  ];
  const result = calculateInventoryAvailability(
    [{ item_code: 'INV-1', stock: 14, notes: JSON.stringify(units) }],
    [{
      status: 'approved',
      event_json: JSON.stringify({ date: '2026-07-11' }),
      equipment_json: JSON.stringify([{ id: 'INV-1', qty: 16 }]),
    }],
    normalizeAvailabilityRange('2026-07-10'),
  );

  assert.equal(result[0].totalStock, 14);
  assert.equal(result[0].availableForDate, 14);
});

test('an empty tracked unit list reports no physical stock', () => {
  const result = calculateInventoryAvailability(
    [{ item_code: 'INV-1', stock: 0, notes: '[]' }],
    [{
      status: 'approved',
      event_json: JSON.stringify({ date: '2026-07-11' }),
      equipment_json: JSON.stringify([{ id: 'INV-1', qty: 2 }]),
    }],
    normalizeAvailabilityRange('2026-07-10'),
  );

  assert.equal(result[0].totalStock, 0);
  assert.equal(result[0].availableForDate, 0);
});

test('counts equipment as in use only while an approved event is in progress', () => {
  const requests = [
    {
      status: 'approved',
      event_json: JSON.stringify({ date: '2026-07-10', timeStart: '12:00', timeEnd: '14:00' }),
      equipment_json: JSON.stringify([{ id: 'INV-1', qty: 2 }]),
    },
    {
      status: 'pending',
      event_json: JSON.stringify({ date: '2026-07-10', timeStart: '12:00', timeEnd: '14:00' }),
      equipment_json: JSON.stringify([{ id: 'INV-1', qty: 1 }]),
    },
  ];

  assert.equal(getEquipmentInUseCounts(requests, new Date('2026-07-10T04:30:00Z')).get('INV-1'), 2);
  assert.equal(getEquipmentInUseCounts(requests, new Date('2026-07-10T06:00:00Z')).get('INV-1'), undefined);
});

test('maps legacy numeric equipment IDs to inventory codes in in-use counts', () => {
  const counts = getEquipmentInUseCounts(
    [{
      status: 'approved',
      event_json: JSON.stringify({ date: '2026-07-10', timeStart: '12:00', timeEnd: '14:00' }),
      equipment_json: JSON.stringify([{ id: 1, name: 'Speaker', qty: 2 }]),
    }],
    new Date('2026-07-10T04:30:00Z'),
    [{ id: 1, item_code: 'INV-1', name: 'Speaker', stock: 4 }],
  );

  assert.equal(counts.get('INV-1'), 2);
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

test('requires item codes when equipment names match multiple inventory items', () => {
  const issues = getEquipmentStockIssues(
    [{ name: 'Speaker', qty: 1 }],
    [
      { item_code: 'INV-A', name: 'Speaker', stock: 2 },
      { item_code: 'INV-B', name: 'Speaker', stock: 3 },
    ],
  );

  assert.equal(issues.length, 1);
  assert.equal(issues[0].ambiguous, true);
  assert.match(formatEquipmentStockIssues(issues), /matches multiple inventory items/);
});
