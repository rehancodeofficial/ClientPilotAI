/**
 * Settings → How leads are scored. Each criterion can be turned off or weighted
 * 0-10; a preview shows how the workspace's top businesses re-rank before saving.
 */
import { useEffect, useMemo, useState } from 'react'
import { usePlan, hasFeature } from '@/lib/usePlan'
import { UpgradeNotice } from '@/components/ui/UpgradeNotice'
import { Card, CardHeader, CardTitle, CardContent, Button } from '@/components/ui'
import { CRITERIA, DEFAULT_SCORING, explainScore, type ScoringConfig } from '@/lib/leadScore'
import { saveScoring, useScoring } from '@/api/scoring'
import { INDUSTRY_CATALOG } from '@/lib/industrySolutions'
import { useAppStore } from '@/store/useAppStore'
import { cn } from '@/lib/utils'

const same = (a: ScoringConfig, b: ScoringConfig) => JSON.stringify(a) === JSON.stringify(b)

export function ScoringCard() {
  const { scoring, canEdit } = useScoring()
  const allowed = hasFeature(usePlan(), 'customScoring')
  const leads = useAppStore((s) => s.leads)
  const [draft, setDraft] = useState<ScoringConfig>(scoring)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => { setDraft(scoring) }, [scoring])

  const dirty = !same(draft, scoring)
  const totalWeight = CRITERIA.reduce((n, c) => n + (draft.criteria[c.id].enabled ? draft.criteria[c.id].weight : 0), 0)

  // The five best businesses under the draft, with their score now → after.
  const preview = useMemo(() => leads
    .map((l) => ({ lead: l, now: l.score, next: explainScore(l, draft) }))
    .filter((x) => x.next.checked)
    .sort((a, b) => b.next.score - a.next.score)
    .slice(0, 5), [leads, draft])

  const setCriterion = (id: keyof ScoringConfig['criteria'], change: Partial<{ enabled: boolean; weight: number }>) =>
    setDraft((d) => ({ ...d, criteria: { ...d.criteria, [id]: { ...d.criteria[id], ...change } } }))
  const toggleCategory = (id: string) =>
    setDraft((d) => ({ ...d, priorityCategories: d.priorityCategories.includes(id) ? d.priorityCategories.filter((c) => c !== id) : [...d.priorityCategories, id] }))

  const save = async (config: ScoringConfig | null) => {
    setSaving(true); setMessage(null)
    try {
      await saveScoring(config)
      setMessage({ ok: true, text: config ? 'Saved. Every business has been re-scored.' : 'Back to the default criteria.' })
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : 'Could not save' })
    } finally { setSaving(false) }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>How leads are scored</CardTitle>
        <p className="text-sm text-(--text-secondary) mt-1">
          Every business gets a score from 0 to 100 from these points. Higher weight means it counts more.
          A point we could not check yet is left out instead of guessed.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {!allowed && (
          <UpgradeNotice title="Your own scoring criteria">
            On the Freelancer plan every business is scored with these default points. Upgrade to change the weights and priority types.
          </UpgradeNotice>
        )}
        <ul className="divide-y divide-(--border-subtle)">
          {CRITERIA.map((c) => {
            const s = draft.criteria[c.id]
            const share = s.enabled && totalWeight > 0 ? Math.round((100 * s.weight) / totalWeight) : 0
            return (
              <li key={c.id} className="py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <label className="flex items-start gap-2.5 min-w-0 flex-1 basis-56 cursor-pointer">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-(--primary)" checked={s.enabled} disabled={!canEdit}
                    onChange={(e) => setCriterion(c.id, { enabled: e.target.checked })} />
                  <span className="min-w-0">
                    <span className={cn('block text-sm font-medium', !s.enabled && 'text-(--text-muted) line-through')}>{c.label}</span>
                    <span className="block text-xs text-(--text-muted)">{c.help}</span>
                  </span>
                </label>
                <span className="flex items-center gap-2 ml-6.5 sm:ml-0">
                  <input type="range" min={0} max={10} step={1} value={s.weight} disabled={!canEdit || !s.enabled}
                    onChange={(e) => setCriterion(c.id, { weight: Number(e.target.value) })}
                    aria-label={`Weight for ${c.label}`} className="w-28 accent-(--primary)" />
                  <span className="w-6 text-sm font-semibold tabular-nums text-right">{s.weight}</span>
                  <span className="w-12 text-xs text-(--text-muted) tabular-nums text-right">{share}%</span>
                </span>
              </li>
            )
          })}
        </ul>

        {draft.criteria.priorityCategory.enabled && (
          <div>
            <p className="text-sm font-medium">Business types you target</p>
            <p className="text-xs text-(--text-muted) mb-2">Pick none to leave this point out.</p>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(INDUSTRY_CATALOG).map(([id, { label }]) => {
                const on = draft.priorityCategories.includes(id)
                return (
                  <button key={id} type="button" disabled={!canEdit} onClick={() => toggleCategory(id)} aria-pressed={on}
                    className={cn('rounded-md border px-2.5 py-1 text-xs capitalize cursor-pointer disabled:cursor-default',
                      on ? 'border-(--primary) bg-(--primary-soft) text-(--primary-deep) dark:text-(--primary) font-medium' : 'border-(--border-subtle) text-(--text-secondary) hover:bg-(--surface-raised)')}>
                    {label}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {preview.length > 0 && (
          <div className="rounded-lg bg-(--surface-raised) p-3">
            <p className="text-xs font-medium text-(--text-secondary) mb-1.5">{dirty ? 'Your top businesses with these changes' : 'Your top businesses'}</p>
            <ol className="space-y-1">
              {preview.map(({ lead, now, next }) => (
                <li key={lead.id} className="flex items-center justify-between gap-3 text-sm">
                  <span className="truncate">{lead.name}</span>
                  <span className="shrink-0 tabular-nums text-xs">
                    {dirty && now !== next.score && <span className="text-(--text-muted) line-through mr-1.5">{now}</span>}
                    <span className="font-semibold">{next.score}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}

        {canEdit ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => save(draft)} isLoading={saving} disabled={!dirty || totalWeight === 0}>Save criteria</Button>
            {dirty && <Button size="sm" variant="ghost" onClick={() => setDraft(scoring)}>Undo changes</Button>}
            {!same(scoring, DEFAULT_SCORING) && !dirty && (
              <Button size="sm" variant="ghost" onClick={() => { if (confirm('Go back to the default criteria?')) save(null) }}>Reset to defaults</Button>
            )}
            {totalWeight === 0 && <span className="text-xs text-red-600 dark:text-red-400">Turn on at least one point with a weight above 0.</span>}
          </div>
        ) : (
          <p className="text-xs text-(--text-muted)">Only the workspace owner can change these.</p>
        )}
        {message && <p role={message.ok ? 'status' : 'alert'} className={cn('text-sm', message.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400')}>{message.text}</p>}
      </CardContent>
    </Card>
  )
}
