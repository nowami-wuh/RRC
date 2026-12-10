const ACTIVE_STATUSES = new Set([
  'approved',
  'awaitingpayment',
  'upcoming',
  'confirmed',
  'paid',
  'completed',
]);
const IN_USE_STATUSES = new Set([
  'approved',
  'awaitingpayment',
  'upcoming',
  'confirmed',
  'paid',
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

function getOperationalUnitCount(row) {
  if (row.notes == null || row.notes === '') return null;
  const units = parseJson(row.notes, null);
  if (!Array.isArray(units)) return null;

  return units.reduce((count, unit) => {
    if (!unit || typeof unit !== 'object') return count;
    const condition = String(unit.condition || '').trim().toLowerCase();
    return count + (condition === 'inoperational' || condition === 'inoperative' ? 0 : 1);
  }, 0);
}

function parseTimeMinutes(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  const match = text.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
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

function dateToMinutes(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return Math.floor(date.getTime() / 60000);
}

function toTimeRange(startDate, endDate, startTime, endTime) {
  const startOfDay = dateToMinutes(startDate);
  const endOfDay = dateToMinutes(endDate);
  if (startOfDay === null || endOfDay === null || endOfDay < startOfDay) return null;

  const startMinute = parseTimeMinutes(startTime);
  const endMinute = parseTimeMinutes(endTime);
  if (startMinute !== null && endMinute !== null) {
    const start = startOfDay + startMinute;
    let end = endOfDay + endMinute;
    if (end <= start && endOfDay === startOfDay) end += 24 * 60;
    return end > start ? { start, end } : null;
  }

  return { start: startOfDay, end: endOfDay + 24 * 60 };
}

function parseEventRange(value) {
  const event = parseJson(value, {});
  const startDate = String(event?.date || event?.startDate || '');
  const endDate = String(event?.endDate || startDate);
  return toTimeRange(startDate, endDate < startDate ? startDate : endDate, event?.timeStart, event?.timeEnd);
}

export function normalizeAvailabilityRange(startDate, endDate = startDate, startTime, endTime) {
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
  const normalizedStartTime = String(startTime || '').trim();
  const normalizedEndTime = String(endTime || '').trim();
  if (Boolean(normalizedStartTime) !== Boolean(normalizedEndTime)) return undefined;
  if (normalizedStartTime
      && (parseTimeMinutes(normalizedStartTime) === null || parseTimeMinutes(normalizedEndTime) === null)) {
    return undefined;
  }
  if (normalizedStartTime && startDate === endDate && normalizedStartTime === normalizedEndTime) return undefined;
  return {
    start: startDate,
    end: endDate,
    ...(normalizedStartTime ? { startTime: normalizedStartTime, endTime: normalizedEndTime } : {}),
  };
}

export function calculateInventoryAvailability(inventoryRows, activeRequests, range) {
  const totalReserved = new Map();
  const reservedInRange = new Map();
  const requestedRange = range
    ? toTimeRange(range.start, range.end, range.startTime, range.endTime)
    : null;
  const inventoryByCode = new Map();
  const inventoryByName = new Map();
  inventoryRows.forEach((row) => {
    const itemCode = String(row.item_code || row.id || '');
    if (row.item_code !== undefined) inventoryByCode.set(String(row.item_code), itemCode);
    if (row.id !== undefined) inventoryByCode.set(String(row.id), itemCode);
    const name = String(row.name || '').trim().toLowerCase();
    inventoryByName.set(name, [...(inventoryByName.get(name) || []), itemCode]);
  });

  activeRequests.forEach((request) => {
    if (!ACTIVE_STATUSES.has(String(request.status || '').toLowerCase())) return;
    if (String(request.status || '').toLowerCase() === 'completed' && request.inventory_released_at) return;
    const equipment = getEquipmentItems(request.equipment_json);
    const eventRange = parseEventRange(request.event_json);

    equipment.forEach(({ itemCode, name, qty }) => {
      const code = inventoryByCode.get(itemCode);
      const codes = code
        ? [code]
        : (inventoryByName.get(name) || []);
      codes.forEach((inventoryCode) => {
        totalReserved.set(inventoryCode, (totalReserved.get(inventoryCode) || 0) + qty);
        if (requestedRange && eventRange
            && eventRange.start < requestedRange.end
            && requestedRange.start < eventRange.end) {
          reservedInRange.set(inventoryCode, (reservedInRange.get(inventoryCode) || 0) + qty);
        }
      });
    });
  });

  return inventoryRows.map((row) => {
    const stock = Number(row.stock) || 0;
    const itemCode = String(row.item_code || row.id || '');
    const operationalUnitCount = getOperationalUnitCount(row);
    const totalStock = operationalUnitCount === null
      ? Math.max(0, stock + (totalReserved.get(itemCode) || 0))
      : operationalUnitCount;
    return {
      ...row,
      totalStock,
      availableForDate: requestedRange
        ? Math.max(0, totalStock - (reservedInRange.get(itemCode) || 0))
        : null,
    };
  });
}

export function getEquipmentInUseCounts(activeRequests, now = new Date(), inventoryRows = []) {
  const manilaNow = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const manilaDate = [
    manilaNow.getUTCFullYear(),
    String(manilaNow.getUTCMonth() + 1).padStart(2, '0'),
    String(manilaNow.getUTCDate()).padStart(2, '0'),
  ].join('-');
  const nowMinutes = dateToMinutes(manilaDate)
    + manilaNow.getUTCHours() * 60
    + manilaNow.getUTCMinutes();
  const inUseCounts = new Map();
  const inventoryByCode = new Map();
  const inventoryByName = new Map();
  inventoryRows.forEach((row) => {
    const itemCode = String(row.item_code || row.id || '');
    if (row.item_code !== undefined) inventoryByCode.set(String(row.item_code), itemCode);
    if (row.id !== undefined) inventoryByCode.set(String(row.id), itemCode);
    const name = String(row.name || '').trim().toLowerCase();
    inventoryByName.set(name, [...(inventoryByName.get(name) || []), itemCode]);
  });

  activeRequests.forEach((request) => {
    if (!IN_USE_STATUSES.has(String(request.status || '').toLowerCase())) return;
    const eventRange = parseEventRange(request.event_json);
    if (!eventRange || eventRange.start > nowMinutes || eventRange.end <= nowMinutes) return;

    getEquipmentItems(request.equipment_json).forEach(({ itemCode, name, qty }) => {
      const code = inventoryByCode.get(itemCode);
      const keys = inventoryRows.length > 0
        ? code ? [code] : (inventoryByName.get(name) || [])
        : [itemCode || name];
      keys.filter(Boolean).forEach((key) => {
        inUseCounts.set(key, (inUseCounts.get(key) || 0) + qty);
      });
    });
  });

  return inUseCounts;
}

export function getEquipmentStockIssues(equipmentItems, availabilityRows) {
  const inventoryByCode = new Map();
  const inventoryByName = new Map();
  availabilityRows.forEach((row) => {
    if (row.item_code !== undefined) inventoryByCode.set(String(row.item_code), row);
    if (row.id !== undefined) inventoryByCode.set(String(row.id), row);
    const name = String(row.name || '').trim().toLowerCase();
    inventoryByName.set(name, [...(inventoryByName.get(name) || []), row]);
  });

  const requiredByCode = new Map();
  const missingByCode = new Map();
  equipmentItems.forEach((item) => {
    const code = String(item.itemCode || '');
    const nameMatches = inventoryByName.get(String(item.name || '').trim().toLowerCase()) || [];
    const inventory = inventoryByCode.get(code)
      || (nameMatches.length === 1 ? nameMatches[0] : null);
    if (!inventory) {
      const key = `${code}:${item.name}`;
      if (!missingByCode.has(key)) {
        missingByCode.set(key, {
          name: item.name,
          itemCode: code,
          notFound: nameMatches.length === 0,
          ambiguous: nameMatches.length > 1,
        });
      }
      return;
    }

    const inventoryCode = String(inventory.item_code || inventory.id);
    const existing = requiredByCode.get(inventoryCode) || {
      name: inventory.name || item.name,
      required: 0,
      available: Number(inventory.availableForDate ?? inventory.stock) || 0,
    };
    existing.required += item.qty;
    requiredByCode.set(inventoryCode, existing);
  });

  const shortages = [...requiredByCode.values()]
    .filter((item) => item.available < item.required);
  return [...missingByCode.values(), ...shortages];
}

export function formatEquipmentStockIssues(issues) {
  if (issues.length === 0) return '';
  const details = issues.map((issue) => (
    issue.notFound
      ? `"${issue.name}" (${issue.itemCode}) is not in inventory`
      : issue.ambiguous
        ? `"${issue.name}" matches multiple inventory items and requires an item code`
      : `"${issue.name}" requires ${issue.required}, only ${issue.available} available`
  ));
  return `Insufficient stock or inventory mapping: ${details.join('; ')}.`;
}
