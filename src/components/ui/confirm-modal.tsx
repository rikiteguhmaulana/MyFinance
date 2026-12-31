import React from 'react'
import { Modal } from '@/components/ui/modal'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { AlertTriangle, HelpCircle, Loader2, Trash2, X } from 'lucide-react'

export interface ConfirmModalProps {
  open: boolean
  onClose: () => void
  onConfirm: () => void | Promise<void>
  title: string
  description: React.ReactNode
  confirmLabel?: string
  cancelLabel?: string
  variant?: 'destructive' | 'warning' | 'primary'
  busy?: boolean
  busyLabel?: string
}

/**
 * Centered floating confirmation dialog replacing native browser confirm().
 */
export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Ya, Lanjutkan',
  cancelLabel = 'Tidak',
  variant = 'destructive',
  busy = false,
  busyLabel = 'Memproses...',
}) => {
  const isDestructive = variant === 'destructive'
  const isWarning = variant === 'warning'

  const iconWrapClass = isDestructive
    ? 'bg-destructive/15 text-destructive'
    : isWarning
    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
    : 'bg-primary/15 text-primary'

  const borderClass = isDestructive
    ? 'border-destructive/40'
    : isWarning
    ? 'border-amber-500/40'
    : 'border-primary/40'

  return (
    <Modal
      open={open}
      onClose={onClose}
      disableClose={busy}
      maxWidthClassName="max-w-md"
      ariaLabel={title}
    >
      <Card className={`${borderClass} bg-card shadow-2xl`}>
        <CardHeader className="flex flex-row items-start justify-between gap-3 pb-3">
          <div className="flex items-start gap-2.5">
            <div className={`p-2 rounded-lg shrink-0 mt-0.5 ${iconWrapClass}`}>
              {isDestructive ? (
                <Trash2 className="h-4 w-4" />
              ) : isWarning ? (
                <AlertTriangle className="h-4 w-4" />
              ) : (
                <HelpCircle className="h-4 w-4" />
              )}
            </div>
            <div>
              <CardTitle
                className={`text-base ${isDestructive ? 'text-destructive' : 'text-foreground'}`}
              >
                {title}
              </CardTitle>
              <CardDescription className="mt-1 text-xs sm:text-sm leading-relaxed">
                {description}
              </CardDescription>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Tutup konfirmasi"
            className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </CardHeader>
        <CardContent className="pt-1">
          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onClose}>
              {cancelLabel}
            </Button>
            <Button
              type="button"
              variant={isDestructive ? 'destructive' : 'primary'}
              size="sm"
              disabled={busy}
              onClick={onConfirm}
              className="gap-1.5"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {busy ? busyLabel : confirmLabel}
            </Button>
          </div>
        </CardContent>
      </Card>
    </Modal>
  )
}
