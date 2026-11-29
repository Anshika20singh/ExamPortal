import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowRight, Award, BookOpen, CalendarClock, CalendarDays, CheckCircle2, Clock3, FileText, Search, TrendingUp, UserRound } from 'lucide-react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import api, { getApiError, unwrap } from '../api/client'
import { EmptyState, ErrorState, LoadingState, PageHeading } from '../components/States'
import { LinkButton, StatCard, StatusBadge } from '../components/Widgets'
import { examIdOf, formatDate, formatDuration } from '../lib/format'
import { useAuth } from '../context/useAuth'

const completedAttemptStatuses = ['submitted', 'auto_submitted']

function getScheduleState(exam, now = Date.now()) {
  if (!exam) return 'unavailable'
  if (exam.status === 'completed' || exam.status === 'archived') return 'closed'

  const startsAt = new Date(exam.startTime).getTime()
  const endsAt = new Date(exam.endTime).getTime()
  if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt)) return 'unavailable'
  if (now < startsAt) return 'upcoming'
  if (now >= endsAt) return 'closed'
  return 'available'
}

function buildExamRecords(exams, attempts) {
  const records = new Map()

  exams.forEach((exam) => {
    records.set(exam._id, { ...exam, attempt: null })
  })

  attempts.forEach((attempt) => {
    const examId = examIdOf(attempt.exam)
    if (!examId) return

    const existing = records.get(examId) || {
      _id: examId,
      ...(attempt.examSnapshot || (typeof attempt.exam === 'object' ? attempt.exam : {})),
    }
    records.set(examId, { ...existing, attempt })
  })

  return [...records.values()].map((exam) => {
    if (exam.attempt?.status === 'in_progress') return { ...exam, studentStatus: 'in_progress' }
    if (completedAttemptStatuses.includes(exam.attempt?.status)) return { ...exam, studentStatus: 'completed' }
    return { ...exam, studentStatus: getScheduleState(exam) }
  })
}

async function loadExamAndAttemptRecords() {
  const [examResponse, attemptResponse] = await Promise.all([
    api.get('/exams'),
    api.get('/attempts/my'),
  ])
  return {
    exams: unwrap(examResponse).exams || [],
    attempts: unwrap(attemptResponse).attempts || [],
  }
}

export function StudentDashboard() {
  const { user } = useAuth()
  const [exams, setExams] = useState([])
  const [attempts, setAttempts] = useState([])
  const [submissions, setSubmissions] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const [records, submissionResponse] = await Promise.all([
        loadExamAndAttemptRecords(),
        api.get('/submissions/my'),
      ])
      setExams(records.exams)
      setAttempts(records.attempts)
      setSubmissions(unwrap(submissionResponse).submissions || [])
      setError('')
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) return load()
      return undefined
    })
    return () => { active = false }
  }, [load])
  const retry = () => {
    setLoading(true)
    load()
  }

  const activeAttempts = attempts.filter((attempt) => attempt.status === 'in_progress')
  const completedAttempts = attempts.filter((attempt) => completedAttemptStatuses.includes(attempt.status))
  const availableExams = exams.filter((exam) =>
    getScheduleState(exam) === 'available' &&
    !attempts.some((attempt) => examIdOf(attempt.exam) === exam._id)
  )
  const allUpcomingExams = exams
    .filter((exam) =>
      getScheduleState(exam) === 'upcoming' &&
      !attempts.some((attempt) => examIdOf(attempt.exam) === exam._id)
    )
    .sort((left, right) => new Date(left.startTime) - new Date(right.startTime))
  const upcomingExams = allUpcomingExams.slice(0, 3)
  const recentAttempts = [...attempts]
    .sort((left, right) => new Date(right.startedAt || right.createdAt) - new Date(left.startedAt || left.createdAt))
    .slice(0, 3)
  const recentSubmissions = submissions.slice(0, 3)
  const firstName = user?.name?.trim().split(/\s+/)[0] || 'there'

  return (
    <>
      <PageHeading
        eyebrow="Student workspace"
        title={`Welcome back, ${firstName}.`}
        description="A clear view of your exams, progress, and what is coming up next."
        action={<LinkButton to="/student/exams" variant="secondary">Explore my exams</LinkButton>}
      />
      {loading ? <LoadingState label="Loading your dashboard..." /> : error ? <ErrorState message={error} onRetry={retry} /> : (
        <div className="space-y-7">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Exams attempted" value={attempts.length} note="Exams you have started" icon={BookOpen} />
            <StatCard label="Completed exams" value={completedAttempts.length} note="Submitted attempts" icon={CheckCircle2} tone="teal" />
            <StatCard label="Available now" value={availableExams.length} note="Open and ready to start" icon={Clock3} tone="amber" />
            <StatCard label="Upcoming" value={allUpcomingExams.length} note="Scheduled exams ahead" icon={CalendarDays} tone="rose" />
          </div>

          <section className="grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.65fr)]">
            <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="mb-5 flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-700">Next on your calendar</p>
                  <h2 className="mt-2 text-xl font-bold text-slate-950">Upcoming exams</h2>
                </div>
                <Link className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-700" to="/student/schedule">Full schedule <ArrowRight className="h-4 w-4" /></Link>
              </div>
              {upcomingExams.length ? (
                <div className="divide-y divide-slate-200">
                  {upcomingExams.map((exam) => (
                    <Link className="flex min-w-0 items-center gap-4 py-4 first:pt-0 last:pb-0" key={exam._id} to={`/student/exams/${exam._id}`}>
                      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-muted text-primary"><CalendarDays className="h-5 w-5" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-slate-900">{exam.title}</span>
                        <span className="mt-1 block text-sm text-slate-500">{formatDate(exam.startTime)} · {formatDuration(exam.duration)}</span>
                      </span>
                      <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </Link>
                  ))}
                </div>
              ) : (
                <EmptyState title="Nothing scheduled yet" message="Upcoming published exams will appear here when they are available." action={<LinkButton to="/student/schedule" variant="secondary">View schedule</LinkButton>} />
              )}
            </div>

            <div className="rounded-3xl bg-primary p-5 text-white shadow-sm sm:p-6">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-white/10"><TrendingUp className="h-5 w-5" /></span>
                <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">Quick access</p><h2 className="mt-1 text-lg font-bold">Your workspace</h2></div>
              </div>
              <div className="mt-5 grid gap-2">
                <Link className="flex items-center justify-between rounded-xl border border-white/10 px-4 py-3 text-sm font-semibold transition hover:bg-white/10" to="/student/exams">Browse my exams <ArrowRight className="h-4 w-4" /></Link>
                <Link className="flex items-center justify-between rounded-xl border border-white/10 px-4 py-3 text-sm font-semibold transition hover:bg-white/10" to="/student/performance">Review performance <ArrowRight className="h-4 w-4" /></Link>
                <Link className="flex items-center justify-between rounded-xl border border-white/10 px-4 py-3 text-sm font-semibold transition hover:bg-white/10" to="/student/profile">View profile <ArrowRight className="h-4 w-4" /></Link>
              </div>
            </div>
          </section>

          {activeAttempts.length > 0 && (
            <section>
              <div className="mb-4 flex items-end justify-between gap-3">
                <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-amber-700">Pick up where you left off</p><h2 className="mt-1 text-xl font-bold text-slate-950">In-progress attempts</h2></div>
                <Link className="text-sm font-semibold text-indigo-700" to="/student/exams">All exams</Link>
              </div>
              <div className="grid gap-3 lg:grid-cols-2">
                {activeAttempts.map((attempt) => (
                  <Link className="flex items-center justify-between gap-4 rounded-2xl border border-amber-200 bg-amber-50/60 p-4 transition hover:bg-amber-50" key={attempt._id} to={`/student/attempt/${attempt._id}`}>
                    <span className="min-w-0"><span className="block truncate font-semibold text-slate-900">{attempt.examSnapshot?.title || attempt.exam?.title || 'Active exam'}</span><span className="mt-1 block text-xs text-slate-500">Started {formatDate(attempt.startedAt)}</span></span>
                    <span className="shrink-0 text-sm font-semibold text-indigo-700">Resume <ArrowRight className="ml-1 inline h-4 w-4" /></span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          <section className="grid gap-6 xl:grid-cols-2">
            <div>
              <div className="mb-4 flex items-end justify-between gap-3">
                <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-700">Your activity</p><h2 className="mt-1 text-xl font-bold text-slate-950">Recently attempted</h2></div>
                <Link className="text-sm font-semibold text-indigo-700" to="/student/exams">View all</Link>
              </div>
              {recentAttempts.length ? (
                <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white px-4">
                  {recentAttempts.map((attempt) => (
                    <Link className="flex items-center gap-3 py-4" key={attempt._id} to={attempt.status === 'in_progress' ? `/student/attempt/${attempt._id}` : '/student/results'}>
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-muted text-primary"><FileText className="h-4 w-4" /></span>
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-900">{attempt.examSnapshot?.title || attempt.exam?.title || 'Exam attempt'}</span><span className="mt-1 block text-xs text-slate-500">{formatDate(attempt.startedAt)}</span></span>
                      <StatusBadge status={attempt.status} />
                    </Link>
                  ))}
                </div>
              ) : <EmptyState title="No exam activity yet" message="Your started and completed exams will be listed here." action={<LinkButton to="/student/exams">Browse exams</LinkButton>} />}
            </div>

            <div>
              <div className="mb-4 flex items-end justify-between gap-3">
                <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">Assessment outcomes</p><h2 className="mt-1 text-xl font-bold text-slate-950">Recent results</h2></div>
                <Link className="text-sm font-semibold text-indigo-700" to="/student/results">All results</Link>
              </div>
              {recentSubmissions.length ? (
                <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white px-4">
                  {recentSubmissions.map((submission) => {
                    const published = submission.resultStatus === 'published'
                    return (
                      <Link className="flex items-center gap-3 py-4" key={submission._id} to={`/student/results/${submission._id}`}>
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-background text-primary"><Award className="h-4 w-4" /></span>
                        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-900">{submission.examTitle || submission.exam?.title || 'Exam submission'}</span><span className="mt-1 block text-xs text-slate-500">{formatDate(submission.submittedAt || submission.submissionTime)}</span></span>
                        <span className="shrink-0 text-right">{published ? <span className="block text-sm font-bold text-primary">{submission.obtainedMarks} / {submission.totalMarks}</span> : <StatusBadge kind="result" status={submission.resultStatus || 'submitted'} />}<span className="mt-1 block text-[11px] text-slate-500">{published ? `${submission.percentage}%` : 'Awaiting result'}</span></span>
                      </Link>
                    )
                  })}
                </div>
              ) : <EmptyState title="No results yet" message="Submitted exams and publication status will show here." action={<LinkButton to="/student/results" variant="secondary">Open results</LinkButton>} />}
            </div>
          </section>

        </div>
      )}
    </>
  )
}

export function StudentExamsPage() {
  const [records, setRecords] = useState([])
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const { exams, attempts } = await loadExamAndAttemptRecords()
      setRecords(buildExamRecords(exams, attempts))
      setError('')
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) return load()
      return undefined
    })
    return () => { active = false }
  }, [load])

  const retry = () => {
    setLoading(true)
    void load()
  }
  const filteredRecords = useMemo(() => records
    .filter((record) => filter === 'all' || record.studentStatus === filter)
    .filter((record) => record.title?.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((left, right) => {
      const leftInProgress = left.studentStatus === 'in_progress'
      const rightInProgress = right.studentStatus === 'in_progress'
      if (leftInProgress !== rightInProgress) return leftInProgress ? -1 : 1
      return new Date(left.startTime || left.startedAt || 0) - new Date(right.startTime || right.startedAt || 0)
    }), [filter, records, search])

  const filters = [
    { value: 'all', label: 'All exams' },
    { value: 'available', label: 'Available' },
    { value: 'upcoming', label: 'Upcoming' },
    { value: 'in_progress', label: 'In progress' },
    { value: 'completed', label: 'Completed' },
  ]

  return (
    <>
      <PageHeading eyebrow="Your assessments" title="My exams" description="Browse open assessments, check what is coming up, and return to attempts in progress." action={<LinkButton to="/student/schedule" variant="secondary"><CalendarDays className="h-4 w-4" /> Exam schedule</LinkButton>} />
      {loading ? <LoadingState label="Loading your exams..." /> : error ? <ErrorState message={error} onRetry={retry} /> : (
        <div className="space-y-5">
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
            <label className="relative block w-full sm:max-w-sm">
              <span className="sr-only">Search exams</span>
              <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3 text-sm outline-none transition focus:border-primary focus:bg-white" onChange={(event) => setSearch(event.target.value)} placeholder="Search exams" type="search" value={search} />
            </label>
            <div aria-label="Filter exams" className="flex gap-2 overflow-x-auto pb-1" role="group">
              {filters.map((item) => (
                <button aria-pressed={filter === item.value} className={`shrink-0 rounded-full border px-3 py-2 text-xs font-semibold transition ${filter === item.value ? 'border-primary bg-primary text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-background'}`} key={item.value} onClick={() => setFilter(item.value)} type="button">{item.label}</button>
              ))}
            </div>
          </div>

          {filteredRecords.length ? (
            <div className="grid gap-4 xl:grid-cols-2">
              {filteredRecords.map((exam) => {
                const isActive = exam.studentStatus === 'in_progress'
                const isCompleted = exam.studentStatus === 'completed'
                const link = isActive
                  ? `/student/attempt/${exam.attempt._id}`
                  : isCompleted
                    ? '/student/results'
                    : `/student/exams/${exam._id}`
                const action = isActive ? 'Continue attempt' : isCompleted ? 'View results' : 'View exam details'

                return (
                  <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-muted sm:p-6" key={exam._id}>
                    <div className="flex items-start justify-between gap-3">
                      <span className="grid h-11 w-11 place-items-center rounded-xl bg-muted text-primary"><FileText className="h-5 w-5" /></span>
                      <StatusBadge status={exam.studentStatus} />
                    </div>
                    <h2 className="mt-4 text-xl font-bold text-slate-950">{exam.title || 'Exam'}</h2>
                    <p className="mt-2 line-clamp-2 min-h-10 text-sm leading-6 text-slate-500">{exam.description || 'Review the assessment schedule and instructions before you begin.'}</p>
                    <div className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 text-xs text-slate-600">
                      <span className="flex items-center gap-2"><Clock3 className="h-4 w-4 text-slate-400" />{formatDuration(exam.duration)}</span>
                      <span className="flex items-center gap-2"><BookOpen className="h-4 w-4 text-slate-400" />{exam.totalMarks ?? exam.attempt?.examSnapshot?.totalMarks ?? '—'} marks</span>
                      <span className="col-span-2 flex items-center gap-2"><CalendarClock className="h-4 w-4 text-slate-400" />{isCompleted ? `Started ${formatDate(exam.attempt?.startedAt)}` : `Starts ${formatDate(exam.startTime)}`}</span>
                    </div>
                    <div className="mt-5"><LinkButton className="w-full sm:w-auto" to={link}>{action}</LinkButton></div>
                  </article>
                )
              })}
            </div>
          ) : (
            <EmptyState
              title={search ? 'No matching exams' : filter === 'all' ? 'No exams to show' : `No ${filters.find((item) => item.value === filter)?.label.toLowerCase()} exams`}
              message={search ? 'Try another search term or clear your search.' : 'Exam listings and attempts are loaded from your student account.'}
              action={filter !== 'all' || search ? <button className="text-sm font-semibold text-primary underline underline-offset-4" onClick={() => { setFilter('all'); setSearch('') }} type="button">Clear filters</button> : undefined}
            />
          )}
        </div>
      )}
    </>
  )
}

export function StudentSchedulePage() {
  const [exams, setExams] = useState([])
  const [attempts, setAttempts] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const records = await loadExamAndAttemptRecords()
      setExams(records.exams)
      setAttempts(records.attempts)
      setError('')
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) return load()
      return undefined
    })
    return () => { active = false }
  }, [load])

  const retry = () => {
    setLoading(true)
    void load()
  }
  const upcoming = exams
    .filter((exam) =>
      getScheduleState(exam) === 'upcoming' &&
      !attempts.some((attempt) => examIdOf(attempt.exam) === exam._id)
    )
    .sort((left, right) => new Date(left.startTime) - new Date(right.startTime))

  return (
    <>
      <PageHeading eyebrow="Plan ahead" title="Exam schedule" description="Upcoming published exams and their scheduled times, in your local timezone." action={<LinkButton to="/student/exams" variant="secondary">My exams</LinkButton>} />
      {loading ? <LoadingState label="Loading your schedule..." /> : error ? <ErrorState message={error} onRetry={retry} /> : upcoming.length ? (
        <div className="space-y-3">
          {upcoming.map((exam) => (
            <Link className="flex min-w-0 flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-muted hover:shadow-sm sm:flex-row sm:items-center" key={exam._id} to={`/student/exams/${exam._id}`}>
              <div className="flex min-w-0 flex-1 items-center gap-4">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-background text-primary"><CalendarDays className="h-5 w-5" /></span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-slate-900">{exam.title}</span>
                  <span className="mt-1 block text-sm text-slate-500">{exam.description || 'Scheduled assessment'}</span>
                </span>
              </div>
              <span className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-600 sm:justify-end">
                <span>{formatDate(exam.startTime)}</span><span>{formatDuration(exam.duration)}</span><span>{exam.totalMarks} marks</span>
              </span>
              <StatusBadge status="upcoming" />
            </Link>
          ))}
        </div>
      ) : <EmptyState title="No upcoming exams" message="When an exam is published with a future start time, it will appear on your schedule." action={<LinkButton to="/student/exams">Browse exams</LinkButton>} />}
    </>
  )
}

export function StudentPerformancePage() {
  const [submissions, setSubmissions] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const data = unwrap(await api.get('/submissions/my'))
      setSubmissions(data.submissions || [])
      setError('')
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) return load()
      return undefined
    })
    return () => { active = false }
  }, [load])

  const retry = () => {
    setLoading(true)
    void load()
  }
  const published = submissions.filter((submission) => submission.resultStatus === 'published')
  const average = published.length
    ? Number((published.reduce((total, submission) => total + Number(submission.percentage || 0), 0) / published.length).toFixed(1))
    : null
  const bestResult = [...published].sort((left, right) => Number(right.percentage || 0) - Number(left.percentage || 0))[0]
  const chartResults = [...published]
    .sort((left, right) => new Date(left.submittedAt || left.submissionTime) - new Date(right.submittedAt || right.submissionTime))
    .slice(-6)
  const maxPercentage = Math.max(100, ...chartResults.map((submission) => Number(submission.percentage || 0)))

  return (
    <>
      <PageHeading eyebrow="Your progress" title="My performance" description="Published results provide a reliable view of your assessment history." action={<LinkButton to="/student/results" variant="secondary">All results</LinkButton>} />
      {loading ? <LoadingState label="Loading your performance..." /> : error ? <ErrorState message={error} onRetry={retry} /> : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <StatCard label="Published results" value={published.length} note="Scores released by your instructors" icon={Award} />
            <StatCard label="Average score" value={average === null ? '—' : `${average}%`} note={published.length ? 'Across published results only' : 'Available after a result is published'} icon={TrendingUp} tone="teal" />
            <StatCard label="Best result" value={bestResult ? `${bestResult.percentage}%` : '—'} note={bestResult?.examTitle || bestResult?.exam?.title || 'No published score yet'} icon={CheckCircle2} tone="amber" />
          </div>

          {chartResults.length >= 3 ? (
            <section aria-label="Published result performance history" className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
              <h2 className="text-xl font-bold text-slate-950">Performance history</h2>
              <p className="mt-1 text-sm text-slate-500">Your latest published percentages. Unpublished submissions are not included.</p>
              <div className="mt-6 space-y-4">
                {chartResults.map((submission) => {
                  const percentage = Number(submission.percentage || 0)
                  const width = Math.max(2, Math.min(100, (percentage / maxPercentage) * 100))
                  return (
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2" key={submission._id}>
                      <span className="truncate text-sm font-medium text-slate-700">{submission.examTitle || submission.exam?.title || 'Exam'}</span>
                      <span className="text-sm font-bold text-primary">{percentage}%</span>
                      <div aria-hidden="true" className="col-span-2 h-2 overflow-hidden rounded-full bg-background">
                        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${width}%` }} />
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          ) : (
            <div className="rounded-3xl border border-muted bg-muted/40 p-5 sm:p-7">
              <div className="flex items-start gap-3">
                <TrendingUp aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                <div><h2 className="font-bold text-slate-950">Performance history</h2><p className="mt-1 text-sm leading-6 text-slate-600">A trend view appears after at least three results have been published. Only your real published scores are used.</p></div>
              </div>
            </div>
          )}

          <section>
            <div className="mb-4 flex items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-700">Assessment record</p><h2 className="mt-1 text-xl font-bold text-slate-950">Submission history</h2></div><Link className="text-sm font-semibold text-indigo-700" to="/student/results">Submission details</Link></div>
            {submissions.length ? (
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <div className="hidden grid-cols-[minmax(0,1.8fr)_1fr_0.8fr_0.7fr] gap-4 border-b border-slate-100 bg-slate-50 px-5 py-3 text-[11px] font-bold uppercase tracking-wide text-slate-500 sm:grid"><span>Exam</span><span>Submitted</span><span>Status</span><span>Score</span></div>
                <div className="divide-y divide-slate-100">
                  {submissions.map((submission) => {
                    const isPublished = submission.resultStatus === 'published'
                    return (
                      <Link className="grid gap-2 px-5 py-4 transition hover:bg-background sm:grid-cols-[minmax(0,1.8fr)_1fr_0.8fr_0.7fr] sm:items-center sm:gap-4" key={submission._id} to={`/student/results/${submission._id}`}>
                        <span className="min-w-0 truncate text-sm font-semibold text-slate-900">{submission.examTitle || submission.exam?.title || 'Exam submission'}</span>
                        <span className="text-sm text-slate-600">{formatDate(submission.submittedAt || submission.submissionTime)}</span>
                        <StatusBadge kind="result" status={submission.resultStatus || 'submitted'} />
                        <span className="text-sm font-semibold text-slate-800">{isPublished ? `${submission.obtainedMarks} / ${submission.totalMarks} · ${submission.percentage}%` : 'Not published'}</span>
                      </Link>
                    )
                  })}
                </div>
              </div>
            ) : <EmptyState title="No performance data yet" message="After submitting an exam, its result and publication status will appear here." action={<LinkButton to="/student/exams">Browse exams</LinkButton>} />}
          </section>
        </div>
      )}
    </>
  )
}

export function StudentProfilePage() {
  const { user } = useAuth()

  return (
    <>
      <PageHeading eyebrow="Account" title="My profile" description="Your ExamPortal account details and access information." />
      <section className="max-w-3xl rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <div className="flex items-center gap-4 border-b border-slate-200 pb-6">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-muted text-primary"><UserRound className="h-7 w-7" /></span>
          <div className="min-w-0"><h2 className="truncate text-xl font-bold text-slate-950">{user?.name || 'Student'}</h2><p className="mt-1 truncate text-sm text-slate-500">{user?.email}</p></div>
        </div>
        <dl className="mt-6 grid gap-5 sm:grid-cols-2">
          <div><dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Full name</dt><dd className="mt-2 break-words text-sm font-semibold text-slate-900">{user?.name || '—'}</dd></div>
          <div><dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Email address</dt><dd className="mt-2 break-all text-sm font-semibold text-slate-900">{user?.email || '—'}</dd></div>
          <div><dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Account type</dt><dd className="mt-2 capitalize text-sm font-semibold text-slate-900">{user?.role || 'student'}</dd></div>
          <div><dt className="text-xs font-bold uppercase tracking-wide text-slate-500">Member since</dt><dd className="mt-2 text-sm font-semibold text-slate-900">{formatDate(user?.createdAt, { time: false })}</dd></div>
        </dl>
        <div className="mt-7 rounded-2xl border border-muted bg-muted/40 p-4 text-sm leading-6 text-slate-700">
          Profile editing and password changes are not currently supported by the backend. Your account information is shown read-only.
        </div>
      </section>
    </>
  )
}

export function StudentExamPage() {
  const { examId } = useParams()
  const navigate = useNavigate()
  const [exam, setExam] = useState(null)
  const [questionCount, setQuestionCount] = useState(0)
  const [attempt, setAttempt] = useState(null)
  const [loading, setLoading] = useState(true)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  const [now, setNow] = useState(0)

  const load = useCallback(async () => {
    try {
      const [examResponse, attemptResponse] = await Promise.all([
        api.get(`/exams/${examId}`),
        api.get('/attempts/my'),
      ])
      setExam(unwrap(examResponse).exam)
      setQuestionCount(unwrap(examResponse).questionCount || 0)
      setNow(Date.now())
      setAttempt((unwrap(attemptResponse).attempts || []).find((item) => examIdOf(item.exam) === examId) || null)
      setError('')
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setLoading(false)
    }
  }, [examId])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) return load()
      return undefined
    })
    return () => { active = false }
  }, [load])
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])

  const scheduleState = useMemo(() => {
    if (!exam) return 'unavailable'
    if (exam.status === 'completed' || exam.status === 'archived') return 'closed'
    if (now < new Date(exam.startTime).getTime()) return 'upcoming'
    if (now >= new Date(exam.endTime).getTime()) return 'closed'
    return 'open'
  }, [exam, now])

  const start = async () => {
    setStarting(true)
    setError('')
    try {
      const data = unwrap(await api.post('/attempts/start', { examId }))
      navigate(`/student/attempt/${data.attempt._id}`)
    } catch (requestError) {
      setError(getApiError(requestError))
      if (requestError.response?.status === 409) await load()
    } finally {
      setStarting(false)
    }
  }
  const retry = () => {
    setLoading(true)
    load()
  }

  if (loading) return <LoadingState label="Loading exam details..." />
  if (error && !exam) return <ErrorState message={error} onRetry={retry} />
  if (!exam) return <EmptyState title="Exam unavailable" message="This exam may have been removed or is no longer available." />

  return (
    <>
      <Link className="mb-6 inline-flex items-center gap-2 text-sm font-semibold text-slate-500 hover:text-indigo-700" to="/student"><ArrowRight className="h-4 w-4 rotate-180" /> Back to exams</Link>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-9">
          <div className="flex flex-wrap items-center gap-3"><StatusBadge status={exam.status} /><span className="text-xs text-slate-400">Assessment</span></div>
          <h1 className="mt-5 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">{exam.title}</h1>
          <p className="mt-4 whitespace-pre-line text-sm leading-7 text-slate-600">{exam.description || 'No additional description has been provided for this exam.'}</p>
          <div className="mt-8 grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl bg-slate-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Opens</p><p className="mt-2 text-sm font-semibold text-slate-800">{formatDate(exam.startTime)}</p></div>
            <div className="rounded-2xl bg-slate-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Closes</p><p className="mt-2 text-sm font-semibold text-slate-800">{formatDate(exam.endTime)}</p></div>
          </div>
          <div className="mt-8 border-t border-slate-100 pt-6">
            <h2 className="font-bold text-slate-900">Before you begin</h2>
            <ul className="mt-4 space-y-3 text-sm leading-6 text-slate-600">
              <li className="flex gap-3"><CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-emerald-600" />Make sure you have a stable connection and enough time to finish.</li>
              <li className="flex gap-3"><CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-emerald-600" />Your answers are saved as you work. You can submit before time runs out.</li>
              <li className="flex gap-3"><CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-emerald-600" />You can only start one attempt for this exam.</li>
            </ul>
          </div>
        </section>
        <aside className="h-fit rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-bold text-slate-950">Exam overview</h2>
          <div className="mt-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4"><span className="text-sm text-slate-500">Duration</span><span className="font-semibold text-slate-900">{formatDuration(exam.duration)}</span></div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-4"><span className="text-sm text-slate-500">Total marks</span><span className="font-semibold text-slate-900">{exam.totalMarks}</span></div>
            <div className="flex items-center justify-between"><span className="text-sm text-slate-500">Questions</span><span className="font-semibold text-slate-900">{questionCount}</span></div>
          </div>
          {error && <p className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700" role="alert">{error}</p>}
          <div className="mt-6">
            {attempt?.status === 'in_progress' ? <LinkButton className="w-full" to={`/student/attempt/${attempt._id}`}>Continue attempt</LinkButton> :
              attempt ? <div className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">You have already submitted an attempt for this exam. <Link className="font-semibold text-indigo-700" to="/student/results">View results</Link></div> :
                <button className="w-full rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-200 hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50" disabled={starting || scheduleState !== 'open' || exam.status === 'completed'} onClick={start} type="button">
                  {starting ? 'Starting...' : scheduleState === 'upcoming' ? 'Not open yet' : scheduleState === 'closed' ? 'Schedule closed' : 'Start exam'}
                </button>}
          </div>
          {scheduleState === 'upcoming' && <p className="mt-3 text-center text-xs text-slate-500">You can start once the scheduled window opens.</p>}
        </aside>
      </div>
    </>
  )
}

export function StudentResultsPage() {
  const location = useLocation()
  const [submissions, setSubmissions] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const data = unwrap(await api.get('/submissions/my'))
      setSubmissions(data.submissions || [])
      setError('')
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) return load()
      return undefined
    })
    return () => { active = false }
  }, [load])
  const retry = () => {
    setLoading(true)
    load()
  }

  return (
    <>
      <PageHeading eyebrow="Your progress" title="My results" description="Review your submissions and see marks once results have been published." />
      {location.state?.notice && <p className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{location.state.notice}</p>}
      {loading ? <LoadingState label="Loading your results..." /> : error ? <ErrorState message={error} onRetry={retry} /> : submissions.length === 0 ? (
        <EmptyState title="No submissions yet" message="After you complete an exam, its submission and result status will appear here." action={<LinkButton to="/student">Browse exams</LinkButton>} />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="hidden grid-cols-[minmax(0,1.8fr)_1fr_0.8fr_0.7fr_0.8fr] gap-4 border-b border-slate-100 bg-slate-50 px-5 py-3 text-[11px] font-bold uppercase tracking-wide text-slate-400 md:grid">
            <span>Exam</span><span>Submitted</span><span>Result status</span><span>Score</span><span>Percentage</span>
          </div>
          <div className="divide-y divide-slate-100">
            {submissions.map((submission) => {
              const published = submission.resultStatus === 'published'
              return (
                <Link className="grid gap-3 px-5 py-5 transition hover:bg-slate-50 md:grid-cols-[minmax(0,1.8fr)_1fr_0.8fr_0.7fr_0.8fr] md:items-center md:gap-4" key={submission._id} to={`/student/results/${submission._id}`}>
                  <div className="min-w-0"><p className="truncate font-semibold text-slate-900">{submission.examTitle || submission.exam?.title || 'Exam submission'}</p><p className="mt-1 text-xs text-slate-500">{submission.answers?.length || 0} answered questions</p></div>
                  <div><span className="md:hidden text-[10px] font-bold uppercase text-slate-400">Submitted · </span><span className="text-sm text-slate-600">{formatDate(submission.submittedAt || submission.submissionTime)}</span></div>
                  <div><StatusBadge kind="result" status={submission.resultStatus || 'submitted'} /></div>
                  <div className="text-sm font-semibold text-slate-800">{published ? `${submission.obtainedMarks} / ${submission.totalMarks}` : '—'}</div>
                  <div className="text-sm font-semibold text-slate-800">{published ? `${submission.percentage}%` : 'Not published'}</div>
                </Link>
              )
            })}
          </div>
        </div>
      )}
    </>
  )
}
