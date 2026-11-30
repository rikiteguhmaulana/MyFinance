import { describe, it, expect } from 'vitest'
import { formatCurrencyIDR, parseCurrencyInput } from '@/lib/formatters/currency'
import { formatDateID, DEFAULT_TIMEZONE } from '@/lib/formatters/date'

describe('formatCurrencyIDR', () => {
  it('formats whole numbers to IDR correctly', () => {
    const formatted = formatCurrencyIDR(1500000)
    expect(formatted).toContain('1.500.000')
    expect(formatted).toContain('Rp')
  })

  it('handles zero cleanly', () => {
    const formatted = formatCurrencyIDR(0)
    expect(formatted).toContain('0')
    expect(formatted).toContain('Rp')
  })

  it('handles null and undefined gracefully', () => {
    expect(formatCurrencyIDR(null)).toBe('Rp 0')
    expect(formatCurrencyIDR(undefined)).toBe('Rp 0')
  })
})

describe('parseCurrencyInput', () => {
  it('extracts integer value from formatted currency string', () => {
    expect(parseCurrencyInput('Rp 1.500.000')).toBe(1500000)
    expect(parseCurrencyInput('Rp250.000')).toBe(250000)
    expect(parseCurrencyInput('')).toBe(0)
  })
})

describe('formatDateID', () => {
  it('uses Asia/Jakarta as default timezone', () => {
    expect(DEFAULT_TIMEZONE).toBe('Asia/Jakarta')
  })

  it('formats valid ISO dates into Indonesian locale', () => {
    const result = formatDateID('2026-12-01')
    expect(result).toContain('Desember')
    expect(result).toContain('2026')
  })

  it('handles invalid dates gracefully', () => {
    expect(formatDateID(null)).toBe('-')
    expect(formatDateID('invalid')).toBe('-')
  })
})
