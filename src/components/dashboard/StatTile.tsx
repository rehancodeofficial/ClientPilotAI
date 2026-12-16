import { cn } from '@/lib/utils'
import { Card } from '@/components/ui'
import { Skeleton } from '@/components/ui'

export interface StatTileProps {
  label: string
  value?: number | string
  subtext?: string
  isLoading?: boolean
  isActive?: boolean
  onClick?: () => void
  className?: string
  ariaLabel?: string
  /** Colour accent: a top stripe and a tinted value. */
  tone?: 'green' | 'blue' | 'violet' | 'amber'
}

const TONES = {
  green: { bar: 'bg-[#3FCB2A]', text: 'text-[#15803D] dark:text-[#86EFAC]' },
  blue: { bar: 'bg-[#3B82F6]', text: 'text-[#1D4ED8] dark:text-[#93C5FD]' },
  violet: { bar: 'bg-[#6D5BF5]', text: 'text-[#4C3BD6] dark:text-[#B4A9FF]' },
  amber: { bar: 'bg-[#F59E0B]', text: 'text-[#B45309] dark:text-[#FCD34D]' },
} as const

export function StatTile({
  label,
  value,
  subtext,
  isLoading = false,
  isActive = false,
  onClick,
  className,
  ariaLabel,
  tone,
}: StatTileProps) {
  const toneStyle = tone ? TONES[tone] : null
  const isClickable = typeof onClick === 'function'

  const content = (
    <div className="flex flex-col h-full justify-between p-4 sm:p-5">
      {toneStyle && <span aria-hidden="true" className={cn('absolute inset-x-0 top-0 h-1', toneStyle.bar)} />}
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-(--text-secondary) truncate">
          {label}
        </span>
      </div>

      <div className="my-1">
        {isLoading ? (
          <Skeleton className="h-8 w-20 rounded" />
        ) : (
          <div className={cn('text-2xl sm:text-3xl font-extrabold font-heading tabular-nums tracking-tight', toneStyle?.text ?? 'text-(--text-primary)')}>
            {value ?? 0}
          </div>
        )}
      </div>


      {subtext && !isLoading && (
        <p className="mt-2 text-xs text-(--text-muted) truncate">{subtext}</p>
      )}
    </div>
  )

  const cardClasses = cn(
    'relative overflow-hidden transition-all duration-200 text-left w-full clay-raised',
    isClickable && 'cursor-pointer hover:bg-(--surface-hover) active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
    isActive && 'ring-2 ring-(--accent) shadow-md',
    className
  )

  if (isClickable) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cardClasses}
        aria-label={ariaLabel || `${label}: ${value ?? 0}`}
        aria-pressed={isActive}
      >
        {content}
      </button>
    )
  }

  return (
    <Card className={cardClasses} aria-label={ariaLabel || `${label}: ${value ?? 0}`}>
      {content}
    </Card>
  )
}
