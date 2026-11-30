import { useEffect, useMemo, useState } from 'react';
import { fetchEvents, fetchRequests } from '../api/api';
import '../styles/home.css';
import { formatTime12Hour, formatTimeRange, getDateRange } from '../utils/dateTime';

function formatDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDisplayDate(date) {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const today = new Date();
  if (formatDate(date) === formatDate(today)) {
    return `Today, ${months[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
  }
  return `${days[date.getDay()]}, ${months[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
}

/**
 * Robustly normalizes any date string to "YYYY-MM-DD" without timezone shift.
 * Handles both ISO format ("2026-06-15") and human-readable ("June 15, 2026").
 */
function normalizeDate(dateStr) {
  if (!dateStr) return '';

  // Already in YYYY-MM-DD format — parse directly to avoid UTC midnight shift
  const isoMatch = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  // Human-readable format like "June 15, 2026" or "January 20, 2026"
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isVisibleCalendarRequest(status) {
  const s = String(status || '').toLowerCase();
  return ['upcoming', 'completed', 'paid', 'confirmed'].includes(s);
}

export default function HomePage() {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(null);
  const [events, setEvents] = useState({});
  const [bookingCountsByDate, setBookingCountsByDate] = useState({});
  const [dailyBookingLimit, setDailyBookingLimit] = useState(2);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    // Fetch ALL requests for the public calendar view (so all users' bookings appear)
    const allRequestsFetch = fetchRequests();

    Promise.all([fetchEvents(), allRequestsFetch])
      .then(([eventsData, allRequestsData]) => {
        setBookingCountsByDate(eventsData.bookingCountsByDate || {});
        setDailyBookingLimit(Number(eventsData.dailyBookingLimit) || 2);
        const requests = allRequestsData.requests || [];

        // Map request_code -> request object for fast status lookup
        const requestMap = {};
        requests.forEach((req) => {
          if (req.id) {
            requestMap[req.id] = req;
          }
        });

        const allEvents = {};

        // 1. Process base events from DB, excluding any whose associated request is not upcoming/completed/paid/confirmed
        const rawEventsByDate = eventsData.eventsByDate || {};
        Object.keys(rawEventsByDate).forEach((dateKey) => {
          const list = rawEventsByDate[dateKey] || [];
          const validList = list.filter((e) => {
            if (e.bookingId && requestMap[e.bookingId]) {
              return isVisibleCalendarRequest(requestMap[e.bookingId].status);
            }
            return true;
          });

          if (validList.length > 0) {
            allEvents[dateKey] = validList.map((e) => {
              if (e.bookingId && requestMap[e.bookingId]) {
                const req = requestMap[e.bookingId];
                return {
                  ...e,
                  title: e.title || req.event?.title || 'Event',
                  location: e.location || req.event?.venue || '',
                  time: e.time ? formatTimeRange(e.time) : (req.event?.timeStart && req.event?.timeEnd ? `${formatTime12Hour(req.event.timeStart)} - ${formatTime12Hour(req.event.timeEnd)}` : formatTime12Hour(req.event?.timeStart) || 'All Day'),
                };
              }
              return e;
            });
          }
        });

        // 2. Merge in all visible booking requests into the calendar (public view)
        requests.forEach((req) => {
          if (req.event && req.event.date && isVisibleCalendarRequest(req.status)) {
            const startDate = normalizeDate(req.event.date);
            const endDate = normalizeDate(req.event.endDate) || startDate;
            getDateRange(startDate, endDate).forEach((dateKey) => {
              if (!allEvents[dateKey]) allEvents[dateKey] = [];

              const exists = allEvents[dateKey].some((e) => e.bookingId === req.id);
              if (!exists) {
                allEvents[dateKey].push({
                  bookingId: req.id,
                  title: req.event.title || 'Event',
                  time:
                    req.event.timeStart && req.event.timeEnd
                      ? `${formatTime12Hour(req.event.timeStart)} - ${formatTime12Hour(req.event.timeEnd)}`
                      : formatTime12Hour(req.event.timeStart) || formatTime12Hour(req.event.timeEnd) || 'All Day',
                  location: req.event.venue || '',
                  status: req.status,
                });
              }
            });
          }
        });

        setEvents(allEvents);
        const todayKey = formatDate(new Date());
        if (allEvents[todayKey]) {
          setSelectedDate(new Date());
        }
      })
      .catch(() => setError('Unable to load events.'))
      .finally(() => setLoading(false));
  }, []);

  const days = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const firstDayIndex = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();

    const calendarDays = [];
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      calendarDays.push({
        date: new Date(year, month - 1, daysInPrevMonth - i),
        otherMonth: true,
      });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      calendarDays.push({
        date: new Date(year, month, day),
        otherMonth: false,
      });
    }

    while (calendarDays.length < 35) {
      const nextDay = calendarDays.length - (firstDayIndex + daysInMonth) + 1;
      calendarDays.push({
        date: new Date(year, month + 1, nextDay),
        otherMonth: true,
      });
    }

    return calendarDays;
  }, [currentDate]);

  const selectedEvents = selectedDate ? events[formatDate(selectedDate)] || [] : [];

  const handleDateClick = (day) => {
    if (day.otherMonth) return;
    setSelectedDate(day.date);
  };

  return (
    <>
      <header className="page-header">
        <h1 className="page-title">EVENTS CALENDAR</h1>
        <div className="header-legend">
          <span className="legend-item">
            <span className="legend-dot today"></span>
            Today
          </span>
          <span className="legend-item">
            <span className="legend-dot has-event"></span>
            Has event
          </span>
          <span className="legend-item">
            <span className="legend-dot fully-booked"></span>
            Fully booked
          </span>
        </div>
      </header>

      <div className="content-wrapper">
        <section className="calendar-section">
          <div className="calendar-header">
            <button className="calendar-nav-btn" onClick={() => setCurrentDate((date) => new Date(date.getFullYear(), date.getMonth() - 1, 1))}>
              <svg viewBox="0 0 24 24"><path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>
            </button>
            <h2 className="calendar-month">{currentDate.toLocaleString('default', { month: 'long', year: 'numeric' })}</h2>
            <button className="calendar-nav-btn" onClick={() => setCurrentDate((date) => new Date(date.getFullYear(), date.getMonth() + 1, 1))}>
              <svg viewBox="0 0 24 24"><path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>
            </button>
          </div>

          <div className="calendar-grid">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((label) => (
              <div key={label} className="calendar-day-header">{label}</div>
            ))}
            {days.map((day) => {
              const dateKey = formatDate(day.date);
              const todayKey = formatDate(new Date());
              const isToday = dateKey === todayKey && !day.otherMonth;
              const isSelected = selectedDate && formatDate(selectedDate) === dateKey;
              const hasEvent = !!events[dateKey];
              const isFullyBooked = (bookingCountsByDate[dateKey] || 0) >= dailyBookingLimit;
              return (
                <div
                  key={dateKey}
                  className={`calendar-day ${day.otherMonth ? 'other-month' : ''} ${isToday ? 'today' : ''} ${isSelected ? 'selected' : ''} ${hasEvent ? 'has-event' : ''} ${isFullyBooked ? 'fully-booked' : ''}`}
                  title={isFullyBooked ? `Fully booked (${bookingCountsByDate[dateKey]}/${dailyBookingLimit})` : undefined}
                  onClick={() => handleDateClick(day)}
                >
                  {day.date.getDate()}
                </div>
              );
            })}
          </div>
        </section>

        <section className="events-section">
          <div className="events-header" id="eventsHeader">
            <h3 className="events-date">{selectedDate ? formatDisplayDate(selectedDate) : 'Select a date'}</h3>
            <p className="events-instruction">{selectedDate ? 'Events for this day' : 'Select a date with event to view here'}</p>
            {selectedDate && (bookingCountsByDate[formatDate(selectedDate)] || 0) >= dailyBookingLimit && (
              <p className="fully-booked-notice">
                Fully booked ({bookingCountsByDate[formatDate(selectedDate)]}/{dailyBookingLimit} bookings)
              </p>
            )}
          </div>

          <div className="events-list" id="eventsList">
            {loading && <p className="no-events-text">Loading events…</p>}
            {error && <p className="no-events-text">{error}</p>}
            {!loading && !selectedDate && <p className="no-events-text">Select a date to view scheduled events.</p>}
            {!loading && selectedDate && selectedEvents.length === 0 && (
              <p className="no-events-text">
                {(bookingCountsByDate[formatDate(selectedDate)] || 0) >= dailyBookingLimit
                  ? 'This date is fully booked, but no confirmed event details are available yet.'
                  : 'No events scheduled for this day.'}
              </p>
            )}
            {!loading && selectedEvents.map((event, index) => (
              <div key={index} className="event-item">
                <div className="event-title">{event.title}</div>
                {event.time && <div className="event-time">{event.time}</div>}
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
