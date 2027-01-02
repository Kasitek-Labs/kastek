import * as React from 'react'
import { X } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@kasitek-labs/ui/alert-dialog'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@kasitek-labs/ui/dialog'
import type { ConsoleConfig, ProductId } from '../lib/config'
import { validateInvitation, type DemoState, type Role } from '../lib/model'
import { PersonAvatar, ProductMark } from './Brand'

interface ManageAccessDialogProps {
  config: ConsoleConfig
  productId: ProductId
  state: DemoState
  onClose: () => void
  onSave: (personIds: string[]) => void
}

export function ManageAccessDialog({
  config,
  productId,
  state,
  onClose,
  onSave,
}: ManageAccessDialogProps) {
  const product = config.products.find((item) => item.id === productId)
  const [selected, setSelected] = React.useState<string[]>(() => [...state.access[productId]])

  if (!product) return null

  function toggle(personId: string, enabled: boolean) {
    setSelected((current) =>
      enabled
        ? current.includes(personId)
          ? current
          : [...current, personId]
        : current.filter((id) => id !== personId),
    )
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="console-dialog" showCloseButton={false} aria-describedby={undefined}>
        <div className="row">
          <DialogTitle asChild>
            <h2>
              <ProductMark productId={productId} />
              {product.name} access
            </h2>
          </DialogTitle>
          <i aria-hidden="true" />
          <DialogClose asChild>
            <button type="button" className="square" aria-label="Close">
              <X aria-hidden="true" />
            </button>
          </DialogClose>
        </div>
        <p>
          Choose who can open {product.name} in {state.org}.
        </p>
        {state.people.map((person) => {
          const isOwner = person.role === 'Owner'
          const checked = isOwner || selected.includes(person.id)
          return (
            <label className="check" key={person.id}>
              <input
                type="checkbox"
                checked={checked}
                disabled={isOwner}
                aria-label={`${person.name} · ${product.name}`}
                onChange={(event) => toggle(person.id, event.target.checked)}
              />
              <PersonAvatar person={person} />
              {person.name}
              <i aria-hidden="true" />
              <small>{person.role}</small>
            </label>
          )
        })}
        <div className="row actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => onSave([...selected, 'enoch'])}
          >
            Save changes
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

interface InviteDialogProps {
  org: string
  state: DemoState
  live?: boolean
  onClose: () => void
  onCreate: (email: string, role: Exclude<Role, 'Owner'>) => void | Promise<void>
}

export function InviteDialog({ org, state, live = false, onClose, onCreate }: InviteDialogProps) {
  const [email, setEmail] = React.useState('')
  const [role, setRole] = React.useState<Exclude<Role, 'Owner'>>('Member')
  const [attempted, setAttempted] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const validation = React.useMemo(() => validateInvitation(state, email), [state, email])
  const visibleError = attempted && !validation.ok ? validation.error : error

  function handleChange(value: string) {
    setEmail(value)
    if (attempted) {
      const result = validateInvitation(state, value)
      setError(result.ok ? null : result.error)
    } else {
      setError(null)
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAttempted(true)
    const result = validateInvitation(state, email)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onCreate(result.email, role)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Invitation failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="console-dialog" showCloseButton={false} aria-describedby={undefined}>
        <div className="row">
          <DialogTitle asChild>
            <h2>Invite member</h2>
          </DialogTitle>
          <i aria-hidden="true" />
          <DialogClose asChild>
            <button type="button" className="square" aria-label="Close">
              <X aria-hidden="true" />
            </button>
          </DialogClose>
        </div>
        <p>{live ? `Send an invitation to join ${org}.` : `Preview an invitation to ${org}. No email is sent.`}</p>
        <form onSubmit={handleSubmit} noValidate>
          <label htmlFor="invite-email">Email address</label>
          <input
            id="invite-email"
            type="email"
            value={email}
            placeholder="name@company.com"
            autoComplete="off"
            aria-invalid={visibleError ? true : undefined}
            aria-describedby={visibleError ? 'invite-email-error' : undefined}
            onChange={(event) => handleChange(event.target.value)}
          />
          {visibleError ? (
            <div id="invite-email-error" className="field-error" role="alert">
              {visibleError}
            </div>
          ) : null}
          <label htmlFor="invite-role">Organisation role</label>
          <select
            id="invite-role"
            value={role}
            onChange={(event) => setRole(event.target.value as Exclude<Role, 'Owner'>)}
          >
            <option value="Member">Member</option>
            <option value="Admin">Admin</option>
          </select>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? 'Creating…' : 'Create invitation'}
          </button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

interface SearchDialogProps {
  pages: Array<{ label: string; icon: React.ComponentType<{ 'aria-hidden'?: boolean }> }>
  onClose: () => void
  onSelect: (label: string) => void
}

export function SearchDialog({ pages, onClose, onSelect }: SearchDialogProps) {
  const [query, setQuery] = React.useState('')
  const normalized = query.trim().toLowerCase()
  const matches = pages.filter((page) => page.label.toLowerCase().includes(normalized))

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="console-dialog" showCloseButton={false} aria-describedby={undefined}>
        <div className="row">
          <DialogTitle asChild>
            <h2>Go to</h2>
          </DialogTitle>
          <i aria-hidden="true" />
          <DialogClose asChild>
            <button type="button" className="square" aria-label="Close">
              <X aria-hidden="true" />
            </button>
          </DialogClose>
        </div>
        <input
          type="search"
          autoFocus
          aria-label="Find page"
          placeholder="Search console…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="search-links">
          {matches.map((page) => {
            const Icon = page.icon
            return (
              <button
                key={page.label}
                type="button"
                className="square search-link"
                onClick={() => onSelect(page.label)}
              >
                <Icon aria-hidden={true} />
                {page.label}
              </button>
            )
          })}
        </div>
        {matches.length === 0 ? <p>No pages found</p> : null}
      </DialogContent>
    </Dialog>
  )
}

interface ConfirmRemoveMemberDialogProps {
  name: string
  onClose: () => void
  onConfirm: () => void | Promise<void>
}

export function ConfirmRemoveMemberDialog({
  name,
  onClose,
  onConfirm,
}: ConfirmRemoveMemberDialogProps) {
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  async function handleConfirm() {
    setBusy(true)
    setError(null)
    try {
      await onConfirm()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not remove member')
    } finally {
      setBusy(false)
    }
  }
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <AlertDialogContent className="console-dialog" aria-describedby={undefined}>
        <AlertDialogHeader>
          <AlertDialogTitle asChild>
            <h2>Remove {name}?</h2>
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <p>They lose access to this organisation.</p>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? (
          <div className="field-error" role="alert">
            {error}
          </div>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel className="btn">Cancel</AlertDialogCancel>
          <AlertDialogAction className="btn danger" disabled={busy} onClick={() => void handleConfirm()}>
            {busy ? 'Removing…' : 'Remove'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

interface ResetDemoDialogProps {
  onClose: () => void
  onConfirm: () => void
}

export function ResetDemoDialog({ onClose, onConfirm }: ResetDemoDialogProps) {
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <AlertDialogContent className="console-dialog" aria-describedby={undefined}>
        <AlertDialogHeader>
          <AlertDialogTitle asChild>
            <h2>Reset demo data?</h2>
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <p>Clears local edits and restores sample data.</p>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="btn">Cancel</AlertDialogCancel>
          <AlertDialogAction className="btn danger" onClick={onConfirm}>
            Reset
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
