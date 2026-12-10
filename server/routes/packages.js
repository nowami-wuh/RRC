import express from 'express';
import { parseJson, query } from '../db.js';
import {
  calculateInventoryAvailability,
  normalizeAvailabilityRange,
} from '../inventoryAvailability.js';
import {
  attachInventoryAvailability,
  releaseCompletedInventoryReservations,
} from '../inventoryHelpers.js';

const router = express.Router();

router.get('/', async (req, res) => {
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
    const [rows, inventoryRows] = await Promise.all([
      query('SELECT * FROM packages ORDER BY id ASC'),
      query('SELECT item_code, name, stock FROM inventory_items'),
    ]);
    const activeRequests = range
      ? await query(`SELECT status, event_json, equipment_json, inventory_released_at FROM requests
        WHERE LOWER(status) IN ('pending', 'approved', 'awaitingpayment', 'upcoming', 'confirmed', 'paid', 'completed')`)
      : [];
    const availabilityRows = calculateInventoryAvailability(inventoryRows, activeRequests, range);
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
      inventory: availabilityRows.map((row) => ({
        id: row.item_code,
        category: row.category,
        name: row.name,
        stock: row.stock,
        totalStock: row.totalStock,
        availableForDate: row.availableForDate,
      })),
    });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Unable to load packages' });
  }
});

export default router;
