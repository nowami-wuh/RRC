import assert from 'node:assert/strict';
import test from 'node:test';
import { getDateRange } from './dateTime.js';

test('gets every date in an inclusive range across month and year boundaries', () => {
  assert.deepEqual(getDateRange('2026-12-31', '2027-01-02'), [
    '2026-12-31',
    '2027-01-01',
    '2027-01-02',
  ]);
});

test('returns no dates for invalid or reversed ranges', () => {
  assert.deepEqual(getDateRange('2026-02-29', '2026-03-01'), []);
  assert.deepEqual(getDateRange('2026-12-30', '2026-12-29'), []);
});
