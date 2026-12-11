import assert from 'node:assert/strict';
import test from 'node:test';
import { getPackagePaxLabel, getPackagesForGuestCount, recommendPackage } from './packageRecommendation.js';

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
  assert.equal(recommendation, null);
});

test('supports inclusive ranges and open-ended guest capacities', () => {
  const tiers = [
    { name: 'Package C', note: 'for 100-250 pax' },
    { name: 'Package D', note: 'for 250 above pax' },
  ];

  assert.equal(recommendPackage(tiers, '99'), null);
  assert.equal(recommendPackage(tiers, '100').pkg.name, 'Package C');
  assert.equal(recommendPackage(tiers, '250').pkg.name, 'Package C');
  assert.equal(recommendPackage(tiers, '251').pkg.name, 'Package D');
  assert.deepEqual(getPackagesForGuestCount(tiers, '99'), []);
});

test('does not recommend a package before a valid guest count is entered', () => {
  assert.equal(recommendPackage(packages, ''), null);
  assert.equal(recommendPackage(packages, '100.5'), null);
});

test('formats package pax limits from each supported note format', () => {
  assert.equal(getPackagePaxLabel('less than 100 pax at the venue'), 'Under 100 guests');
  assert.equal(getPackagePaxLabel('for indoor/outdoor with 100-250 pax'), '100–250 guests');
  assert.equal(getPackagePaxLabel('with 250 above pax at uniform venue'), '250+ guests');
  assert.equal(getPackagePaxLabel('for events up to 500 pax'), 'Up to 500 guests');
  assert.equal(getPackagePaxLabel('PAX: 100-250 pax'), '100–250 guests');
  assert.equal(getPackagePaxLabel('staff and driver included'), '');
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

test('uses package PAX details for guest-count recommendations', () => {
  const packagesWithPaxDetails = [
    { name: 'Package A', note: 'PAX: less than 100 pax' },
    { name: 'Package B', note: 'PAX: 100-250 pax\nfor indoor events with less than 100 pax' },
  ];

  assert.equal(recommendPackage(packagesWithPaxDetails, '150').pkg.name, 'Package B');
  assert.equal(getPackagePaxLabel(packagesWithPaxDetails[1].note), '100–250 guests');
});
