import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowRight, BookOpenCheck, CalendarClock, Clock3, FileText, Plus, Users } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import api, { getApiError, unwrap } from '../api/client'
import { EmptyState, ErrorState, LoadingState, PageHeading } from '../components/States'
import { LinkButton, StatCard, StatusBadge } from '../components/Widgets'
import { examIdOf, formatDate, formatDuration } from '../lib/format'

export function TeacherDashboard() {
  const [exams, setExams] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const data = unwrap(await api.get('/exams'))
      setExams(data.exams || [])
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

  const publishedCount = exams.filter((exam) => ['published', 'ongoing'].includes(exam.status)).length
  const draftCount = exams.filter((exam) => exam.status === 'draft').length

  return (
    <>
      <PageHeading eyebrow="Educator workspace" title="Your teaching hub" description="Create assessments, manage your question sets, and review submissions from your students." action={<LinkButton to="/teacher/exams/new"><Plus className="h-4 w-4" /> Create exam</LinkButton>} />
      {loading ? <LoadingState label="Loading your exams..." /> : error ? <ErrorState message={error} onRetry={retry} /> : (
        <div className="space-y-7">
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="Total exams" value={exams.length} note="Exams in your workspace" icon={BookOpenCheck} />
            <StatCard label="Published" value={publishedCount} note="Open or live assessments" icon={FileText} tone="teal" />
            <StatCard label="Drafts" value={draftCount} note="Still being prepared" icon={Clock3} tone="amber" />
          </div>
          <section>
            <div className="mb-4 flex items-center justify-between gap-3">
              <div><h2 className="text-lg font-bold text-slate-950">Your exams</h2><p className="mt-1 text-sm text-slate-500">Each exam is visible only to you and its students.</p></div>
            </div>
            {exams.length === 0 ? <EmptyState title="Create your first exam" message="Start with a draft, add questions, then publish it for students." action={<LinkButton to="/teacher/exams/new"><Plus className="h-4 w-4" /> Create exam</LinkButton>} /> : (
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="hidden grid-cols-[minmax(0,1.8fr)_0.8fr_1fr_auto] gap-4 border-b border-slate-100 bg-slate-50 px-5 py-3 text-[11px] font-bold uppercase tracking-wide text-slate-400 md:grid"><span>Exam</span><span>Status</span><span>Schedule</span><span>Actions</span></div>
                <div className="divide-y divide-slate-100">
                  {exams.map((exam) => (
                    <div className="grid gap-3 px-5 py-5 md:grid-cols-[minmax(0,1.8fr)_0.8fr_1fr_auto] md:items-center md:gap-4" key={exam._id}>
                      <div className="min-w-0"><Link className="truncate font-semibold text-slate-900 hover:text-indigo-700" to={`/teacher/exams/${exam._id}`}>{exam.title}</Link><p className="mt-1 truncate text-xs text-slate-500">{exam.totalMarks} marks · {formatDuration(exam.duration)}</p></div>
                      <div><StatusBadge status={exam.status} /></div>
                      <div className="text-sm text-slate-600"><CalendarClock className="mr-1 inline h-4 w-4 text-slate-400" />{formatDate(exam.startTime)}</div>
                      <div className="flex items-center gap-2"><Link className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50" to={`/teacher/exams/${exam._id}`}>Manage</Link><Link className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100" to={`/teacher/review/${exam._id}`}>Review <ArrowRight className="h-3 w-3" /></Link></div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
          <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-5 text-sm leading-6 text-slate-600"><Users className="mr-2 inline h-4 w-4 text-indigo-700" />Teachers can create and manage their own exams. Exams with started attempts are locked to preserve student results.</div>
        </div>
      )}
    </>
  )
}

function localDateTimeOffset(hours) {
  const date = new Date(Date.now() + hours * 60 * 60 * 1000)
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 16)
}

function toLocalDateTimeValue(value) {
  const date = new Date(value)
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 16)
}

const initialExamForm = () => ({
  title: '',
  description: '',
  duration: '60',
  totalMarks: '100',
  startTime: localDateTimeOffset(2),
  endTime: localDateTimeOffset(4),
})

export function TeacherExamEditorPage() {
  const { examId } = useParams()
  const navigate = useNavigate()
  const isNew = !examId
  const [exam, setExam] = useState(null)
  const [questions, setQuestions] = useState([])
  const [form, setForm] = useState(initialExamForm)
  const [questionForm, setQuestionForm] = useState({ questionText: '', options: '', correctAnswer: '', marks: '1', negativeMarks: '0' })
  const [editingId, setEditingId] = useState('')
  const [loading, setLoading] = useState(!isNew)
  const [saving, setSaving] = useState(false)
  const [questionSaving, setQuestionSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const locked = Boolean(exam?.attemptsStartedAt)
  const questionMarks = useMemo(() => questions.reduce((total, question) => total + Number(question.marks || 0), 0), [questions])

  const load = useCallback(async () => {
    if (isNew) return
    try {
      const [examResponse, questionResponse] = await Promise.all([
        api.get(`/exams/${examId}`),
        api.get(`/exams/${examId}/questions`),
      ])
      const nextExam = unwrap(examResponse).exam
      setExam(nextExam)
      setQuestions(unwrap(questionResponse).questions || [])
      setForm({
        title: nextExam.title || '',
        description: nextExam.description || '',
        duration: String(nextExam.duration ?? 60),
        totalMarks: String(nextExam.totalMarks ?? 100),
        startTime: toLocalDateTimeValue(nextExam.startTime),
        endTime: toLocalDateTimeValue(nextExam.endTime),
      })
      setError('')
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setLoading(false)
    }
  }, [examId, isNew])

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) return load()
      return undefined
    })
    return () => { active = false }
  }, [load])

  const changeForm = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }))

  const saveExam = async (event) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      duration: Number(form.duration),
      totalMarks: Number(form.totalMarks),
      startTime: new Date(form.startTime).toISOString(),
      endTime: new Date(form.endTime).toISOString(),
    }
    try {
      if (isNew) {
        const data = unwrap(await api.post('/exams', { ...payload, status: 'draft' }))
        navigate(`/teacher/exams/${data.exam._id}`, { replace: true })
      } else {
        const data = unwrap(await api.patch(`/exams/${examId}`, payload))
        setExam(data.exam)
        setNotice('Exam details saved.')
      }
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setSaving(false)
    }
  }

  const clearQuestionForm = () => {
    setQuestionForm({ questionText: '', options: '', correctAnswer: '', marks: '1', negativeMarks: '0' })
    setEditingId('')
  }
  const retry = () => {
    setLoading(true)
    load()
  }

  const saveQuestion = async (event) => {
    event.preventDefault()
    setQuestionSaving(true)
    setError('')
    setNotice('')
    const options = questionForm.options.split(/\r?\n/).map((option) => option.trim()).filter(Boolean)
    const payload = {
      questionText: questionForm.questionText.trim(),
      questionType: 'MCQ',
      options,
      correctAnswer: questionForm.correctAnswer.trim(),
      marks: Number(questionForm.marks),
      negativeMarks: Number(questionForm.negativeMarks),
    }
    try {
      if (editingId) {
        await api.patch(`/exams/${examId}/questions/${editingId}`, payload)
        setNotice('Question updated.')
      } else {
        await api.post(`/exams/${examId}/questions`, payload)
        setNotice('Question added.')
      }
      clearQuestionForm()
      await load()
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setQuestionSaving(false)
    }
  }

  const editQuestion = (question) => {
    setEditingId(question.id || question._id)
    setQuestionForm({
      questionText: question.questionText,
      options: (question.options || []).join('\n'),
      correctAnswer: question.correctAnswer || '',
      marks: String(question.marks),
      negativeMarks: String(question.negativeMarks || 0),
    })
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })
  }

  const deleteQuestion = async (questionId) => {
    if (!window.confirm('Delete this question? This cannot be undone.')) return
    setError('')
    try {
      await api.delete(`/exams/${examId}/questions/${questionId}`)
      setQuestions((current) => current.filter((question) => (question.id || question._id) !== questionId))
      setNotice('Question deleted.')
    } catch (requestError) {
      setError(getApiError(requestError))
    }
  }

  const publishExam = async () => {
    setSaving(true)
    setError('')
    try {
      const data = unwrap(await api.patch(`/exams/${examId}`, { status: 'published' }))
      setExam(data.exam)
      setNotice('Exam published. Students can start it during its scheduled window.')
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <LoadingState label="Loading exam editor..." />
  if (error && !isNew && !exam) return <ErrorState message={error} onRetry={retry} />

  const inputClass = 'mt-2 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100'

  return (
    <>
      <PageHeading eyebrow={isNew ? 'Exam builder' : 'Exam management'} title={isNew ? 'Create an exam' : exam?.title || 'Manage exam'} description={isNew ? 'Start with a draft, set the schedule, and add questions before publishing.' : 'Edit the exam details and manage its question set.'} action={!isNew && <StatusBadge status={exam?.status} />} />
      {error && <div className="mb-5"><ErrorState message={error} /></div>}
      {notice && <p className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{notice}</p>}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="mb-5"><h2 className="font-bold text-slate-900">Exam details</h2><p className="mt-1 text-sm text-slate-500">Set the exam duration, mark allocation, and availability window.</p></div>
        {locked && <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">This exam has started attempts. Grading and question settings are locked to protect historical results.</div>}
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={saveExam}>
          <label className="text-sm font-semibold text-slate-700 sm:col-span-2">Exam title<input className={inputClass} disabled={locked} maxLength={150} minLength={3} name="title" onChange={changeForm} required value={form.title} /></label>
          <label className="text-sm font-semibold text-slate-700 sm:col-span-2">Description<textarea className={inputClass} disabled={locked} maxLength={2000} name="description" onChange={changeForm} rows={3} value={form.description} /></label>
          <label className="text-sm font-semibold text-slate-700">Duration (minutes)<input className={inputClass} disabled={locked} max="1440" min="1" name="duration" onChange={changeForm} required step="any" type="number" value={form.duration} /></label>
          <label className="text-sm font-semibold text-slate-700">Total marks<input className={inputClass} disabled={locked} min="1" name="totalMarks" onChange={changeForm} required step="any" type="number" value={form.totalMarks} /></label>
          <label className="text-sm font-semibold text-slate-700">Starts at<input className={inputClass} disabled={locked} name="startTime" onChange={changeForm} required type="datetime-local" value={form.startTime} /></label>
          <label className="text-sm font-semibold text-slate-700">Ends at<input className={inputClass} disabled={locked} name="endTime" onChange={changeForm} required type="datetime-local" value={form.endTime} /></label>
          <div className="flex flex-wrap gap-3 sm:col-span-2">
            <button className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50" disabled={saving || locked} type="submit">{saving ? 'Saving...' : isNew ? 'Create draft' : 'Save exam details'}</button>
            {!isNew && exam?.status === 'draft' && questions.length > 0 && <button className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50" disabled={saving} onClick={publishExam} type="button">Publish exam</button>}
          </div>
        </form>
      </section>

      {!isNew && (
        <div className="mt-7 grid gap-7 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.8fr)]">
          <section>
            <div className="mb-4 flex items-end justify-between gap-3"><div><h2 className="text-lg font-bold text-slate-950">Question set</h2><p className="mt-1 text-sm text-slate-500">{questions.length} questions · {questionMarks} of {exam?.totalMarks} marks allocated</p></div></div>
            {questions.length === 0 ? <EmptyState title="No questions yet" message="Add at least one MCQ before you publish this exam." /> : (
              <div className="space-y-3">
                {questions.map((question, index) => (
                  <article className="rounded-2xl border border-slate-200 bg-white p-5" key={question.id || question._id}>
                    <div className="flex items-start justify-between gap-3"><span className="text-xs font-bold uppercase tracking-wide text-indigo-600">Question {index + 1}</span><span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{question.marks} marks</span></div>
                    <h3 className="mt-3 font-semibold leading-6 text-slate-900">{question.questionText}</h3>
                    <div className="mt-3 space-y-2">{(question.options || []).map((option) => <p className={`rounded-lg px-3 py-2 text-sm ${option === question.correctAnswer ? 'bg-emerald-50 font-semibold text-emerald-800' : 'bg-slate-50 text-slate-600'}`} key={option}>{option}{option === question.correctAnswer ? ' · Correct answer' : ''}</p>)}</div>
                    {!locked && !['completed', 'archived'].includes(exam?.status) && <div className="mt-4 flex gap-2 border-t border-slate-100 pt-3"><button className="rounded-lg px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50" onClick={() => editQuestion(question)} type="button">Edit</button><button className="rounded-lg px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50" onClick={() => deleteQuestion(question.id || question._id)} type="button">Delete</button></div>}
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="font-bold text-slate-950">{editingId ? 'Edit question' : 'Add a question'}</h2>
            <p className="mt-1 text-sm leading-5 text-slate-500">This backend currently supports multiple-choice questions.</p>
            {locked && <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Questions cannot be changed after students begin an attempt.</p>}
            <form className="mt-5 space-y-4" onSubmit={saveQuestion}>
              <label className="block text-sm font-semibold text-slate-700">Question<textarea className={inputClass} disabled={locked} maxLength={2000} minLength={3} onChange={(event) => setQuestionForm((current) => ({ ...current, questionText: event.target.value }))} required rows={3} value={questionForm.questionText} /></label>
              <label className="block text-sm font-semibold text-slate-700">Answer choices <span className="font-normal text-slate-400">(one per line)</span><textarea className={inputClass} disabled={locked} onChange={(event) => setQuestionForm((current) => ({ ...current, options: event.target.value }))} placeholder={'First choice\nSecond choice'} required rows={4} value={questionForm.options} /></label>
              <label className="block text-sm font-semibold text-slate-700">Correct answer<input className={inputClass} disabled={locked} onChange={(event) => setQuestionForm((current) => ({ ...current, correctAnswer: event.target.value }))} required value={questionForm.correctAnswer} /></label>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-sm font-semibold text-slate-700">Marks<input className={inputClass} disabled={locked} min="0.5" onChange={(event) => setQuestionForm((current) => ({ ...current, marks: event.target.value }))} required step="any" type="number" value={questionForm.marks} /></label>
                <label className="text-sm font-semibold text-slate-700">Negative marks<input className={inputClass} disabled={locked} min="0" onChange={(event) => setQuestionForm((current) => ({ ...current, negativeMarks: event.target.value }))} step="any" type="number" value={questionForm.negativeMarks} /></label>
              </div>
              <div className="flex gap-2">
                <button className="flex-1 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50" disabled={questionSaving || locked || ['completed', 'archived'].includes(exam?.status)} type="submit">{questionSaving ? 'Saving...' : editingId ? 'Save question' : 'Add question'}</button>
                {editingId && <button className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50" onClick={clearQuestionForm} type="button">Cancel</button>}
              </div>
            </form>
          </section>
        </div>
      )}
    </>
  )
}

export function TeacherReviewPage() {
  const { examId } = useParams()
  const [exam, setExam] = useState(null)
  const [submissions, setSubmissions] = useState([])
  const [drafts, setDrafts] = useState({})
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    try {
      const [examResponse, submissionResponse] = await Promise.all([
        api.get(`/exams/${examId}`),
        api.get(`/submissions/exam/${examId}`),
      ])
      const nextSubmissions = unwrap(submissionResponse).submissions || []
      setExam(unwrap(examResponse).exam)
      setSubmissions(nextSubmissions)
      setDrafts(Object.fromEntries(nextSubmissions.map((submission) => [
        submission._id,
        (submission.answers || []).map((answer) => ({
          questionId: answer.questionSnapshot?.questionId || examIdOf(answer.question),
          marksAwarded: Number(answer.marksAwarded || 0),
          feedback: answer.feedback || '',
        })),
      ])))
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
  const retry = () => {
    setLoading(true)
    load()
  }

  const updateDraft = (submissionId, index, field, value) => {
    setDrafts((current) => ({
      ...current,
      [submissionId]: current[submissionId].map((answer, answerIndex) => answerIndex === index ? { ...answer, [field]: value } : answer),
    }))
  }

  const saveEvaluation = async (submission) => {
    setBusyId(submission._id)
    setError('')
    setNotice('')
    try {
      await api.patch(`/submissions/${submission._id}/evaluation`, {
        answers: (drafts[submission._id] || []).map((answer) => ({
          questionId: answer.questionId,
          marksAwarded: Number(answer.marksAwarded),
          feedback: answer.feedback,
        })),
      })
      setNotice(`Evaluation saved for ${submission.student?.name || 'student'}.`)
      await load()
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setBusyId('')
    }
  }

  const publishResult = async (submission) => {
    if (!window.confirm(`Publish the result for ${submission.student?.name || 'this student'}?`)) return
    setBusyId(submission._id)
    setError('')
    setNotice('')
    try {
      await api.patch(`/submissions/${submission._id}/publish`)
      setNotice('Result published. The student can now view their marks.')
      await load()
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setBusyId('')
    }
  }

  if (loading) return <LoadingState label="Loading submissions..." />
  if (error && !exam) return <ErrorState message={error} onRetry={retry} />

  return (
    <>
      <PageHeading eyebrow="Review center" title={`Submissions${exam?.title ? ` · ${exam.title}` : ''}`} description="Review student answers, adjust marks and feedback, then publish results." action={<StatusBadge status={exam?.status} />} />
      {error && <div className="mb-5"><ErrorState message={error} /></div>}
      {notice && <p className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{notice}</p>}
      {submissions.length === 0 ? <EmptyState title="No submissions yet" message="Submitted attempts for this exam will show up here." /> : (
        <div className="space-y-6">
          {submissions.map((submission) => {
            const resultStatus = submission.resultStatus || 'submitted'
            const canReview = ['submitted', 'evaluated'].includes(resultStatus)
            return (
              <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7" key={submission._id}>
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5">
                  <div><h2 className="font-bold text-slate-950">{submission.student?.name || 'Student'}</h2><p className="mt-1 text-sm text-slate-500">{submission.student?.email || 'Student account'} · submitted {formatDate(submission.submittedAt)}</p></div>
                  <div className="flex items-center gap-3"><StatusBadge kind="result" status={resultStatus} /><span className="text-sm font-bold text-slate-700">{submission.obtainedMarks} / {submission.totalMarks}</span></div>
                </div>
                <div className="mt-5 space-y-4">
                  {(submission.answers || []).map((answer, index) => {
                    const question = answer.questionSnapshot || answer.question || {}
                    const draft = drafts[submission._id]?.[index] || {}
                    return (
                      <div className="rounded-xl bg-slate-50 p-4" key={draft.questionId || index}>
                        <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs font-bold uppercase tracking-wide text-indigo-600">Question {index + 1} · {question.marks ?? '—'} marks</p><p className="mt-2 font-semibold leading-6 text-slate-900">{question.questionText || 'Question text unavailable'}</p><p className="mt-2 text-sm text-slate-600"><span className="font-semibold">Student answer: </span>{answer.selectedOption || 'No answer selected'}</p><p className="mt-1 text-xs text-emerald-700">Correct answer: {answer.correctAnswer || 'Unavailable'}</p></div></div>
                        {canReview && (
                          <div className="mt-4 grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-[140px_1fr]">
                            <label className="text-xs font-bold text-slate-600">Marks awarded<input className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 outline-none focus:border-indigo-400" max={question.marks} min={-(question.negativeMarks || 0)} onChange={(event) => updateDraft(submission._id, index, 'marksAwarded', event.target.value)} step="0.01" type="number" value={draft.marksAwarded} /></label>
                            <label className="text-xs font-bold text-slate-600">Feedback<input className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 outline-none focus:border-indigo-400" maxLength={1000} onChange={(event) => updateDraft(submission._id, index, 'feedback', event.target.value)} placeholder="Optional feedback for the student" value={draft.feedback} /></label>
                          </div>
                        )}
                        {!canReview && answer.feedback && <p className="mt-3 text-sm text-slate-600"><span className="font-semibold">Feedback: </span>{answer.feedback}</p>}
                      </div>
                    )
                  })}
                </div>
                {canReview && <div className="mt-5 flex flex-wrap justify-end gap-3">
                  <button className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50" disabled={busyId === submission._id} onClick={() => saveEvaluation(submission)} type="button">{busyId === submission._id ? 'Saving...' : 'Save evaluation'}</button>
                  {resultStatus === 'evaluated' && <button className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50" disabled={busyId === submission._id} onClick={() => publishResult(submission)} type="button">Publish result</button>}
                </div>}
              </article>
            )
          })}
        </div>
      )}
    </>
  )
}
