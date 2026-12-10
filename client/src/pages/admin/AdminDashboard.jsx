import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  fetchEvents,
  fetchAdminRequests,
  fetchAdminSettings,
  updateAdminBookingLimit,
  updateAdminSettings,
} from '../../api/api';
import '../../styles/admin.css';
import { formatTime12Hour, formatTimeRange, getDateRange } from '../../utils/dateTime';

function formatDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function normalizeDate(dateStr) {
  if (!dateStr) return '';
  // Already in YYYY-MM-DD — parse directly to avoid UTC midnight timezone shift
  const isoMatch = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }
  // Human-readable e.g. "June 15, 2026"
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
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

function isVisibleCalendarRequest(status) {
  const s = String(status || '').toLowerCase();
  return ['pending', 'approved', 'awaitingpayment', 'upcoming', 'completed', 'paid', 'confirmed'].includes(s);
}

function getCalendarStatusLabel(status) {
  const normalizedStatus = String(status || '').toLowerCase();
  if (normalizedStatus === 'approved' || normalizedStatus === 'awaitingpayment') return 'Awaiting payment';
  return normalizedStatus ? `${normalizedStatus[0].toUpperCase()}${normalizedStatus.slice(1)}` : '';
}

export default function AdminDashboard() {
  const navigate = useNavigate();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(null);
  const [events, setEvents] = useState({});
  const [bookingCountsByDate, setBookingCountsByDate] = useState({});
  const [dailyBookingLimit, setDailyBookingLimit] = useState(2);
  const [bookingLimitDraft, setBookingLimitDraft] = useState('2');
  const [bookingLimitMessage, setBookingLimitMessage] = useState('');
  const [bookingLimitError, setBookingLimitError] = useState('');
  const [savingBookingLimit, setSavingBookingLimit] = useState(false);
  const [allowSameDayApproval, setAllowSameDayApproval] = useState(false);
  const [loadingSameDayApproval, setLoadingSameDayApproval] = useState(true);
  const [savingSameDayApproval, setSavingSameDayApproval] = useState(false);
  const [sameDayApprovalMessage, setSameDayApprovalMessage] = useState('');
  const [sameDayApprovalError, setSameDayApprovalError] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([fetchEvents(), fetchAdminRequests()])
      .then(([eventsData, requestsData]) => {
        const configuredLimit = Number(eventsData.dailyBookingLimit) || 2;
        setDailyBookingLimit(configuredLimit);
        setBookingLimitDraft(String(configuredLimit));
        setBookingCountsByDate(eventsData.bookingCountsByDate || {});
        const requests = requestsData.requests || [];

        // Map request_code -> request object for fast status lookup
        const requestMap = {};
        requests.forEach((req) => {
          if (req.id) {
            requestMap[req.id] = req;
          }
        });

        const allEvents = {};

        // 1. Process base events from DB, excluding any whose associated request is not upcoming/completed
        const rawEventsByDate = eventsData.eventsByDate || {};
        Object.keys(rawEventsByDate).forEach((dateKey) => {
          const list = rawEventsByDate[dateKey] || [];
          const validList = list.filter((e) => {
            if (e.bookingId && requestMap[e.bookingId]) {
              const request = requestMap[e.bookingId];
              return String(request.type || '').toLowerCase() === 'book'
                && isVisibleCalendarRequest(request.status);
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
                  status: req.status,
                  time: e.time ? formatTimeRange(e.time) : (req.event?.timeStart && req.event?.timeEnd ? `${formatTime12Hour(req.event.timeStart)} - ${formatTime12Hour(req.event.timeEnd)}` : formatTime12Hour(req.event?.timeStart) || 'All Day'),
                };
              }
              return e;
            });
          }
        });

        // 2. Merge active and completed booking requests from requests data
        requests.forEach((req) => {
          if (
            String(req.type || '').toLowerCase() === 'book'
            && req.event
            && req.event.date
            && isVisibleCalendarRequest(req.status)
          ) {
            const startDate = normalizeDate(req.event.date);
            const endDate = normalizeDate(req.event.endDate) || startDate;
            getDateRange(startDate, endDate).forEach((dateKey) => {
              if (!allEvents[dateKey]) {
                allEvents[dateKey] = [];
              }

              const exists = allEvents[dateKey].some((e) => e.bookingId === req.id);
              if (!exists) {
                allEvents[dateKey].push({
                  bookingId: req.id,
                  title: req.event.title || 'Event',
                  time: req.event.timeStart && req.event.timeEnd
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

        // Set today as default selected date if it has events
        const today = new Date();
        const todayStr = formatDate(today);
        if (allEvents[todayStr]) {
          setSelectedDate(today);
        } else {
          setSelectedDate(null);
        }
      })
      .catch(() => setError('Unable to load calendar events.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    let active = true;
    fetchAdminSettings()
      .then(({ settings }) => {
        if (active) setAllowSameDayApproval(Boolean(settings?.allowSameDayApproval));
      })
      .catch((error) => {
        if (active) setSameDayApprovalError(error.message || 'Unable to load same-day approval setting.');
      })
      .finally(() => {
        if (active) setLoadingSameDayApproval(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleSaveBookingLimit = async (event) => {
    event.preventDefault();
    const limit = Number(bookingLimitDraft);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 4294967295) {
      setBookingLimitError('Enter a whole number from 1 to 4,294,967,295.');
      setBookingLimitMessage('');
      return;
    }

    setSavingBookingLimit(true);
    setBookingLimitError('');
    setBookingLimitMessage('');
    try {
      const result = await updateAdminBookingLimit(limit);
      const savedLimit = Number(result.maxBookingsPerDay) || limit;
      setDailyBookingLimit(savedLimit);
      setBookingLimitDraft(String(savedLimit));
      setBookingLimitMessage('Daily booking limit saved.');
    } catch (error) {
      setBookingLimitError(error.message || 'Unable to save daily booking limit.');
    } finally {
      setSavingBookingLimit(false);
    }
  };

  const handleSameDayApprovalChange = async (event) => {
    const enabled = event.target.checked;
    setSavingSameDayApproval(true);
    setSameDayApprovalError('');
    setSameDayApprovalMessage('');
    try {
      const result = await updateAdminSettings({ allowSameDayApproval: enabled });
      setAllowSameDayApproval(Boolean(result.settings?.allowSameDayApproval));
      setSameDayApprovalMessage('Same-day approval setting saved.');
    } catch (error) {
      setSameDayApprovalError(error.message || 'Unable to save same-day approval setting.');
    } finally {
      setSavingSameDayApproval(false);
    }
  };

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
            <span className="legend-dot today" />
            Today
          </span>
          <span className="legend-item">
            <span className="legend-dot has-event" />
            Has event
          </span>
          <span className="legend-item">
            <span className="legend-dot fully-booked" />
            Fully booked
          </span>
        </div>
      </header>

      <div className="content-wrapper">
        <section className="calendar-section">
          <div className="calendar-header">
            <button
              id="prevMonth"
              className="calendar-nav-btn"
              onClick={() => setCurrentDate((date) => new Date(date.getFullYear(), date.getMonth() - 1, 1))}
            >
              <svg viewBox="0 0 24 24">
                <path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z" />
              </svg>
            </button>
            <h2 id="currentMonth" className="calendar-month">
              {currentDate.toLocaleString('default', { month: 'long', year: 'numeric' })}
            </h2>
            <button
              id="nextMonth"
              className="calendar-nav-btn"
              onClick={() => setCurrentDate((date) => new Date(date.getFullYear(), date.getMonth() + 1, 1))}
            >
              <svg viewBox="0 0 24 24">
                <path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z" />
              </svg>
            </button>
          </div>

          <div className="calendar-grid">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((label) => (
              <div key={label} className="calendar-day-header">
                {label}
              </div>
            ))}
            <div id="calendarDays">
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
                    className={`calendar-day ${day.otherMonth ? 'other-month' : ''} ${isToday ? 'today' : ''} ${
                      isSelected ? 'selected' : ''
                    } ${hasEvent ? 'has-event' : ''} ${isFullyBooked ? 'fully-booked' : ''}`}
                    title={isFullyBooked ? `Fully booked (${bookingCountsByDate[dateKey]}/${dailyBookingLimit})` : undefined}
                    onClick={() => handleDateClick(day)}
                  >
                    {day.date.getDate()}
                  </div>
                );
              })}
            </div>
          </div>
          <form className="booking-capacity-settings" onSubmit={handleSaveBookingLimit}>
            <label htmlFor="daily-booking-limit">Maximum bookings per day</label>
            <div className="booking-capacity-controls">
              <input
                id="daily-booking-limit"
                type="number"
                min="1"
                max="4294967295"
                step="1"
                value={bookingLimitDraft}
                onChange={(event) => setBookingLimitDraft(event.target.value)}
                required
              />
              <button type="submit" disabled={savingBookingLimit}>
                {savingBookingLimit ? 'Saving…' : 'Save limit'}
              </button>
            </div>
            <p>Current limit: {dailyBookingLimit} booking{dailyBookingLimit === 1 ? '' : 's'} per day.</p>
            {bookingLimitError && <p className="booking-capacity-error" role="alert">{bookingLimitError}</p>}
            {bookingLimitMessage && <p className="booking-capacity-success" role="status">{bookingLimitMessage}</p>}
          </form>
          <div className="booking-capacity-settings same-day-approval-settings">
            <label className="same-day-approval-toggle" htmlFor="allow-same-day-approval">
              <span>Allow same-day event approvals</span>
              <input
                id="allow-same-day-approval"
                type="checkbox"
                checked={allowSameDayApproval}
                onChange={handleSameDayApprovalChange}
                disabled={loadingSameDayApproval || savingSameDayApproval}
              />
              <span className="same-day-approval-switch" aria-hidden="true" />
            </label>
            <p>When enabled, admins can approve bookings scheduled for today. Inventory availability is still checked and reserved.</p>
            {sameDayApprovalError && <p className="booking-capacity-error" role="alert">{sameDayApprovalError}</p>}
            {sameDayApprovalMessage && <p className="booking-capacity-success" role="status">{sameDayApprovalMessage}</p>}
          </div>
        </section>

        <section className="events-section">
          <div className="events-header" id="eventsHeader">
            <h3 className="events-date">
              {selectedDate ? formatDisplayDate(selectedDate) : 'Select a date'}
            </h3>
            {!selectedDate && (
              <p className="events-instruction">
                Select a date with event to view here
              </p>
            )}
            {selectedDate && (bookingCountsByDate[formatDate(selectedDate)] || 0) >= dailyBookingLimit && (
              <p className="fully-booked-notice">
                Fully booked ({bookingCountsByDate[formatDate(selectedDate)]}/{dailyBookingLimit} bookings)
              </p>
            )}
          </div>

          <div className="events-list" id="eventsList">
            {loading && <div className="event-item">Loading events…</div>}
            {error && <div className="event-item">{error}</div>}
            {!loading && !selectedDate && (
              <div className="no-events">Choose a date with a highlighted dot.</div>
            )}
            {!loading && selectedDate && selectedEvents.length === 0 && (
              <div className="no-events">
                {(bookingCountsByDate[formatDate(selectedDate)] || 0) >= dailyBookingLimit
                  ? 'This date is fully booked, but no confirmed event details are available yet.'
                  : 'No events scheduled for this day'}
              </div>
            )}
            {!loading &&
              selectedEvents.map((event, index) => (
                <div
                  key={index}
                  className={`event-item${event.bookingId ? ' clickable-event-card' : ''}`}
                  style={{ cursor: event.bookingId ? 'pointer' : 'default' }}
                  onClick={() => {
                    if (event.bookingId) {
                      navigate('/admin/requests', { state: { searchId: event.bookingId } });
                    }
                  }}
                >
                  {event.time && <div className="event-time">{event.time}</div>}
                  <div className="event-title">{event.title}</div>
                  {event.status && (
                    <div className="calendar-event-status">{getCalendarStatusLabel(event.status)}</div>
                  )}
                  {event.location && (
                    <div className="event-location">
                      <svg viewBox="0 0 24 24" width="13" height="13" style={{ marginRight: 4, verticalAlign: 'middle', fill: 'var(--text-gray)' }}>
                        <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z" />
                      </svg>
                      {event.location}
                    </div>
                  )}
                  {event.bookingId && (
                    <div className="event-id">
                      Booking ID: {event.bookingId}
                      <span style={{ marginLeft: 6, fontSize: 11, color: 'var(--event-blue)', fontStyle: 'normal' }}>
                        — tap to view ↗
                      </span>
                    </div>
                  )}
                </div>
              ))}
          </div>
        </section>
      </div>
    </>
  );
}
