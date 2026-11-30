import express from 'express';
import { parseJson, query } from '../db.js';
import {
  ACTIVE_BOOKING_STATUSES,
  DEFAULT_DAILY_BOOKING_LIMIT,
  getBookingCounts,
} from '../bookingCapacity.js';

const router = express.Router();

function formatYMD(dateInput) {
  if (!dateInput) return '';
  if (typeof dateInput === 'string') {
    const isoMatch = dateInput.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

router.get('/', (req, res) => {
  Promise.all([
    query('SELECT event_date, events_json FROM events ORDER BY event_date ASC'),
    query(
      `SELECT type, status, event_json FROM requests
       WHERE type = 'book' AND LOWER(status) IN (${ACTIVE_BOOKING_STATUSES.map(() => '?').join(', ')})`,
      ACTIVE_BOOKING_STATUSES,
    ),
    query('SELECT max_bookings_per_day FROM booking_capacity WHERE id = 1 LIMIT 1'),
  ])
    .then(([rows, bookingRows, capacityRows]) => {
      const eventsByDate = rows.reduce((acc, row) => {
        const dateKey = formatYMD(row.event_date);
        acc[dateKey] = parseJson(row.events_json, []);
        return acc;
      }, {});

      const dates = Object.keys(eventsByDate).map((date) => ({ date, events: eventsByDate[date] }));
      const dailyBookingLimit = Number(capacityRows[0]?.max_bookings_per_day) || DEFAULT_DAILY_BOOKING_LIMIT;
      const bookingCountsByDate = getBookingCounts(bookingRows);
      const fullyBookedDates = Object.keys(bookingCountsByDate)
        .filter((date) => bookingCountsByDate[date] >= dailyBookingLimit);
      res.json({ dates, eventsByDate, dailyBookingLimit, bookingCountsByDate, fullyBookedDates });
    })
    .catch((error) => {
      res.status(500).json({ error: error.message || 'Unable to load events' });
    });
});

router.get('/:date', (req, res) => {
  const { date } = req.params;
  query('SELECT events_json FROM events WHERE event_date = ? LIMIT 1', [date])
    .then((rows) => {
      const events = rows[0] ? parseJson(rows[0].events_json, []) : null;
      if (!events) {
        return res.status(404).json({ error: 'No events found for that day' });
      }

      return res.json({ date, events });
    })
    .catch((error) => {
      res.status(500).json({ error: error.message || 'Unable to load events' });
    });
});

export default router;
