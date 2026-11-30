export function getPackageAvailability(pkg) {
  const items = (pkg?.groups || []).flatMap((group) => group?.items || []);
  const unavailableItems = items.filter((item) => {
    const quantity = String(item.qty ?? '').trim().match(/^(\d+)(?:\s|$)/);
    const required = quantity ? Number(quantity[1]) : NaN;
    const available = item.available;
    return !Number.isInteger(required)
      || required < 1
      || available == null
      || !Number.isFinite(Number(available))
      || Number(available) < required;
  }).map((item) => ({
    ...item,
    required: Number(String(item.qty ?? '').trim().match(/^(\d+)(?:\s|$)/)?.[1]),
  }));

  return {
    available: items.length > 0 && unavailableItems.length === 0,
    unavailableItems,
  };
}
