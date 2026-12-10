const UMR_TIME_ZONE = 'Asia/Kolkata';

export function formatUmrDateTime(value: string | Date, options: Intl.DateTimeFormatOptions = {}): string {
  const hasExplicitParts = Boolean(options.dateStyle || options.timeStyle) ||
    ['weekday', 'era', 'year', 'month', 'day', 'hour', 'minute', 'second'].some(key => key in options && options[key as keyof Intl.DateTimeFormatOptions] !== undefined);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: UMR_TIME_ZONE,
    ...(!hasExplicitParts ? { dateStyle: 'medium' as const, timeStyle: 'short' as const } : {}),
    ...options,
  }).format(value instanceof Date ? value : new Date(value));
}

export function formatUmrDate(value: string | Date, options: Intl.DateTimeFormatOptions = {}): string {
  const hasExplicitParts = Boolean(options.dateStyle) ||
    ['weekday', 'era', 'year', 'month', 'day'].some(key => key in options && options[key as keyof Intl.DateTimeFormatOptions] !== undefined);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: UMR_TIME_ZONE,
    ...(!hasExplicitParts ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : {}),
    ...options,
  }).format(value instanceof Date ? value : new Date(value));
}
