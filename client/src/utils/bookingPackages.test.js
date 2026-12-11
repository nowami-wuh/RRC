import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getBookingPackageCodes,
  getPackageCodes,
  getSavedPackageAmount,
} from './bookingPackages.js';

test('package codes can be read from saved package objects and combined labels', () => {
  assert.deepEqual(getPackageCodes({ name: 'PACKAGE A' }), ['A']);
  assert.deepEqual(getPackageCodes('PACKAGE A + PACKAGE B'), ['A', 'B']);
  assert.deepEqual(getPackageCodes('A+B'), ['A', 'B']);
});

test('a customer package suggestion is not treated as an assigned package', () => {
  assert.deepEqual(
    getBookingPackageCodes({ package: null, packageSuggestion: 'Package B' }),
    [],
  );
});

test('saved equipment amount takes precedence over package object formatting', () => {
  assert.equal(
    getSavedPackageAmount({
      package: { name: 'PACKAGE A', packageCost: 3500 },
      billing: { basePrice: 4000 },
    }),
    4000,
  );
});
