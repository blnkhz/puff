import { useEffect, useMemo, useRef, useState } from 'react'
import { bake, frameSnippet, htmlSnippet, reactSnippet, slugOf } from '../embed/bake'
import { Player, type Piece } from '../embed/player'
import { pieceName, save, size } from '../export'
import { useSettings } from '../store'
import { studio } from '../studio'
import { Segmented, Toggle } from './controls'
import { Code, Dialog, NameField, Tabs } from './Dialog'

const local = /^(localhost|127\.|\[::1\])/.test(location.hostname)

export default function EmbedDialog({ onClose }: { onClose: () => void }) {
  const s = useSettings()
  const [way, setWay] = useState<'file' | 'frame'>('file')
  const [kind, setKind] = useState<'html' | 'react'>('html')
  const [name, setName] = useState(pieceName)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState('')
  const [frame, setFrame] = useState({ code: '', missing: [] as string[] })
  const [error, setError] = useState('')
  const host = useRef<HTMLDivElement>(null)
  const player = useRef<Player | null>(null)
  const slug = slugOf(name)

  const piece = useMemo<Piece>(() => {
    const engine = studio.engine
    const stage = engine?.canvas.parentElement
    // Without a background there's no frame to respect, so leave out the empty space.
    const { width, height } =
      !s.exportBackground && engine
        ? engine.snugSize
        : { width: stage?.clientWidth ?? 800, height: stage?.clientHeight ?? 500 }
    return {
      settings: s,
      size: [width, height],
      background: s.exportBackground,
      react: s.embedReact,
      intro: s.embedIntro,
      assets: studio.assets(s),
    }
  }, [s])

  // The preview is the same player that visitors get.
  useEffect(() => {
    const p = (player.current = new Player(host.current!, piece))
    p.ready.catch((err: unknown) => setError(String(err)))
    return () => p.dispose()
  }, [piece])

  useEffect(() => {
    let current = true
    frameSnippet(name, piece).then(
      (f) => current && setFrame(f),
      (err: unknown) => current && setError(String(err)),
    )
    return () => void (current = false)
  }, [name, piece])

  const download = async () => {
    setSaving(true)
    setError('')
    try {
      const blob = await bake(slug, name.trim() || slug, piece)
      save(blob, `${slug}.puff.js`)
      setSaved(`Saved ${slug}.puff.js, ${size(blob.size)}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const [w, h] = piece.size
  return (
    <Dialog title="Embed on a site" onClose={onClose}>
      <div className={piece.background ? 'preview' : 'preview clear'}>
        <div ref={host} style={{ aspectRatio: `${w} / ${h}`, width: `min(100%, ${(230 * w) / h}px)` }} />
      </div>
      <div className="rows">
        <Segmented
          k="embedReact"
          label="Reacts to"
          options={[
            { value: 'follow', label: 'Cursor' },
            { value: 'drag', label: 'Dragging' },
            { value: 'none', label: 'Nothing' },
          ]}
        />
        {s.embedReact !== 'none' && s.poke && s.squish > 0 && <p className="note">Visitors can poke it too. Try it above.</p>}
        <Toggle k="embedIntro" label="Puff up when it scrolls into view" hint="Once, using the puff time and bounce from Motion" />
        <Toggle k="exportBackground" label="Background" hint="Off lets the page show through" />
        <Tabs
          label="Hosted on"
          value={way}
          onChange={setWay}
          options={[
            { value: 'file', label: 'Your site' },
            { value: 'frame', label: 'puff' },
          ]}
        />
      </div>
      {way === 'file' ? (
        <div className="rows steps">
          <NameField value={name} onChange={setName} />
          <p>Put this file on your site. Everything is in it: player, fonts and artwork.</p>
          <div className="chips">
            <button type="button" className="chip solid" disabled={saving} onClick={() => void download()}>
              {saving ? 'Packing' : `Download ${slug}.puff.js`}
            </button>
            <span className="note" role="status">
              {saved}
            </span>
          </div>
          <Tabs
            label="Then paste"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'html', label: 'HTML' },
              { value: 'react', label: 'React' },
            ]}
          />
          <Code>{kind === 'html' ? htmlSnippet(slug) : reactSnippet(slug)}</Code>
        </div>
      ) : (
        <div className="rows steps">
          {local && (
            <p className="warn">
              This address only works on your computer. Publish puff first, then copy the code from there.
            </p>
          )}
          {frame.missing.length > 0 && (
            <p className="warn">
              It can&rsquo;t carry your {frame.missing.join(' or ')}, so it won&rsquo;t show yours. Host it on your own site
              to keep it.
            </p>
          )}
          <p>Paste this where it should go. Works in most site builders.</p>
          <Code>{frame.code}</Code>
        </div>
      )}
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}
