/** Shown where a feature is not part of the workspace's plan: says what it is and how to get it. */
import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'

export function UpgradeNotice({ title, children, className }: { title: string; children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('rounded-lg border border-violet-500/30 bg-violet-500/5 p-3 text-sm', className)}>
      <p className="font-medium text-(--text-primary)">
        <span className="mr-1.5 inline-flex h-5 items-center rounded-full bg-violet-500/15 px-2 text-[11px] font-semibold text-violet-700 dark:text-violet-300">Paid plans</span>
        {title}
      </p>
      {children && <p className="mt-1 text-xs text-(--text-secondary)">{children}</p>}
      <Link to="/pricing" className="mt-2 inline-block text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline">See plans</Link>
    </div>
  )
}
