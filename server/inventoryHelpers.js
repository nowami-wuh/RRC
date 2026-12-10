import { execute, query, safeJson, transaction } from './db.js';
import {
  calculateInventoryAvailability,
  formatEquipmentStockIssues,
  getEquipmentStockIssues,
} from './inventoryAvailability.js';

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
        name: String(item.name || code || 'Item').trim(),
      };
    })
    .filter((item) => item !== null && (item.itemCode || item.name));
}

export function attachInventoryAvailability(packages, inventoryRows) {
  const byCode = new Map(inventoryRows.map((row) => [String(row.item_code), row]));
  const byName = new Map();
  inventoryRows.forEach((row) => {
    const name = String(row.name).trim().toLowerCase();
    byName.set(name, [...(byName.get(name) || []), row]);
  });

  return packages.map((pkg) => ({
    ...pkg,
    groups: (pkg.groups || []).map((group) => ({
      ...group,
      items: (group.items || []).map((item) => {
        const nameMatches = byName.get(String(item.name || '').trim().toLowerCase()) || [];
        const inventory = (item.inventoryId && byCode.get(String(item.inventoryId)))
          || (nameMatches.length === 1 ? nameMatches[0] : null);
        return inventory
          ? {
            ...item,
            inventoryId: inventory.item_code,
            available: Number(inventory.availableForDate ?? inventory.totalStock ?? inventory.stock) || 0,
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
    query('SELECT item_code, name, stock, notes FROM inventory_items'),
    range
      ? query(`SELECT status, event_json, equipment_json, inventory_released_at FROM requests
        WHERE LOWER(status) IN ('approved', 'awaitingpayment', 'upcoming', 'confirmed', 'paid', 'completed')`)
      : Promise.resolve([]),
  ]);
  const availabilityRows = calculateInventoryAvailability(inventoryRows, activeRequests, range);
  const byCode = new Map(availabilityRows.map((row) => [String(row.item_code), row]));
  const byName = new Map();
  availabilityRows.forEach((row) => {
    const name = String(row.name).trim().toLowerCase();
    byName.set(name, [...(byName.get(name) || []), row]);
  });

  const invalidQuantities = [];
  const missingItems = [];
  const requiredItems = [];
  for (const item of items) {
    const quantity = String(item.qty ?? '').trim().match(/^(\d+)(?:\s|$)/);
    const required = quantity ? Number(quantity[1]) : NaN;
    if (!Number.isInteger(required) || required < 1) {
      invalidQuantities.push(`"${item.name || 'package equipment'}" has an invalid required quantity`);
      continue;
    }
    const nameMatches = byName.get(String(item.name || '').trim().toLowerCase()) || [];
    const inventory = (item.inventoryId && byCode.get(String(item.inventoryId)))
      || (nameMatches.length === 1 ? nameMatches[0] : null);
    if (!inventory) {
      missingItems.push(nameMatches.length > 1
        ? `"${item.name || 'Package equipment'}" matches multiple inventory items and requires an item code`
        : `"${item.name || 'Package equipment'}" is not linked to inventory`);
      continue;
    }
    requiredItems.push({ itemCode: inventory.item_code, name: item.name, qty: required });
  }

  const stockIssues = getEquipmentStockIssues(requiredItems, availabilityRows);
  const issueMessages = [
    ...invalidQuantities,
    ...missingItems,
    ...stockIssues.map((issue) => (
      issue.notFound
        ? `"${issue.name}" (${issue.itemCode}) is not linked to inventory`
        : `"${issue.name}" requires ${issue.required}, only ${issue.available} available`
    )),
  ];
  if (issueMessages.length > 0) {
    throw new Error(`Insufficient stock or invalid package inventory: ${issueMessages.join('; ')}.`);
  }
}

function inventoryLookup(itemCode) {
  const value = String(itemCode);
  return /^\d+$/.test(value)
    ? { condition: 'id = ?', value }
    : { condition: 'item_code = ?', value };
}

/**
 * Validates requested equipment and reports every missing or insufficient item together.
 */
export async function validateEquipmentStock(equipmentItems, range, excludeRequestCode) {
  const [inventoryRows, activeRequests] = await Promise.all([
    query('SELECT item_code, name, stock, notes FROM inventory_items'),
    range
      ? query(`SELECT request_code, status, event_json, equipment_json, inventory_released_at FROM requests
        WHERE LOWER(status) IN ('approved', 'awaitingpayment', 'upcoming', 'confirmed', 'paid', 'completed')`)
      : Promise.resolve([]),
  ]);
  const relevantRequests = excludeRequestCode
    ? activeRequests.filter((request) => request.request_code !== excludeRequestCode)
    : activeRequests;
  const availabilityRows = calculateInventoryAvailability(inventoryRows, relevantRequests, range);
  const issues = getEquipmentStockIssues(equipmentItems, availabilityRows);
  if (issues.length > 0) throw new Error(formatEquipmentStockIssues(issues));
}

/**
 * Decrements stock in inventory_items for each requested item (reserving inventory).
 */
export async function reserveEquipmentStock(equipmentItems, range, excludeRequestCode = '', requestTransition = null) {
  if (equipmentItems.length === 0 && !requestTransition) return;

  await transaction(async (connection) => {
    await connection.execute(
      'SELECT id, item_code, name, stock FROM inventory_items ORDER BY id ASC FOR UPDATE',
    );
    const [completedRequests] = await connection.execute(
      `SELECT request_code, status, equipment_json FROM requests
       WHERE LOWER(status) = 'completed' AND inventory_released_at IS NULL
       ORDER BY request_code ASC FOR UPDATE`,
    );
    for (const request of completedRequests) {
      await releaseEquipmentStock(parseEquipmentList(request.equipment_json), connection);
      await connection.execute(
        'UPDATE requests SET inventory_released_at = CURRENT_TIMESTAMP WHERE request_code = ? AND inventory_released_at IS NULL',
        [request.request_code],
      );
    }

    const [inventoryRows] = await connection.execute(
      'SELECT id, item_code, name, stock, notes FROM inventory_items ORDER BY id ASC FOR UPDATE',
    );
    const [activeRequests] = await connection.execute(
      `SELECT request_code, status, event_json, equipment_json, inventory_released_at FROM requests
       WHERE LOWER(status) IN ('approved', 'awaitingpayment', 'upcoming', 'confirmed', 'paid', 'completed')`,
    );
    const requestsForAvailability = excludeRequestCode
      ? activeRequests.filter((request) => request.request_code !== excludeRequestCode)
      : activeRequests;
    const availabilityRows = calculateInventoryAvailability(inventoryRows, requestsForAvailability, range);
    const issues = getEquipmentStockIssues(equipmentItems, availabilityRows);
    if (issues.length > 0) throw new Error(formatEquipmentStockIssues(issues));

    const requiredByItem = new Map();
    for (const item of equipmentItems) {
      const inventory = availabilityRows.find((row) => (
        String(row.item_code) === String(item.itemCode)
        || String(row.id) === String(item.itemCode)
        || String(row.name || '').trim().toLowerCase() === String(item.name || '').trim().toLowerCase()
      ));
      const itemCode = String(inventory.item_code || inventory.id);
      requiredByItem.set(itemCode, (requiredByItem.get(itemCode) || 0) + item.qty);
    }

    for (const [itemCode, quantity] of requiredByItem) {
      await connection.execute(
        'UPDATE inventory_items SET stock = stock - ? WHERE item_code = ?',
        [quantity, itemCode],
      );
    }

    if (requestTransition) {
      const [result] = await connection.execute(
        `UPDATE requests
         SET status = ?, status_updated_at = CURRENT_TIMESTAMP, event_json = ?, equipment_json = ?,
           inventory_released_at = NULL
         WHERE request_code = ? AND LOWER(status) = ?`,
        [
          requestTransition.status,
          safeJson(requestTransition.event),
          safeJson(requestTransition.equipment),
          requestTransition.requestCode,
          requestTransition.expectedStatus,
        ],
      );
      if (!result.affectedRows) {
        throw new Error('The request changed before inventory could be reserved. Refresh and try again.');
      }
    }
  });
}

/**
 * Increments stock in inventory_items for each item (releasing reserved inventory).
 */
export async function releaseEquipmentStock(equipmentItems, connection = null) {
  for (const item of equipmentItems) {
    let lookup;
    if (item.itemCode) {
      lookup = inventoryLookup(item.itemCode);
    } else {
      const findByName = connection
        ? connection.execute.bind(connection)
        : query;
      const [rows] = await findByName(
        'SELECT item_code FROM inventory_items WHERE LOWER(name) = LOWER(?) LIMIT 2',
        [item.name],
      );
      if (rows.length !== 1) {
        throw new Error(rows.length
          ? `Equipment "${item.name}" matches multiple inventory items and cannot be released safely.`
          : `Equipment "${item.name}" was not found in inventory and cannot be released.`);
      }
      lookup = { condition: 'item_code = ?', value: rows[0].item_code };
    }
    const run = connection
      ? connection.execute.bind(connection)
      : execute;
    await run(
      `UPDATE inventory_items SET stock = stock + ? WHERE ${lookup.condition}`,
      [item.qty, lookup.value],
    );
  }
}

export async function completeEventAndReleaseInventory(request) {
  return transaction(async (connection) => {
    await connection.execute(
      'SELECT id FROM inventory_items ORDER BY id ASC FOR UPDATE',
    );
    const [result] = await connection.execute(
      `UPDATE requests
       SET status = 'completed', status_updated_at = CURRENT_TIMESTAMP, inventory_released_at = CURRENT_TIMESTAMP
       WHERE request_code = ? AND status = ? AND inventory_released_at IS NULL`,
      [request.request_code, request.status],
    );
    if (!result.affectedRows) return false;
    await releaseEquipmentStock(parseEquipmentList(request.equipment_json), connection);
    return true;
  });
}

export async function releaseCompletedInventoryReservations() {
  const requests = await query(
    `SELECT request_code, status, equipment_json FROM requests
     WHERE LOWER(status) = 'completed' AND inventory_released_at IS NULL
     ORDER BY request_code ASC`,
  );
  for (const request of requests) {
    await completeEventAndReleaseInventory(request);
  }
}
