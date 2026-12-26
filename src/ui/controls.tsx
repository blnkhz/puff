import { useId, useRef, useState, type ReactNode } from 'react'
import { MAX_PAINTS, PAINT_SETS, paintList, readPaints } from '../paints'
import { DEFAULTS, RANGES, type Settings } from '../settings'
import { patch, useSetting, useSettings } from '../store'

type KeysOf<T> = { [K in keyof Settings]: Settings[K] extends T ? K : never }[keyof Settings]
export type NumberKey = KeysOf<number>
type BooleanKey = KeysOf<boolean>
type StringKey = KeysOf<string>

export function Section({
  title,
  keys,
  children,
}: {
  title: string
  /** Settings this section owns, for its reset button */
  keys: (keyof Settings)[]
  children: ReactNode
}) {
  const settings = useSettings()
  const changed = keys.some((k) => settings[k] !== DEFAULTS[k])
  return (
    <details className="section" open>
      <summary>
        <h2>{title}</h2>
        {changed && (
          <button
            type="button"
            className="reset"
            onClick={(e) => {
              e.preventDefault()
              patch(Object.fromEntries(keys.map((k) => [k, DEFAULTS[k]])))
            }}
          >
            Reset<span className="sr"> {title.toLowerCase()}</span>
          </button>
        )}
      </summary>
      <div className="rows">{children}</div>
    </details>
  )
}

export function More({ children }: { children: ReactNode }) {
  return (
    <details className="more">
      <summary>Fine-tune</summary>
      <div className="rows">{children}</div>
    </details>
  )
}

const decimals = (step: number) => (String(step).split('.')[1] ?? '').length

export function Slider({
  k,
  label,
  unit = '',
  hint,
}: {
  k: NumberKey
  label: string
  unit?: string
  hint?: string
}) {
  const id = useId()
  const value = useSetting(k)
  const [min, max, step] = RANGES[k] ?? [0, 1, 0.01]
  const [draft, setDraft] = useState<string | null>(null)
  const shown = String(Number(value.toFixed(decimals(step))))
  const set = (v: number) => {
    if (Number.isFinite(v)) patch({ [k]: Math.min(max, Math.max(min, v)) })
  }
  const at = (Math.min(max, Math.max(min, value)) - min) / (max - min)
  return (
    <div className="row slider" title={hint}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={`${shown}${unit}`}
        style={{ '--at': at } as React.CSSProperties}
        onChange={(e) => set(e.target.valueAsNumber)}
        onDoubleClick={() => patch({ [k]: DEFAULTS[k] })}
      />
      <span className="value">
        <input
          type="text"
          inputMode="decimal"
          aria-label={`${label} value`}
          value={draft ?? shown}
          onFocus={(e) => {
            setDraft(shown)
            e.target.select()
          }}
          onChange={(e) => {
            setDraft(e.target.value)
            if (e.target.value.trim()) set(Number(e.target.value.replace(',', '.')))
          }}
          onBlur={() => setDraft(null)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            const dir = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
            if (!dir) return
            e.preventDefault()
            const next = Math.min(max, Math.max(min, value + dir * step * (e.shiftKey ? 10 : 1)))
            set(next)
            setDraft(String(Number(next.toFixed(decimals(step)))))
          }}
        />
        {unit && <span aria-hidden="true">{unit}</span>}
      </span>
    </div>
  )
}

export function Toggle({
  k,
  label,
  hint,
  also,
}: {
  k: BooleanKey
  label: string
  hint?: string
  /** Changes that come with switching it on */
  also?: Partial<Settings>
}) {
  const on = useSetting(k)
  return (
    <label className="row toggle" title={hint}>
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => patch({ ...(e.target.checked && also), [k]: e.target.checked })} />
    </label>
  )
}

export function Check({ k, label, hint }: { k: BooleanKey; label: string; hint?: string }) {
  const on = useSetting(k)
  return (
    <label className="check" title={hint}>
      <input type="checkbox" checked={on} onChange={(e) => patch({ [k]: e.target.checked })} />
      {label}
    </label>
  )
}

export function Segmented<K extends StringKey>({
  k,
  label,
  options,
  hideLabel,
}: {
  k: K
  label: string
  options: { value: Settings[K]; label: string }[]
  hideLabel?: boolean
}) {
  const value = useSetting(k)
  const name = useId()
  return (
    <fieldset className={hideLabel ? 'row segmented wide' : 'row segmented'}>
      <legend className={hideLabel ? 'sr' : undefined}>{label}</legend>
      <div>
        {options.map((o) => (
          <label key={o.value as string}>
            <input
              type="radio"
              name={name}
              checked={value === o.value}
              onChange={() => patch({ [k]: o.value })}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function Select({
  label,
  value,
  onChange,
  children,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  children: ReactNode
}) {
  const id = useId()
  return (
    <div className="row select">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
    </div>
  )
}

export function TextField({
  k,
  label,
  maxLength,
  mono,
}: {
  k: StringKey
  label: string
  maxLength?: number
  mono?: boolean
}) {
  const id = useId()
  const value = useSetting(k) as string
  return (
    <div className="row field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        className={mono ? 'mono' : undefined}
        spellCheck={false}
        autoComplete="off"
        maxLength={maxLength}
        value={value}
        onChange={(e) => patch({ [k]: e.target.value })}
      />
    </div>
  )
}

/** `children` go at the end of the row. */
export function ColorField({
  k,
  label,
  also,
  off,
  children,
}: {
  k: 'ink' | 'paper' | 'ink2'
  label: string
  /** Changes that come with picking a color */
  also?: Partial<Settings>
  /** Shows that the color isn't in use */
  off?: boolean
  children?: ReactNode
}) {
  const id = useId()
  const value = useSetting(k)
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <div className={off ? 'row color off' : 'row color'}>
      <label htmlFor={id}>{label}</label>
      <input id={id} type="color" value={value} onChange={(e) => patch({ ...also, [k]: e.target.value })} />
      <input
        type="text"
        aria-label={`${label} hex`}
        spellCheck={false}
        maxLength={7}
        value={draft ?? value}
        onFocus={() => setDraft(value)}
        onBlur={() => setDraft(null)}
        onChange={(e) => {
          setDraft(e.target.value)
          const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(e.target.value.trim())
          if (!m) return
          const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]
          patch({ ...also, [k]: `#${hex.toLowerCase()}` })
        }}
      />
      {children}
    </div>
  )
}

/** The colors that take turns in Full color. */
export function PaletteField() {
  const id = useId()
  const paints = useSetting('paints')
  const [draft, setDraft] = useState<string | null>(null)
  const list = paintList(paints)
  const set = (next: string[]) => patch({ paints: next.map((hex) => hex.slice(1)).join('.') })
  const spare = PAINT_SETS.flatMap((p) => paintList(p.paints)).find((hex) => !list.includes(hex))!
  return (
    <>
      <div className="row paints" role="group" aria-labelledby={`${id}-label`}>
        <span id={`${id}-label`}>Palette</span>
        <div>
          {list.map((hex, i) => (
            <input
              key={i}
              type="color"
              aria-label={`Palette color ${i + 1}`}
              value={hex}
              onChange={(e) => set(list.with(i, e.target.value))}
            />
          ))}
          <button
            type="button"
            className="chip"
            aria-label="Remove the last color"
            disabled={list.length < 2}
            onClick={() => set(list.slice(0, -1))}
          >
            −
          </button>
          <button
            type="button"
            className="chip"
            aria-label="Add a color"
            disabled={list.length >= MAX_PAINTS}
            onClick={() => set([...list, spare])}
          >
            +
          </button>
        </div>
      </div>
      <div className="row field" title="Paste hex codes, or the address of a palette from a site such as Coolors">
        <label htmlFor={id}>Hex codes</label>
        <input
          id={id}
          type="text"
          spellCheck={false}
          autoComplete="off"
          value={draft ?? list.join(' ')}
          onFocus={(e) => {
            setDraft(list.join(' '))
            e.target.select()
          }}
          onBlur={() => setDraft(null)}
          onChange={(e) => {
            setDraft(e.target.value)
            const found = readPaints(e.target.value)
            if (found) patch({ paints: found })
          }}
        />
      </div>
      <div className="paintsets" role="group" aria-label="Ready-made palettes">
        {PAINT_SETS.map((p) => (
          <button
            type="button"
            key={p.label}
            aria-pressed={p.paints === paints}
            onClick={() => patch({ paints: p.paints })}
          >
            <span aria-hidden="true">
              {paintList(p.paints).map((hex) => (
                <i key={hex} style={{ background: hex }} />
              ))}
            </span>
            {p.label}
          </button>
        ))}
      </div>
    </>
  )
}

export function FileButton({
  children,
  accept,
  multiple,
  onFiles,
}: {
  children: ReactNode
  accept: string
  multiple?: boolean
  onFiles: (files: File[]) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <button type="button" className="chip" onClick={() => input.current?.click()}>
        {children}
      </button>
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        multiple={multiple}
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])])
          // So picking the same file again still counts as a change.
          e.target.value = ''
        }}
      />
    </>
  )
}
