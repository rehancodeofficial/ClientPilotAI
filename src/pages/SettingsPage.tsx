import { useEffect, useState } from 'react'
import { Card, CardHeader, CardTitle, CardContent, Badge, Button, Input, Label } from '@/components/ui'
import { Users, Mail, AlertTriangle, Building2, UserPlus, Trash2, Crown, Check } from 'lucide-react'
import {
  getWorkspace,
  getWorkspaceMembers,
  addWorkspaceMember,
  removeWorkspaceMember,
  updateWorkspace,
  type Workspace,
  type WorkspaceMember,
} from '@/api/profile'

/**
 * Workspace & team.
 *
 * Freelancer plans (free / starter) are one person. Agency plans (agency / pro /
 * enterprise) let the owner add teammates up to the plan's seat limit. Plans are
 * granted by a platform admin, so there is no plan switcher here.
 */
export function SettingsPage() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [isOwner, setIsOwner] = useState(false)
  const [members, setMembers] = useState<WorkspaceMember[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [name, setName] = useState('')
  const [savingName, setSavingName] = useState(false)
  const [nameSaved, setNameSaved] = useState(false)

  const [form, setForm] = useState({ fullName: '', email: '', password: '' })
  const [adding, setAdding] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)

  const load = async () => {
    const [ws, memberList] = await Promise.all([getWorkspace(), getWorkspaceMembers()])
    setWorkspace(ws.workspace)
    setIsOwner(ws.isOwner)
    setName(ws.workspace.name)
    setMembers(memberList)
  }

  useEffect(() => {
    let active = true
    load()
      .then(() => active && setError(null))
      .catch((err: unknown) => active && setError(err instanceof Error ? err.message : 'Could not load workspace.'))
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [])

  const isAgency = workspace?.accountType === 'agency'
  const seatLimit = workspace?.seatLimit ?? 1
  const seatsUsed = members.length
  const seatsFull = seatLimit !== null && seatsUsed >= seatLimit

  const handleRename = async () => {
    if (!name.trim() || name.trim() === workspace?.name) return
    setSavingName(true)
    try {
      const { workspace: updated } = await updateWorkspace({ name: name.trim() })
      setWorkspace((prev) => (prev ? { ...prev, name: updated.name } : prev))
      setNameSaved(true)
      setTimeout(() => setNameSaved(false), 2000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rename workspace.')
    } finally {
      setSavingName(false)
    }
  }

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)
    setAdding(true)
    try {
      const member = await addWorkspaceMember(form)
      setMembers((prev) => [...prev, member])
      setForm({ fullName: '', email: '', password: '' })
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not add member.')
    } finally {
      setAdding(false)
    }
  }

  const handleRemove = async (member: WorkspaceMember) => {
    if (!window.confirm(`Remove ${member.full_name || member.email}? Their account will be deleted. Leads stay in the workspace.`)) return
    setRemovingId(member.id)
    try {
      await removeWorkspaceMember(member.id)
      setMembers((prev) => prev.filter((m) => m.id !== member.id))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove member.')
    } finally {
      setRemovingId(null)
    }
  }

  const formatLastSeen = (iso: string | null): string => {
    if (!iso) return 'Never signed in'
    const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
    if (minutes < 1) return 'Just now'
    if (minutes < 60) return `${minutes}m ago`
    if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`
    return new Date(iso).toLocaleDateString()
  }

  const initialsOf = (m: WorkspaceMember) =>
    (m.full_name || m.email || '?')
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .map((p) => p[0])
      .join('')
      .substring(0, 2)
      .toUpperCase()

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto w-full space-y-6 text-(--text-primary)">
      <div>
        <h1 className="text-2xl font-heading font-extrabold tracking-tight">Workspace & Team</h1>
        <p className="text-sm text-(--text-secondary) mt-1">
          {isAgency
            ? 'Your agency workspace. Add teammates up to your plan’s seat limit.'
            : 'Your freelancer workspace — one person, one account.'}
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2 p-4 rounded-xl bg-rose-500/10 text-sm text-(--danger)">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Users className="h-4 w-4 text-(--primary)" />
                Team members
                {!loading && (
                  <span className="ml-auto text-xs font-normal text-(--text-muted)">
                    {seatsUsed} / {seatLimit === null ? '∞' : seatLimit} seats
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="space-y-2 mt-2">
                  <div className="h-14 w-full rounded-lg bg-(--surface-raised) animate-pulse" />
                  <div className="h-14 w-full rounded-lg bg-(--surface-raised) animate-pulse" />
                </div>
              ) : (
                <div className="divide-y divide-black/5 dark:divide-white/5 mt-2">
                  {members.map((member) => (
                    <div key={member.id} className="flex items-center justify-between py-3 gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-9 w-9 rounded-full clay-inset flex items-center justify-center shrink-0 text-xs font-bold">
                          {initialsOf(member)}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold flex items-center gap-1.5">
                            <span className="truncate">{member.full_name || 'Unnamed member'}</span>
                            {member.is_owner && <Crown className="h-3.5 w-3.5 text-amber-500 shrink-0" />}
                          </p>
                          <p className="text-xs text-(--text-muted) flex items-center gap-1.5 min-w-0">
                            <Mail className="h-3 w-3 shrink-0" />
                            <span className="truncate">{member.email || '—'}</span>
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right">
                          <Badge variant={member.is_owner ? 'default' : 'secondary'} className="uppercase text-[10px]">
                            {member.is_owner ? 'Owner' : 'Member'}
                          </Badge>
                          <p className="text-[10px] text-(--text-muted) mt-1">{formatLastSeen(member.last_sign_in_at)}</p>
                        </div>
                        {isOwner && !member.is_owner && (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Remove ${member.full_name || member.email}`}
                            isLoading={removingId === member.id}
                            onClick={() => handleRemove(member)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {!loading && isOwner && isAgency && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <UserPlus className="h-4 w-4 text-(--primary)" />
                  Add a teammate
                </CardTitle>
              </CardHeader>
              <CardContent>
                {seatsFull ? (
                  <p className="text-sm text-(--text-secondary) mt-2">
                    All {seatLimit} seats are in use. Remove a member or contact us to upgrade your plan.
                  </p>
                ) : (
                  <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-2">
                    <div className="space-y-1">
                      <Label htmlFor="tm-name">Name</Label>
                      <Input
                        id="tm-name"
                        required
                        value={form.fullName}
                        onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="tm-email">Email</Label>
                      <Input
                        id="tm-email"
                        type="email"
                        required
                        value={form.email}
                        onChange={(e) => setForm({ ...form, email: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="tm-pass">Temporary password</Label>
                      <Input
                        id="tm-pass"
                        type="text"
                        minLength={8}
                        required
                        autoComplete="new-password"
                        value={form.password}
                        onChange={(e) => setForm({ ...form, password: e.target.value })}
                      />
                    </div>
                    <div className="sm:col-span-3 flex items-center justify-between gap-3">
                      <p className="text-xs text-(--text-muted)">
                        Share the password with them; they can change it from their profile.
                      </p>
                      <Button type="submit" isLoading={adding} className="gap-2">
                        <UserPlus className="h-4 w-4" /> Add member
                      </Button>
                    </div>
                    {formError && <p className="sm:col-span-3 text-xs text-(--danger)">{formError}</p>}
                  </form>
                )}
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Building2 className="h-4 w-4 text-(--primary)" />
                Workspace
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 mt-2">
              <div className="space-y-1">
                <Label htmlFor="ws-name">Name</Label>
                <div className="flex gap-2">
                  <Input
                    id="ws-name"
                    value={name}
                    disabled={!isOwner || loading}
                    onChange={(e) => setName(e.target.value)}
                  />
                  {isOwner && (
                    <Button
                      variant="outline"
                      size="icon"
                      aria-label="Save name"
                      isLoading={savingName}
                      disabled={!name.trim() || name.trim() === workspace?.name}
                      onClick={handleRename}
                    >
                      <Check className={nameSaved ? 'h-4 w-4 text-(--success)' : 'h-4 w-4'} />
                    </Button>
                  )}
                </div>
              </div>
              <Row label="Account type" value={loading ? '—' : isAgency ? 'Agency' : 'Freelancer'} />
              <Row label="Plan" value={loading ? '—' : <span className="capitalize">{workspace?.plan ?? 'free'}</span>} />
              <Row label="Seats" value={loading ? '—' : seatLimit === null ? 'Unlimited' : String(seatLimit)} />
              <p className="text-xs text-(--text-muted) pt-1">
                {isAgency
                  ? 'Need more seats? '
                  : 'Building a team? '}
                <a href="/about#contact" className="text-(--primary) font-semibold hover:underline">
                  Contact us to change plan
                </a>
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm text-(--text-secondary)">{label}</span>
      <span className="text-sm font-semibold truncate">{value}</span>
    </div>
  )
}
