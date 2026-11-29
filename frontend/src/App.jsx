import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from './components/AppLayout'
import { ProtectedRoute } from './components/ProtectedRoute'
import { useAuth } from './context/useAuth'
import { LoginPage, RegisterPage } from './pages/AuthPages'
import { AdminDashboard } from './pages/AdminDashboard'
import { AttemptPage } from './pages/AttemptPage'
import {
  StudentDashboard,
  StudentExamPage,
  StudentExamsPage,
  StudentPerformancePage,
  StudentProfilePage,
  StudentResultsPage,
  StudentSchedulePage,
} from './pages/StudentPages'
import { SubmissionDetailPage } from './pages/SubmissionDetailPage'
import { TeacherDashboard, TeacherExamEditorPage, TeacherReviewPage } from './pages/TeacherPages'

function DashboardRedirect() {
  const { user } = useAuth()
  if (!user) return <Navigate to="/login" replace />
  if (user.role === 'admin') return <Navigate to="/admin" replace />
  if (user.role === 'teacher') return <Navigate to="/teacher" replace />
  return <Navigate to="/student" replace />
}

function NotFound() {
  return (
    <div className="mx-auto max-w-xl rounded-3xl border border-slate-200 bg-white p-10 text-center shadow-sm">
      <p className="text-sm font-bold uppercase tracking-[0.18em] text-indigo-600">404</p>
      <h1 className="mt-3 text-2xl font-bold text-slate-950">Page not found</h1>
      <p className="mt-2 text-sm text-slate-500">The page you’re looking for doesn’t exist or has moved.</p>
      <Link className="mt-6 inline-flex rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700" to="/dashboard">Back to dashboard</Link>
    </div>
  )
}

function ApplicationRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route index element={<DashboardRedirect />} />
          <Route path="dashboard" element={<DashboardRedirect />} />
          <Route element={<ProtectedRoute roles={['student']} />}>
            <Route path="student" element={<StudentDashboard />} />
            <Route path="student/exams" element={<StudentExamsPage />} />
            <Route path="student/exams/:examId" element={<StudentExamPage />} />
            <Route path="student/schedule" element={<StudentSchedulePage />} />
            <Route path="student/performance" element={<StudentPerformancePage />} />
            <Route path="student/attempt/:attemptId" element={<AttemptPage />} />
            <Route path="student/results" element={<StudentResultsPage />} />
            <Route path="student/results/:submissionId" element={<SubmissionDetailPage />} />
            <Route path="student/profile" element={<StudentProfilePage />} />
          </Route>
          <Route element={<ProtectedRoute roles={['teacher']} />}>
            <Route path="teacher" element={<TeacherDashboard />} />
            <Route path="teacher/exams/new" element={<TeacherExamEditorPage />} />
            <Route path="teacher/exams/:examId" element={<TeacherExamEditorPage />} />
            <Route path="teacher/review/:examId" element={<TeacherReviewPage />} />
          </Route>
          <Route element={<ProtectedRoute roles={['admin']} />}>
            <Route path="admin" element={<AdminDashboard />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <ApplicationRoutes />
    </BrowserRouter>
  )
}
