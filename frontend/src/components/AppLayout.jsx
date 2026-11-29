import { useState } from 'react'
import {
  Award,
  BookOpenCheck,
  CalendarDays,
  ChevronDown,
  ClipboardList,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  UserRound,
  X,
} from 'lucide-react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { getApiError } from '../api/client'
import { useAuth } from '../context/useAuth'

const navigationByRole = {
  student: [
    { to: '/student', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/student/exams', label: 'My exams', icon: BookOpenCheck },
    { to: '/student/schedule', label: 'Exam schedule', icon: CalendarDays },
    { to: '/student/performance', label: 'My performance', icon: Award },
    { to: '/student/results', label: 'Results', icon: ClipboardList },
    { to: '/student/profile', label: 'My profile', icon: UserRound },
  ],
  teacher: [
    { to: '/teacher', label: 'Overview', icon: LayoutDashboard, end: true },
    { to: '/teacher/exams/new', label: 'Create exam', icon: BookOpenCheck },
  ],
  admin: [{ to: '/admin', label: 'Administration', icon: ShieldCheck, end: true }],
}

const roleLabel = {
  student: 'Student account',
  teacher: 'Teacher account',
  admin: 'Administrator',
}

export function AppLayout() {
  const { user, signOut } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const navigate = useNavigate()
  const navigation = navigationByRole[user.role] || navigationByRole.student

  const handleSignOut = async () => {
    try {
      await signOut()
      navigate('/login', { replace: true })
    } catch (error) {
      navigate('/login', { replace: true, state: { logoutError: getApiError(error, 'Could not confirm sign out with the server.') } })
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {menuOpen && (
        <button
          aria-label="Close navigation"
          className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden"
          onClick={() => setMenuOpen(false)}
          type="button"
        />
      )}
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col overflow-y-auto bg-primary px-5 py-6 text-white transition-transform lg:translate-x-0 ${menuOpen ? 'translate-x-0' : '-translate-x-full'}`} id="workspace-navigation">
        <Link className="flex items-center gap-3 px-2" onClick={() => setMenuOpen(false)} to="/dashboard">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-500 shadow-lg shadow-indigo-950/40">
            <GraduationCap className="h-6 w-6" />
          </span>
          <span>
            <span className="block font-serif text-lg font-bold tracking-tight">ExamPortal</span>
            <span className="block text-[11px] text-slate-400">Learning, measured.</span>
          </span>
        </Link>

        <div className="mt-10 px-3 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">Workspace</div>
        <nav className="mt-3 space-y-1">
          {navigation.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition ${isActive ? 'bg-indigo-500 text-white shadow-lg shadow-indigo-950/30' : 'text-slate-300 hover:bg-white/5 hover:text-white'}`}
              end={end}
              key={to}
              onClick={() => setMenuOpen(false)}
              to={to}
            >
              <Icon className="h-[18px] w-[18px]" />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto rounded-2xl border border-white/10 bg-white/[0.04] p-4">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-indigo-500/20 text-xs font-bold text-indigo-200">
              {user.name?.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{user.name}</p>
              <p className="mt-0.5 truncate text-xs text-slate-400">{roleLabel[user.role] || user.role}</p>
            </div>
          </div>
          <button className="mt-4 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs font-medium text-slate-300 hover:bg-white/5 hover:text-white" onClick={handleSignOut} type="button">
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      </aside>

      <div className="lg:pl-72">
        <header className="sticky top-0 z-20 flex h-[72px] items-center justify-between border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-xl sm:px-7 lg:px-10">
          <div className="flex items-center gap-3">
            <button aria-label="Open navigation" aria-controls="workspace-navigation" aria-expanded={menuOpen} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setMenuOpen(true)} type="button">
              <Menu className="h-5 w-5" />
            </button>
            <span className="hidden text-sm font-medium text-slate-500 sm:inline">Your examination workspace</span>
            <span className="text-sm font-semibold text-slate-800 sm:hidden">ExamPortal</span>
          </div>
          <div className="relative">
            <button aria-expanded={profileOpen} aria-haspopup="menu" aria-label={`${profileOpen ? 'Close' : 'Open'} profile menu`} className="flex items-center gap-2 rounded-xl p-1.5 pr-2 text-left hover:bg-slate-50" onClick={() => setProfileOpen(!profileOpen)} type="button">
              <span className="grid h-9 w-9 place-items-center rounded-full bg-indigo-100 text-sm font-bold text-indigo-700">{user.name?.slice(0, 1).toUpperCase()}</span>
              <span className="hidden max-w-36 truncate text-sm font-semibold text-slate-700 sm:block">{user.name}</span>
              {profileOpen ? <X className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
            </button>
            {profileOpen && (
              <div className="absolute right-0 top-12 w-56 rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
                <p className="truncate text-sm font-semibold text-slate-900">{user.name}</p>
                <p className="truncate text-xs text-slate-500">{user.email}</p>
                <button className="mt-3 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-slate-600 hover:bg-slate-50" onClick={handleSignOut} type="button">
                  <LogOut className="h-4 w-4" /> Sign out
                </button>
              </div>
            )}
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1440px] px-4 py-7 sm:px-7 sm:py-9 lg:px-10">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
