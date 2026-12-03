import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Builds an absolute URL respecting Vite's BASE_URL (works on both '/' and GitHub Pages '/MyFinance/').
 */
export function buildAppUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || '/'
  const normalizedBase = base.endsWith('/') ? base : `${base}/`
  const cleanPath = relativePath.replace(/^\/+/, '')
  return `${window.location.origin}${normalizedBase}${cleanPath}`
}
