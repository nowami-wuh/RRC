import assert from 'node:assert/strict';
import test from 'node:test';
import { canApproveSameDayEvent, isSameDayEvent } from './eventStatus.js';

test('identifies same-day events using the Manila calendar date', () => {
  const now = new Date('2026-12-10T16:30:00.000Z');

  assert.equal(isSameDayEvent({ date: '2026-12-11' }, now), true);
  assert.equal(isSameDayEvent({ date: '2026-12-10' }, now), false);
  assert.equal(isSameDayEvent({ date: 'December 11, 2026' }, now), true);
  assert.equal(isSameDayEvent({ date: 'December 11 - 12, 2026' }, now), true);
  assert.equal(isSameDayEvent({ date: 'December 10 - 11, 2026' }, now), false);
});

test('does not classify invalid or undated events as same-day', () => {
  const now = new Date('2026-12-10T16:30:00.000Z');

  assert.equal(isSameDayEvent({}, now), false);
  assert.equal(isSameDayEvent({ date: '2026-02-30' }, now), false);
});

test('requires the setting to approve same-day events but allows them when enabled', () => {
  const now = new Date('2026-12-10T16:30:00.000Z');
  const event = { date: '2026-12-11' };

  assert.equal(canApproveSameDayEvent(event, false, now), false);
  assert.equal(canApproveSameDayEvent(event, true, now), true);
  assert.equal(canApproveSameDayEvent({ date: '2026-12-12' }, false, now), true);
});
