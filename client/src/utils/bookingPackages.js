export function getPackageCodes(value) {
  const packageName = typeof value === 'string' ? value : value?.name;
  const text = String(packageName || '').trim();
  const match = text.match(/^PACKAGE\s+(.+)$/i);
  const codes = match ? match[1] : text;

  return codes
    .split('+')
    .map((code) => code.trim().replace(/^PACKAGE\s+/i, '').trim())
    .filter(Boolean);
}

export function getBookingPackageCodes(booking) {
  return getPackageCodes(booking?.package);
}

export function getSavedPackageAmount(booking) {
  const candidates = [
    booking?.billing?.equipmentAmount,
    booking?.billing?.basePrice,
    booking?.package?.packageCost,
  ];

  for (const candidate of candidates) {
    if (candidate === undefined || candidate === null || candidate === '') continue;
    const amount = Number(candidate);
    if (Number.isFinite(amount) && amount > 0) return amount;
  }

  return null;
}
