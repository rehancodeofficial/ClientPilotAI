import { cn } from '@/lib/utils'

export type ActivityType =
  | 'discovery'
  | 'pipeline_stage'
  | 'outreach_sent'
  | 'proposal_created'
  | 'proposal_status'
  | 'outcome_event'
  | 'portal_invite'
  | (string & {})

export interface ActivityFeedItemProps {
  id: string
  type: ActivityType
  title: string
  description?: string
  timestamp: string | Date
  leadId?: string
  leadName?: string
  onLeadClick?: (leadId: string) => void
  metadata?: Record<string, unknown>
  className?: string
}

const activityIcons: Record<string, { color: string }> = {
  discovery: { color: 'text-(--accent)' },
  pipeline_stage: { color: 'text-indigo-500' },
  outreach_sent: { color: 'text-sky-500' },
  proposal_created: { color: 'text-emerald-500' },
  proposal_status: { color: 'text-amber-500' },
  outcome_event: { color: 'text-purple-500' },
  portal_invite: { color: 'text-teal-500' },
}

export function ActivityFeedItem({
  type,
  title,
  description,
  timestamp,
  leadId,
  leadName,
  onLeadClick,
  className,
}: ActivityFeedItemProps) {
  const iconMeta = activityIcons[type] || { color: 'text-(--text-muted)' }

  // Format relative or date time
  const timeFormatted = typeof timestamp === 'string'
    ? new Date(timestamp).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : timestamp.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })

  return (
    <div
      className={cn(
        'group flex items-start gap-3 p-3 rounded-xl clay-row transition-colors',
        className
      )}
    >

      <div className="flex-1 min-w-0">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-xs sm:text-sm font-semibold text-(--text-primary) truncate">
            {title}
          </p>
          <time
            dateTime={typeof timestamp === 'string' ? timestamp : timestamp.toISOString()}
            className="text-[10px] text-(--text-muted) shrink-0 tabular-nums"
          >
            {timeFormatted}
          </time>
        </div>

        {description && (
          <p className="text-xs text-(--text-secondary) mt-0.5 line-clamp-2 leading-relaxed">
            {description}
          </p>
        )}

        {leadName && (
          <div className="mt-1.5 flex items-center gap-1.5">
            {leadId && onLeadClick ? (
              <button
                type="button"
                onClick={() => onLeadClick(leadId)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-(--primary) hover:underline select-none cursor-pointer"
              >
                <span>{leadName}</span>
                
              </button>
            ) : (
              <span className="text-[11px] font-medium text-(--text-muted)">
                {leadName}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
