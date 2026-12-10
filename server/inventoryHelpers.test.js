import assert from 'node:assert/strict';
import test from 'node:test';
import { attachInventoryAvailability } from './inventoryHelpers.js';

test('uses total physical stock for package availability when no date is selected', () => {
  const [pkg] = attachInventoryAvailability(
    [{
      groups: [{
        items: [{ name: 'Sub Speaker', inventoryId: 'INV-1' }],
      }],
    }],
    [{
      item_code: 'INV-1',
      name: 'Sub Speaker',
      stock: -1,
      totalStock: 3,
      availableForDate: null,
    }],
  );

  assert.equal(pkg.groups[0].items[0].available, 3);
  assert.equal(pkg.groups[0].items[0].totalStock, 3);
});

test('preserves date-specific availability including zero', () => {
  const [pkg] = attachInventoryAvailability(
    [{
      groups: [{
        items: [{ name: 'Sub Speaker', inventoryId: 'INV-1' }],
      }],
    }],
    [{
      item_code: 'INV-1',
      name: 'Sub Speaker',
      stock: -1,
      totalStock: 3,
      availableForDate: 0,
    }],
  );

  assert.equal(pkg.groups[0].items[0].available, 0);
});
