import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_DAILY_BOOKING_LIMIT, getBookingCounts, getBookingDates } from './bookingCapacity.js';

test('daily booking limit defaults to three', () => {
  assert.equal(DEFAULT_DAILY_BOOKING_LIMIT, 3);
});

test('counts active bookings across every day in a multi-day event', () => {
  const counts = getBookingCounts([
    {
      type: 'book',
      status: 'pending',
      event_json: JSON.stringify({ date: '2099-12-31', endDate: '2100-01-02' }),
    },
    {
      type: 'book',
      status: 'confirmed',
      event: { date: '2100-01-01' },
    },
  ]);

  assert.deepEqual(counts, {
    '2099-12-31': 1,
    '2100-01-01': 2,
    '2100-01-02': 1,
  });
});

test('ignores inactive requests, rentals, and invalid event dates', () => {
  const counts = getBookingCounts([
    { type: 'book', status: 'cancelled', event: { date: '2099-12-31' } },
    { type: 'rent', status: 'pending', event: { date: '2099-12-31' } },
    { type: 'book', status: 'pending', event: { date: '2099-02-30' } },
  ]);

  assert.deepEqual(counts, {});
  assert.deepEqual(getBookingDates({ date: '2099-12-31', endDate: '2099-12-30' }), []);
});
