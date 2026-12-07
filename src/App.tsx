import { lazy, Suspense, useEffect } from 'react'
import { flushSync } from 'react-dom'
import { Route, Router, Switch, useLocation } from 'wouter'
import { useHashLocation } from 'wouter/use-hash-location'
import { CommandBar, openCommandBar } from './components/CommandBar'
import { flushPendingSaves } from './components/hooks'
import { Logo } from './components/Logo'
import { Sidebar, TabBar } from './components/Nav'
import { Toaster } from './components/Toaster'
import { UpdatePrompt } from './components/UpdatePrompt'
import { useLoadError, useReady } from './data/store'
import { Cigars } from './screens/Cigars'
import { Home } from './screens/Home'
import { Journal } from './screens/Journal'
import { LogFinish } from './screens/LogFinish'
import { LogPicker } from './screens/LogPicker'
import { LogScores } from './screens/LogScores'

// The front page, the journal, the cigar list, and the quick log open at once. The other
// screens load the first time they are opened. Every one is kept on the device, so this
// works with no signal.
const Compare = lazy(() => import('./screens/Compare').then((m) => ({ default: m.Compare })))
const Humidor = lazy(() => import('./screens/Humidor').then((m) => ({ default: m.Humidor })))
const LogFull = lazy(() => import('./screens/LogFull').then((m) => ({ default: m.LogFull })))
const Lounge = lazy(() => import('./screens/Lounge').then((m) => ({ default: m.Lounge })))
const Makers = lazy(() => import('./screens/Makers').then((m) => ({ default: m.Makers })))
const Session = lazy(() => import('./screens/Session').then((m) => ({ default: m.Session })))
const Settings = lazy(() => import('./screens/Settings').then((m) => ({ default: m.Settings })))
const Stats = lazy(() => import('./screens/Stats').then((m) => ({ default: m.Stats })))
const Wishlist = lazy(() => import('./screens/Wishlist').then((m) => ({ default: m.Wishlist })))

// Dev tools are compiled out of the production build.
const DevScreen = import.meta.env.DEV ? lazy(() => import('./dev/DevScreen')) : null

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

function Shell() {
  // Only these two. A save changes neither, so the shell is not redrawn by one.
  const ready = useReady()
  const loadError = useLoadError()
  const [path, navigate] = useLocation()
  const inFlow = path.startsWith('/log')

  // Start each screen at the top.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on every route change
  useEffect(() => {
    // Block body on purpose: newer Chrome returns a Promise from scrollTo.
    window.scrollTo(0, 0)
  }, [path])

  // Save anything still being typed when the page is hidden or closed.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushPendingSaves()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flushPendingSaves)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', flushPendingSaves)
    }
  }, [])

  // "/" focuses search, "n" starts a new log. Neither fires while typing in a field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return
      if (document.querySelector('dialog[open]')) return
      if (event.key === '/') {
        event.preventDefault()
        // Focus the search on this screen if it has one, otherwise go to the journal's.
        const find = () =>
          document.querySelector<HTMLElement>(
            '#journal-search, #cigar-list-search, #lounge-search, #makers-search',
          )
        if (!find()) navigate('/journal')
        // The journal may arrive a moment later when the screen change is animated.
        requestAnimationFrame(() => find()?.focus())
        setTimeout(() => {
          if (!isTyping(document.activeElement)) find()?.focus()
        }, 150)
      } else if (event.key === 'n') {
        event.preventDefault()
        navigate('/log')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate])

  if (loadError) {
    return (
      <>
        <UpdatePrompt />
        <div className="page">
          <h1>Could not open your journal</h1>
          <p className="error-text" role="alert">
            {loadError}
          </p>
          <p className="muted">Your data has not been changed. Close the app and open it again.</p>
        </div>
      </>
    )
  }

  if (!ready) {
    return (
      <>
        <UpdatePrompt />
        <div className="splash" role="status" aria-label="Opening your journal">
          <Logo className="splash-mark" />
        </div>
      </>
    )
  }

  return (
    <div className={inFlow ? 'app in-flow' : 'app'}>
      <Sidebar onJump={openCommandBar} />
      <main className="app-main">
        <UpdatePrompt />
        <Suspense fallback={<div className="page" aria-busy="true" />}>
          <Switch>
            <Route path="/">
              <Home />
            </Route>
            <Route path="/journal">
              <Journal />
            </Route>
            <Route path="/smokes/:id">{(params) => <Journal selectedId={params.id} />}</Route>
            <Route path="/log">
              <LogPicker />
            </Route>
            <Route path="/log/:id/scores">{(params) => <LogScores id={params.id} />}</Route>
            <Route path="/log/:id/finish">{(params) => <LogFinish id={params.id} />}</Route>
            <Route path="/log/:id/session">{(params) => <Session id={params.id} />}</Route>
            <Route path="/log/:id/full/:step">
              {(params) => <LogFull id={params.id} step={params.step} />}
            </Route>
            <Route path="/humidor">
              <Humidor />
            </Route>
            <Route path="/humidor/:id">{(params) => <Humidor selectedId={params.id} />}</Route>
            <Route path="/stats">
              <Stats />
            </Route>
            <Route path="/cigars">
              <Cigars />
            </Route>
            <Route path="/cigars/:id">{(params) => <Cigars selectedId={params.id} />}</Route>
            <Route path="/lounge">
              <Lounge />
            </Route>
            <Route path="/lounge/:id">{(params) => <Lounge selectedId={params.id} />}</Route>
            <Route path="/makers">
              <Makers />
            </Route>
            <Route path="/wishlist">
              <Wishlist />
            </Route>
            <Route path="/compare">
              <Compare />
            </Route>
            <Route path="/settings">
              <Settings />
            </Route>
            {DevScreen && (
              <Route path="/dev">
                <DevScreen />
              </Route>
            )}
            <Route>
              <Home />
            </Route>
          </Switch>
        </Suspense>
      </main>
      {!inFlow && <TabBar />}
      <CommandBar />
      <Toaster />
    </div>
  )
}

type Navigate = (to: string, options?: { replace?: boolean; state?: unknown }) => void

/**
 * Screens change with a short cross-fade where the browser can do it (View Transitions).
 * A save is never behind this: taps save first, then move. Corrections to the address
 * (replace) and reduced motion skip it.
 */
function aroundNav(navigate: Navigate, to: string, options?: { replace?: boolean }) {
  const plain =
    typeof document.startViewTransition !== 'function' ||
    options?.replace ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (plain) {
    navigate(to, options)
    return
  }
  document.startViewTransition(() => {
    flushSync(() => navigate(to, options))
    window.scrollTo(0, 0)
  })
}

export function App() {
  return (
    <Router hook={useHashLocation} aroundNav={aroundNav}>
      <Shell />
    </Router>
  )
}
