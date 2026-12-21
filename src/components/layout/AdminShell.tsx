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
    'flex items-center gap-2.5 h-9 px-3 rounded-md text-sm font-medium transition-colors',
    isActive ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white hover:bg-white/5',
  )

  return (
    <div className="min-h-dvh flex flex-col lg:flex-row bg-(--background)">
      {/* Sidebar (desktop) / top bar (mobile) */}
      <aside className="lg:w-60 lg:shrink-0 lg:h-dvh lg:sticky lg:top-0 bg-slate-950 text-slate-200 flex flex-col">
        <div className="flex items-center justify-between gap-3 px-4 h-14 border-b border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-violet-500 text-white"><Icon name="shield" size={15} /></span>
            <div className="leading-tight min-w-0">
              <p className="text-sm font-semibold text-white truncate">ClientPilot</p>
              <p className="text-[11px] uppercase tracking-wide text-violet-300">Admin console</p>
            </div>
          </div>
          <button onClick={() => void logout()} className="lg:hidden text-xs font-medium text-slate-400 hover:text-white cursor-pointer">Log out</button>
        </div>

        <nav aria-label="Admin" className="flex lg:flex-col gap-1 overflow-x-auto px-2 py-2 lg:py-3 [scrollbar-width:none]">
          {ADMIN_SECTIONS.map((s) => (
            <NavLink key={s.to} to={s.to} end={s.to === '/admin'} className={(a) => cn(link(a), 'shrink-0')}>
              <Icon name={s.icon} size={16} />
              {s.label}
            </NavLink>
          ))}
        </nav>

        <div className="hidden lg:block mt-auto border-t border-white/10 p-4 space-y-2">
          <p className="text-[11px] text-slate-500">Signed in as</p>
          <p className="text-sm text-slate-200 truncate" title={email ?? ''}>{email || 'Administrator'}</p>
          <button onClick={() => void logout()} className="flex items-center gap-2 text-sm text-slate-400 hover:text-white cursor-pointer">
            <Icon name="logout" size={15} /> Log out
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0">
        <Outlet />
      </main>
    </div>
  )
}
