import { useCallback, useEffect, useMemo, useState } from 'react'
import api, { tokenStorage, unwrap } from '../api/client'
import { AuthContext } from './useAuth'

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  const signOut = useCallback(async () => {
    try {
      if (tokenStorage.getAccessToken()) await api.post('/auth/logout')
    } finally {
      tokenStorage.clear()
      setUser(null)
    }
  }, [])

  useEffect(() => {
    let active = true

    const expireSession = () => {
      tokenStorage.clear()
      if (active) setUser(null)
    }

    window.addEventListener('examportal:session-expired', expireSession)
    const initialize = async () => {
      if (!tokenStorage.getAccessToken()) {
        if (active) setLoading(false)
        return
      }

      try {
        const { user: currentUser } = unwrap(await api.get('/auth/me'))
        if (active) setUser(currentUser)
      } catch {
        tokenStorage.clear()
        if (active) setUser(null)
      } finally {
        if (active) setLoading(false)
      }
    }

    initialize()
    return () => {
      active = false
      window.removeEventListener('examportal:session-expired', expireSession)
    }
  }, [])

  const authenticate = useCallback((data) => {
    tokenStorage.setTokens(data)
    setUser(data.user)
  }, [])

  const value = useMemo(
    () => ({ user, loading, authenticate, signOut, setUser }),
    [user, loading, authenticate, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
