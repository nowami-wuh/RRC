export function getPackageCapacity(pkg) {
  const note = String(pkg.note || '').toLowerCase();
  const lessThanMatch = note.match(/less than\s+(\d+)\s+pax/);
  if (lessThanMatch) return Number(lessThanMatch[1]) - 1;

  const upToMatch = note.match(/up to\s+(\d+)\s+pax/);
  return upToMatch ? Number(upToMatch[1]) : null;
}

export function getPackagePaxLabel(note) {
  const text = String(note || '');
  const rangeMatch = text.match(/(\d+)\s*[-–]\s*(\d+)\s+pax/i);
  if (rangeMatch) return `${rangeMatch[1]}–${rangeMatch[2]} guests`;

  const lessThanMatch = text.match(/less than\s+(\d+)\s+pax/i);
  if (lessThanMatch) return `Under ${lessThanMatch[1]} guests`;

  const upToMatch = text.match(/up to\s+(\d+)\s+pax/i);
  if (upToMatch) return `Up to ${upToMatch[1]} guests`;

  const aboveMatch = text.match(/(\d+)\s+above\s+pax/i);
  return aboveMatch ? `${aboveMatch[1]}+ guests` : '';
}

export function getPackagesForGuestCount(packages, guestCount) {
  const value = String(guestCount ?? '');
  if (!/^\d+$/.test(value)) return packages;

  const pax = Number(value);
  return packages
    .map((pkg) => ({ pkg, capacity: getPackageCapacity(pkg) }))
    .filter(({ capacity }) => capacity !== null && pax <= capacity)
    .sort((first, second) => first.capacity - second.capacity)
    .map(({ pkg }) => pkg);
}

export function recommendPackage(packages, guestCount) {
  const value = String(guestCount ?? '');
  if (!/^\d+$/.test(value)) return null;

  const pax = Number(value);
  const supportedPackages = packages
    .map((pkg) => ({ pkg, capacity: getPackageCapacity(pkg) }))
    .filter(({ capacity }) => capacity !== null)
    .sort((first, second) => first.capacity - second.capacity);
  const fittingPackage = supportedPackages.find(({ capacity }) => pax <= capacity);
  const recommendation = fittingPackage || supportedPackages[supportedPackages.length - 1];

  return recommendation
    ? { ...recommendation, exceedsCapacity: !fittingPackage }
    : null;
}
