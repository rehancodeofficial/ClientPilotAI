/**
 * The technical website report from the backend audit engine.
 *
 * Everything shown is something the engine observed on the live site (or that
 * Google Lighthouse measured): scores per area, every problem with what was
 * found and how to fix it, and what already works. Checks that could not be
 * run are shown as "Not checked", never as passed or failed.
 */
import { useMemo, useState } from 'react'
import type {
  WebsiteAuditCategoryId,
  WebsiteAuditIssue,
  WebsiteAuditReport,
  WebsiteGrade,
  WebsiteIssueSeverity,
} from '@/types'
import { cn } from '@/lib/utils'

// ─── Presentation ─────────────────────────────────────────────────────────────

const scoreColor = (score: number): string => {
  if (score >= 85) return '#16A34A'
  if (score >= 65) return '#65A30D'
  if (score >= 45) return '#D97706'
  return '#DC2626'
}

const GRADE_WORD: Record<WebsiteGrade, string> = {
  'A+': 'Excellent',
  A: 'Good',
  B: 'Fair',
  C: 'Needs work',
  D: 'Poor',
  F: 'Very poor',
}

const SEVERITY: Record<WebsiteIssueSeverity, { label: string; chip: string; bar: string }> = {
  critical: { label: 'Critical', chip: 'bg-red-500/10 text-red-600 dark:text-red-400', bar: 'bg-red-500' },
  high: { label: 'High', chip: 'bg-orange-500/10 text-orange-600 dark:text-orange-400', bar: 'bg-orange-500' },
  medium: { label: 'Medium', chip: 'bg-amber-500/10 text-amber-700 dark:text-amber-400', bar: 'bg-amber-500' },
  low: { label: 'Low', chip: 'bg-(--surface-raised) text-(--text-secondary)', bar: 'bg-zinc-400' },
}

const CATEGORY_SHORT: Record<WebsiteAuditCategoryId, string> = {
  design: 'Design & UX',
  mobile: 'Mobile',
  performance: 'Speed',
  security: 'Security',
  seo: 'SEO',
  content: 'Content',
  conversion: 'Enquiries',
  accessibility: 'Accessibility',
}

const sec = (ms: number | null | undefined) => (ms == null ? '—' : ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`)
const kb = (bytes: number | null) => (bytes == null ? '—' : bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`)

function Label({ children }: { children: React.ReactNode }) {
  return <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-(--text-muted)">{children}</p>
}

function Ring({ score, size = 88, stroke = 8 }: { score: number; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const color = scoreColor(score)
  return (
    <svg width={size} height={size} className="-rotate-90 shrink-0" aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-(--surface-raised)" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c - (score / 100) * c}
        style={{ transition: 'stroke-dashoffset .8s ease-out' }}
      />
    </svg>
  )
}

// ─── Issue row ────────────────────────────────────────────────────────────────

function IssueRow({ issue }: { issue: WebsiteAuditIssue }) {
  const [open, setOpen] = useState(false)
  const s = SEVERITY[issue.severity]
  return (
    <li className="relative rounded-md border border-(--border-subtle) bg-(--surface) overflow-hidden">
      <span className={cn('absolute left-0 inset-y-0 w-1', s.bar)} aria-hidden />
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-start gap-3 pl-4 pr-3 py-3 text-left hover:bg-(--surface-raised)/60 transition-colors cursor-pointer"
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-medium text-(--text-primary)">{issue.title}</span>
            <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase', s.chip)}>{s.label}</span>
          </span>
          {!open && <span className="mt-0.5 block text-xs text-(--text-muted) line-clamp-1">{issue.detail}</span>}
        </span>
        <svg viewBox="0 0 24 24" className={cn('h-4 w-4 mt-0.5 shrink-0 text-(--text-muted) transition-transform', open && 'rotate-180')} fill="none" stroke="currentColor" strokeWidth={2}>
          <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div className="pl-4 pr-3 pb-3 grid gap-3 sm:grid-cols-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-(--text-muted)">What we found</p>
            <p className="mt-1 text-[13px] leading-relaxed text-(--text-secondary)">{issue.detail}</p>
          </div>
          <div className="rounded-md bg-(--primary-soft) p-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-(--primary-deep) dark:text-(--primary)">How to fix it</p>
            <p className="mt-1 text-[13px] leading-relaxed text-(--text-primary)">{issue.recommendation}</p>
          </div>
        </div>
      )}
    </li>
  )
}

// ─── Main report ──────────────────────────────────────────────────────────────

export function WebsiteAuditReportView({ report }: { report: WebsiteAuditReport }) {
  const [filter, setFilter] = useState<WebsiteAuditCategoryId | 'all'>('all')
  const [showAll, setShowAll] = useState(false)

  const issuesByCategory = useMemo(() => {
    const m = new Map<WebsiteAuditCategoryId, number>()
    for (const i of report.issues) m.set(i.category, (m.get(i.category) ?? 0) + 1)
    return m
  }, [report.issues])

  if (report.blocked) {
    return (
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4">
        <p className="text-sm font-semibold text-amber-700 dark:text-amber-400">The website is online, but protected</p>
        <p className="mt-1 text-sm text-(--text-secondary)">{report.verdict}</p>
        <a href={report.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline">
          Open the website
        </a>
      </div>
    )
  }

  if (!report.reachable) {
    return (
      <div className="rounded-lg border border-red-500/25 bg-red-500/5 p-4">
        <p className="text-sm font-semibold text-red-600 dark:text-red-400">The website does not load</p>
        <p className="mt-1 text-sm text-(--text-secondary)">{report.verdict}</p>
        {report.failureReason && (
          <p className="mt-2 font-mono text-xs text-(--text-muted) break-all">
            {report.url} — {report.failureReason}
          </p>
        )}
      </div>
    )
  }

  const filtered = filter === 'all' ? report.issues : report.issues.filter((i) => i.category === filter)
  const visible = showAll ? filtered : filtered.slice(0, 8)
  const counts = (['critical', 'high', 'medium', 'low'] as WebsiteIssueSeverity[]).map((sv) => ({
    sv,
    n: report.issues.filter((i) => i.severity === sv).length,
  }))
  const lh = report.lighthouse
  const cert = report.certificate
  const color = scoreColor(report.score)

  return (
    <div className="space-y-6">
      {/* Headline */}
      <div className="flex items-center gap-4">
        <div className="relative">
          <Ring score={report.score} />
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-2xl font-bold leading-none" style={{ color }}>{report.score}</span>
            <span className="text-[10px] text-(--text-muted)">of 100</span>
          </div>
        </div>
        <div className="min-w-0">
          <p className="text-base font-semibold text-(--text-primary)">
            Grade {report.grade} · <span style={{ color }}>{GRADE_WORD[report.grade]}</span>
          </p>
          <p className="mt-0.5 text-sm text-(--text-secondary) leading-snug">{report.verdict}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {counts.filter((c) => c.n > 0).map(({ sv, n }) => (
              <span key={sv} className={cn('rounded px-1.5 py-0.5 text-[11px] font-medium', SEVERITY[sv].chip)}>
                {n} {SEVERITY[sv].label.toLowerCase()}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* What was checked, and any limits */}
      <div className="space-y-2 text-xs">
        <p className="text-(--text-muted) break-all">
          Checked{' '}
          {report.finalUrl ? (
            <a href={report.finalUrl} target="_blank" rel="noreferrer noopener" className="font-medium text-(--primary-deep) dark:text-(--primary) hover:underline">
              {report.finalUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}
            </a>
          ) : report.url}{' '}
          on {new Date(report.checkedAt).toLocaleString()}
        </p>
        {report.redirectedFrom && (
          <p className="rounded-md bg-(--surface-raised) px-3 py-2 text-(--text-secondary)">
            {report.redirectedFrom.replace(/^https?:\/\//, '').replace(/\/$/, '')} only forwards visitors here with a script, so
            this site was audited instead.
          </p>
        )}
        {report.clientRendered && !lh && (
          <p className="rounded-md bg-amber-500/10 px-3 py-2 text-amber-800 dark:text-amber-300">
            This site builds its pages with JavaScript, so its text, contact options and layout could not be read. Those
            areas are marked “Not checked” rather than guessed.
          </p>
        )}
      </div>

      {/* Google Lighthouse */}
      {lh ? (
        <div>
          <Label>Google Lighthouse · on a phone</Label>
          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <div className="space-y-3">
              <div className="grid grid-cols-4 gap-2">
                {([
                  ['Speed', lh.scores.performance],
                  ['Access.', lh.scores.accessibility],
                  ['Practices', lh.scores.bestPractices],
                  ['SEO', lh.scores.seo],
                ] as const).map(([label, v]) => (
                  <div key={label} className="flex flex-col items-center gap-1 rounded-md border border-(--border-subtle) py-2.5">
                    <div className="relative">
                      <Ring score={v ?? 0} size={44} stroke={4} />
                      <span className="absolute inset-0 flex items-center justify-center text-xs font-semibold" style={{ color: v == null ? undefined : scoreColor(v) }}>
                        {v ?? '—'}
                      </span>
                    </div>
                    <span className="text-[11px] text-(--text-muted)">{label}</span>
                  </div>
                ))}
              </div>
              <dl className="grid grid-cols-3 gap-2 text-center">
                {([
                  ['Main content shows', sec(lh.metrics.lcpMs), lh.metrics.lcpMs != null && lh.metrics.lcpMs > 4000],
                  ['Page frozen for', sec(lh.metrics.tbtMs), lh.metrics.tbtMs != null && lh.metrics.tbtMs > 600],
                  ['Layout jumps', lh.metrics.cls == null ? '—' : lh.metrics.cls.toFixed(2), lh.metrics.cls != null && lh.metrics.cls > 0.25],
                ] as const).map(([k, v, bad]) => (
                  <div key={k} className="rounded-md bg-(--surface-raised) px-2 py-2">
                    <dt className="text-[11px] text-(--text-muted)">{k}</dt>
                    <dd className={cn('text-sm font-semibold', bad ? 'text-red-600 dark:text-red-400' : 'text-(--text-primary)')}>{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
            {lh.screenshot && (
              <img
                src={lh.screenshot}
                alt="How the homepage looks on a phone"
                className="hidden sm:block w-28 rounded-md border border-(--border-subtle) object-cover object-top"
              />
            )}
          </div>
        </div>
      ) : (
        <p className="rounded-md bg-(--surface-raised) px-3 py-2 text-xs text-(--text-muted)">
          Google’s phone speed test (Lighthouse) did not run for this audit. Speed below comes from our own fetch of the page.
        </p>
      )}

      {/* Areas */}
      <div>
        <Label>Scores by area</Label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {report.categories.map((c) => {
            const checked = c.checksTotal > 0
            const active = filter === c.category
            return (
              <button
                key={c.category}
                type="button"
                disabled={!checked}
                onClick={() => setFilter(active ? 'all' : c.category)}
                className={cn(
                  'text-left rounded-md border px-3 py-2.5 transition-colors',
                  active ? 'border-(--primary) bg-(--primary-soft)' : 'border-(--border-subtle) bg-(--surface)',
                  checked ? 'hover:border-(--text-muted) cursor-pointer' : 'opacity-70 cursor-default'
                )}
              >
                <span className="block text-xs text-(--text-muted) truncate">{CATEGORY_SHORT[c.category] ?? c.label}</span>
                {checked ? (
                  <>
                    <span className="block text-lg font-semibold leading-tight" style={{ color: scoreColor(c.score) }}>
                      {c.score}
                    </span>
                    <span className="mt-1 block h-1 rounded-full bg-(--surface-raised) overflow-hidden">
                      <span className="block h-full rounded-full" style={{ width: `${c.score}%`, background: scoreColor(c.score) }} />
                    </span>
                    <span className="mt-1 block text-[11px] text-(--text-muted)">
                      {c.checksPassed}/{c.checksTotal} passed
                    </span>
                  </>
                ) : (
                  <span className="block text-sm font-medium text-(--text-muted) mt-1">Not checked</span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* Security facts */}
      <div>
        <Label>Security</Label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
          <div className="rounded-md border border-(--border-subtle) px-3 py-2.5">
            <p className="text-xs text-(--text-muted)">Connection</p>
            <p className="font-medium text-(--text-primary)">
              {report.checks.isHttps ? 'HTTPS (encrypted)' : 'Plain HTTP — browsers show “Not secure”'}
            </p>
          </div>
          <div className="rounded-md border border-(--border-subtle) px-3 py-2.5">
            <p className="text-xs text-(--text-muted)">SSL certificate</p>
            <p className="font-medium text-(--text-primary)">
              {!cert
                ? report.checks.isHttps ? 'Could not be read' : 'None'
                : !cert.valid
                  ? <span className="text-red-600 dark:text-red-400">Not trusted ({cert.error})</span>
                  : <>Valid{cert.daysLeft != null && <>, {cert.daysLeft} days left</>}{cert.issuer && <span className="text-(--text-muted) font-normal"> · {cert.issuer}</span>}</>}
            </p>
          </div>
        </div>
      </div>

      {/* Problems */}
      <div>
        <div className="flex items-center justify-between gap-2">
          <Label>
            Problems found ({filtered.length}
            {filter !== 'all' && ` in ${CATEGORY_SHORT[filter]}`})
          </Label>
          {filter !== 'all' && (
            <button type="button" onClick={() => setFilter('all')} className="mb-2 text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline cursor-pointer">
              Show all
            </button>
          )}
        </div>
        <div className="-mx-1 mb-2 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
          {(['all', ...report.categories.map((c) => c.category).filter((c) => issuesByCategory.has(c))] as const).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1 text-xs transition-colors cursor-pointer',
                filter === id
                  ? 'border-(--primary) bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary) font-medium'
                  : 'border-(--border-subtle) text-(--text-secondary) hover:border-(--text-muted)'
              )}
            >
              {id === 'all' ? `All ${report.issues.length}` : `${CATEGORY_SHORT[id]} ${issuesByCategory.get(id)}`}
            </button>
          ))}
        </div>
        {filtered.length === 0 ? (
          <p className="rounded-md bg-emerald-500/10 px-3 py-3 text-sm text-emerald-700 dark:text-emerald-400">
            No problems found {filter === 'all' ? 'in the checks we ran.' : 'in this area.'}
          </p>
        ) : (
          <ul className="space-y-1.5">
            {visible.map((issue) => <IssueRow key={issue.id} issue={issue} />)}
          </ul>
        )}
        {filtered.length > 8 && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="mt-2 w-full rounded-md border border-dashed border-(--border) py-2 text-xs font-medium text-(--text-secondary) hover:bg-(--surface-raised) cursor-pointer"
          >
            {showAll ? 'Show fewer' : `Show all ${filtered.length}`}
          </button>
        )}
      </div>

      {/* Working */}
      {report.strengths.length > 0 && (
        <div>
          <Label>Already working ({report.strengths.length})</Label>
          <ul className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
            {report.strengths.map((s, i) => (
              <li key={`${s}-${i}`} className="flex items-start gap-2 text-[13px] text-(--text-secondary)">
                <svg viewBox="0 0 24 24" className="h-4 w-4 mt-0.5 shrink-0 text-emerald-600" fill="none" stroke="currentColor" strokeWidth={2.5}>
                  <path d="M5 12l5 5L20 7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {s}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Measured */}
      <div>
        <Label>Measured by our check</Label>
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            ['Server reply', sec(report.metrics.ttfbMs)],
            ['Page download', sec(report.metrics.loadMs)],
            ['Page size', kb(report.metrics.htmlBytes)],
            ['Words', report.clientRendered ? '—' : String(report.metrics.wordCount)],
            ['Images with alt text', report.metrics.imageCount ? `${report.metrics.imagesWithAlt} of ${report.metrics.imageCount}` : '—'],
            ['Scripts', `${report.metrics.scriptCount} (${report.metrics.blockingScriptCount} blocking)`],
            ['Social profiles', String(report.metrics.socialLinks.length)],
            ['Built with', report.technologies.slice(0, 2).join(', ') || '—'],
          ].map(([k, v]) => (
            <div key={k} className="rounded-md bg-(--surface-raised) px-3 py-2">
              <dt className="text-[11px] text-(--text-muted)">{k}</dt>
              <dd className="text-sm font-medium text-(--text-primary) truncate">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  )
}
