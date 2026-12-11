export const DEFAULT_DAILY_BOOKING_LIMIT = 3;

export const ACTIVE_BOOKING_STATUSES = [
  'pending',
  'approved',
  'awaitingpayment',
  'upcoming',
  'confirmed',
  'paid',
];

const activeBookingStatuses = new Set(ACTIVE_BOOKING_STATUSES);

export function getBookingDates(event) {
  const start = normalizeDate(event?.date);
  const end = normalizeDate(event?.endDate) || start;
  if (!start || !end || end < start) return [];

  const dates = [];
  for (let date = start; date <= end; date = addDays(date, 1)) {
    dates.push(date);
  }
  return dates;
}

export function getBookingCounts(rows) {
  const counts = {};
  rows.forEach((row) => {
    if (
      String(row.type || '').toLowerCase() !== 'book'
      || !activeBookingStatuses.has(String(row.status || '').toLowerCase())
    ) {
      return;
    }

    let event = row.event;
    if (!event && row.event_json) {
      try {
        event = JSON.parse(row.event_json);
      } catch {
        event = null;
      }
    }

    getBookingDates(event).forEach((date) => {
      counts[date] = (counts[date] || 0) + 1;
    });
  });
  return counts;
}

function normalizeDate(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day
    ? `${match[1]}-${match[2]}-${match[3]}`
    : '';
}

function addDays(value, days) {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0'),
  ].join('-');
}
