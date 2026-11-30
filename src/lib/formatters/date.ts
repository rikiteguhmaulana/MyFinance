/**
 * Utilities for formatting dates consistently in Asia/Jakarta timezone.
 */

export const DEFAULT_TIMEZONE = 'Asia/Jakarta'

/**
 * Formats a Date or ISO string into localized Indonesian date.
 * Example: "2026-12-01" -> "1 Desember 2026"
 */
export function formatDateID(dateInput: string | Date | null | undefined): string {
  if (!dateInput) return '-'

  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput
  if (isNaN(date.getTime())) return '-'

  return new Intl.DateTimeFormat('id-ID', {
    timeZone: DEFAULT_TIMEZONE,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date)
}

/**
 * Returns current date in Asia/Jakarta as YYYY-MM-DD.
 */
export function getTodayJakartaString(): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: DEFAULT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  return formatter.format(new Date())
}
