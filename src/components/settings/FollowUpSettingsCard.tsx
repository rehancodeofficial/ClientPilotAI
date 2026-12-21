/** Settings → Automatic follow-ups: on by default or not, and on which days. */
import { useEffect, useState } from 'react'
import { usePlan, hasFeature } from '@/lib/usePlan'
import { UpgradeNotice } from '@/components/ui/UpgradeNotice'
import { Card, CardHeader, CardTitle, CardContent, Button } from '@/components/ui'
import { saveSequenceSettings, useSequenceSettings, type SequenceSettings } from '@/api/sequences'

export function FollowUpSettingsCard() {
  const { settings, canEdit, loaded } = useSequenceSettings()
  const allowed = hasFeature(usePlan(), 'autoFollowUps')
  const [draft, setDraft] = useState<SequenceSettings>(settings)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => { setDraft(settings) }, [settings])

  const sorted = draft.days.every((d, i) => i === 0 || d > draft.days[i - 1])
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings)
  const setDay = (i: number, v: number) => setDraft({ ...draft, days: draft.days.map((d, j) => (j === i ? v : d)) })

  const save = async () => {
    setSaving(true); setMessage(null)
    try { await saveSequenceSettings(draft); setMessage({ ok: true, text: 'Saved. New emails will use these.' }) }
    catch (e) { setMessage({ ok: false, text: e instanceof Error ? e.message : 'Could not save' }) }
    finally { setSaving(false) }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Automatic follow-ups</CardTitle>
        <p className="text-sm text-(--text-secondary) mt-1">
          Most replies come after the second or third email. These go out as replies in the same thread and stop
          the moment the business answers, says no, or unsubscribes. They count toward your daily email limit.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {!allowed ? <UpgradeNotice title="Automatic follow-ups are not part of the Freelancer plan">Upgrade to send follow-ups automatically until the business replies.</UpgradeNotice> : !loaded ? <p className="text-sm text-(--text-muted)">Loading…</p> : (
          <>
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input type="checkbox" className="h-4 w-4 accent-(--primary)" checked={draft.enabled} disabled={!canEdit}
                onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} />
              Turn follow-ups on for every new email (you can still switch them off per email)
            </label>
            <div className="space-y-2">
              {draft.days.map((d, i) => (
                <div key={i} className="flex items-center gap-2 text-sm">
                  <span className="w-24 text-(--text-secondary)">Follow-up {i + 1}</span>
                  <input type="number" min={1} max={60} value={d} disabled={!canEdit}
                    onChange={(e) => setDay(i, Math.max(1, Math.min(60, Number(e.target.value) || 1)))}
                    className="w-20 rounded-md border border-(--border-subtle) bg-(--surface) px-2 py-1.5 text-sm" aria-label={`Days after the first email for follow-up ${i + 1}`} />
                  <span className="text-(--text-muted)">days after the first email</span>
                  {canEdit && draft.days.length > 1 && (
                    <button type="button" onClick={() => setDraft({ ...draft, days: draft.days.filter((_, j) => j !== i) })}
                      className="ml-auto text-xs text-(--text-muted) hover:text-red-600 cursor-pointer">Remove</button>
                  )}
                </div>
              ))}
              {canEdit && draft.days.length < 3 && (
                <button type="button" onClick={() => setDraft({ ...draft, days: [...draft.days, Math.min(60, (draft.days.at(-1) ?? 0) + 7)] })}
                  className="text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline cursor-pointer">+ Add a follow-up</button>
              )}
              {!sorted && <p className="text-xs text-red-600 dark:text-red-400">Each follow-up must come after the one before.</p>}
            </div>
            {canEdit ? (
              <Button size="sm" onClick={save} isLoading={saving} disabled={!dirty || !sorted}>Save</Button>
            ) : <p className="text-xs text-(--text-muted)">Only the workspace owner can change these.</p>}
            {message && <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'text-sm text-emerald-700 dark:text-emerald-400' : 'text-sm text-red-600 dark:text-red-400'}>{message.text}</p>}
          </>
        )}
      </CardContent>
    </Card>
  )
}
