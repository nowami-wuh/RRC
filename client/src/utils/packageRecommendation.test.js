import assert from 'node:assert/strict';
import test from 'node:test';
import { getPackagesForGuestCount, recommendPackage } from './packageRecommendation.js';

const packages = [
  { name: 'Package C', note: 'for indoor/outdoor with up to 500 pax' },
  { name: 'Package A', note: 'for indoor/outdoor with less than 100 pax' },
  { name: 'Package B', note: 'for indoor/outdoor with less than 200 pax' },
];

test('recommends the smallest package that fits the guest count', () => {
  assert.equal(recommendPackage(packages, '99').pkg.name, 'Package A');
  assert.equal(recommendPackage(packages, '100').pkg.name, 'Package B');
  assert.equal(recommendPackage(packages, '200').pkg.name, 'Package C');
});

test('marks guest counts above the largest listed package capacity', () => {
  const recommendation = recommendPackage(packages, '501');
  assert.equal(recommendation.pkg.name, 'Package C');
  assert.equal(recommendation.exceedsCapacity, true);
});

test('does not recommend a package before a valid guest count is entered', () => {
  assert.equal(recommendPackage(packages, ''), null);
  assert.equal(recommendPackage(packages, '100.5'), null);
});

test('limits package choices to capacities that fit the entered guest count', () => {
  assert.deepEqual(
    getPackagesForGuestCount(packages, '100').map((pkg) => pkg.name),
    ['Package B', 'Package C'],
  );
  assert.deepEqual(
    getPackagesForGuestCount(packages, '').map((pkg) => pkg.name),
    ['Package C', 'Package A', 'Package B'],
  );
});
