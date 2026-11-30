/**
 * Formats a monetary amount to Indonesian Rupiah (IDR).
 * In v1.0, MyFinance enforces whole Rupiah formatting (no sen fractions).
 *
 * Example: 1500000 -> "Rp 1.500.000"
 */
export function formatCurrencyIDR(amount: number | string | null | undefined): string {
  if (amount === null || amount === undefined || isNaN(Number(amount))) {
    return 'Rp 0'
  }

  const num = Math.round(Number(amount))
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(num).replace('Rp', 'Rp ')
}

/**
 * Parses user currency input string to a clean whole number.
 * Example: "Rp 1.500.000" -> 1500000
 */
export function parseCurrencyInput(value: string): number {
  const clean = value.replace(/[^0-9]/g, '')
  return clean ? parseInt(clean, 10) : 0
}
