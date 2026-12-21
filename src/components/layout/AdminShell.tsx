/**
 * The administrator console: its own layout, separate from the workspace app.
 * Admins land here (/admin) instead of the user dashboard, and the user app's
 * sidebar, search and workspace features are not shown.
 */
import { NavLink, Outlet } from 'react-router-dom'
import { useAppStore } from '@/store/useAppStore'
import { cn } from '@/lib/utils'
import { Icon, type IconName } from './icons'
import { useLogout } from './AccountMenu'

export const ADMIN_SECTIONS = [
  { to: '/admin', label: 'Overview', icon: 'dashboard' },
  { to: '/admin/users', label: 'Users & plans', icon: 'users' },
  { to: '/admin/businesses', label: 'Businesses', icon: 'map' },
  { to: '/admin/emails', label: 'Emails', icon: 'send' },
  { to: '/admin/proposals', label: 'Proposals', icon: 'file' },
] as const satisfies ReadonlyArray<{ to: string; label: string; icon: IconName }>

export function AdminShell() {
  const email = useAppStore((s) => s.userEmail)
  const logout = useLogout()

  const link = ({ isActive }: { isActive: boolean }) => cn(
    'relative flex items-center gap-2.5 h-10 px-3 rounded-lg text-sm font-medium transition-all',
    isActive
      ? 'bg-gradient-to-r from-violet-600/90 to-fuchsia-600/70 text-white shadow-lg shadow-violet-900/40'
      : 'text-slate-400 hover:text-white hover:bg-white/5',
  )

  return (
    <div className="min-h-dvh flex flex-col lg:flex-row bg-(--background)">
      {/* Sidebar (desktop) / top bar (mobile) */}
      <aside className="relative overflow-hidden lg:w-64 lg:shrink-0 lg:h-dvh lg:sticky lg:top-0 bg-slate-950 text-slate-200 flex flex-col">
        <div aria-hidden className="pointer-events-none absolute -left-20 -top-24 h-64 w-64 rounded-full bg-violet-700/25 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-32 -right-24 h-72 w-72 rounded-full bg-fuchsia-600/15 blur-3xl" />
        <div className="relative flex items-center justify-between gap-3 px-4 h-16 border-b border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white shadow-lg shadow-violet-900/50"><Icon name="shield" size={17} /></span>
            <div className="leading-tight min-w-0">
              <p className="text-sm font-semibold text-white truncate">ClientPilot</p>
              <p className="text-[11px] uppercase tracking-wide text-violet-300">Admin console</p>
            </div>
          </div>
          <button onClick={() => void logout()} className="lg:hidden text-xs font-medium text-slate-400 hover:text-white cursor-pointer">Log out</button>
        </div>

        <p className="relative hidden lg:block px-5 pt-5 pb-1 text-[10px] font-semibold uppercase tracking-widest text-slate-500">Manage</p>
        <nav aria-label="Admin" className="relative flex lg:flex-col gap-1 overflow-x-auto px-2 lg:px-3 py-2 [scrollbar-width:none]">
          {ADMIN_SECTIONS.map((s) => (
            <NavLink key={s.to} to={s.to} end={s.to === '/admin'} className={(a) => cn(link(a), 'shrink-0')}>
              <Icon name={s.icon} size={16} />
              {s.label}
            </NavLink>
          ))}
        </nav>

        <div className="relative hidden lg:block mt-auto p-3">
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-fuchsia-500 text-sm font-semibold text-white">
                {(email || 'A').charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="text-sm text-slate-100 truncate" title={email ?? ''}>{email || 'Administrator'}</p>
                <p className="text-[11px] text-violet-300">Administrator</p>
              </div>
            </div>
            <button onClick={() => void logout()} className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer">
              <Icon name="logout" size={14} /> Log out
            </button>
          </div>
        </div>
      </aside>

      <main className="flex-1 min-w-0">
        <Outlet />
      </main>
    </div>
  )
}
