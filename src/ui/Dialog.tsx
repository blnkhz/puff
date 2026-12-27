import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export function Dialog({
  title,
  small,
  onClose,
  children,
}: {
  title: string
  small?: boolean
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // Closes while it's still on the page, or the browser can't put focus back where it was.
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={small ? 'dialog small' : 'dialog'}
      aria-label={title}
      // Escape
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      // A press on the dialog itself, rather than something in it, is on the backdrop.
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div>
        <header>
          <h2>{title}</h2>
          <button type="button" className="chip" onClick={onClose}>
            Close
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

/** Something to paste elsewhere, with a button that copies it. */
export function Code({ children }: { children: string }) {
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!done) return
    const id = setTimeout(() => setDone(false), 1800)
    return () => clearTimeout(id)
  }, [done])
  return (
    <div className="code">
      <pre className="mono" tabIndex={0}>
        {children}
      </pre>
      <button type="button" className="chip" onClick={() => void navigator.clipboard.writeText(children).then(() => setDone(true))}>
        <span aria-live="polite">{done ? 'Copied' : 'Copy'}</span>
      </button>
    </div>
  )
}

/** Like Segmented, for choices that aren't worth remembering. */
export function Tabs<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}) {
  return (
    <fieldset className="row segmented">
      <legend>{label}</legend>
      <div>
        {options.map((o) => (
          <label key={o.value}>
            <input type="radio" name={`tabs-${label}`} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function NameField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="row field">
      <span>Name</span>
      <input
        type="text"
        spellCheck={false}
        autoComplete="off"
        maxLength={40}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}
