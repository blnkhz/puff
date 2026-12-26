import { useSyncExternalStore } from 'react'
import { DEFAULTS, EXPORT_KEYS, sanitize, type Settings } from './settings'

const STORAGE_KEY = 'ascii-puff:settings'

function load(): Settings {
  try {
    return { ...DEFAULTS, ...sanitize(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')) }
  } catch {
    return { ...DEFAULTS }
  }
}

let state = load()
const listeners = new Set<() => void>()
let saveTimer = 0

export const getSettings = () => state

function commit(next: Settings, save = true) {
  state = next
  for (const l of listeners) l()
  if (!save) return
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {
      // Private mode or full storage: settings just won't survive a reload.
    }
  }, 250)
}

// --- Undo ------------------------------------------------------------------------

const MAX_STEPS = 200
const past: Settings[] = []
const future: Settings[] = []

// One drag is one step however long it takes; key presses and scrolling are grouped by time.
let gesture = 0
let held = false
let last = { what: '', gesture: -1, at: -Infinity }
if (typeof window !== 'undefined') {
  const press = () => {
    gesture++
    held = true
  }
  const release = () => (held = false)
  window.addEventListener('pointerdown', press, true)
  window.addEventListener('pointerup', release, true)
  window.addEventListener('pointercancel', release, true)
}

function remember(what: string, separate: boolean) {
  const at = performance.now()
  const same = last.what === what && last.gesture === gesture && (held || at - last.at < 600)
  last = { what: separate ? '' : what, gesture, at }
  future.length = 0
  if (same && !separate) return
  past.push(state)
  if (past.length > MAX_STEPS) past.shift()
}

function step(from: Settings[], to: Settings[]) {
  const next = from.pop()
  if (!next) return
  to.push(state)
  last.what = ''
  const keep = Object.fromEntries(EXPORT_KEYS.map((k) => [k, state[k]]))
  commit({ ...next, ...keep })
}

export const undo = () => step(past, future)
export const redo = () => step(future, past)

/** Changes settings. `separate` makes it an undo step of its own, even right after a similar one. */
export function patch(next: Partial<Settings>, separate = false) {
  const keys = Object.keys(next) as (keyof Settings)[]
  if (keys.every((k) => Object.is(state[k], next[k]))) return
  if (keys.some((k) => !(EXPORT_KEYS as readonly string[]).includes(k))) {
    remember(keys.join(), separate)
  }
  commit({ ...state, ...next })
}

/** Puts a shared piece on stage. Nothing is saved until it's edited, and undo goes back. */
export function open(settings: Settings) {
  remember('', true)
  commit(settings, false)
}

/** Quiet corrections at startup, not worth an undo step. */
export function repair(next: Partial<Settings>) {
  commit({ ...state, ...next }, false)
}

export function subscribe(l: () => void) {
  listeners.add(l)
  return () => void listeners.delete(l)
}

export function useSetting<K extends keyof Settings>(key: K): Settings[K] {
  return useSyncExternalStore(subscribe, () => state[key])
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, getSettings)
}

export const useCanUndo = () => useSyncExternalStore(subscribe, () => past.length > 0)
export const useCanRedo = () => useSyncExternalStore(subscribe, () => future.length > 0)
