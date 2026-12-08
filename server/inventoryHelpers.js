import { execute, query, transaction } from './db.js';
import { calculateInventoryAvailability } from './inventoryAvailability.js';

/**
 * Safely parses equipment array or JSON string into normalized items:
 * [{ itemCode, qty, name }]
 */
export function parseEquipmentList(equipmentJsonOrArray) {
  let list = [];
  if (typeof equipmentJsonOrArray === 'string') {
    try {
      list = JSON.parse(equipmentJsonOrArray);
    } catch (_) {
      list = [];
    }
  } else if (Array.isArray(equipmentJsonOrArray)) {
    list = equipmentJsonOrArray;
  } else if (equipmentJsonOrArray && typeof equipmentJsonOrArray === 'object') {
    list = Object.values(equipmentJsonOrArray).flatMap((group) => (
      Array.isArray(group) ? group : []
    ));
  }
  if (!Array.isArray(list)) return [];

  return list
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const code = item.id || item.item_code || item.itemCode || item.inventoryId || item.code;
      const qty = parseInt(item.qty || item.quantity || 1, 10);
      return {
        itemCode: code ? String(code) : null,
        qty: isNaN(qty) || qty < 1 ? 1 : qty,
        name: item.name || code || 'Item',
      };
    })
    .filter((item) => item !== null && item.itemCode !== null);
}

export function attachInventoryAvailability(packages, inventoryRows) {
  const byCode = new Map(inventoryRows.map((row) => [String(row.item_code), row]));
  const byName = new Map(inventoryRows.map((row) => [String(row.name).trim().toLowerCase(), row]));

  return packages.map((pkg) => ({
    ...pkg,
    groups: (pkg.groups || []).map((group) => ({
      ...group,
      items: (group.items || []).map((item) => {
        const inventory = (item.inventoryId && byCode.get(String(item.inventoryId)))
          || byName.get(String(item.name || '').trim().toLowerCase());
        return inventory
          ? {
            ...item,
            inventoryId: inventory.item_code,
            available: Number(inventory.availableForDate ?? inventory.stock) || 0,
            totalStock: Number(inventory.totalStock ?? inventory.stock) || 0,
          }
          : { ...item, available: null };
      }),
    })),
  }));
}

export async function validatePackageInventory(packageName, range) {
  const packageRows = await query(
    'SELECT groups_json FROM packages WHERE section = ? AND name = ? LIMIT 1',
    ['cosupplier', packageName],
  );
  if (packageRows.length === 0) {
    throw new Error('The selected package was not found. Please refresh and choose a package again.');
  }

  let groups;
  try {
    groups = JSON.parse(packageRows[0].groups_json || '[]');
  } catch {
    throw new Error('The selected package has invalid equipment details. Please contact an administrator.');
  }
  const items = Array.isArray(groups)
    ? groups.flatMap((group) => Array.isArray(group?.items) ? group.items : [])
    : [];
  if (items.length === 0) {
    throw new Error('The selected package has no equipment linked to inventory and cannot be selected.');
  }

  const [inventoryRows, activeRequests] = await Promise.all([
    query('SELECT item_code, name, stock FROM inventory_items'),
    range
      ? query(`SELECT status, event_json, equipment_json FROM requests
        WHERE LOWER(status) IN ('pending', 'approved', 'awaitingpayment', 'upcoming', 'confirmed', 'paid', 'completed')`)
      : Promise.resolve([]),
  ]);
  const availabilityRows = calculateInventoryAvailability(inventoryRows, activeRequests, range);
  const byCode = new Map(availabilityRows.map((row) => [String(row.item_code), row]));
  const byName = new Map(availabilityRows.map((row) => [String(row.name).trim().toLowerCase(), row]));

  const requiredByItem = new Map();
  for (const item of items) {
    const quantity = String(item.qty ?? '').trim().match(/^(\d+)(?:\s|$)/);
    const required = quantity ? Number(quantity[1]) : NaN;
    if (!Number.isInteger(required) || required < 1) {
      throw new Error(`The required quantity for "${item.name || 'package equipment'}" is invalid.`);
    }
    const inventory = (item.inventoryId && byCode.get(String(item.inventoryId)))
      || byName.get(String(item.name || '').trim().toLowerCase());
    if (!inventory) {
      throw new Error(`"${item.name || 'Package equipment'}" is not linked to inventory.`);
    }
    const inventoryCode = String(inventory.item_code);
    const existing = requiredByItem.get(inventoryCode) || { name: inventory.name, required: 0 };
    existing.required += required;
    requiredByItem.set(inventoryCode, existing);
  }

  for (const [inventoryCode, item] of requiredByItem) {
    const inventory = byCode.get(inventoryCode);
    const available = Number(inventory.availableForDate ?? inventory.stock) || 0;
    if (available < item.required) {
      throw new Error(`Insufficient stock for package equipment "${item.name}". Required: ${item.required}, Available: ${available}.`);
    }
  }
}

function inventoryLookup(itemCode) {
  const value = String(itemCode);
  return /^\d+$/.test(value)
    ? { condition: 'id = ?', value }
    : { condition: 'item_code = ?', value };
}

/**
 * Validates that each item in requested equipment exists and has sufficient stock.
 * Throws an Error if any item has insufficient stock or is not found.
 */
export async function validateEquipmentStock(equipmentItems, range, excludeRequestCode) {
  const [inventoryRows, activeRequests] = await Promise.all([
    query('SELECT item_code, name, stock FROM inventory_items'),
    range
      ? query(`SELECT request_code, status, event_json, equipment_json FROM requests
        WHERE LOWER(status) IN ('pending', 'approved', 'awaitingpayment', 'upcoming', 'confirmed', 'paid', 'completed')`)
      : Promise.resolve([]),
  ]);
  const relevantRequests = excludeRequestCode
    ? activeRequests.filter((request) => request.request_code !== excludeRequestCode)
    : activeRequests;
  const availabilityRows = calculateInventoryAvailability(inventoryRows, relevantRequests, range);
  const requiredByItem = new Map();
  for (const item of equipmentItems) {
    const inventory = availabilityRows.find((row) => (
      String(row.item_code) === String(item.itemCode)
      || String(row.id) === String(item.itemCode)
    ));
    if (!inventory) {
      throw new Error(`Equipment item "${item.name}" (${item.itemCode}) was not found in inventory.`);
    }
    const inventoryCode = String(inventory.item_code);
    const existing = requiredByItem.get(inventoryCode) || { name: inventory.name, required: 0 };
    existing.required += item.qty;
    requiredByItem.set(inventoryCode, existing);
  }

  for (const [inventoryCode, item] of requiredByItem) {
    const inventory = availabilityRows.find((row) => String(row.item_code) === inventoryCode);
    const available = Number(inventory.availableForDate ?? inventory.stock) || 0;
    if (available < item.required) {
      throw new Error(`Insufficient stock for "${item.name}". Requested: ${item.required}, Available: ${available}.`);
    }
  }
}

/**
 * Decrements stock in inventory_items for each requested item (reserving inventory).
 */
export async function reserveEquipmentStock(equipmentItems, range, excludeRequestCode = '') {
  if (equipmentItems.length === 0) return;

  await transaction(async (connection) => {
    const [inventoryRows] = await connection.execute(
      'SELECT id, item_code, name, stock FROM inventory_items ORDER BY id ASC FOR UPDATE',
    );
    const [activeRequests] = await connection.execute(
      `SELECT request_code, status, event_json, equipment_json FROM requests
       WHERE LOWER(status) IN ('pending', 'approved', 'awaitingpayment', 'upcoming', 'confirmed', 'paid', 'completed')`,
    );
    const requestsForAvailability = excludeRequestCode
      ? activeRequests.filter((request) => request.request_code !== excludeRequestCode)
      : activeRequests;
    const availabilityRows = calculateInventoryAvailability(inventoryRows, requestsForAvailability, range);
    const requiredByItem = new Map();
    for (const item of equipmentItems) {
      const inventory = availabilityRows.find((row) => (
        String(row.item_code) === String(item.itemCode)
        || String(row.id) === String(item.itemCode)
      ));
      if (!inventory) throw new Error(`Equipment item "${item.name}" was not found in inventory.`);
      const code = String(inventory.item_code);
      const current = requiredByItem.get(code) || { name: inventory.name, qty: 0 };
      current.qty += item.qty;
      requiredByItem.set(code, current);
    }

    for (const [itemCode, item] of requiredByItem) {
      const inventory = availabilityRows.find((row) => String(row.item_code) === itemCode);
      const available = range
        ? Number(inventory.availableForDate) || 0
        : Number(inventory.stock) || 0;
      if (available < item.qty) {
        throw new Error(`Insufficient stock for "${item.name}". Requested: ${item.qty}, Available: ${available}.`);
      }
    }

    for (const [itemCode, item] of requiredByItem) {
      await connection.execute(
        'UPDATE inventory_items SET stock = stock - ? WHERE item_code = ?',
        [item.qty, itemCode],
      );
    }
  });
}

/**
 * Increments stock in inventory_items for each item (releasing reserved inventory).
 */
export async function releaseEquipmentStock(equipmentItems) {
  for (const item of equipmentItems) {
    const lookup = inventoryLookup(item.itemCode);
    await execute(
      `UPDATE inventory_items SET stock = stock + ? WHERE ${lookup.condition}`,
      [item.qty, lookup.value],
    );
  }
}
