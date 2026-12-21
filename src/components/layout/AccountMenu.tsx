import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTheme } from 'next-themes'
import { useAppStore } from '@/store/useAppStore'
import { apiGet } from '@/api/client'
import { cn } from '@/lib/utils'
import { Icon, type IconName } from './icons'

/**
 * Who is signed in, for pages outside the app (home, pricing…).
 * Inside /app the AuthGuard fills the store; out here the token alone is
 * known, so the account is read once from /auth/me.
 */
export function useSignedInUser() {
  const authToken = useAppStore((s) => s.authToken)
  const userEmail = useAppStore((s) => s.userEmail)
  const userRole = useAppStore((s) => s.userRole)
  const avatarUrl = useAppStore((s) => s.avatarUrl)
  const setUserEmail = useAppStore((s) => s.setUserEmail)
  const setUserRole = useAppStore((s) => s.setUserRole)
  const setAvatarUrl = useAppStore((s) => s.setAvatarUrl)
  const clearAuth = useAppStore((s) => s.clearAuth)

  useEffect(() => {
    if (!authToken || userEmail) return
    let alive = true
    apiGet<{ user: { email: string; role: 'admin' | 'user'; avatarUrl?: string | null } }>('/auth/me')
      .then((res) => {
        if (!alive || !res?.user) return
        setUserEmail(res.user.email)
        setUserRole(res.user.role || 'user')
        if (res.user.avatarUrl) setAvatarUrl(res.user.avatarUrl)
      })
      // Only a rejected token signs the visitor out; a network blip must not.
      .catch((err: unknown) => {
        if (alive && (err as { status?: number })?.status === 401) clearAuth()
      })
    return () => { alive = false }
  }, [authToken, userEmail, setUserEmail, setUserRole, setAvatarUrl, clearAuth])

  return { signedIn: !!authToken && !!userEmail, email: userEmail, role: userRole, avatarUrl }
}

export function useLogout() {
  const clearAuth = useAppStore((s) => s.clearAuth)
  const navigate = useNavigate()
  return async () => {
    try {
      let api = (import.meta.env.VITE_API_URL || '/api').trim()
      if (api.startsWith('http')) {
        if (api.endsWith('/')) api = api.slice(0, -1)
        if (!api.endsWith('/api')) api += '/api'
      } else if (!api.startsWith('/api')) {
        api = '/api'
      }
      await fetch(`${api}/auth/logout`, { method: 'POST' }).catch(() => {})
    } finally {
      clearAuth()
      navigate('/')
    }
  }
}

export function Avatar({ email, avatarUrl, className }: { email: string | null; avatarUrl: string | null; className?: string }) {
  const initials = (email ? email.replace(/[^a-zA-Z]/g, '') : 'AC').slice(0, 2).toUpperCase() || 'AC'
  return avatarUrl ? (
    <img src={avatarUrl} alt="" className={cn('rounded-full object-cover shrink-0 bg-(--surface-raised)', className)} />
  ) : (
    <span className={cn('rounded-full shrink-0 flex items-center justify-center bg-(--primary-soft) text-(--primary-deep) text-xs font-semibold', className)}>
      {initials}
    </span>
  )
}

/**
 * Avatar button with Dashboard / My profile / Log out. Used by the app header
 * and by the public navbar once someone is signed in.
 */
export function AccountMenu({ showName = false, showTheme = false }: { showName?: boolean; showTheme?: boolean }) {
  const { email, role, avatarUrl } = useSignedInUser()
  const logout = useLogout()
  const navigate = useNavigate()
  const location = useLocation()
  const { theme, resolvedTheme, setTheme } = useTheme()
  const isDark = resolvedTheme === 'dark' || theme === 'dark'
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const name = email ? email.split('@')[0] : 'Account'
  const dashboard = role === 'admin' ? '/admin' : '/app'

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  useEffect(() => { setOpen(false) }, [location.pathname])

  const go = (to: string) => { setOpen(false); navigate(to) }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        className="flex items-center gap-2 h-11 lg:h-10 pl-1 pr-1 lg:pr-2 rounded-full lg:rounded-md hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
      >
        <Avatar email={email} avatarUrl={avatarUrl} className="h-9 w-9 lg:h-8 lg:w-8" />
        {showName && (
          <span className="hidden xl:block text-left max-w-32">
            <span className="block text-sm font-medium text-(--text-primary) truncate leading-tight">{name}</span>
            <span className="block text-xs text-(--text-muted) leading-tight">{role === 'admin' ? 'Administrator' : 'Member'}</span>
          </span>
        )}
        <Icon name="chevronDown" size={16} className="hidden lg:block text-(--text-muted)" />
      </button>

      {open && (
        <div role="menu" className="absolute right-0 top-[calc(100%+6px)] w-64 rounded-lg border border-black/10 dark:border-white/10 bg-white dark:bg-[#121A15] text-[#0F1A14] dark:text-[#F1F7F3] shadow-lg py-1.5 z-1200">
          <div className="px-3 py-2.5 flex items-center gap-3 border-b border-black/5 dark:border-white/10 mb-1">
            <Avatar email={email} avatarUrl={avatarUrl} className="h-10 w-10" />
            <div className="min-w-0">
              <p className="text-sm font-medium truncate">{name}</p>
              <p className="text-xs opacity-60 truncate">{email}</p>
            </div>
          </div>
          <Item icon="dashboard" label="My dashboard" onClick={() => go(dashboard)} />
          {role !== 'admin' && (
            <>
              <Item icon="user" label="My profile" onClick={() => go('/app/profile')} />
              <Item icon="users" label="Workspace & team" onClick={() => go('/app/settings')} />
              <Item icon="card" label="Billing" onClick={() => go('/app/billing')} />
            </>
          )}
          {showTheme && (
            <Item icon={isDark ? 'sun' : 'moon'} label={isDark ? 'Light mode' : 'Dark mode'} onClick={() => setTheme(isDark ? 'light' : 'dark')} />
          )}
          <div className="my-1 h-px bg-black/5 dark:bg-white/10" />
          <Item icon="logout" label="Log out" onClick={() => { setOpen(false); logout() }} className="text-[#DC2626] dark:text-[#F87171]" />
        </div>
      )}
    </div>
  )
}

function Item({ icon, label, onClick, className }: { icon: IconName; label: string; onClick: () => void; className?: string }) {
  return (
    <button
      role="menuitem"
      onClick={onClick}
      className={cn('w-full flex items-center gap-3 px-3 h-11 text-sm hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer', className)}
    >
      <Icon name={icon} size={18} />
      {label}
    </button>
  )
}
