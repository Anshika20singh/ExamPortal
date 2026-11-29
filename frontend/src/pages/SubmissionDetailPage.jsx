import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, CheckCircle2, Clock3, FileText } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import api, { getApiError, unwrap } from '../api/client'
import { EmptyState, ErrorState, LoadingState, PageHeading } from '../components/States'
import { StatusBadge } from '../components/Widgets'
import { formatDate } from '../lib/format'

export function SubmissionDetailPage() {
  const { submissionId } = useParams()
  const [submission, setSubmission] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const data = unwrap(await api.get(`/submissions/${submissionId}`))
      setSubmission(data.submission)
      setError('')
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setLoading(false)
    }
  }, [submissionId])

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

  if (loading) return <LoadingState label="Loading submission..." />
  if (error) return <ErrorState message={error} onRetry={retry} />
  if (!submission) return <EmptyState title="Submission not found" message="This submission may no longer be available." />

  const published = submission.resultStatus === 'published'
  const answers = submission.answers || []

  return (
    <>
      <Link className="mb-6 inline-flex items-center gap-2 text-sm font-semibold text-slate-500 hover:text-indigo-700" to="/student/results"><ArrowLeft className="h-4 w-4" /> Back to results</Link>
      <PageHeading eyebrow="Submission details" title={submission.examTitle || submission.exam?.title || 'Exam submission'} description={`Submitted ${formatDate(submission.submittedAt || submission.submissionTime)}`} action={<StatusBadge kind="result" status={submission.resultStatus || 'submitted'} />} />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5"><p className="text-xs font-bold uppercase tracking-wide text-slate-400">Total marks</p><p className="mt-2 text-2xl font-bold text-slate-900">{submission.totalMarks}</p></div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5"><p className="text-xs font-bold uppercase tracking-wide text-slate-400">Your score</p><p className="mt-2 text-2xl font-bold text-slate-900">{published ? `${submission.obtainedMarks} / ${submission.totalMarks}` : 'Pending'}</p></div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5"><p className="text-xs font-bold uppercase tracking-wide text-slate-400">Percentage</p><p className="mt-2 text-2xl font-bold text-slate-900">{published ? `${submission.percentage}%` : 'Pending'}</p></div>
      </div>
      {!published && <div className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900"><Clock3 className="mt-0.5 h-5 w-5 shrink-0" />Your result has not been published yet. Marks and evaluation details will be available here when your instructor publishes them.</div>}
      <section>
        <div className="mb-4 flex items-center justify-between"><div><h2 className="text-lg font-bold text-slate-950">Your answers</h2><p className="mt-1 text-sm text-slate-500">{answers.length} questions in this submission</p></div><FileText className="h-5 w-5 text-slate-400" /></div>
        {answers.length === 0 ? <EmptyState title="No answers found" message="This submission does not contain answer details." /> : (
          <div className="space-y-4">
            {answers.map((answer, index) => {
              const question = answer.questionSnapshot || answer.question || {}
              return (
                <article className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6" key={answer.questionSnapshot?.questionId || question._id || index}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs font-bold uppercase tracking-wide text-indigo-600">Question {index + 1}</span>
                    {published && <span className="inline-flex items-center gap-1 text-sm font-bold text-slate-700"><CheckCircle2 className="h-4 w-4 text-emerald-600" />{answer.marksAwarded} marks</span>}
                  </div>
                  <h3 className="mt-3 font-semibold leading-6 text-slate-900">{question.questionText || answer.questionText || 'Question text unavailable'}</h3>
                  <div className="mt-4 rounded-xl bg-slate-50 p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Your answer</p>
                    <p className="mt-1 text-sm text-slate-700">{answer.selectedOption || 'No answer selected'}</p>
                  </div>
                  {published && answer.feedback && <p className="mt-3 rounded-xl border-l-2 border-indigo-300 bg-indigo-50/60 px-4 py-3 text-sm text-slate-700"><span className="font-semibold">Feedback: </span>{answer.feedback}</p>}
                </article>
              )
            })}
          </div>
        )}
      </section>
    </>
  )
}
