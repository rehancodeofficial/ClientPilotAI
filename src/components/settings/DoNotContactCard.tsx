/** The workspace's do-not-contact list: unsubscribes, bounces, complaints, and manual adds. */
import { useEffect, useState } from 'react'
import { Card, CardHeader, CardTitle, CardContent, Button, Input } from '@/components/ui'
import { addDoNotContact, getDoNotContact, removeDoNotContact, type DoNotContactEntry } from '@/api/doNotContact'

const REASON: Record<DoNotContactEntry['reason'], string> = {
  unsubscribed: 'Unsubscribed',
  bounced: 'Bounced',
  complained: 'Marked as spam',
  manual: 'Added by you',
}

export function DoNotContactCard() {
  const [entries, setEntries] = useState<DoNotContactEntry[]>([])
  const [canRemove, setCanRemove] = useState(false)
  const [loading, setLoading] = useState(true)
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')

  const apply = (r: { entries: DoNotContactEntry[]; canRemove: boolean }) => { setEntries(r.entries); setCanRemove(r.canRemove) }

  useEffect(() => {
    getDoNotContact().then(apply).catch((e) => setError(e instanceof Error ? e.message : 'Could not load the list')).finally(() => setLoading(false))
  }, [])

  const add = async () => {
    if (!email.trim()) return
    setBusy('add'); setError(null)
    try { apply(await addDoNotContact(email.trim())); setEmail('') }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not add') }
    finally { setBusy(null) }
  }
  const remove = async (target: string) => {
    if (!confirm(`Allow emails to ${target} again?`)) return
    setBusy(target); setError(null)
    try { apply(await removeDoNotContact(target)) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not remove') }
    finally { setBusy(null) }
  }

  const shown = query ? entries.filter((x) => x.email.includes(query.toLowerCase())) : entries

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Do not contact</CardTitle>
        <p className="text-xs text-(--text-muted)">
          Emails to these addresses are blocked. People land here when they use the unsubscribe link in your emails, when an address bounces, or when someone marks you as spam.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex gap-2">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} placeholder="name@business.com" className="flex-1" aria-label="Email to block" />
          <Button variant="outline" size="sm" onClick={add} isLoading={busy === 'add'} disabled={!email.trim()}>Block</Button>
        </div>
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        {loading ? (
          <div className="h-16 rounded-lg bg-(--surface-raised) animate-pulse" />
        ) : entries.length === 0 ? (
          <p className="text-sm text-(--text-muted)">Nobody yet.</p>
        ) : (
          <>
            {entries.length > 8 && <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${entries.length} addresses`} aria-label="Search the list" />}
            <ul className="divide-y divide-(--border-subtle) max-h-80 overflow-y-auto">
              {shown.slice(0, 200).map((x) => (
                <li key={x.email} className="flex items-center gap-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm truncate">{x.email}</span>
                    <span className="block text-xs text-(--text-muted)">{REASON[x.reason] ?? x.reason} · {new Date(x.at).toLocaleDateString()}</span>
                  </span>
                  {canRemove && <Button variant="ghost" size="sm" onClick={() => remove(x.email)} isLoading={busy === x.email}>Remove</Button>}
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  )
}
