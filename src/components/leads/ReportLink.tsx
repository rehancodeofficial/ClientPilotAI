/**
 * The public report link for one business: make it, copy it, see whether the owner
 * opened it, or turn it off.
 */
import { useState } from 'react'
import type { Lead } from '@/types'
import { Button } from '@/components/ui'
import { createReportLink, reportLink, turnOffReportLink } from '@/api/reports'
import { useAppStore } from '@/store/useAppStore'

function ago(iso: string): string {
  const s = Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 1000))
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} days ago`
}

export function ReportLink({ lead }: { lead: Lead }) {
  const updateLeadStore = useAppStore((s) => s.updateLead)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const share = lead.reportShare
  const url = share ? reportLink(lead.id, share.token) : null

  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* the link is visible to copy by hand */ }
  }

  const create = async () => {
    setBusy(true); setError(null)
    try {
      const info = await createReportLink(lead.id)
      const token = info.url.split('/r/')[1]?.split('/')[1] ?? ''
      updateLeadStore(lead.id, { reportShare: { token, createdAt: info.createdAt, lastViewedAt: info.lastViewedAt ?? undefined, views: info.views } })
      await copy(info.url)
    } catch (e) { setError(e instanceof Error ? e.message : 'The link could not be made') }
    finally { setBusy(false) }
  }

  const turnOff = async () => {
    if (!confirm('Turn off this report link? Anyone who has it will see "link not valid". You can make a new one later.')) return
    setBusy(true); setError(null)
    try {
      await turnOffReportLink(lead.id)
      updateLeadStore(lead.id, { reportShare: undefined })
    } catch (e) { setError(e instanceof Error ? e.message : 'The link could not be turned off') }
    finally { setBusy(false) }
  }

  return (
    <section className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4 space-y-2.5">
      <div>
        <p className="text-sm font-semibold text-(--text-primary)">Report for the owner</p>
        <p className="text-xs text-(--text-muted)">
          A page you can send them: what the check found and how to fix it, with your name and email. It does not show the contacts or notes you have.
        </p>
      </div>
      {url ? (
        <>
          <div className="flex items-center gap-2">
            <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Report link"
              className="min-w-0 flex-1 text-xs rounded-md border border-(--border-subtle) bg-(--surface-raised) px-2.5 py-2 text-(--text-secondary)" />
            <Button size="sm" variant="outline" onClick={() => copy(url)}>{copied ? 'Copied' : 'Copy'}</Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-(--text-muted)">
              {share?.lastViewedAt
                ? <>Opened {share.views ?? 1} time{(share.views ?? 1) === 1 ? '' : 's'}, last {ago(share.lastViewedAt)}. Opening it yourself counts too.</>
                : 'Not opened yet.'}
            </p>
            <div className="flex items-center gap-3">
              <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline">Preview</a>
              <button type="button" onClick={turnOff} disabled={busy} className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline cursor-pointer disabled:opacity-50">Turn off</button>
            </div>
          </div>
        </>
      ) : (
        <Button size="sm" onClick={create} isLoading={busy} disabled={!lead.audit}>
          {lead.audit ? 'Create and copy link' : 'Run the check first'}
        </Button>
      )}
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </section>
  )
}
