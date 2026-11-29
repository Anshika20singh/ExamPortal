import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowLeft, ArrowRight, Bookmark, Check, CheckCircle2, Clock3, Send } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import api, { getApiError, unwrap } from '../api/client'
import { ErrorState, LoadingState } from '../components/States'
import { formatClock, examIdOf } from '../lib/format'

export function AttemptPage() {
  const { attemptId } = useParams()
  const navigate = useNavigate()
  const [attempt, setAttempt] = useState(null)
  const [questions, setQuestions] = useState([])
  const [answers, setAnswers] = useState({})
  const [markedForReview, setMarkedForReview] = useState({})
  const [currentIndex, setCurrentIndex] = useState(0)
  const [remainingSeconds, setRemainingSeconds] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [saveState, setSaveState] = useState('saved')
  const [submitting, setSubmitting] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const saveTimer = useRef()
  const saveQueue = useRef(Promise.resolve())
  const latestAnswers = useRef({})
  const submitStarted = useRef(false)

  const load = useCallback(async () => {
    try {
      const data = unwrap(await api.get(`/attempts/${attemptId}`))
      const activeAttempt = data.attempt
      if (activeAttempt.status !== 'in_progress') {
        navigate('/student/results', { replace: true, state: { notice: 'This attempt has already been submitted.' } })
        return
      }

      let questionList = activeAttempt.questionSnapshots || []
      if (!questionList.length) {
        const examId = examIdOf(activeAttempt.exam)
        const questionData = unwrap(await api.get(`/exams/${examId}/questions`))
        questionList = questionData.questions || []
      }

      const initialAnswers = Object.fromEntries(
        (activeAttempt.answers || []).map((answer) => [examIdOf(answer.question), answer.selectedOption]),
      )
      setAttempt(activeAttempt)
      setQuestions(questionList)
      setAnswers(initialAnswers)
      latestAnswers.current = initialAnswers
      setRemainingSeconds(data.remainingSeconds || 0)
      setError('')
    } catch (requestError) {
      setError(getApiError(requestError))
    } finally {
      setLoading(false)
    }
  }, [attemptId, navigate])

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

  const persistAnswers = useCallback((answerState) => {
    const request = saveQueue.current.catch(() => {}).then(async () => {
      setSaveState('saving')
      setSaveError('')
      const payload = Object.entries(answerState).map(([questionId, selectedOption]) => ({
        questionId,
        selectedOption,
      }))
      if (payload.length === 0) {
        setSaveState('saved')
        return
      }
      await api.put(`/attempts/${attemptId}/answers`, { answers: payload })
      setSaveState('saved')
    })
    saveQueue.current = request
    return request
  }, [attemptId])

  useEffect(() => {
    if (!attempt || attempt.status !== 'in_progress') return undefined
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      persistAnswers(latestAnswers.current).catch((requestError) => {
        setSaveState('error')
        setSaveError(getApiError(requestError, 'Your answer could not be saved. Please try again.'))
      })
    }, 500)
    return () => clearTimeout(saveTimer.current)
  }, [answers, attempt, persistAnswers])

  useEffect(() => {
    if (!attempt || attempt.status !== 'in_progress') return undefined
    const timer = setInterval(() => {
      setRemainingSeconds((value) => Math.max(0, value - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [attempt])

  const submitAttempt = useCallback(async (automatic = false) => {
    if (!attempt || submitStarted.current) return
    if (!automatic && !window.confirm('Submit your exam now? You will not be able to change your answers afterward.')) return

    submitStarted.current = true
    clearTimeout(saveTimer.current)
    setSubmitting(true)
    setError('')
    try {
      if (!automatic) {
        await saveQueue.current
        await persistAnswers(latestAnswers.current)
      }
      await api.post('/submissions', { attemptId })
      navigate('/student/results', {
        replace: true,
        state: { notice: automatic ? 'Your exam was submitted when the timer ended.' : 'Your exam has been submitted.' },
      })
    } catch (requestError) {
      const status = requestError.response?.status
      if (status === 409) {
        navigate('/student/results', { replace: true, state: { notice: 'This attempt was already submitted.' } })
        return
      }
      submitStarted.current = false
      setError(getApiError(requestError, 'Unable to submit your exam.'))
    } finally {
      setSubmitting(false)
    }
  }, [attempt, attemptId, navigate, persistAnswers])

  useEffect(() => {
    if (remainingSeconds === 0 && attempt?.status === 'in_progress' && !loading) {
      const timer = setTimeout(() => submitAttempt(true), 0)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [remainingSeconds, attempt, loading, submitAttempt])

  const chooseAnswer = (questionId, value) => {
    setAnswers((current) => {
      const next = { ...current, [questionId]: value }
      latestAnswers.current = next
      return next
    })
  }
  const toggleReviewMark = (questionId) => {
    setMarkedForReview((current) => ({ ...current, [questionId]: !current[questionId] }))
  }

  const leaveAttempt = async () => {
    if (!window.confirm('Leave this exam? Your latest answers will be saved first.')) return
    clearTimeout(saveTimer.current)
    setLeaving(true)
    try {
      await saveQueue.current
      await persistAnswers(latestAnswers.current)
      navigate('/student', { replace: true })
    } catch (requestError) {
      setSaveError(getApiError(requestError, 'Your latest answers could not be saved. Stay on this page and try again.'))
      setSaveState('error')
    } finally {
      setLeaving(false)
    }
  }

  if (loading) return <LoadingState label="Preparing your exam..." />
  if (error && !attempt) return <ErrorState message={error} onRetry={retry} />
  if (!attempt || questions.length === 0) return <ErrorState message="There are no questions available for this attempt. Contact your instructor for help." />

  const question = questions[currentIndex]
  const questionId = examIdOf(question.question || question._id || question.id)
  const answeredCount = Object.values(answers).filter((value) => value !== null && value !== undefined && value !== '').length
  const isLowTime = remainingSeconds <= 300

  return (
    <div className="-mx-4 -my-7 min-h-[calc(100vh-72px)] bg-slate-100 sm:-mx-7 sm:-my-9 lg:-mx-10">
      <header className="sticky top-[72px] z-10 border-b border-slate-200 bg-white px-4 py-4 sm:px-7 lg:px-10">
        <div className="mx-auto grid max-w-[1440px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 sm:flex sm:justify-between sm:gap-4">
          <div className="min-w-0 sm:flex-1">
            <p className="truncate text-sm font-bold text-slate-900">{attempt.examSnapshot?.title || attempt.exam?.title || 'Exam attempt'}</p>
            <p className="mt-1 text-xs text-slate-500">{answeredCount} of {questions.length} answered</p>
          </div>
          <div className={`flex shrink-0 items-center gap-2 rounded-xl px-2.5 py-2 font-mono text-base font-bold tabular-nums sm:px-3 sm:text-lg ${isLowTime ? 'bg-rose-50 text-rose-700' : 'bg-indigo-50 text-indigo-700'}`}>
            <Clock3 className="h-4 w-4" /> {formatClock(remainingSeconds)}
          </div>
          <div aria-live="polite" className="min-w-0 text-left text-[11px] text-slate-500 sm:min-w-32 sm:text-right sm:text-xs">
            {saveState === 'saving' ? 'Saving answers...' : saveState === 'error' ? 'Save failed' : <span className="inline-flex items-center gap-1"><Check className="h-3.5 w-3.5 text-emerald-600" /> All changes saved</span>}
          </div>
          <button className="justify-self-end rounded-xl bg-indigo-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 sm:px-4 sm:text-sm" disabled={submitting} onClick={() => submitAttempt(false)} type="button">
            {submitting ? 'Submitting...' : 'Submit exam'}
          </button>
        </div>
      </header>
      <div className="mx-auto grid max-w-[1440px] gap-5 px-4 py-6 sm:px-7 lg:grid-cols-[minmax(0,1fr)_280px] lg:px-10 lg:py-8">
        <main className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
          {isLowTime && <div className="mb-6 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />Less than five minutes remain. Your saved answers will be submitted automatically when time runs out.</div>}
          {error && <div className="mb-5"><ErrorState message={error} /></div>}
          {saveError && <p className="mb-5 rounded-xl bg-rose-50 p-3 text-sm text-rose-700" role="alert">{saveError}</p>}
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-600">Question {currentIndex + 1} <span className="text-slate-400">/ {questions.length}</span></span>
            {question.marks != null && <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">{question.marks} marks</span>}
          </div>
          <h1 className="mt-5 text-xl font-bold leading-8 text-slate-950 sm:text-2xl">{question.questionText}</h1>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-500">Choose one answer.</p>
            <button
              aria-pressed={Boolean(markedForReview[questionId])}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition ${markedForReview[questionId] ? 'border-primary bg-rose-50 text-primary' : 'border-slate-200 text-slate-600 hover:bg-background'}`}
              onClick={() => toggleReviewMark(questionId)}
              type="button"
            >
              <Bookmark className={`h-4 w-4 ${markedForReview[questionId] ? 'fill-current' : ''}`} />
              {markedForReview[questionId] ? 'Marked for review' : 'Mark for review'}
            </button>
          </div>
          <div className="mt-7 space-y-3">
            {(question.options || []).map((option, index) => {
              const checked = answers[questionId] === option
              return (
                <label className={`flex cursor-pointer items-center gap-4 rounded-xl border p-4 transition ${checked ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-100' : 'border-slate-200 hover:border-indigo-200 hover:bg-slate-50'}`} key={`${questionId}-${option}`}>
                  <input checked={checked} className="h-4 w-4 accent-indigo-600" name={`question-${questionId}`} onChange={() => chooseAnswer(questionId, option)} type="radio" />
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-xs font-bold ${checked ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500'}`}>{String.fromCharCode(65 + index)}</span>
                  <span className={`text-sm leading-6 ${checked ? 'font-semibold text-indigo-950' : 'text-slate-700'}`}>{option}</span>
                </label>
              )
            })}
          </div>
          <div className="mt-8 flex items-center justify-between border-t border-slate-100 pt-5">
            <button className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40" disabled={currentIndex === 0} onClick={() => setCurrentIndex((index) => index - 1)} type="button"><ArrowLeft className="h-4 w-4" /> Previous</button>
            {currentIndex < questions.length - 1 ?
              <button className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700" onClick={() => setCurrentIndex((index) => index + 1)} type="button">Next question <ArrowRight className="h-4 w-4" /></button> :
              <button className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700" onClick={() => submitAttempt(false)} type="button"><Send className="h-4 w-4" /> Finish exam</button>}
          </div>
        </main>
        <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:sticky lg:top-32">
          <h2 className="font-bold text-slate-900">Question navigator</h2>
          <p className="mt-1 text-xs text-slate-500">Select a question to jump to it.</p>
          <div className="mt-5 grid grid-cols-5 gap-2 lg:grid-cols-4">
            {questions.map((item, index) => {
              const id = examIdOf(item.question || item._id || item.id)
              const answered = answers[id] !== null && answers[id] !== undefined && answers[id] !== ''
              const isCurrent = index === currentIndex
              const isMarked = Boolean(markedForReview[id])
              const stateLabel = isMarked ? 'marked for review' : answered ? 'answered' : 'unanswered'
              const paletteStyle = isCurrent
                ? 'bg-primary text-white ring-2 ring-muted'
                : isMarked
                  ? 'bg-primary text-white'
                  : answered
                    ? 'bg-muted text-primary'
                    : 'bg-background text-slate-600 hover:bg-slate-200'
              return (
                <button
                  aria-label={`Go to question ${index + 1}, ${isCurrent ? 'current, ' : ''}${stateLabel}`}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`relative aspect-square rounded-lg text-xs font-bold transition ${paletteStyle}`}
                  key={id || index}
                  onClick={() => setCurrentIndex(index)}
                  type="button"
                >
                  {index + 1}
                  {isMarked && <Bookmark aria-hidden="true" className={`absolute right-1 top-1 h-3 w-3 ${isCurrent ? 'fill-current' : ''}`} />}
                </button>
              )
            })}
          </div>
          <div className="mt-5 flex flex-wrap gap-x-4 gap-y-2 border-t border-slate-100 pt-4 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-indigo-600" />Current</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-500" />Answered</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-slate-300" />Unanswered</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-primary" />Review</span>
          </div>
          <p className="mt-4 flex items-center gap-2 text-xs text-slate-400"><CheckCircle2 className="h-4 w-4 text-emerald-600" />Answers save automatically</p>
          <button className="mt-4 inline-flex text-xs font-semibold text-slate-400 hover:text-indigo-700 disabled:opacity-50" disabled={leaving || submitting} onClick={leaveAttempt} type="button">{leaving ? 'Saving before you leave...' : 'Leave exam'}</button>
        </aside>
      </div>
    </div>
  )
}
