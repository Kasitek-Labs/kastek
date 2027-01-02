import * as React from 'react'
import { LogOut } from 'lucide-react'
import kasitekLogo from '../marks/kasitek.png'
import { validateOrganisationName } from '../lib/billing-data'

export function FirstOrganisationOnboarding({
  userEmail,
  creating,
  error,
  recoveryPending,
  onCreate,
  onRetryLoad,
  onSignOut,
}: {
  userEmail: string
  creating: boolean
  error: string | null
  recoveryPending: boolean
  onCreate: (name: string) => Promise<void>
  onRetryLoad: () => Promise<void>
  onSignOut: () => Promise<void>
}) {
  const [name, setName] = React.useState('')
  const [attempted, setAttempted] = React.useState(false)
  const validation = validateOrganisationName(name)
  const visibleError = attempted && !validation.ok ? validation.error : null

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAttempted(true)
    if (!validation.ok || creating) return
    await onCreate(validation.value)
  }

  return (
    <div className="gate">
      <div className="gate-card">
        <div className="gate-brand">
          <span className="logo">
            <img src={kasitekLogo} alt="" />
          </span>
          <b>KasiTek Console</b>
        </div>
        <div data-testid="onboarding-first-organisation">
          <h1>Create your organisation</h1>
          {userEmail ? <p>{userEmail}</p> : null}
          {recoveryPending ? (
            <>
              {error ? (
                <p className="gate-error" role="alert">
                  {error}
                </p>
              ) : null}
              <div className="gate-actions">
                <button
                  type="button"
                  className="btn primary"
                  disabled={creating}
                  onClick={() => void onRetryLoad()}
                >
                  {creating ? 'Loading…' : 'Retry'}
                </button>
                <button type="button" className="btn" onClick={() => void onSignOut()}>
                  <LogOut aria-hidden="true" />
                  Sign out
                </button>
              </div>
            </>
          ) : (
            <form onSubmit={(event) => void handleSubmit(event)} noValidate>
              <label className="gate-field">
                <small>Organisation name</small>
                <input
                  name="organisation-name"
                  aria-label="Organisation name"
                  autoComplete="organization"
                  autoFocus
                  value={name}
                  disabled={creating}
                  onChange={(event) => setName(event.target.value)}
                  onBlur={() => setAttempted(true)}
                />
              </label>
              {visibleError ? (
                <p className="gate-field-error" role="alert">
                  {visibleError}
                </p>
              ) : null}
              {error ? (
                <p className="gate-error" role="alert">
                  {error}
                </p>
              ) : null}
              <div className="gate-actions">
                <button type="submit" className="btn primary" disabled={creating}>
                  {creating ? 'Creating…' : error ? 'Try again' : 'Create organisation'}
                </button>
                <button type="button" className="btn" onClick={() => void onSignOut()}>
                  <LogOut aria-hidden="true" />
                  Sign out
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
