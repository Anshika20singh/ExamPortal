import { useState } from 'react'
import { ArrowRight, BookOpenCheck, GraduationCap, ShieldCheck } from 'lucide-react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import api, { getApiError, unwrap } from '../api/client'
import { useAuth } from '../context/useAuth'

const currentYear = new Date().getFullYear()

function AuthShell({ children, mode, selectedRole, onChangeRole }) {
  const roleLabel = selectedRole
    ? `${selectedRole[0].toUpperCase()}${selectedRole.slice(1)}`
    : ''

  return (
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-[1.05fr_0.95fr]">
      <section className="relative hidden min-h-screen overflow-hidden bg-primary px-12 py-10 text-white lg:flex lg:flex-col lg:justify-between xl:px-20">
        <div className="absolute -right-36 -top-20 h-[480px] w-[480px] rounded-full border border-indigo-300/10" />
        <div className="absolute -right-16 top-16 h-[320px] w-[320px] rounded-full border border-indigo-300/10" />
        <div className="absolute -bottom-36 -left-24 h-[420px] w-[420px] rounded-full bg-indigo-500/10 blur-3xl" />
        <Link className="relative flex w-fit items-center gap-3" to="/">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-indigo-500"><GraduationCap className="h-6 w-6" /></span>
          <span className="font-serif text-xl font-bold tracking-tight">ExamPortal</span>
        </Link>
        <div className="relative max-w-xl pb-16">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-indigo-200">
            <ShieldCheck className="h-4 w-4" /> A focused space to do your best
          </div>
          <h1 className="text-5xl font-bold leading-[1.12] tracking-tight xl:text-6xl">
            Every exam is a chance to <span className="text-indigo-300">move forward.</span>
          </h1>
          <p className="mt-6 max-w-lg text-base leading-7 text-slate-300">
            Prepare, take assessments, and follow your progress in one thoughtful learning workspace.
          </p>
          <div className="mt-10 flex items-center gap-4 text-sm text-slate-300">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-white/10"><BookOpenCheck className="h-5 w-5 text-indigo-200" /></div>
            <div><p className="font-semibold text-white">Built for better learning</p><p className="mt-1 text-slate-400">Clear tools for students and educators</p></div>
          </div>
        </div>
        <p className="relative text-xs text-slate-500">© {currentYear} ExamPortal. All rights reserved.</p>
      </section>
      <section className="flex min-h-screen items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-[440px]">
          <Link className="mb-10 flex items-center gap-2 font-bold text-slate-900 lg:hidden" to="/">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-indigo-600 text-white"><GraduationCap className="h-5 w-5" /></span><span className="font-serif">ExamPortal</span>
          </Link>
          <p className="text-sm font-bold uppercase tracking-[0.17em] text-indigo-600">{mode === 'login' ? 'Welcome back' : 'Get started'}</p>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-950">
            {mode === 'login'
              ? selectedRole ? `Login as ${roleLabel}` : 'Choose how you use ExamPortal'
              : 'Create your account'}
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            {mode === 'login'
              ? selectedRole
                ? `Sign in with your ${selectedRole} account. Your account role determines which workspace opens.`
                : 'Choose Student or Teacher to continue. Administrators can use either option and will be taken to the admin workspace.'
              : 'Choose Student or Teacher. Teacher accounts can access educator tools immediately after registration.'}
          </p>
          {mode === 'login' && selectedRole && (
            <button
              className="mt-3 text-sm font-semibold text-indigo-700 hover:text-indigo-800"
              onClick={onChangeRole}
              type="button"
            >
              Change login type
            </button>
          )}
          {children}
          <p className="mt-7 text-center text-sm text-slate-500">
            {mode === 'login' ? 'New to ExamPortal?' : 'Already have an account?'}{' '}
            <Link className="font-semibold text-indigo-700 hover:text-indigo-800" to={mode === 'login' ? '/register' : '/login'}>
              {mode === 'login' ? 'Create account' : 'Sign in'}
            </Link>
          </p>
        </div>
      </section>
    </div>
  )
}

function AuthForm({ mode }) {
  const { user, authenticate, loading } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [values, setValues] = useState({ name: '', email: '', password: '' })
  const [selectedRole, setSelectedRole] = useState(null)
  const [registrationRole, setRegistrationRole] = useState('student')
  const [error, setError] = useState(location.state?.logoutError || '')
  const [submitting, setSubmitting] = useState(false)

  if (!loading && user) return <Navigate to="/dashboard" replace />

  const handleChange = (event) => {
    setValues((current) => ({ ...current, [event.target.name]: event.target.value }))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      const path = mode === 'login' ? '/auth/login' : '/auth/register'
      const payload = mode === 'login'
        ? { email: values.email, password: values.password }
        : { name: values.name, email: values.email, password: values.password, role: registrationRole }
      const data = unwrap(await api.post(path, payload))

      if (!data?.user || !['student', 'teacher', 'admin'].includes(data.user.role)) {
        throw new Error('The server returned an invalid account role.')
      }

      if (
        mode === 'login' &&
        data.user.role !== 'admin' &&
        data.user.role !== selectedRole
      ) {
        const accountRole = data.user.role[0].toUpperCase() + data.user.role.slice(1)
        const loginRole = selectedRole[0].toUpperCase() + selectedRole.slice(1)
        setError(`This is a ${accountRole} account. Choose “Login as ${accountRole}” instead of ${loginRole}.`)
        return
      }

      authenticate(data)
      navigate(location.state?.from?.pathname || '/dashboard', { replace: true })
    } catch (requestError) {
      setError(getApiError(requestError, mode === 'login' ? 'Unable to sign in.' : 'Unable to create your account.'))
    } finally {
      setSubmitting(false)
    }
  }

  const inputClass = 'mt-2 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100'

  if (mode === 'login' && !selectedRole) {
    return (
      <AuthShell mode={mode}>
        <div className="mt-8 grid gap-3">
          <button
            className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-indigo-300 hover:bg-indigo-50/50 focus-visible:outline"
            onClick={() => { setSelectedRole('student'); setError('') }}
            type="button"
          >
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-700"><GraduationCap className="h-6 w-6" /></span>
            <span><span className="block font-semibold text-slate-900">Login as Student</span><span className="mt-1 block text-sm text-slate-500">Take exams and review your results.</span></span>
            <ArrowRight className="ml-auto h-4 w-4 shrink-0 text-slate-400" />
          </button>
          <button
            className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-indigo-300 hover:bg-indigo-50/50 focus-visible:outline"
            onClick={() => { setSelectedRole('teacher'); setError('') }}
            type="button"
          >
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><BookOpenCheck className="h-6 w-6" /></span>
            <span><span className="block font-semibold text-slate-900">Login as Teacher</span><span className="mt-1 block text-sm text-slate-500">Create exams and review submissions.</span></span>
            <ArrowRight className="ml-auto h-4 w-4 shrink-0 text-slate-400" />
          </button>
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      mode={mode}
      onChangeRole={() => { setSelectedRole(null); setError('') }}
      selectedRole={mode === 'login' ? selectedRole : undefined}
    >
      <form className="mt-8 space-y-5" onSubmit={handleSubmit}>
        {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
        {mode === 'register' && (
          <label className="block text-sm font-semibold text-slate-700">
            Full name
            <input autoComplete="name" className={inputClass} maxLength={100} minLength={2} name="name" onChange={handleChange} placeholder="Your name" required value={values.name} />
          </label>
        )}
        <label className="block text-sm font-semibold text-slate-700">
          Email address
          <input autoComplete="email" className={inputClass} name="email" onChange={handleChange} placeholder="you@example.com" required type="email" value={values.email} />
        </label>
        {mode === 'register' && (
          <label className="block text-sm font-semibold text-slate-700">
            Account type
            <select
              className={inputClass}
              name="role"
              onChange={(event) => setRegistrationRole(event.target.value)}
              value={registrationRole}
            >
              <option value="student">Student</option>
              <option value="teacher">Teacher</option>
            </select>
          </label>
        )}
        <label className="block text-sm font-semibold text-slate-700">
          Password
          <input autoComplete={mode === 'login' ? 'current-password' : 'new-password'} className={inputClass} maxLength={128} minLength={mode === 'register' ? 8 : undefined} name="password" onChange={handleChange} placeholder="Enter your password" required type="password" value={values.password} />
        </label>
        {mode === 'register' && (
          <p className="-mt-2 text-xs leading-5 text-slate-500">
            {registrationRole === 'teacher'
              ? 'Teacher accounts can use educator features as soon as registration is complete.'
              : 'Student accounts can request teacher access later if needed.'}
          </p>
        )}
        <button className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3.5 text-sm font-semibold text-white shadow-lg shadow-indigo-200 transition hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-60" disabled={submitting} type="submit">
          {submitting ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}
          {!submitting && <ArrowRight className="h-4 w-4" />}
        </button>
      </form>
    </AuthShell>
  )
}

export function LoginPage() {
  return <AuthForm mode="login" />
}

export function RegisterPage() {
  return <AuthForm mode="register" />
}
