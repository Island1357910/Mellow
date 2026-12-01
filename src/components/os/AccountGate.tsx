import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { accountSessionChanged, workshop, workshopURL, workshopWithTimeout, type WorkshopUser } from '../../lib/workshop.ts'
import { themeStyle } from '../../theme/applyTheme.ts'
import { BUNDLED_THEMES } from '../../theme/themes.ts'
import '../apps/workshop.css'

const Account = createContext<{ user: WorkshopUser; signOut: () => Promise<void> } | null>(null)

function unchangedUser(previous: WorkshopUser | null, next: WorkshopUser | null) {
  return previous === next || Boolean(previous && next && previous.id === next.id && previous.email === next.email &&
    previous.reviewer === next.reviewer && previous.warnings.length === next.warnings.length &&
    previous.warnings.every((warning, index) => warning.id === next.warnings[index].id))
}

export function useAccount() {
  return useContext(Account)
}

export function AccountGate({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<WorkshopUser | null>(null)
  const [checking, setChecking] = useState(Boolean(workshopURL))
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [connectionFailed, setConnectionFailed] = useState(false)
  const retryConnection = useRef<() => void>(() => {})
  const [dismissedWarning, dismissWarning] = useState(0)
  const sessionVersion = useRef(0)

  useEffect(() => {
    if (!workshopURL) return
    let live = true
    let pending: AbortController | undefined
    const verify = () => {
      if (pending) return
      pending = new AbortController()
      const version = sessionVersion.current
      const current = () => live && version === sessionVersion.current
      void workshopWithTimeout<WorkshopUser | null>('/auth/me', 'GET', undefined, pending)
        .then(value => {
          if (current()) {
            setUser(previous => unchangedUser(previous, value) ? previous : value)
            setConnectionFailed(false)
          }
        })
        .catch(() => {
          if (current()) setConnectionFailed(true)
        })
        .finally(() => { pending = undefined; if (current()) setChecking(false) })
    }
    retryConnection.current = verify
    verify()
    const expired = () => {
      sessionVersion.current++
      setUser(null)
      setNote('登录已失效，请重新登录。')
    }
    const verifyVisible = () => { if (!document.hidden) verify() }
    const timer = window.setInterval(verifyVisible, 60_000)
    document.addEventListener('visibilitychange', verifyVisible)
    window.addEventListener(accountSessionChanged, expired)
    window.addEventListener('online', verify)
    return () => {
      live = false
      pending?.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', verifyVisible)
      window.removeEventListener(accountSessionChanged, expired)
      window.removeEventListener('online', verify)
      retryConnection.current = () => {}
    }
  }, [])

  async function perform(operation: () => Promise<void>) {
    setBusy(true)
    setNote('')
    try { await operation() }
    catch (error) { setNote(error instanceof Error ? error.message : '暂时无法登录') }
    finally { setBusy(false) }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void perform(async () => {
      if (mode === 'reset') {
        await workshopWithTimeout('/auth/password/reset', 'POST', { email, password, code: code.trim() })
        setMode('login')
        setPassword('')
        setCode('')
        setNote('密码已重置，请使用新密码登录。')
        return
      }
      const signedIn = await workshopWithTimeout<WorkshopUser>('/auth/' + mode, 'POST', { email, password, ...(mode === 'register' ? { code: code.trim() } : {}) })
      sessionVersion.current++
      dismissWarning(0)
      setUser(signedIn)
      setConnectionFailed(false)
      setEmail('')
      setPassword('')
      setCode('')
    })
  }

  const warning = user?.warnings.find(item => item.id > dismissedWarning)
  if (user && !warning) return <Account.Provider value={{ user, signOut: async () => {
    await workshop('/auth/logout', 'POST')
    sessionVersion.current++
    setUser(null)
  } }}>{children}</Account.Provider>

  const theme = BUNDLED_THEMES.find(item => item.id === 'theme_macaron')!
  return <main className="mellow-account" style={themeStyle(theme)}>
    <section className="workshop account-card" aria-label="半糖账号">
      <header className="workshop-hero"><span>半糖 · Mellow</span><h1>{warning ? '账号警告' : '打开小手机'}</h1></header>
      {warning ? <>
        <p>{warning.message}</p>
        <button onClick={() => dismissWarning(warning.id)}>我知道了</button>
      </> : !workshopURL ? <p role="status">此版本尚未配置账号服务。</p>
        : checking ? <p role="status">正在检查登录状态…</p>
        : <>
          <nav className="workshop-tabs" aria-label="账号操作">
            <button type="button" disabled={busy} aria-pressed={mode === 'login'} onClick={() => { setMode('login'); setPassword(''); setCode(''); setNote('') }}>登录</button>
            <button type="button" disabled={busy} aria-pressed={mode === 'register'} onClick={() => { setMode('register'); setPassword(''); setCode(''); setNote('') }}>注册</button>
            <button type="button" disabled={busy} aria-pressed={mode === 'reset'} onClick={() => { setMode('reset'); setPassword(''); setCode(''); setNote('') }}>忘记密码</button>
          </nav>
          <form onSubmit={submit}>
            <label>邮箱<input type="email" autoComplete="username" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} /></label>
            {mode !== 'login' && <>
              <button type="button" disabled={busy || !email} onClick={() => void perform(async () => {
                await workshopWithTimeout(mode === 'reset' ? '/auth/password/email' : '/auth/email', 'POST', { email })
                setNote(mode === 'reset' ? '若该邮箱已绑定账号，将收到找回密码验证码。验证码 15 分钟内有效，请同时检查垃圾邮件。' : '请查收邮箱验证码。已有密码的账号可以直接登录。')
              })}>发送邮箱验证码</button>
              <label>邮箱验证码<input required autoComplete="one-time-code" value={code} onChange={event => setCode(event.target.value)} /></label>
            </>}
            <label>{mode === 'reset' ? '新密码' : '密码'}<input type="password" autoComplete={mode !== 'login' ? 'new-password' : 'current-password'} required minLength={12} maxLength={256} value={password} onChange={event => setPassword(event.target.value)} /></label>
            {mode !== 'login' && <p>密码至少 12 个字符。{mode === 'reset' && '请输入注册时绑定的邮箱，重置后需要重新登录。'}</p>}
            <button className="workshop-primary" disabled={busy}>{mode === 'reset' ? '重置密码' : mode === 'register' ? '注册并进入' : '登录并进入'}</button>
          </form>
        </>}
      {note && <p role="status">{note}</p>}
      {connectionFailed && <div role="status"><p>账号服务连接失败，请重试连接。</p><button type="button" disabled={busy} onClick={() => { setConnectionFailed(false); setNote(''); retryConnection.current() }}>重新连接</button></div>}
    </section>
  </main>
}
