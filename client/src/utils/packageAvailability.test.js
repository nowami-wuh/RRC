import assert from 'node:assert/strict';
import test from 'node:test';
import { getPackageAvailability } from './packageAvailability.js';

test('package is available when every included item has sufficient stock', () => {
  const result = getPackageAvailability({
    groups: [{ items: [{ name: 'Speaker', qty: '2 pcs', available: 2 }] }],
  });

  assert.equal(result.available, true);
  assert.deepEqual(result.unavailableItems, []);
});

test('package is unavailable when an included item is missing or short on stock', () => {
  const result = getPackageAvailability({
    groups: [{
      items: [
        { name: 'Speaker', qty: '2 pcs', available: 3 },
        { name: 'Mixer', qty: '1 unit', available: 0 },
        { name: 'Microphone', qty: '1 pc', available: null },
      ],
    }],
  });

  assert.equal(result.available, false);
  assert.deepEqual(result.unavailableItems.map((item) => item.name), ['Mixer', 'Microphone']);
});

test('package with no linked equipment is unavailable', () => {
  assert.equal(getPackageAvailability({ groups: [] }).available, false);
});

test('rejects package quantities that are not whole equipment counts', () => {
  const result = getPackageAvailability({
    groups: [{ items: [{ name: 'Speaker', qty: '1.5 pcs', available: 2 }] }],
  });

  assert.equal(result.available, false);
});
