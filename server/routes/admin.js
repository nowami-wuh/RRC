import express from 'express';
import { execute, parseJson, query, safeJson } from '../db.js';
import { canApproveSameDayEvent, hasEventEnded, isSameDayEvent } from '../eventStatus.js';
import { sendRequestStatusEmail, sendChatReplyEmail } from '../mailer.js';
import {
  attachInventoryAvailability,
  completeEventAndReleaseInventory,
  parseEquipmentList,
  releaseCompletedInventoryReservations,
  validateEquipmentStock,
  reserveEquipmentStock,
  releaseEquipmentStock,
} from '../inventoryHelpers.js';
import { DEFAULT_DAILY_BOOKING_LIMIT } from '../bookingCapacity.js';
import { calculateInventoryAvailability, getEquipmentInUseCounts } from '../inventoryAvailability.js';

const router = express.Router();

router.patch('/booking-capacity', async (req, res) => {
  const limit = Number(req.body?.maxBookingsPerDay);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 4294967295) {
    return res.status(400).json({ error: 'Daily booking limit must be a whole number between 1 and 4,294,967,295.' });
  }

  try {
    await execute('UPDATE booking_capacity SET max_bookings_per_day = ? WHERE id = 1', [limit]);
    const rows = await query('SELECT max_bookings_per_day FROM booking_capacity WHERE id = 1 LIMIT 1');
    res.json({
      maxBookingsPerDay: Number(rows[0]?.max_bookings_per_day) || DEFAULT_DAILY_BOOKING_LIMIT,
    });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to update daily booking limit.' });
  }
});

router.get('/settings', async (req, res) => {
  try {
    const rows = await query(
      "SELECT setting_value FROM admin_settings WHERE setting_key = 'allow_same_day_approval' LIMIT 1",
    );
    res.json({
      settings: {
        allowSameDayApproval: String(rows[0]?.setting_value || 'false').toLowerCase() === 'true',
      },
    });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to load admin settings.' });
  }
});

router.patch('/settings', async (req, res) => {
  const { allowSameDayApproval } = req.body || {};
  if (typeof allowSameDayApproval !== 'boolean') {
    return res.status(400).json({ error: 'allowSameDayApproval must be a boolean.' });
  }

  try {
    const value = String(allowSameDayApproval);
    await execute(
      `INSERT INTO admin_settings (setting_key, setting_value)
       VALUES ('allow_same_day_approval', ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
      [value],
    );
    res.json({ settings: { allowSameDayApproval } });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to update admin settings.' });
  }
});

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

function formatTime12Hour(value) {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!match) return String(value || '');
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const period = match[3]?.toUpperCase();
  if (minutes > 59 || hours > 23 || (period && (hours < 1 || hours > 12))) return String(value || '');
  if (period) {
    if (hours === 12) hours = 0;
    if (period === 'PM') hours += 12;
  }
  const hours12 = hours % 12 || 12;
  return `${hours12}:${String(minutes).padStart(2, '0')} ${hours >= 12 ? 'PM' : 'AM'}`;
}

function formatEventTime(start, end) {
  if (!start && !end) return 'All Day';
  if (!end) return formatTime12Hour(start);
  return `${formatTime12Hour(start)} - ${formatTime12Hour(end)}`;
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
    customerId: row.customer_public_id,
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    customerPhone: row.customer_phone,
    type: row.type,
    status: row.status,
    createdAt: row.created_at,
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

function buildNotifMessage(requestCode, status, eventTitle) {
  const title = eventTitle || 'your event';
  const msgs = {
    pending:         `Your request ${requestCode} has been submitted and is pending review.`,
    approved:        `Your request ${requestCode} for "${title}" has been approved! Check billing details and arrange your downpayment via chat.`,
    awaitingpayment: `Your request ${requestCode} for "${title}" has been approved and is awaiting your downpayment. Please settle via chat.`,
    upcoming:        `Your request ${requestCode} for "${title}" is confirmed! Your downpayment has been received. Get ready for your event!`,
    completed:       `Your event "${title}" (${requestCode}) is now marked as completed. Thank you for choosing RRC Lights & Sounds!`,
    denied:          `Your request ${requestCode} for "${title}" has been denied. Please check My Requests for the reason.`,
    cancelled:       `Your request ${requestCode} for "${title}" has been cancelled.`,
  };
  return msgs[status] || `Your request ${requestCode} status has been updated to: ${status}.`;
}

router.get('/summary', async (req, res) => {
  try {
    const [requestCount, pendingCount, inquiryCount, inventoryCount, lowStockCount] = await Promise.all([
      query('SELECT COUNT(*) AS count FROM requests'),
      query("SELECT COUNT(*) AS count FROM requests WHERE status = 'pending'"),
      query('SELECT COUNT(*) AS count FROM chat_messages'),
      query('SELECT COUNT(*) AS count FROM inventory_items'),
      query('SELECT COUNT(*) AS count FROM inventory_items WHERE stock <= 2'),
    ]);

    res.json({
      summary: {
        totalRequests: requestCount[0].count,
        pendingRequests: pendingCount[0].count,
        inquiryMessages: inquiryCount[0].count,
        inventoryItems: inventoryCount[0].count,
        lowStockItems: lowStockCount[0].count,
      },
    });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to load summary' });
  }
});

router.get('/requests', async (req, res) => {
  try {
    const rows = await query(`
      SELECT r.*, c.username AS customer_name, c.email AS customer_email, c.phone AS customer_phone,
        p.status AS payment_status, p.amount AS payment_amount,
        p.receipt_image, p.receipt_message_id
      FROM requests r
      LEFT JOIN customers c ON c.public_id = r.customer_public_id
      LEFT JOIN request_payments p ON p.request_code = r.request_code
      ORDER BY r.created_at DESC, r.id DESC
    `);

    const completedRequestCodes = await completePastEvents(rows);
    rows.forEach((row) => {
      if (completedRequestCodes.includes(row.request_code)) row.status = 'completed';
    });

    res.json({ requests: rows.map(formatRequest) });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to load requests' });
  }
});

router.delete('/requests/:requestCode', async (req, res) => {
  try {
    const { requestCode } = req.params;
    const rows = await query('SELECT * FROM requests WHERE request_code = ? LIMIT 1', [requestCode]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Request not found' });
    }

    const request = rows[0];
    const requestStatus = String(request.status || '').toLowerCase();
    const hasReservedInventory = [
      'approved', 'awaitingpayment', 'upcoming', 'confirmed', 'paid', 'completed',
    ].includes(requestStatus) && !request.inventory_released_at;
    if (hasReservedInventory) {
      await releaseEquipmentStock(parseEquipmentList(request.equipment_json));
    }

    const event = parseJson(request.event_json, {});
    const eventDate = event.date ? formatYMD(event.date) : null;
    if (eventDate) {
      const eventRows = await query('SELECT events_json FROM events WHERE event_date = ? LIMIT 1', [eventDate]);
      if (eventRows.length > 0) {
        const remainingEvents = parseJson(eventRows[0].events_json, [])
          .filter((entry) => entry.bookingId !== requestCode);
        if (remainingEvents.length > 0) {
          await execute('UPDATE events SET events_json = ? WHERE event_date = ?', [safeJson(remainingEvents), eventDate]);
        } else {
          await execute('DELETE FROM events WHERE event_date = ?', [eventDate]);
        }
      }
    }

    await execute('DELETE FROM notifications WHERE request_code = ?', [requestCode]);
    await execute('DELETE FROM request_payments WHERE request_code = ?', [requestCode]);
    await execute('DELETE FROM requests WHERE request_code = ?', [requestCode]);
    res.json({ deleted: requestCode });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to delete request' });
  }
});

router.patch('/requests/:requestCode', async (req, res) => {
  try {
    await releaseCompletedInventoryReservations();
    const { requestCode } = req.params;
    const { status, package: pkg, equipment, additional, event, billing, denialReason } = req.body;

    const currentRows = await query('SELECT * FROM requests WHERE request_code = ? LIMIT 1', [requestCode]);
    if (currentRows.length === 0) {
      return res.status(404).json({ error: 'Request not found' });
    }
    const currentReq = currentRows[0];

    const requestedStatus = status !== undefined ? String(status).toLowerCase() : null;
    const allowedStatuses = ['pending', 'approved', 'awaitingpayment', 'upcoming', 'confirmed', 'paid', 'completed', 'denied', 'cancelled'];
    if (requestedStatus && !allowedStatuses.includes(requestedStatus)) {
      return res.status(400).json({ error: `Invalid request status: ${requestedStatus}.` });
    }

    if (
      requestedStatus === 'approved'
      && String(currentReq.status || '').toLowerCase() === 'pending'
      && String(currentReq.type || '').toLowerCase() === 'book'
      && isSameDayEvent(parseJson(currentReq.event_json, {}))
    ) {
      const settingRows = await query(
        "SELECT setting_value FROM admin_settings WHERE setting_key = 'allow_same_day_approval' LIMIT 1",
      );
      const allowSameDayApproval = String(settingRows[0]?.setting_value || 'false').toLowerCase() === 'true';
      if (!canApproveSameDayEvent(parseJson(currentReq.event_json, {}), allowSameDayApproval)) {
        return res.status(400).json({
          error: "Same-day event approvals are disabled. Enable 'Allow same-day event approvals' in the admin dashboard settings to approve this request.",
        });
      }
    }

    const currentBilling = parseJson(currentReq.billing_json, null);
    const nextBilling = billing !== undefined
      ? { ...(currentBilling || {}), ...billing }
      : currentBilling;
    const hasDownpayment = Boolean(
      nextBilling && (
        nextBilling.downpaymentStatus === 'paid'
        || nextBilling.downpaymentPaid === true
        || nextBilling.paymentStatus === 'paid'
      )
    );

    if (hasDownpayment) {
      const existingPaymentRows = await query(
        'SELECT receipt_message_id, receipt_image FROM request_payments WHERE request_code = ? LIMIT 1',
        [requestCode],
      );
      const existingPayment = existingPaymentRows[0] || {};
      await execute(
        `INSERT INTO request_payments (request_code, status, amount, payment_method, receipt_message_id, receipt_image)
         VALUES (?, 'paid', ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE status = 'paid', amount = VALUES(amount), payment_method = VALUES(payment_method),
           receipt_message_id = VALUES(receipt_message_id), receipt_image = VALUES(receipt_image)`,
        [
          requestCode,
          nextBilling.downpaymentAmount || null,
          nextBilling.paymentMethod || null,
          nextBilling.receiptMessageId || existingPayment.receipt_message_id || null,
          existingPayment.receipt_image || null,
        ],
      );
    }

    const paymentRows = await query(
      'SELECT 1 FROM request_payments WHERE request_code = ? AND status = \'paid\' LIMIT 1',
      [requestCode],
    );
    const paymentRecorded = paymentRows.length > 0;
    if (requestedStatus === 'upcoming') {
      const currentStatus = String(currentReq.status || '').toLowerCase();
      if (!['approved', 'awaitingpayment'].includes(currentStatus)) {
        return res.status(400).json({ error: 'A request must be approved and awaiting payment before it can become upcoming.' });
      }
      if (!paymentRecorded) {
        return res.status(400).json({ error: 'Record the customer downpayment before moving this request to upcoming.' });
      }
    }

    const RESERVED_STATUSES = ['approved', 'awaitingpayment', 'upcoming', 'confirmed', 'paid'];
    const oldStatus = String(currentReq.status || '').toLowerCase();
    const newStatus = requestedStatus || oldStatus;

    const oldIsReserved = RESERVED_STATUSES.includes(oldStatus);
    const newIsReserved = RESERVED_STATUSES.includes(newStatus);

    const oldEquipment = parseEquipmentList(currentReq.equipment_json);
    const newEquipment = equipment !== undefined ? parseEquipmentList(equipment) : oldEquipment;
    const inventoryEvent = event !== undefined ? event : parseJson(currentReq.event_json, {});
    const inventoryStartDate = String(inventoryEvent.date || inventoryEvent.startDate || '');
    const inventoryEndDate = String(inventoryEvent.endDate || inventoryStartDate);
    const inventoryDateRange = /^\d{4}-\d{2}-\d{2}$/.test(inventoryStartDate)
      && /^\d{4}-\d{2}-\d{2}$/.test(inventoryEndDate)
      ? {
        start: inventoryStartDate,
        end: inventoryEndDate < inventoryStartDate ? inventoryStartDate : inventoryEndDate,
        startTime: inventoryEvent.timeStart,
        endTime: inventoryEvent.timeEnd,
      }
      : null;

    if (oldIsReserved && !newIsReserved) {
      // Transitioning from active to cancelled/denied -> Release stock
      await releaseEquipmentStock(oldEquipment);
    } else if (!oldIsReserved && newIsReserved) {
      // Transitioning to an inventory-reserving status -> Validate & reserve stock
      try {
        await validateEquipmentStock(newEquipment, inventoryDateRange, requestCode);
      } catch (valErr) {
        return res.status(400).json({ error: valErr.message });
      }
      try {
        await reserveEquipmentStock(newEquipment, inventoryDateRange, requestCode, {
          requestCode,
          status: newStatus,
          expectedStatus: oldStatus,
          event: inventoryEvent,
          equipment: equipment !== undefined
            ? equipment
            : parseJson(currentReq.equipment_json, []),
        });
      } catch (reservationError) {
        if (/insufficient stock|request changed/i.test(reservationError.message)) {
          return res.status(409).json({ error: reservationError.message });
        }
        throw reservationError;
      }
    } else if (oldIsReserved && newIsReserved && equipment !== undefined) {
      // Active request with modified equipment -> Re-calculate reservation
      await releaseEquipmentStock(oldEquipment);
      try {
        await validateEquipmentStock(newEquipment, inventoryDateRange, requestCode);
        await reserveEquipmentStock(newEquipment, inventoryDateRange, requestCode);
      } catch (valErr) {
        await reserveEquipmentStock(oldEquipment, inventoryDateRange, requestCode);
        return res.status(/insufficient stock/i.test(valErr.message) ? 409 : 400).json({ error: valErr.message });
      }
    }

    const updates = [];
    const params = [];
    if (status !== undefined)       { updates.push('status = ?');         params.push(status); }
    if (requestedStatus && requestedStatus !== oldStatus) {
      updates.push('status_updated_at = CURRENT_TIMESTAMP');
    }
    if (requestedStatus === 'completed') {
      updates.push('inventory_released_at = CURRENT_TIMESTAMP');
    } else if (oldStatus === 'completed' && newIsActive) {
      updates.push('inventory_released_at = NULL');
    }
    if (pkg !== undefined)          { updates.push('package_json = ?');   params.push(pkg ? safeJson(pkg) : null); }
    if (equipment !== undefined)    { updates.push('equipment_json = ?'); params.push(safeJson(equipment)); }
    if (billing !== undefined)      { updates.push('billing_json = ?');   params.push(nextBilling ? safeJson(nextBilling) : null); }
    if (denialReason !== undefined) { updates.push('denial_reason = ?'); params.push(denialReason || null); }
    if (additional !== undefined)   { updates.push('additional_notes = ?'); params.push(additional); }
    if (event !== undefined)        { updates.push('event_json = ?');     params.push(safeJson(event)); }

    if (updates.length > 0) {
      params.push(requestCode);
      await execute(`UPDATE requests SET ${updates.join(', ')} WHERE request_code = ?`, params);
    }

    const rows = await query(`
      SELECT r.*, c.username AS customer_name, c.email AS customer_email, c.phone AS customer_phone
        , p.status AS payment_status, p.amount AS payment_amount,
        p.receipt_image, p.receipt_message_id
      FROM requests r
      LEFT JOIN customers c ON c.public_id = r.customer_public_id
      LEFT JOIN request_payments p ON p.request_code = r.request_code
      WHERE r.request_code = ?
      LIMIT 1
    `, [requestCode]);

    const updated = rows[0] ? formatRequest(rows[0]) : null;

    // ── Auto-update Events Calendar when status changes ──────────────────────
    if (updated && status !== undefined) {
      try {
        const ev = updated.event || {};
        const dateKey = ev.date ? formatYMD(ev.date) : null;
        if (dateKey) {
          const isCalendarVisible = ['upcoming', 'completed', 'paid', 'confirmed'].includes(String(status).toLowerCase());
          const existing = await query('SELECT events_json FROM events WHERE event_date = ? LIMIT 1', [dateKey]);
          if (existing.length > 0) {
            const eventsArr = parseJson(existing[0].events_json, []);
            const filtered = eventsArr.filter((e) => e.bookingId !== requestCode);
            if (isCalendarVisible) {
              const timeLabel = formatEventTime(ev.timeStart, ev.timeEnd);
              filtered.push({ time: timeLabel, title: ev.title || 'Event', location: ev.venue || '', bookingId: requestCode });
            }
            if (filtered.length > 0) {
              await execute('UPDATE events SET events_json = ? WHERE event_date = ?', [safeJson(filtered), dateKey]);
            } else {
              await execute('DELETE FROM events WHERE event_date = ?', [dateKey]);
            }
          } else if (isCalendarVisible) {
            const timeLabel = formatEventTime(ev.timeStart, ev.timeEnd);
            const newEntry = [{ time: timeLabel, title: ev.title || 'Event', location: ev.venue || '', bookingId: requestCode }];
            await execute('INSERT INTO events (event_date, events_json) VALUES (?, ?)', [dateKey, safeJson(newEntry)]);
          }
        }
      } catch (calErr) {
        console.error('Failed to update events calendar:', calErr.message);
      }
    }

    // ── Insert in-app notification for the customer ─────────────────────────
    if (status !== undefined && updated && rows[0]?.customer_public_id) {
      try {
        const eventTitle = updated.event?.title;
        const msg = buildNotifMessage(requestCode, status, eventTitle);
        await execute(
          'INSERT INTO notifications (customer_public_id, request_code, type, message) VALUES (?, ?, ?, ?)',
          [rows[0].customer_public_id, requestCode, 'status_change', msg],
        );
      } catch (notifErr) {
        console.error('Failed to insert notification:', notifErr.message);
      }
    }

    const hasBillChanged = billing !== undefined && (
      Number(nextBilling?.additionalCharges || 0) !== Number(currentBilling?.additionalCharges || 0)
      || Number(nextBilling?.total || 0) !== Number(currentBilling?.total || 0)
      || JSON.stringify(nextBilling?.postEventCharges || []) !== JSON.stringify(currentBilling?.postEventCharges || [])
    );
    if (hasBillChanged && status === undefined && rows[0]?.customer_public_id) {
      try {
        await execute(
          'INSERT INTO notifications (customer_public_id, request_code, type, message) VALUES (?, ?, ?, ?)',
          [
            rows[0].customer_public_id,
            requestCode,
            'billing_update',
            `The bill for request ${requestCode} has been updated. Review the additional charges and remaining balance.`,
          ],
        );
      } catch (notifErr) {
        console.error('Failed to insert billing notification:', notifErr.message);
      }
    }

    // ── Email notification ──────────────────────────────────────────────────
    if (status !== undefined && updated && rows[0]?.customer_email) {
      try {
        await sendRequestStatusEmail(rows[0].customer_email, updated);
      } catch (emailErr) {
        console.error('Failed to send status email:', emailErr.message);
      }
    }

    res.json({ request: updated });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to update request' });
  }
});

router.get('/inquiries', async (req, res) => {
  try {
    const rows = await query('SELECT * FROM chat_messages ORDER BY created_at ASC, id ASC');
    const deletedIds = new Set(rows
      .filter((row) => row.deleted_at)
      .map((row) => String(row.id)));
    res.json({ messages: rows.map((row) => {
      let replyTo = null;
      if (row.reply_to_json) {
        try { replyTo = JSON.parse(row.reply_to_json); } catch (_) {}
      }
      if (replyTo?.id && deletedIds.has(String(replyTo.id))) {
        replyTo = { ...replyTo, text: 'This message is deleted', image: null, isDeleted: true };
      }
      return {
        id: row.id,
        senderRole: row.sender_role,
        senderName: row.sender_name,
        customerPublicId: row.customer_public_id,
        type: row.sender_role === 'admin' ? 'sent' : 'received',
        text: row.text,
        image: row.image,
        originalText: row.original_text,
        editedAt: row.edited_at,
        isDeleted: Boolean(row.deleted_at),
        time: row.time_label,
        createdAt: row.created_at || new Date().toISOString(),
        isRead: Boolean(row.is_read),
        replyTo: replyTo,
      };
    }) });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to load inquiries' });
  }
});

router.post('/inquiries/profiles', async (req, res) => {
  const { customerIds } = req.body || {};
  if (!Array.isArray(customerIds) || customerIds.length > 500
    || customerIds.some((id) => typeof id !== 'string' || !id.trim() || id.length > 40)) {
    return res.status(400).json({ error: 'A list of up to 500 valid customer IDs is required.' });
  }

  const ids = [...new Set(customerIds)];
  if (ids.length === 0) return res.json({ profiles: [] });

  try {
    const placeholders = ids.map(() => '?').join(', ');
    const rows = await query(
      `SELECT public_id, username, avatar FROM customers WHERE public_id IN (${placeholders})`,
      ids,
    );
    return res.json({
      profiles: rows.map((row) => ({
        id: row.public_id,
        username: row.username,
        avatar: row.avatar || null,
      })),
    });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Unable to load customer profiles' });
  }
});

router.patch('/inquiries/read', async (req, res) => {
  try {
    const payload = req.body || {};
    const customerId = payload.customerId || req.query.customerId || null;
    if (!customerId) return res.status(400).json({ error: 'customerId is required' });

    await execute('UPDATE chat_messages SET is_read = 1 WHERE customer_public_id = ?', [customerId]);
    res.json({ ok: true, customerId });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to mark inquiries read' });
  }
});

// Delete all chat messages for a customer
router.delete('/inquiries/:customerId', async (req, res) => {
  try {
    const customerId = req.params.customerId;
    if (!customerId) return res.status(400).json({ error: 'customerId is required' });

    await execute('DELETE FROM chat_messages WHERE customer_public_id = ?', [customerId]);
    res.json({ ok: true, customerId });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to delete inquiries' });
  }
});

router.post('/inquiries', async (req, res) => {
  try {
    const payload = req.body || {};
    const timeLabel = payload.time || new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    const customerPublicId = payload.customerPublicId || null;
    const replyToJson = payload.replyTo ? JSON.stringify(payload.replyTo) : null;

    const result = await execute(
      'INSERT INTO chat_messages (sender_role, sender_name, customer_public_id, text, image, time_label, reply_to_json) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [payload.senderRole || 'admin', payload.senderName || 'RRC Admin', customerPublicId, payload.text || '', payload.image || null, timeLabel, replyToJson],
    );

    // ── Email notification to customer ──────────────────────────────────────
    if (customerPublicId) {
      try {
        const rows = await query(
          'SELECT email, username FROM customers WHERE public_id = ? LIMIT 1',
          [customerPublicId],
        );
        if (rows[0]?.email) {
          const msgText = payload.image && !payload.text ? '' : (payload.text || '');
          sendChatReplyEmail(rows[0].email, msgText, rows[0].username || '').catch((emailErr) => {
            console.error('Failed to send chat reply email:', emailErr.message);
          });
        }
      } catch (emailErr) {
        console.error('Failed to look up customer for email:', emailErr.message);
      }
    }

    res.status(201).json({
      message: {
        id: result.insertId,
        senderRole: payload.senderRole || 'admin',
        senderName: payload.senderName || 'RRC Admin',
        customerPublicId,
        text: payload.text || '',
        image: payload.image || null,
        time: timeLabel,
        createdAt: new Date().toISOString(),
        replyTo: payload.replyTo || null,
      },
    });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to post reply' });
  }
});

router.get('/inventory', async (req, res) => {
  try {
    await releaseCompletedInventoryReservations();
    const [rows, activeRequests] = await Promise.all([
      query('SELECT * FROM inventory_items ORDER BY category ASC, id ASC'),
      query(`SELECT status, event_json, equipment_json FROM requests
        WHERE LOWER(status) IN ('approved', 'awaitingpayment', 'upcoming', 'confirmed', 'paid')`),
    ]);
    const inventoryAvailability = calculateInventoryAvailability(rows, activeRequests, null);
    const inUseCounts = getEquipmentInUseCounts(activeRequests, new Date(), rows);

    res.json({
      items: inventoryAvailability.map((row) => {
        const units = parseJson(row.notes, []);
        let remainingInUse = inUseCounts.get(String(row.item_code))
          || inUseCounts.get(String(row.name || '').trim().toLowerCase())
          || 0;
        const inUseUnitIds = Array.isArray(units)
          ? units.reduce((ids, unit) => {
            if (remainingInUse > 0) {
              ids.push(unit.id);
              remainingInUse--;
            }
            return ids;
          }, [])
          : [];

        return {
          id: row.item_code,
          category: row.category,
          name: row.name,
          stock: Math.max(0, Number(row.stock) || 0),
          totalStock: row.totalStock,
          requiresAuth: Boolean(row.requires_auth),
          notes: row.notes,
          inUseUnitIds,
        };
      }),
    });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to load inventory' });
  }
});

router.patch('/inventory/:itemCode', async (req, res) => {
  try {
    const { itemCode } = req.params;
    const { stock, notes, requiresAuth, name, category } = req.body;

    const updates = [];
    const params = [];
    if (stock !== undefined) { updates.push('stock = ?'); params.push(stock); }
    if (notes !== undefined) { updates.push('notes = ?'); params.push(notes); }
    if (requiresAuth !== undefined) { updates.push('requires_auth = ?'); params.push(Number(requiresAuth)); }
    if (name !== undefined) { updates.push('name = ?'); params.push(name); }
    if (category !== undefined) { updates.push('category = ?'); params.push(category); }

    if (updates.length > 0) {
      params.push(itemCode);
      await execute(`UPDATE inventory_items SET ${updates.join(', ')} WHERE item_code = ?`, params);
    }

    const rows = await query('SELECT * FROM inventory_items WHERE item_code = ? LIMIT 1', [itemCode]);
    const row = rows[0];
    res.json({
      item: row
        ? {
            id: row.item_code,
            category: row.category,
            name: row.name,
            stock: Math.max(0, Number(row.stock) || 0),
            requiresAuth: Boolean(row.requires_auth),
            notes: row.notes,
          }
        : null,
    });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to update inventory item' });
  }
});

router.post('/inventory', async (req, res) => {
  try {
    const { category, name, stock, notes, requiresAuth } = req.body;
    const itemCode = `INV-${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 10)}`;
    
    await execute(
      'INSERT INTO inventory_items (item_code, category, name, stock, requires_auth, notes) VALUES (?, ?, ?, ?, ?, ?)',
      [
        itemCode, 
        category || 'Audio', 
        name || '', 
        stock !== undefined ? Number(stock) : 0, 
        requiresAuth ? 1 : 0, 
        notes || '[]'
      ]
    );

    res.status(201).json({
      item: {
        id: itemCode,
        category: category || 'Audio',
        name: name || '',
        stock: stock !== undefined ? Number(stock) : 0,
        requiresAuth: Boolean(requiresAuth),
        notes: notes || '[]'
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to create inventory item' });
  }
});

router.delete('/inventory/:itemCode', async (req, res) => {
  try {
    const { itemCode } = req.params;
    await execute('DELETE FROM inventory_items WHERE item_code = ?', [itemCode]);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to delete inventory item' });
  }
});


router.get('/packages', async (req, res) => {
  try {
    await releaseCompletedInventoryReservations();
    const [rows, inventoryRows] = await Promise.all([
      query('SELECT * FROM packages ORDER BY id ASC'),
      query('SELECT item_code, name, stock, notes FROM inventory_items'),
    ]);
    const activeRequests = await query(`SELECT status, event_json, equipment_json, inventory_released_at FROM requests
      WHERE LOWER(status) IN ('approved', 'awaitingpayment', 'upcoming', 'confirmed', 'paid', 'completed')`);
    const availabilityRows = calculateInventoryAvailability(inventoryRows, activeRequests, null);
    const packages = rows.map((row) => ({
      id: row.id,
      section: row.section,
      name: row.name,
      subtitle: row.subtitle,
      occasion: row.occasion,
      note: row.note,
      price: Number(row.price),
      promo: Number(row.promo),
      color: row.color,
      imageUrl: row.image_url || null,
      groups: parseJson(row.groups_json, []),
    }));
    res.json({
      packages: attachInventoryAvailability(packages, availabilityRows),
    });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to load packages' });
  }
});

router.post('/packages', async (req, res) => {
  try {
    const payload = req.body || {};
    await execute(
      'INSERT INTO packages (section, name, subtitle, occasion, note, price, promo, color, groups_json, image_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [payload.section, payload.name, payload.subtitle, payload.occasion, payload.note, payload.price, payload.promo, payload.color, safeJson(payload.groups || []), payload.imageUrl || null],
    );
    res.status(201).json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to create package' });
  }
});

router.patch('/packages/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const payload = req.body || {};

    const updates = [];
    const params = [];
    if (payload.section !== undefined) { updates.push('section = ?'); params.push(payload.section); }
    if (payload.name !== undefined) { updates.push('name = ?'); params.push(payload.name); }
    if (payload.subtitle !== undefined) { updates.push('subtitle = ?'); params.push(payload.subtitle); }
    if (payload.occasion !== undefined) { updates.push('occasion = ?'); params.push(payload.occasion); }
    if (payload.note !== undefined) { updates.push('note = ?'); params.push(payload.note); }
    if (payload.price !== undefined) { updates.push('price = ?'); params.push(payload.price); }
    if (payload.promo !== undefined) { updates.push('promo = ?'); params.push(payload.promo); }
    if (payload.color !== undefined) { updates.push('color = ?'); params.push(payload.color); }
    if (payload.groups !== undefined) { updates.push('groups_json = ?'); params.push(safeJson(payload.groups)); }
    if (payload.imageUrl !== undefined) { updates.push('image_url = ?'); params.push(payload.imageUrl || null); }

    if (updates.length > 0) {
      params.push(parseInt(id, 10));
      await execute(`UPDATE packages SET ${updates.join(', ')} WHERE id = ?`, params);
    }

    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to update package' });
  }
});

router.delete('/packages/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await execute('DELETE FROM packages WHERE id = ?', [parseInt(id, 10)]);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to delete package' });
  }
});


export default router;