import axios from 'axios'

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api').replace(/\/+$/, '')
const ACCESS_TOKEN_KEY = 'examportal.accessToken'
const REFRESH_TOKEN_KEY = 'examportal.refreshToken'

export const tokenStorage = {
  getAccessToken: () => sessionStorage.getItem(ACCESS_TOKEN_KEY),
  getRefreshToken: () => sessionStorage.getItem(REFRESH_TOKEN_KEY),
  setTokens: ({ accessToken, refreshToken }) => {
    sessionStorage.setItem(ACCESS_TOKEN_KEY, accessToken)
    sessionStorage.setItem(REFRESH_TOKEN_KEY, refreshToken)
  },
  clear: () => {
    sessionStorage.removeItem(ACCESS_TOKEN_KEY)
    sessionStorage.removeItem(REFRESH_TOKEN_KEY)
  },
}

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 20000,
})

api.interceptors.request.use((config) => {
  const token = tokenStorage.getAccessToken()
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

let refreshPromise

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config
    const requestUrl = originalRequest?.url || ''

    if (error.response?.status === 401 && originalRequest?._retried) {
      tokenStorage.clear()
      window.dispatchEvent(new Event('examportal:session-expired'))
      return Promise.reject(error)
    }

    if (
      error.response?.status !== 401 ||
      !originalRequest ||
      originalRequest._retried ||
      requestUrl.includes('/auth/login') ||
      requestUrl.includes('/auth/register') ||
      requestUrl.includes('/auth/refresh-token')
    ) {
      return Promise.reject(error)
    }

    const currentAccessToken = tokenStorage.getAccessToken()
    const sentAuthorization = originalRequest.headers?.Authorization
    if (currentAccessToken && sentAuthorization !== `Bearer ${currentAccessToken}`) {
      originalRequest._retried = true
      originalRequest.headers.Authorization = `Bearer ${currentAccessToken}`
      return api(originalRequest)
    }

    const refreshToken = tokenStorage.getRefreshToken()
    if (!refreshToken) {
      tokenStorage.clear()
      window.dispatchEvent(new Event('examportal:session-expired'))
      return Promise.reject(error)
    }

    originalRequest._retried = true
    try {
      if (!refreshPromise) {
        refreshPromise = axios
          .post(`${API_BASE_URL}/auth/refresh-token`, { refreshToken }, { timeout: 20000 })
          .then((response) => {
            const data = response.data?.data
            if (!data?.accessToken || !data?.refreshToken) {
              throw new Error('The server returned an invalid refresh response.')
            }
            tokenStorage.setTokens(data)
            return data.accessToken
          })
          .finally(() => {
            refreshPromise = undefined
          })
      }

      const accessToken = await refreshPromise
      originalRequest.headers.Authorization = `Bearer ${accessToken}`
      return api(originalRequest)
    } catch (refreshError) {
      tokenStorage.clear()
      window.dispatchEvent(new Event('examportal:session-expired'))
      return Promise.reject(refreshError)
    }
  },
)

export const getApiError = (error, fallback = 'Something went wrong. Please try again.') => {
  const status = error?.response?.status
  const message = error?.response?.data?.message

  if (status === 429) return message || 'Too many requests. Please wait a moment and try again.'
  if (status === 401) return message || 'Your session has expired. Please sign in again.'
  if (status === 403) return message || 'You do not have permission to do that.'
  if (status === 0 || error?.code === 'ERR_NETWORK') {
    return 'Could not reach the ExamPortal API. Check the server and API URL.'
  }

  return message || fallback
}

export const unwrap = (response) => response.data?.data

export default api
