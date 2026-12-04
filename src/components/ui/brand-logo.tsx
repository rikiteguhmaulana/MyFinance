import React from 'react'
import { cn } from '@/lib/utils'

interface BrandLogoProps {
  className?: string
  alt?: string
}

/**
 * Renders the official MyFinance logo from public/icons/logo.jpg
 * with BASE_URL support for both root ('/') and subpath deployments (e.g. GitHub Pages).
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  className,
  alt = 'Logo MyFinance',
}) => {
  const logoSrc = `${import.meta.env.BASE_URL}icons/logo.jpg`

  return (
    <img
      src={logoSrc}
      alt={alt}
      className={cn(
        'object-cover shrink-0 select-none',
        className
      )}
    />
  )
}
