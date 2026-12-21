/** Notes on a business: calls, what the owner said, anything the team should know. */
import { useState } from 'react'
import type { Lead } from '@/types'
import { Button, Textarea } from '@/components/ui'
import { addNote, deleteNote } from '@/api/projects'
import { useAppStore } from '@/store/useAppStore'

export function NotesBox({ lead }: { lead: Lead }) {
  const updateLeadStore = useAppStore((s) => s.updateLead)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const notes = lead.notes ?? []
  const shown = showAll ? notes : notes.slice(0, 3)

  const save = async () => {
    if (!text.trim()) return
    setBusy('add'); setError(null)
    try { updateLeadStore(lead.id, { notes: await addNote(lead.id, text.trim()) }); setText('') }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save the note') }
    finally { setBusy(null) }
  }
  const remove = async (id: string) => {
    if (!confirm('Delete this note?')) return
    setBusy(id); setError(null)
    try { updateLeadStore(lead.id, { notes: await deleteNote(lead.id, id) }) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not delete the note') }
    finally { setBusy(null) }
  }

  return (
    <section className="rounded-lg border border-(--border-subtle) bg-(--surface) p-4 space-y-3">
      <p className="text-sm font-semibold text-(--text-primary)">Notes</p>
      <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Spoke to the owner, call back after Eid about online orders" className="text-sm min-h-16" aria-label="New note"
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save() } }} />
      <Button size="sm" onClick={save} isLoading={busy === 'add'} disabled={!text.trim()}>Add note</Button>
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      {notes.length > 0 && (
        <ul className="space-y-2">
          {shown.map((n) => (
            <li key={n.id} className="rounded-md bg-(--surface-raised) px-3 py-2">
              <p className="text-sm text-(--text-primary) whitespace-pre-wrap break-words">{n.text}</p>
              <div className="mt-1 flex items-center justify-between gap-2 text-xs text-(--text-muted)">
                <span>{[n.by, new Date(n.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })].filter(Boolean).join(' · ')}</span>
                <button type="button" onClick={() => remove(n.id)} disabled={busy === n.id} className="hover:text-red-600 cursor-pointer">Delete</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {notes.length > 3 && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="text-xs font-medium text-(--primary-deep) dark:text-(--primary) hover:underline cursor-pointer">
          {showAll ? 'Show fewer' : `Show all ${notes.length} notes`}
        </button>
      )}
    </section>
  )
}
