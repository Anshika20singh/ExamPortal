import { ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'

export function StatCard({ label, value, note, icon: Icon, tone = 'indigo' }) {
  const tones = {
    indigo: 'bg-primary-soft text-primary',
    teal: 'bg-secondary/40 text-primary',
    amber: 'bg-amber-50 text-amber-800',
    rose: 'bg-primary-soft text-primary',
  }

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-slate-500">{label}</p>
          <p className="mt-3 text-3xl font-bold tracking-tight text-slate-950">{value}</p>
        </div>
        {Icon && <span className={`grid h-11 w-11 place-items-center rounded-xl ${tones[tone] || tones.indigo}`}><Icon className="h-5 w-5" /></span>}
      </div>
      {note && <p className="mt-3 text-xs text-slate-500">{note}</p>}
    </div>
  )
}

export function StatusBadge({ status, kind }) {
  const styles = {
    draft: 'bg-slate-100 text-slate-600',
    published: 'bg-indigo-50 text-indigo-700',
    ongoing: 'bg-emerald-50 text-emerald-700',
    available: 'bg-emerald-50 text-emerald-700',
    upcoming: 'bg-amber-50 text-amber-700',
    in_progress: 'bg-amber-50 text-amber-700',
    completed: 'bg-slate-200 text-slate-700',
    submitted: 'bg-amber-50 text-amber-700',
    evaluated: 'bg-sky-50 text-sky-700',
    published_result: 'bg-emerald-50 text-emerald-700',
    approved: 'bg-emerald-50 text-emerald-700',
    pending: 'bg-amber-50 text-amber-700',
    rejected: 'bg-rose-50 text-rose-700',
    none: 'bg-slate-100 text-slate-600',
  }
  const key = status === 'published' && kind === 'result' ? 'published_result' : status
  const label = status === 'in_progress' ? 'In progress' : status?.replaceAll('_', ' ') || 'Unknown'

  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold capitalize ${styles[key] || styles.none}`}>{label}</span>
}

export function LinkButton({ children, to, onClick, variant = 'primary', className = '', type = 'button', disabled }) {
  const variants = {
    primary: 'bg-primary text-white shadow-sm shadow-primary/20 hover:bg-primary-strong',
    secondary: 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
    danger: 'bg-primary-strong text-white hover:bg-rose-800',
    plain: 'text-primary hover:bg-primary-soft',
  }
  const styles = `inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`

  if (to) {
    return <Link className={styles} to={to}>{children}<ArrowUpRight className="h-4 w-4" /></Link>
  }

  return <button className={styles} disabled={disabled} onClick={onClick} type={type}>{children}</button>
}
