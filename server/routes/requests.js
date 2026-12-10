import express from 'express';
import { execute, parseJson, query, safeJson, transaction } from '../db.js';
import { hasEventEnded } from '../eventStatus.js';
import { sendAdminNewRequestEmail, sendRequestConfirmationEmail } from '../mailer.js';
import {
  parseEquipmentList,
  completeEventAndReleaseInventory,
  releaseCompletedInventoryReservations,
  validateEquipmentStock,
  validatePackageInventory,
  reserveEquipmentStock,
  releaseEquipmentStock,
} from '../inventoryHelpers.js';
import {
  calculateInventoryAvailability,
  normalizeAvailabilityRange,
} from '../inventoryAvailability.js';
import {
  ACTIVE_BOOKING_STATUSES,
  DEFAULT_DAILY_BOOKING_LIMIT,
  getBookingCounts,
  getBookingDates,
} from '../bookingCapacity.js';

const router = express.Router();

function isCurrentOrFutureDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const parsedDate = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== value) {
    return false;
  }

  const today = new Date();
  const localToday = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0'),
  ].join('-');
  return value >= localToday;
}

function timeToMinutes(value) {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const period = match[3]?.toUpperCase();
  if (minutes > 59 || hours > 23 || (period && (hours < 1 || hours > 12))) return null;
  if (period) {
    if (hours === 12) hours = 0;
    if (period === 'PM') hours += 12;
  }
  return hours * 60 + minutes;
}

function formatRequestDate(value) {
  const text = String(value || '').trim();
  const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const date = isoMatch
    ? new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]))
    : new Date(value);
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

function getNextDateString(value) {
  const [year, month, day] = String(value || '').split('-').map(Number);
  if (!year || !month || !day) return value;
  const nextDate = new Date(year, month - 1, day + 1);
  return [
    nextDate.getFullYear(),
    String(nextDate.getMonth() + 1).padStart(2, '0'),
    String(nextDate.getDate()).padStart(2, '0'),
  ].join('-');
}

async function completePastEvents(rows) {
  await releaseCompletedInventoryReservations();
  const eligibleStatuses = new Set(['upcoming', 'confirmed', 'paid']);
  const expiredRequests = rows.filter((row) => (
    eligibleStatuses.has(String(row.status || '').toLowerCase())
    && hasEventEnded(parseJson(row.event_json, {}))
  ));

  const completedCodes = await Promise.all(expiredRequests.map(async (row) => {
    return await completeEventAndReleaseInventory(row) ? row.request_code : null;
  }));

  return completedCodes.filter(Boolean);
}

function formatRequest(row) {
  return {
    id: row.request_code,
    type: row.type,
    status: row.status,
    dateRequested: row.created_at ? formatRequestDate(row.created_at) : null,
    customerId: row.customer_public_id,
    event: parseJson(row.event_json, {}),
    package: parseJson(row.package_json, null),
    equipment: parseJson(row.equipment_json, []),
    billing: parseJson(row.billing_json, null),
    denialReason: row.denial_reason || null,
    additional: row.additional_notes,
    payment: row.payment_status ? {
      status: row.payment_status,
      amount: Number(row.payment_amount) || 0,
      receiptImage: row.receipt_image || null,
      receiptMessageId: row.receipt_message_id || null,
    } : null,
  };
}

router.get('/inventory', async (req, res) => {
  try {
    const range = normalizeAvailabilityRange(
      req.query.startDate,
      req.query.endDate || req.query.startDate,
      req.query.startTime,
      req.query.endTime,
    );
    if (range === undefined) {
      return res.status(400).json({ error: 'A valid inventory date range is required.' });
    }
    await releaseCompletedInventoryReservations();
    let excludedRequestCode = '';
    const requestedExclusion = String(req.query.excludeRequestCode || '').trim();
    if (requestedExclusion && req.user?.role === 'customer') {
      const ownedPendingRequest = await query(
        `SELECT request_code FROM requests
         WHERE request_code = ? AND customer_public_id = ? AND LOWER(status) = 'pending'
         LIMIT 1`,
        [requestedExclusion, req.user.id],
      );
      if (ownedPendingRequest.length) excludedRequestCode = requestedExclusion;
    }
    const [rows, activeRequests] = await Promise.all([
      query('SELECT * FROM inventory_items ORDER BY category ASC, id ASC'),
      range
        ? query(`SELECT request_code, customer_public_id, status, event_json, equipment_json, inventory_released_at FROM requests
          WHERE LOWER(status) IN ('pending', 'approved', 'awaitingpayment', 'upcoming', 'confirmed', 'paid', 'completed')`)
        : Promise.resolve([]),
    ]);
    const requestsForAvailability = excludedRequestCode
      ? activeRequests.filter((request) => request.request_code !== excludedRequestCode)
      : activeRequests;
    const availabilityRows = calculateInventoryAvailability(rows, requestsForAvailability, range);
    res.json({
      items: availabilityRows.map((row) => ({
        id: row.item_code,
        category: row.category,
        name: row.name,
        stock: Math.max(0, Number(row.stock) || 0),
        totalStock: row.totalStock,
        availableForDate: row.availableForDate,
        requiresAuth: Boolean(row.requires_auth),
      })),
    });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to load inventory' });
  }
});

// ── Notifications ─────────────────────────────────────────────────────────────

router.get('/notifications', async (req, res) => {
  const { customerId } = req.query;
  if (!customerId) return res.status(400).json({ error: 'customerId is required' });
  try {
    const rows = await query(
      'SELECT * FROM notifications WHERE customer_public_id = ? ORDER BY created_at DESC',
      [customerId],
    );
    res.json({
      notifications: rows.map((r) => ({
        id: r.id,
        requestCode: r.request_code,
        type: r.type,
        message: r.message,
        isRead: Boolean(r.is_read),
        createdAt: r.created_at,
      })),
    });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to load notifications' });
  }
});

router.patch('/notifications/read-all', async (req, res) => {
  const { customerId } = req.body;
  if (!customerId) return res.status(400).json({ error: 'customerId is required' });
  try {
    await execute('UPDATE notifications SET is_read = 1 WHERE customer_public_id = ?', [customerId]);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to update notifications' });
  }
});

router.patch('/notifications/:id/read', async (req, res) => {
  try {
    await execute('UPDATE notifications SET is_read = 1 WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to update notification' });
  }
});

// ── Requests ──────────────────────────────────────────────────────────────────

router.patch('/:requestCode', async (req, res) => {
  try {
    if (req.user?.role !== 'customer') {
      return res.status(403).json({ error: 'Only customers may edit their own pending requests.' });
    }
    const { requestCode } = req.params;
    const rows = await query('SELECT * FROM requests WHERE request_code = ? LIMIT 1', [requestCode]);
    const current = rows[0];
    if (!current) return res.status(404).json({ error: 'Request not found.' });
    if (current.customer_public_id !== req.user.id) {
      return res.status(403).json({ error: 'You may only edit your own requests.' });
    }
    if (String(current.status || '').toLowerCase() !== 'pending') {
      return res.status(400).json({ error: 'Only pending requests can be edited.' });
    }

    const payload = req.body || {};
    const requestType = String(current.type || '').toLowerCase();
    const currentEvent = parseJson(current.event_json, {}) || {};
    const incomingEvent = payload.event && typeof payload.event === 'object' ? payload.event : {};
    const event = { ...currentEvent };
    [
      'title', 'eventType', 'venue', 'address', 'pax', 'date', 'endDate',
      'timeStart', 'timeEnd', 'deliveryMethod', 'packageSuggestion',
    ].forEach((key) => {
      if (incomingEvent[key] !== undefined) event[key] = incomingEvent[key];
    });

    if (!String(event.title || '').trim() || !String(event.venue || '').trim()) {
      return res.status(400).json({ error: 'Event title and venue are required.' });
    }
    if (!String(event.eventType || '').trim()) {
      return res.status(400).json({ error: 'Please select an event type.' });
    }
    if (requestType === 'book' && !/^\d+$/.test(String(event.pax))) {
      return res.status(400).json({ error: 'Number of guests must be a whole, non-negative number.' });
    }
    if (!isCurrentOrFutureDate(event.date)) {
      return res.status(400).json({ error: 'Please choose today or a future event date.' });
    }
    if (requestType === 'book') {
      const startMinutes = timeToMinutes(event.timeStart);
      const endMinutes = timeToMinutes(event.timeEnd);
      if (startMinutes === null || endMinutes === null || startMinutes === endMinutes) {
        return res.status(400).json({ error: 'The booking start and end times must be different.' });
      }
    }
    const overnight = requestType === 'book'
      && timeToMinutes(event.timeEnd) < timeToMinutes(event.timeStart);
    const requestedEndDate = event.endDate || event.date;
    event.endDate = overnight && requestedEndDate === event.date
      ? getNextDateString(event.date)
      : requestedEndDate;
    if (!isCurrentOrFutureDate(event.endDate) || event.endDate < event.date) {
      return res.status(400).json({ error: 'The event end date must be on or after the start date.' });
    }
    const range = {
      start: event.date,
      end: event.endDate,
      startTime: event.timeStart,
      endTime: event.timeEnd,
    };
    const equipment = payload.equipment === undefined
      ? parseEquipmentList(current.equipment_json)
      : parseEquipmentList(payload.equipment);
    if (requestType === 'rent' && equipment.length === 0) {
      return res.status(400).json({ error: 'Please select at least one equipment item.' });
    }
    if (payload.additional !== undefined && typeof payload.additional !== 'string') {
      return res.status(400).json({ error: 'Additional requirements must be text.' });
    }

    if (requestType === 'book' && String(event.packageSuggestion || '').trim()) {
      await validatePackageInventory(String(event.packageSuggestion).trim(), range);
    }

    const oldEquipment = parseEquipmentList(current.equipment_json);
    await releaseEquipmentStock(oldEquipment);
    let newEquipmentReserved = false;
    try {
      await validateEquipmentStock(equipment, range, requestCode);
      await reserveEquipmentStock(equipment, range, requestCode);
      newEquipmentReserved = true;
      const updateRequestRow = async (connection) => {
        const [result] = await connection.execute(
          `UPDATE requests
           SET event_json = ?, equipment_json = ?, additional_notes = ?
           WHERE request_code = ? AND customer_public_id = ? AND LOWER(status) = 'pending'`,
          [
            safeJson(event),
            safeJson(payload.equipment === undefined ? current.equipment_json : payload.equipment),
            payload.additional === undefined ? current.additional_notes : payload.additional,
            requestCode,
            req.user.id,
          ],
        );
        if (!result.affectedRows) {
          const [stillPending] = await connection.execute(
            `SELECT request_code FROM requests
             WHERE request_code = ? AND customer_public_id = ? AND LOWER(status) = 'pending'
             LIMIT 1`,
            [requestCode, req.user.id],
          );
          if (!stillPending.length) {
            throw new Error('The request changed while it was being edited. Refresh and try again.');
          }
        }
      };

      if (requestType === 'book') {
        const capacityError = await transaction(async (connection) => {
          const [capacityRows] = await connection.execute(
            'SELECT max_bookings_per_day FROM booking_capacity WHERE id = 1 FOR UPDATE',
          );
          const dailyLimit = Number(capacityRows[0]?.max_bookings_per_day) || DEFAULT_DAILY_BOOKING_LIMIT;
          const [activeBookings] = await connection.execute(
            `SELECT request_code, type, status, event_json FROM requests
             WHERE type = 'book' AND LOWER(status) IN (${ACTIVE_BOOKING_STATUSES.map(() => '?').join(', ')})`,
            ACTIVE_BOOKING_STATUSES,
          );
          const bookingCounts = getBookingCounts(
            activeBookings.filter((booking) => booking.request_code !== requestCode),
          );
          const fullDate = getBookingDates(event)
            .find((date) => (bookingCounts[date] || 0) >= dailyLimit);
          if (fullDate) {
            return {
              date: fullDate,
              bookingCount: bookingCounts[fullDate] || 0,
              dailyBookingLimit: dailyLimit,
            };
          }
          await updateRequestRow(connection);
          return null;
        });
        if (capacityError) {
          const capacityFailure = new Error(
            `The event date ${formatRequestDate(capacityError.date)} is fully booked. Please choose another date.`,
          );
          capacityFailure.status = 409;
          throw capacityFailure;
        }
      } else {
        await transaction(updateRequestRow);
      }
    } catch (error) {
      if (newEquipmentReserved) await releaseEquipmentStock(equipment);
      await reserveEquipmentStock(oldEquipment, range, requestCode);
      throw error;
    }

    const updatedRows = await query(
      `SELECT r.*, p.status AS payment_status, p.amount AS payment_amount,
         p.receipt_image, p.receipt_message_id
       FROM requests r LEFT JOIN request_payments p ON p.request_code = r.request_code
       WHERE r.request_code = ? LIMIT 1`,
      [requestCode],
    );
    return res.json({ request: formatRequest(updatedRows[0]) });
  } catch (error) {
    const status = error.status || (/insufficient stock/i.test(error.message) ? 409 : 400);
    return res.status(status).json({ error: error.message || 'Unable to update request.' });
  }
});

router.get('/', (req, res) => {
  const { customerId } = req.query;
  const sql = customerId
    ? `SELECT r.*, p.status AS payment_status, p.amount AS payment_amount,
         p.receipt_image, p.receipt_message_id
       FROM requests r LEFT JOIN request_payments p ON p.request_code = r.request_code
       WHERE r.customer_public_id = ? ORDER BY r.created_at DESC, r.id DESC`
    : `SELECT r.*, p.status AS payment_status, p.amount AS payment_amount,
         p.receipt_image, p.receipt_message_id
       FROM requests r LEFT JOIN request_payments p ON p.request_code = r.request_code
       ORDER BY r.created_at DESC, r.id DESC`;

  query(sql, customerId ? [customerId] : [])
    .then(async (rows) => {
      const completedRequestCodes = await completePastEvents(rows);
      rows.forEach((row) => {
        if (completedRequestCodes.includes(row.request_code)) row.status = 'completed';
      });
      res.json({ requests: rows.map(formatRequest) });
    })
    .catch((error) => {
      res.status(500).json({ error: error.message || 'Unable to load requests' });
    });

  });

router.post('/:requestCode/downpayment-receipt', async (req, res) => {
      try {
        const { requestCode } = req.params;
        const { customerId, image } = req.body || {};
        if (!customerId || typeof image !== 'string' || !image.startsWith('data:image/')) {
          return res.status(400).json({ error: 'A valid receipt image and customer are required.' });
        }
        if (image.length > 7 * 1024 * 1024) {
          return res.status(400).json({ error: 'Receipt image must be 5 MB or smaller.' });
        }

        const rows = await query(
          `SELECT r.*, c.username AS customer_username
           FROM requests r
           LEFT JOIN customers c ON c.public_id = r.customer_public_id
           WHERE r.request_code = ? AND r.customer_public_id = ? LIMIT 1`,
          [requestCode, customerId],
        );
        const requestRow = rows[0];
        if (!requestRow) return res.status(404).json({ error: 'Request not found.' });
        if (!['approved', 'awaitingpayment'].includes(String(requestRow.status).toLowerCase())) {
          return res.status(400).json({ error: 'A receipt can only be sent for an approved request.' });
        }

        const billing = parseJson(requestRow.billing_json, {}) || {};
        const amount = Number(billing.downpaymentAmount) || Number(billing.total || 0) * 0.2;
        const messageText = `Downpayment receipt submitted for ${requestCode}. Please review the attached invoice.`;
        const timeLabel = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
        const result = await execute(
          `INSERT INTO chat_messages
           (sender_role, sender_name, customer_public_id, text, image, time_label)
           VALUES ('customer', ?, ?, ?, ?, ?)`,
          [requestRow.customer_username || customerId, customerId, messageText, image, timeLabel],
        );

        await execute(
          `INSERT INTO request_payments
           (request_code, status, amount, payment_method, receipt_message_id, receipt_image)
           VALUES (?, 'submitted', ?, 'customer_receipt', ?, ?)
           ON DUPLICATE KEY UPDATE
             status = IF(status = 'paid', status, 'submitted'),
             amount = VALUES(amount), payment_method = VALUES(payment_method),
             receipt_message_id = VALUES(receipt_message_id), receipt_image = VALUES(receipt_image)`,
          [requestCode, amount, result.insertId, image],
        );

        const updated = await query(
          `SELECT r.*, p.status AS payment_status, p.amount AS payment_amount,
             p.receipt_image, p.receipt_message_id
           FROM requests r LEFT JOIN request_payments p ON p.request_code = r.request_code
           WHERE r.request_code = ? LIMIT 1`,
          [requestCode],
        );
        res.status(201).json({ request: formatRequest(updated[0]) });
      } catch (error) {
        res.status(500).json({ error: error.message || 'Unable to submit downpayment receipt.' });
      }
});

// Client-side cancel (only allowed from pending / approved / awaitingpayment)
router.patch('/:requestCode/cancel', async (req, res) => {
  try {
    const { requestCode } = req.params;
    const rows = await query('SELECT * FROM requests WHERE request_code = ? LIMIT 1', [requestCode]);
    if (!rows[0]) return res.status(404).json({ error: 'Request not found' });

    const current = rows[0];
    if (req.user?.role === 'customer' && current.customer_public_id !== req.user.id) {
      return res.status(403).json({ error: 'You may only cancel your own requests.' });
    }
    const cancellableStatuses = ['pending', 'approved', 'awaitingpayment'];
    if (!cancellableStatuses.includes(current.status)) {
      return res.status(400).json({ error: 'This request can no longer be cancelled.' });
    }

    await execute('UPDATE requests SET status = ? WHERE request_code = ?', ['cancelled', requestCode]);

    // Release reserved equipment stock if request was active
    const ACTIVE_STATUSES = ['pending', 'approved', 'awaitingpayment', 'upcoming', 'confirmed', 'paid'];
    if (ACTIVE_STATUSES.includes(String(current.status).toLowerCase()) && !current.inventory_released_at) {
      const equipmentItems = parseEquipmentList(current.equipment_json);
      await releaseEquipmentStock(equipmentItems);
    }

    // Insert notification for the customer
    const notifMsg = `Your request ${requestCode} has been cancelled.`;
    await execute(
      'INSERT INTO notifications (customer_public_id, request_code, type, message) VALUES (?, ?, ?, ?)',
      [current.customer_public_id, requestCode, 'status_change', notifMsg],
    );

    const updated = await query('SELECT * FROM requests WHERE request_code = ? LIMIT 1', [requestCode]);
    res.json({ request: formatRequest(updated[0]) });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to cancel request' });
  }
});

router.post('/', async (req, res) => {
  try {
    const payload = req.body || {};
    const customerId = payload.customerId;
    const requestType = payload.type || 'book';
    if (!customerId) {
      return res.status(400).json({ error: 'customerId is required' });
    }
    if (!['book', 'rent'].includes(requestType)) {
      return res.status(400).json({ error: 'Request type must be book or rent.' });
    }
    if (requestType === 'book' && payload.serviceAgreementAccepted !== true) {
      return res.status(400).json({ error: 'Please accept the service agreement before submitting a booking.' });
    }
    if (requestType === 'book' && !/^\d+$/.test(String(payload.pax))) {
      return res.status(400).json({ error: 'Number of guests must be a whole, non-negative number.' });
    }
    if (!isCurrentOrFutureDate(payload.date)) {
      return res.status(400).json({ error: 'Please choose today or a future event date.' });
    }
    if (requestType === 'book') {
      const startMinutes = timeToMinutes(payload.timeStart);
      const endMinutes = timeToMinutes(payload.timeEnd);
      if (startMinutes === null || endMinutes === null || endMinutes === startMinutes) {
        return res.status(400).json({ error: 'The booking start and end times must be different.' });
      }
    }
    const timeOvernight = requestType === 'book'
      && timeToMinutes(payload.timeEnd) < timeToMinutes(payload.timeStart);
    const requestedEndDate = payload.endDate || payload.date;
    const endDate = timeOvernight && requestedEndDate === payload.date
      ? getNextDateString(payload.date)
      : requestedEndDate;
    if (!isCurrentOrFutureDate(endDate)) {
      return res.status(400).json({ error: 'Please choose today or a future event end date.' });
    }
    if (endDate < payload.date) {
      return res.status(400).json({ error: 'The event end date must be on or after the start date.' });
    }
    const inventoryDateRange = {
      start: payload.date,
      end: endDate,
      startTime: payload.timeStart,
      endTime: payload.timeEnd,
    };
    const deliveryMethod = requestType === 'rent' && payload.deliveryMethod === 'delivery'
      ? 'delivery'
      : 'pickup';
    if (requestType === 'rent' && !String(payload.venue || '').trim()) {
      return res.status(400).json({ error: 'A location is required for rent requests.' });
    }

    const requestCode = payload.id || `REQ-${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 10)}`;
    const eventType = String(payload.eventType || '').trim();
    if (!eventType) {
      return res.status(400).json({ error: 'Please select an event type.' });
    }
    const event = {
      title: payload.title,
      eventType,
      venue: payload.venue,
      ...(requestType === 'book' ? { pax: payload.pax } : {}),
      address: String(payload.address || '').trim(),
      ...(requestType === 'book' ? {
        ...(String(payload.packageSuggestion || '').trim()
          ? { packageSuggestion: String(payload.packageSuggestion).trim() }
          : {}),
      } : {}),
      date: payload.date,
      endDate,
      timeStart: payload.timeStart,
      timeEnd: payload.timeEnd,
      ...(requestType === 'rent' ? { deliveryMethod } : {}),
    };

    const equipmentItems = parseEquipmentList(payload.equipment);

    if (requestType === 'book' && String(payload.packageSuggestion || '').trim()) {
      try {
        await validatePackageInventory(String(payload.packageSuggestion).trim(), inventoryDateRange);
      } catch (packageError) {
        return res.status(/insufficient stock/i.test(packageError.message) ? 409 : 400)
          .json({ error: packageError.message });
      }
    }

    // 1. Validate requested equipment quantities against current inventory
    try {
      await validateEquipmentStock(equipmentItems, inventoryDateRange);
    } catch (valErr) {
      return res.status(/insufficient stock/i.test(valErr.message) ? 409 : 400)
        .json({ error: valErr.message });
    }

    // 2. Reserve inventory when request is submitted
    try {
      await reserveEquipmentStock(equipmentItems, inventoryDateRange);
    } catch (reservationError) {
      if (/insufficient stock/i.test(reservationError.message)) {
        return res.status(409).json({ error: reservationError.message });
      }
      throw reservationError;
    }

    const insertRequest = async (connection = null) => {
      const sql = 'INSERT INTO requests (request_code, customer_public_id, type, status, event_json, package_json, equipment_json, additional_notes, service_agreement_accepted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)';
      const params = [
        requestCode,
        customerId,
        requestType,
        'pending',
        safeJson(event),
        payload.package ? safeJson(payload.package) : null,
        safeJson(payload.equipment || []),
        payload.additional || null,
        requestType === 'book' ? 1 : 0,
      ];
      return connection ? connection.execute(sql, params) : execute(sql, params);
    };

    let capacityError = null;
    try {
      if (requestType === 'book') {
        capacityError = await transaction(async (connection) => {
          const [capacityRows] = await connection.execute(
            'SELECT max_bookings_per_day FROM booking_capacity WHERE id = 1 FOR UPDATE',
          );
          const dailyLimit = Number(capacityRows[0]?.max_bookings_per_day) || DEFAULT_DAILY_BOOKING_LIMIT;
          const [activeBookings] = await connection.execute(
            `SELECT type, status, event_json FROM requests
             WHERE type = 'book' AND LOWER(status) IN (${ACTIVE_BOOKING_STATUSES.map(() => '?').join(', ')})`,
            ACTIVE_BOOKING_STATUSES,
          );
          const bookingCounts = getBookingCounts(activeBookings);
          const fullDate = getBookingDates(event)
            .find((date) => (bookingCounts[date] || 0) >= dailyLimit);

          if (fullDate) {
            return {
              date: fullDate,
              bookingCount: bookingCounts[fullDate] || 0,
              dailyBookingLimit: dailyLimit,
            };
          }

          await insertRequest(connection);
          return null;
        });
      } else {
        await insertRequest();
      }
    } catch (dbErr) {
      // Rollback stock reservation if DB insert fails
      await releaseEquipmentStock(equipmentItems).catch(() => {});
      throw dbErr;
    }

    if (capacityError) {
      await releaseEquipmentStock(equipmentItems);
      return res.status(409).json({
        error: `This date is fully booked (${capacityError.bookingCount}/${capacityError.dailyBookingLimit}). Please choose another date.`,
        ...capacityError,
      });
    }

    const newRequest = {
      id: requestCode,
      type: requestType,
      status: 'pending',
      dateRequested: formatRequestDate(new Date().toISOString()),
      customerId,
      event,
      package: payload.package || null,
      equipment: payload.equipment || [],
      billing: null,
      denialReason: null,
      additional: payload.additional || null,
    };

    // Insert submitted notification
    try {
      await execute(
        'INSERT INTO notifications (customer_public_id, request_code, type, message) VALUES (?, ?, ?, ?)',
        [customerId, requestCode, 'submitted', `Your request ${requestCode} has been submitted and is now pending review.`],
      );
    } catch (_) {}

    let customer = null;
    try {
      const customerRows = await query('SELECT username, email FROM customers WHERE public_id = ? LIMIT 1', [customerId]);
      customer = customerRows[0] || null;
    } catch (emailErr) {
      console.error(`Failed to load customer email for request ${requestCode}:`, emailErr.message);
    }

    if (customer?.email) {
      try {
        await sendRequestConfirmationEmail(customer.email, newRequest);
      } catch (emailErr) {
        console.error(`Failed to send customer confirmation for ${requestCode}:`, emailErr.message);
      }
    }

    try {
      const adminRows = await query("SELECT email FROM admins WHERE email_verified = 1 AND email IS NOT NULL AND TRIM(email) <> ''");
      const adminEmails = [...new Set(adminRows
        .map(({ email }) => String(email || '').trim().toLowerCase())
        .filter(Boolean))];
      if (adminEmails.length === 0) {
        console.error(`No admin email recipient configured for new request ${requestCode}.`);
      } else {
        const adminRequest = {
          ...newRequest,
          customerName: customer?.username || 'Unknown',
          customerEmail: customer?.email || '',
        };
        await Promise.all(adminEmails.map(async (email) => {
          try {
            await sendAdminNewRequestEmail(email, adminRequest);
          } catch (emailErr) {
            console.error(`Failed to email admin about new request ${requestCode}:`, emailErr.message);
          }
        }));
      }
    } catch (emailErr) {
      console.error(`Failed to load admin email recipients for ${requestCode}:`, emailErr.message);
    }

    res.status(201).json({ request: newRequest });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to create request' });
  }
});

export default router;
