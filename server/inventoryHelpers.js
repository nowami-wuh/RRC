import { execute, query } from './db.js';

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
  }
  if (!Array.isArray(list)) return [];

  return list
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const code = item.id || item.item_code || item.itemCode || item.code;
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
          ? { ...item, inventoryId: inventory.item_code, available: Number(inventory.stock) || 0 }
          : { ...item, available: null };
      }),
    })),
  }));
}

export async function validatePackageInventory(packageName) {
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

  const inventoryRows = await query('SELECT item_code, name, stock FROM inventory_items');
  const byCode = new Map(inventoryRows.map((row) => [String(row.item_code), row]));
  const byName = new Map(inventoryRows.map((row) => [String(row.name).trim().toLowerCase(), row]));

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
    const available = Number(inventory.stock) || 0;
    if (available < required) {
      throw new Error(`Insufficient stock for package equipment "${inventory.name}". Required: ${required}, Available: ${available}.`);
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
export async function validateEquipmentStock(equipmentItems) {
  for (const item of equipmentItems) {
    const lookup = inventoryLookup(item.itemCode);
    const rows = await query(
      `SELECT * FROM inventory_items WHERE ${lookup.condition} LIMIT 1`,
      [lookup.value],
    );
    if (rows.length === 0) {
      throw new Error(`Equipment item "${item.name}" (${item.itemCode}) was not found in inventory.`);
    }
    const inv = rows[0];
    if (inv.stock < item.qty) {
      throw new Error(`Insufficient stock for "${inv.name}". Requested: ${item.qty}, Available: ${inv.stock}.`);
    }
  }
}

/**
 * Decrements stock in inventory_items for each requested item (reserving inventory).
 */
export async function reserveEquipmentStock(equipmentItems) {
  for (const item of equipmentItems) {
    const lookup = inventoryLookup(item.itemCode);
    await execute(
      `UPDATE inventory_items SET stock = GREATEST(0, stock - ?) WHERE ${lookup.condition}`,
      [item.qty, lookup.value],
    );
  }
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
