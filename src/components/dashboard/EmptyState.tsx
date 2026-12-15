import * as React from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui'

export interface EmptyStateProps {
  title: string
  description?: string
  actionLabel?: string
  onAction?: () => void
  actionHref?: string
  className?: string
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  actionHref,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'clay-raised p-8 sm:p-12 text-center flex flex-col items-center justify-center rounded-2xl max-w-lg mx-auto w-full my-4',
        className
      )}
      role="region"
      aria-label={title}
    >

      <h4 className="text-base sm:text-lg font-heading font-bold text-(--text-primary) mb-1.5">
        {title}
      </h4>

      {description && (
        <p className="text-sm text-(--text-secondary) max-w-sm mb-6 leading-relaxed">
          {description}
        </p>
      )}

      {actionLabel && (
        <div>
          {actionHref ? (
            <a
              href={actionHref}
              className="clay-btn-primary inline-flex items-center justify-center px-4 py-2 text-sm font-medium rounded-xl select-none"
            >
              {actionLabel}
            </a>
          ) : (
            <Button
              type="button"
              onClick={onAction}
              variant="default"
              size="md"
            >
              {actionLabel}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
