import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, BarChart3, BookOpenCheck, Check, ShieldCheck, Users, X } from 'lucide-react'
import api, { getApiError, unwrap } from '../api/client'
import { EmptyState, ErrorState, LoadingState, PageHeading } from '../components/States'
import { StatCard, StatusBadge } from '../components/Widgets'
import { formatDate } from '../lib/format'

const PAGE_SIZE = 8

export function AdminDashboard() {
  const [requests, setRequests] = useState([])
  const [statistics, setStatistics] = useState(null)
  const [submissions, setSubmissions] = useState([])
  const [exams, setExams] = useState([])
  const [totalSubmissions, setTotalSubmissions] = useState(0)
  const [skip, setSkip] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [rejectingId, setRejectingId] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    try {
      const [requestsResponse, statsResponse, submissionsResponse, examsResponse] = await Promise.all([
        api.get('/admin/teacher-requests'),
        api.get('/admin/results/stats'),
        api.get('/admin/submissions', { params: { limit: PAGE_SIZE, skip } }),
        api.get('/exams'),
      ])
      setRequests(unwrap(requestsResponse).requests || [])
      setStatistics(unwrap(statsResponse).statistics)
      setSubmissions(unwrap(submissionsResponse).submissions || [])
      setTotalSubmissions(unwrap(submissionsResponse).total || 0)
      setExams(unwrap(examsResponse).exams || [])
      setError('')
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setLoading(false)
    }
  }, [skip])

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

  const approve = async (request) => {
    setBusyId(request.id)
    setError('')
    setNotice('')
    try {
      await api.patch(`/admin/teacher-requests/${request.id}/approve`)
      setRequests((current) => current.filter((item) => item.id !== request.id))
      setNotice(`Teacher access approved for ${request.name}.`)
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setBusyId('')
    }
  }

  const reject = async (request) => {
    setBusyId(request.id)
    setError('')
    setNotice('')
    try {
      await api.patch(`/admin/teacher-requests/${request.id}/reject`, { reason })
      setRequests((current) => current.filter((item) => item.id !== request.id))
      setRejectingId('')
      setReason('')
      setNotice(`Teacher access request from ${request.name} was rejected.`)
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setBusyId('')
    }
  }

  if (loading) return <LoadingState label="Loading administration..." />

  return (
    <>
      <PageHeading eyebrow="Platform administration" title="Admin overview" description="Review teacher-access requests, monitor results, and check platform assessments." />
      {error && <div className="mb-5"><ErrorState message={error} onRetry={retry} /></div>}
      {notice && <p className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{notice}</p>}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Teacher requests" value={requests.length} note="Pending admin review" icon={Users} tone="amber" />
        <StatCard label="Submissions" value={statistics?.totalSubmissions ?? 0} note="Across all platform exams" icon={BarChart3} />
        <StatCard label="Published results" value={statistics?.published ?? 0} note={`Average score ${statistics?.averagePercentage ?? 0}%`} icon={Check} tone="teal" />
        <StatCard label="Exams" value={exams.length} note="All exams visible to administrators" icon={BookOpenCheck} tone="rose" />
      </div>

      <section className="mt-8">
        <div className="mb-4 flex items-end justify-between gap-3"><div><h2 className="text-lg font-bold text-slate-950">Teacher access requests</h2><p className="mt-1 text-sm text-slate-500">Only pending student requests are listed.</p></div><StatusBadge status={requests.length ? 'pending' : 'approved'} /></div>
        {requests.length === 0 ? <EmptyState title="All caught up" message="There are no teacher-access requests waiting for review." /> : (
          <div className="space-y-3">
            {requests.map((request) => (
              <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" key={request.id}>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-700"><ShieldCheck className="h-5 w-5" /></div>
                  <div className="min-w-0 flex-1"><h3 className="font-bold text-slate-900">{request.name}</h3><p className="mt-1 truncate text-sm text-slate-500">{request.email}</p><p className="mt-1 text-xs text-slate-400">Requested {formatDate(request.approvalRequestedAt)}</p></div>
                  <div className="flex gap-2">
                    <button className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50" disabled={busyId === request.id} onClick={() => approve(request)} type="button"><Check className="h-4 w-4" /> Approve</button>
                    <button className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-50" onClick={() => { setRejectingId(rejectingId === request.id ? '' : request.id); setReason('') }} type="button"><X className="h-4 w-4" /> Reject</button>
                  </div>
                </div>
                {rejectingId === request.id && (
                  <div className="mt-4 rounded-xl bg-slate-50 p-4">
                    <label className="block text-sm font-semibold text-slate-700">Optional rejection reason<textarea className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100" maxLength={500} onChange={(event) => setReason(event.target.value)} placeholder="Share a brief explanation with the applicant" rows={2} value={reason} /></label>
                    <div className="mt-3 flex justify-end gap-2"><button className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-500 hover:bg-white" onClick={() => setRejectingId('')} type="button">Cancel</button><button className="rounded-lg bg-rose-600 px-3 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50" disabled={busyId === request.id} onClick={() => reject(request)} type="button">{busyId === request.id ? 'Rejecting...' : 'Confirm rejection'}</button></div>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="mt-8">
        <div className="mb-4 flex items-end justify-between gap-3"><div><h2 className="text-lg font-bold text-slate-950">Recent submissions</h2><p className="mt-1 text-sm text-slate-500">Platform-wide result status and score overview.</p></div><span className="text-xs text-slate-400">{totalSubmissions} total</span></div>
        {submissions.length === 0 ? <EmptyState title="No submissions yet" message="Student submissions will appear here as exams are completed." /> : (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="hidden grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_0.8fr_0.8fr_0.8fr] gap-3 border-b border-slate-100 bg-slate-50 px-5 py-3 text-[11px] font-bold uppercase tracking-wide text-slate-400 md:grid"><span>Student</span><span>Exam</span><span>Submitted</span><span>Status</span><span>Score</span></div>
            <div className="divide-y divide-slate-100">
              {submissions.map((submission) => (
                <div className="grid gap-2 px-5 py-4 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_0.8fr_0.8fr_0.8fr] md:items-center md:gap-3" key={submission._id}>
                  <div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-900">{submission.student?.name || 'Student'}</p><p className="truncate text-xs text-slate-500">{submission.student?.email || ''}</p></div>
                  <p className="truncate text-sm text-slate-600">{submission.examSnapshot?.title || submission.exam?.title || 'Exam'}</p>
                  <p className="text-xs text-slate-500">{formatDate(submission.submittedAt)}</p>
                  <StatusBadge kind="result" status={submission.resultStatus || 'submitted'} />
                  <p className="text-sm font-semibold text-slate-700">{submission.obtainedMarks} / {submission.totalMarks}</p>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3">
              <p className="text-xs text-slate-500">Showing {skip + 1}–{Math.min(skip + PAGE_SIZE, totalSubmissions)} of {totalSubmissions}</p>
              <div className="flex gap-2"><button aria-label="Previous submissions" className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-40" disabled={skip === 0} onClick={() => setSkip((value) => Math.max(0, value - PAGE_SIZE))} type="button"><ArrowLeft className="h-4 w-4" /></button><button aria-label="Next submissions" className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-40" disabled={skip + PAGE_SIZE >= totalSubmissions} onClick={() => setSkip((value) => value + PAGE_SIZE)} type="button"><ArrowRight className="h-4 w-4" /></button></div>
            </div>
          </div>
        )}
      </section>

      <section className="mt-8">
        <div className="mb-4"><h2 className="text-lg font-bold text-slate-950">Platform exams</h2><p className="mt-1 text-sm text-slate-500">Exam visibility is based on the administrator API; user directory listing is not available in the current backend.</p></div>
        {exams.length === 0 ? <EmptyState title="No exams found" message="Exams created on the platform will be listed here." /> : (
          <div className="grid gap-3 md:grid-cols-2">
            {exams.slice(0, 6).map((exam) => <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4" key={exam._id}><div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-900">{exam.title}</p><p className="mt-1 text-xs text-slate-500">{exam.totalMarks} marks · {exam.duration} minutes</p></div><StatusBadge status={exam.status} /></div>)}
          </div>
        )}
      </section>
    </>
  )
}
