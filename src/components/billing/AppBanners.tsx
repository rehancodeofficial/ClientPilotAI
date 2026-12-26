/**
 * Strip under the header: the plan is ending or has ended, and any platform
 * announcements. Each announcement can be dismissed (remembered per device);
 * the plan notice stays until the plan is renewed.
 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { cn, formatDate } from '@/lib/utils'
import { usePlan } from '@/lib/usePlan'
import { useAppStore } from '@/store/useAppStore'
import { getAnnouncements, type Announcement } from '@/api/billing'

const DISMISSED_KEY = 'cp_dismissed_announcements'
const NOTIFIED_KEY = 'cp_plan_notice'
const PLAN_NAMES: Record<string, string> = { starter: 'Freelancer Pro', agency: 'Agency', pro: 'Agency Pro', enterprise: 'Enterprise' }

const TONE = {
  info: 'bg-sky-500/10 text-sky-900 dark:text-sky-100 border-sky-500/20',
  success: 'bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary) border-(--primary)/20',
  warning: 'bg-amber-500/10 text-amber-900 dark:text-amber-100 border-amber-500/25',
  danger: 'bg-red-500/10 text-red-800 dark:text-red-200 border-red-500/25',
} as const

function Strip({ tone, children, onClose }: { tone: keyof typeof TONE; children: React.ReactNode; onClose?: () => void }) {
  return (
    <div role="status" className={cn('flex items-start gap-3 border-b px-4 py-2.5 text-sm lg:px-6', TONE[tone])}>
      <div className="min-w-0 flex-1">{children}</div>
      {onClose && <button onClick={onClose} aria-label="Dismiss" className="shrink-0 text-xs font-medium opacity-70 hover:opacity-100 cursor-pointer">Dismiss</button>}
    </div>
  )
}

export function AppBanners() {
  const plan = usePlan()
  const addNotification = useAppStore((s) => s.addNotification)
  const [items, setItems] = useState<Announcement[]>([])
  const [dismissed, setDismissed] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(DISMISSED_KEY) || '[]') } catch { return [] }
  })

  useEffect(() => { getAnnouncements().then(setItems).catch(() => setItems([])) }, [])

  const r = plan?.renewal
  const ending = !!plan && plan.plan !== 'free' && r?.daysLeft !== null && r?.daysLeft !== undefined && r.daysLeft <= 7
  const t = plan?.plan === 'free' ? plan.trial : null
  const trialEnded = !!t?.ended
  const ended = !!plan && plan.plan === 'free' && !!r?.expiredFrom && !trialEnded
  const onTrial = !!t && !t.ended

  // One bell notification per notice (per day left / per end), not on every page load.
  useEffect(() => {
    if (!plan || (!ending && !ended)) return
    const key = ended ? `ended:${r?.expiredFrom}` : `ending:${r?.expiresAt}:${r?.daysLeft}`
    if (localStorage.getItem(NOTIFIED_KEY) === key) return
    localStorage.setItem(NOTIFIED_KEY, key)
    addNotification({
      type: 'system',
      title: ended ? 'Your plan has ended' : `Your plan ends in ${r?.daysLeft} day${r?.daysLeft === 1 ? '' : 's'}`,
      message: ended ? 'Renew from Billing to switch the paid features back on.' : 'Renew from Billing to keep your paid features.',
    })
  }, [plan, ending, ended, r?.expiredFrom, r?.expiresAt, r?.daysLeft, addNotification])

  const dismiss = (id: string) => {
    const next = [...dismissed, id].slice(-50)
    setDismissed(next)
    localStorage.setItem(DISMISSED_KEY, JSON.stringify(next))
  }
  const visible = items.filter((a) => !dismissed.includes(a.id))
  if (!ending && !ended && !onTrial && !trialEnded && visible.length === 0) return null

  return (
    <div className="shrink-0">
      {trialEnded && (
        <Strip tone="danger">
          {r?.expiredFrom ? 'Your paid plan has ended' : 'Your 14-day free trial has ended'}. Choose a plan to keep using ClientPilot AI. Your data is kept.{' '}
          <Link to="/app/billing" className="font-semibold underline underline-offset-2">Choose a plan</Link>
        </Strip>
      )}
      {onTrial && (
        <Strip tone={t!.daysLeft <= 3 ? 'warning' : 'info'}>
          Free trial: {t!.daysLeft === 0 ? 'ends today' : `${t!.daysLeft} day${t!.daysLeft === 1 ? '' : 's'} left`} (until {formatDate(t!.endsAt)}). After that, a paid plan is needed to keep using ClientPilot AI.{' '}
          <Link to="/app/billing" className="font-semibold underline underline-offset-2">Upgrade</Link>
        </Strip>
      )}
      {ending && (
        <Strip tone={r!.daysLeft! <= 1 ? 'danger' : 'warning'}>
          Your <strong>{plan!.name}</strong> plan ends {r!.daysLeft === 0 ? 'today' : r!.daysLeft === 1 ? 'tomorrow' : `in ${r!.daysLeft} days`} ({formatDate(r!.expiresAt!)}).{' '}
          <Link to="/app/billing" className="font-semibold underline underline-offset-2">Renew now</Link>
        </Strip>
      )}
      {ended && (
        <Strip tone="danger">
          Your {PLAN_NAMES[r!.expiredFrom!] ?? 'paid'} plan has ended and the workspace is on the free plan. Your data is kept.{' '}
          <Link to="/app/billing" className="font-semibold underline underline-offset-2">Renew</Link>
        </Strip>
      )}
      {visible.map((a) => (
        <Strip key={a.id} tone={a.level} onClose={() => dismiss(a.id)}>
          <strong>{a.title}</strong>{a.body && <span className="opacity-90"> {a.body}</span>}
        </Strip>
      ))}
    </div>
  )
}
