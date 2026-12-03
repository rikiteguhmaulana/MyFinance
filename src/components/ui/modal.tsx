import React, { useEffect } from 'react'
import { cn } from '@/lib/utils'

interface ModalProps {
  open: boolean
  onClose: () => void
  disableClose?: boolean
  maxWidthClassName?: string
  ariaLabel?: string
  children: React.ReactNode
}

/**
 * Reusable centered floating modal dialog with backdrop blur, Escape-key close,
 * outside-click close, and background body scroll locking.
 */
export function Modal({
  open,
  onClose,
  disableClose = false,
  maxWidthClassName = 'max-w-xl',
  ariaLabel,
  children,
}: ModalProps) {
  useEffect(() => {
    if (!open) return

    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !disableClose) {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, disableClose, onClose])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onClick={() => {
        if (!disableClose) onClose()
      }}
    >
      <div
        className={cn(
          'w-full max-h-[90vh] overflow-y-auto rounded-xl shadow-2xl',
          maxWidthClassName
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  )
}
