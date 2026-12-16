export function formatDateTimeIst(isoString: string): string {
  const ms = Date.parse(isoString);
  if (Number.isNaN(ms)) {
    return isoString;
  }
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(ms));
}

export function formatDateOnlyIst(isoOrDate: string): string {
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)
    ? `${isoOrDate}T00:00:00+05:30`
    : isoOrDate;
  const ms = Date.parse(normalized);
  if (Number.isNaN(ms)) {
    return isoOrDate;
  }
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(ms));
}
