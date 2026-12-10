export function getPackagePaxRange(pkg) {
  const note = String(pkg.note || '').toLowerCase();
  const lessThanMatch = note.match(/less than\s+(\d+)\s+pax/);
  if (lessThanMatch) return { min: 0, max: Number(lessThanMatch[1]) - 1 };

  const rangeMatch = note.match(/(\d+)\s*[-–]\s*(\d+)\s+pax/);
  if (rangeMatch) return { min: Number(rangeMatch[1]), max: Number(rangeMatch[2]) };

  const upToMatch = note.match(/up to\s+(\d+)\s+pax/);
  if (upToMatch) return { min: 0, max: Number(upToMatch[1]) };

  const aboveMatch = note.match(/(\d+)\s+above\s+pax/);
  return aboveMatch ? { min: Number(aboveMatch[1]), max: Number.POSITIVE_INFINITY } : null;
}

export function getPackageCapacity(pkg) {
  return getPackagePaxRange(pkg)?.max ?? null;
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
    .map((pkg) => ({ pkg, paxRange: getPackagePaxRange(pkg) }))
    .filter(({ paxRange }) => paxRange && pax >= paxRange.min && pax <= paxRange.max)
    .sort((first, second) => first.paxRange.max - second.paxRange.max)
    .map(({ pkg }) => pkg);
}

export function recommendPackage(packages, guestCount) {
  const value = String(guestCount ?? '');
  if (!/^\d+$/.test(value)) return null;

  const pax = Number(value);
  const matchingPackage = packages
    .map((pkg) => ({ pkg, paxRange: getPackagePaxRange(pkg) }))
    .filter(({ paxRange }) => paxRange && pax >= paxRange.min && pax <= paxRange.max)
    .sort((first, second) => first.paxRange.max - second.paxRange.max)[0];

  return matchingPackage
    ? { pkg: matchingPackage.pkg, capacity: matchingPackage.paxRange.max }
    : null;
}
