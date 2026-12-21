/** Where the "Don't email me again" link in outreach emails leads. Public. */
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { confirmUnsubscribe, readUnsubscribeLink } from '@/api/doNotContact'
import { Button } from '@/components/ui'

export function UnsubscribePage() {
  const { payload = '', sig = '' } = useParams()
  const [info, setInfo] = useState<{ email: string; sender: string | null } | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'busy' | 'done' | 'error'>('loading')
  const [error, setError] = useState('')

  useEffect(() => {
    readUnsubscribeLink(payload, sig)
      .then((r) => { setInfo(r); setState('ready') })
      .catch((e) => { setError(e instanceof Error ? e.message : 'This link is not valid.'); setState('error') })
  }, [payload, sig])

  const confirm = async () => {
    setState('busy')
    try { await confirmUnsubscribe(payload, sig); setState('done') }
    catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.'); setState('error') }
  }

  const sender = info?.sender || 'this sender'
  return (
    <main className="min-h-screen flex items-center justify-center p-6 bg-(--background) text-(--text-primary)">
      <div className="w-full max-w-sm rounded-lg border border-(--border-subtle) bg-(--surface) p-6 text-center space-y-3">
        {state === 'loading' && <p className="text-sm text-(--text-muted)">Loading…</p>}
        {state === 'error' && <><p className="font-semibold">Link not valid</p><p className="text-sm text-(--text-secondary)">{error}</p></>}
        {(state === 'ready' || state === 'busy') && (
          <>
            <p className="font-semibold">Stop emails from {sender}?</p>
            <p className="text-sm text-(--text-secondary)">{info?.email} will not be emailed by {sender} again.</p>
            <Button onClick={confirm} isLoading={state === 'busy'} className="w-full">Yes, don't email me again</Button>
          </>
        )}
        {state === 'done' && (
          <>
            <p className="font-semibold">Done</p>
            <p className="text-sm text-(--text-secondary)">{info?.email} has been removed. You won't get further emails from {sender}.</p>
          </>
        )}
      </div>
    </main>
  )
}
