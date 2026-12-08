const ACTIVE_STATUSES = new Set([
  'pending',
  'approved',
  'awaitingpayment',
  'upcoming',
  'confirmed',
  'paid',
  'completed',
]);

function parseJson(value, fallback) {
  if (typeof value !== 'string') return value ?? fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function getEquipmentItems(value) {
  const parsed = parseJson(value, []);
  const items = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object'
      ? Object.values(parsed).flatMap((group) => Array.isArray(group) ? group : [])
      : [];

  return items.map((item) => ({
    itemCode: String(item?.id || item?.item_code || item?.itemCode || item?.code || ''),
    name: String(item?.name || '').trim().toLowerCase(),
    qty: Math.max(0, Number.parseInt(item?.qty ?? item?.quantity ?? 0, 10) || 0),
  })).filter((item) => (item.itemCode || item.name) && item.qty > 0);
}

function parseEventRange(value) {
  const event = parseJson(value, {});
  const start = String(event?.date || event?.startDate || '');
  const end = String(event?.endDate || start);
  return /^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end)
    ? { start, end: end < start ? start : end }
    : null;
}

export function normalizeAvailabilityRange(startDate, endDate = startDate) {
  if (!startDate && !endDate) return null;
  const isValidDate = (value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };
  if (!isValidDate(startDate)
      || !isValidDate(endDate)
      || endDate < startDate) {
    return undefined;
  }
  return { start: startDate, end: endDate };
}

export function calculateInventoryAvailability(inventoryRows, activeRequests, range) {
  const totalReserved = new Map();
  const reservedInRange = new Map();
  const inventoryByName = new Map(
    inventoryRows.map((row) => [String(row.name || '').trim().toLowerCase(), String(row.item_code || row.id || '')]),
  );

  activeRequests.forEach((request) => {
    if (!ACTIVE_STATUSES.has(String(request.status || '').toLowerCase())) return;
    const equipment = getEquipmentItems(request.equipment_json);
    const eventRange = parseEventRange(request.event_json);

    equipment.forEach(({ itemCode, name, qty }) => {
      const code = itemCode || inventoryByName.get(name);
      if (!code) return;
      totalReserved.set(code, (totalReserved.get(code) || 0) + qty);
      if (range && eventRange && eventRange.start <= range.end && range.start <= eventRange.end) {
        reservedInRange.set(code, (reservedInRange.get(code) || 0) + qty);
      }
    });
  });

  return inventoryRows.map((row) => {
    const stock = Number(row.stock) || 0;
    const itemCode = String(row.item_code || row.id || '');
    const totalStock = Math.max(0, stock + (totalReserved.get(itemCode) || 0));
    return {
      ...row,
      totalStock,
      availableForDate: range
        ? Math.max(0, totalStock - (reservedInRange.get(itemCode) || 0))
        : null,
    };
  });
}
