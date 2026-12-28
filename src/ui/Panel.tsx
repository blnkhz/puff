import { useMemo, useState } from 'react'
import { readDoodle } from '../doodle'
import { splitChars } from '../engine/glyphs'
import { MONO_FONTS, TEXT_FONTS, fontStack, uploadedFonts } from '../fonts'
import { CHARSETS, LOOKS, PALETTES } from '../looks'
import { DEFAULTS, type Settings } from '../settings'
import { getSettings, patch, redo, undo, useCanRedo, useCanUndo, useSetting, useSettings } from '../store'
import { MODEL_EXTENSIONS } from '../source/loadModel'
import { MODEL_SAMPLES, SVG_SAMPLES } from '../source/samples'
import { studio, useStudio } from '../studio'
import { surprise } from '../surprise'
import {
  ColorField,
  FileButton,
  More,
  PaletteField,
  Check,
  Section,
  Segmented,
  Select,
  Slider,
  TextField,
  Toggle,
} from './controls'
import { InfoDialog } from './InfoDialog'
import { LightPad } from './LightPad'

const FONT_ACCEPT = '.ttf,.otf,.woff,.woff2'

export function Panel() {
  const source = useSetting('source')
  const [info, setInfo] = useState(false)
  return (
    <aside className="panel" aria-label="Settings">
      <header>
        <h1>puff</h1>
        <p className="credit">
          made by{' '}
          <a href="https://blnkhz.me" target="_blank" rel="noopener">
            blnkhz
          </a>
        </p>
        <button type="button" className="info" aria-label="About puff" title="About puff" onClick={() => setInfo(true)}>
          <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
            <circle cx="10" cy="10" r="8" />
            <path d="M10 9.2v4.6M10 6.2v.01" />
          </svg>
        </button>
        {info && <InfoDialog onClose={() => setInfo(false)} />}
        <button type="button" className="reset" onClick={() => patch(DEFAULTS, true)}>
          Reset all
        </button>
      </header>
      <Actions />
      <Looks />
      <Source />
      {source !== 'model' && <Inflate />}
      <Motion />
      <Camera />
      <Light />
      <Tone />
      <Characters />
      <Type />
      <Color />
    </aside>
  )
}

function Actions() {
  const canUndo = useCanUndo()
  const canRedo = useCanRedo()
  return (
    <div className="actions">
      <button type="button" className="chip solid" onClick={() => patch(surprise(getSettings()), true)}>
        Surprise me
      </button>
      <button type="button" className="chip" disabled={!canUndo} onClick={undo}>
        Undo
      </button>
      <button type="button" className="chip" disabled={!canRedo} onClick={redo}>
        Redo
      </button>
    </div>
  )
}

function Looks() {
  const settings = useSettings()
  return (
    <div className="looks" role="group" aria-label="Looks">
      {LOOKS.map((look) => {
        const active = Object.entries(look.settings).every(([k, v]) => settings[k as keyof Settings] === v)
        const { ink, paper, colorMode, ink2 } = look.settings
        const fill =
          colorMode === 'iridescent'
            ? 'linear-gradient(90deg, #6ff0d0, #c79bff, #ffb27a)'
            : colorMode === 'source'
              ? 'linear-gradient(90deg, #ffb84d, #ff8fc4, #5ad1ff)'
              : colorMode === 'tone'
                ? `linear-gradient(90deg, ${ink2}, ${ink})`
                : `linear-gradient(${ink}, ${ink})`
        return (
          <button type="button" key={look.label} aria-pressed={active} onClick={() => patch(look.settings)}>
            <span className="swatch" style={{ background: paper }} aria-hidden="true">
              <span style={{ backgroundImage: fill }}>{look.sample}</span>
            </span>
            {look.label}
          </button>
        )
      })}
      <p className="note">Just presets. There&rsquo;s a lot more to configure below.</p>
    </div>
  )
}

function Source() {
  const source = useSetting('source')
  return (
    <Section
      title="Source"
      keys={['text', 'textFont', 'textSpacing', 'textLeading', 'textAlign', 'doodleFill', 'doodleOutline', 'doodleScale', 'doodleRaise', 'doodleSmooth', 'doodleNoise', 'doodleNoiseSize', 'doodleCorners', 'doodleJoin', 'doodleHoles', 'doodleEven', 'svgMask', 'clipSpeed', 'rotX', 'rotY', 'rotZ', 'faceted']}
    >
      <Segmented
        k="source"
        label="Source"
        hideLabel
        options={[
          { value: 'text', label: 'Text' },
          { value: 'doodle', label: 'Doodle' },
          { value: 'svg', label: 'SVG' },
          { value: 'model', label: '3D model' },
        ]}
      />
      {source === 'text' && <TextSource />}
      {source === 'doodle' && <DoodleSource />}
      {source === 'svg' && <SvgSource />}
      {source === 'model' && <ModelSource />}
    </Section>
  )
}

function TextSource() {
  const text = useSetting('text')
  const font = useSetting('textFont')
  useStudio('fontsVersion')
  return (
    <>
      <textarea
        aria-label="Text to inflate"
        rows={Math.min(5, Math.max(2, text.split('\n').length))}
        value={text}
        placeholder="Type something"
        spellCheck={false}
        onChange={(e) => patch({ text: e.target.value })}
      />
      <Select label="Typeface" value={font} onChange={(v) => patch({ textFont: v })}>
        {[...TEXT_FONTS, ...uploadedFonts].map((f) => (
          <option key={f.label}>{f.label}</option>
        ))}
      </Select>
      <div className="chips">
        <FileButton accept={FONT_ACCEPT} onFiles={(f) => void studio.addFiles(f, 'text')}>
          Add your own font
        </FileButton>
      </div>
      <More>
        <Slider k="textSpacing" label="Letter gap" />
        <Slider k="textLeading" label="Line gap" />
        <Segmented
          k="textAlign"
          label="Align"
          options={[
            { value: 'left', label: 'Left' },
            { value: 'center', label: 'Center' },
            { value: 'right', label: 'Right' },
          ]}
        />
      </More>
    </>
  )
}

function DoodleSource() {
  const doodle = useSetting('doodle')
  const drawing = useStudio('drawing')
  const noise = useSetting('doodleNoise')
  const fill = useSetting('doodleFill')
  const symmetrical = readDoodle(doodle).some(({ symmetry: { mirror, copies } }) => mirror || copies > 1)
  if (!doodle) return <p className="note">Draw on the pad. Smoothing, noise, fill and outlines come after your first stroke.</p>
  return (
    <>
      <div className="chips">
        <button type="button" className="chip solid" onClick={() => studio.setDrawing(!drawing)}>
          {drawing ? 'Done' : 'Edit doodle'}
        </button>
        <div className="checks">
          <Check k="doodleFill" label="Fill" hint="Fills every closed shape" />
          <Check k="doodleOutline" label="Outlines" hint="Traces closed shapes. Lines that don't close always show." />
        </div>
      </div>
      <Slider k="doodleSmooth" label="Smoothing" hint="Evens out a shaky hand" />
      <Slider k="doodleNoise" label="Line noise" hint="Makes the lines wander" />
      <Slider k="doodleScale" label="Line width" unit="×" hint="Makes every line you've drawn thicker or thinner. For the next one, set the brush." />
      <More>
        {fill && <Slider k="doodleRaise" label="Raise lines" hint="How far lines stand out from filled shapes" />}
        <Slider k="doodleNoiseSize" label="Line noise size" hint="From jittery to a slow wander. Needs some line noise." />
        <Slider k="doodleJoin" label="Join gaps" hint="Ends this close together are joined, which is what makes a shape closed" />
        <Toggle k="doodleCorners" label="Keep sharp corners" hint="Smooths between corners instead of rounding them off" />
        <Toggle k="doodleHoles" label="Cut holes" hint="A shape inside another shape makes a hole in it" />
        {symmetrical && noise > 0 && <Toggle k="doodleEven" label="Mirror the noise" hint="Keeps mirrored and repeated strokes identical" />}
      </More>
    </>
  )
}

function SvgSource() {
  const sample = useSetting('svgSample')
  const uploads = useStudio('svgs')
  const [markup, setMarkup] = useState('')
  return (
    <>
      <div className="chips">
        {SVG_SAMPLES.map((s) => (
          <button
            type="button"
            className="chip"
            key={s.id}
            aria-pressed={sample === s.id}
            onClick={() => patch({ svgSample: s.id })}
          >
            {s.label}
          </button>
        ))}
        {uploads.map((u) => (
          <button
            type="button"
            className="chip file"
            key={u.id}
            aria-pressed={sample === u.id}
            onClick={() => patch({ svgSample: u.id })}
          >
            {u.name}
          </button>
        ))}
        <FileButton accept=".svg,image/svg+xml,image/png,image/webp,image/jpeg" onFiles={(f) => void studio.addFiles(f)}>
          Open SVG or image
        </FileButton>
      </div>
      <Segmented
        k="svgMask"
        label="Cut out"
        options={[
          { value: 'alpha', label: 'Clear' },
          { value: 'light', label: 'Darks' },
          { value: 'dark', label: 'Lights' },
        ]}
      />
      <details className="more">
        <summary>Paste SVG code</summary>
        <div className="rows">
          <textarea
            aria-label="SVG code"
            className="mono"
            rows={4}
            value={markup}
            placeholder="<svg …>"
            spellCheck={false}
            onChange={(e) => setMarkup(e.target.value)}
          />
          <div className="chips">
            <button
              type="button"
              className="chip"
              disabled={!markup.trim()}
              onClick={() => studio.setSvg(markup)}
            >
              Use this code
            </button>
          </div>
        </div>
      </details>
    </>
  )
}

function ModelSource() {
  const sample = useSetting('modelSample')
  const uploads = useStudio('models')
  const clips = useStudio('clips')
  const clip = useSetting('clip')
  return (
    <>
      <div className="chips">
        {MODEL_SAMPLES.map((m) => (
          <button
            type="button"
            className="chip"
            key={m.id}
            aria-pressed={sample === m.id}
            onClick={() => patch({ modelSample: m.id, clip: 0 })}
          >
            {m.label}
          </button>
        ))}
        {uploads.map((u) => (
          <button
            type="button"
            className="chip file"
            key={u.id}
            aria-pressed={sample === u.id}
            onClick={() => patch({ modelSample: u.id, clip: 0 })}
          >
            {u.name}
          </button>
        ))}
        <FileButton
          accept={[...MODEL_EXTENSIONS.map((e) => `.${e}`), '.bin', 'image/*'].join(',')}
          multiple
          onFiles={(f) => void studio.addFiles(f)}
        >
          Open model
        </FileButton>
      </div>
      <p className="note">GLB, glTF, OBJ, STL, PLY or FBX. Pick a .gltf together with its .bin and textures.</p>
      {clips.length > 0 && (
        <>
          <Select label="Animation" value={String(clip)} onChange={(v) => patch({ clip: Number(v) })}>
            {clips.map((c, i) => (
              <option key={i} value={i}>
                {c.name}
              </option>
            ))}
            <option value={-1}>None</option>
          </Select>
          <Slider k="clipSpeed" label="Clip speed" hint="Rounded so the clip repeats evenly within the loop" />
        </>
      )}
      <Slider k="rotX" label="Tip" unit="°" />
      <Slider k="rotY" label="Turn" unit="°" />
      <Slider k="rotZ" label="Lean" unit="°" />
      <Toggle k="faceted" label="Faceted" hint="Shade every triangle flat" />
    </>
  )
}

function Inflate() {
  const source = useSetting('source')
  const fill = useSetting('doodleFill')
  const outline = useSetting('doodleOutline')
  const seams = source === 'svg' || (source === 'doodle' && fill && outline)
  return (
    <Section title="Inflate" keys={['inflate', 'depth', 'spread', 'profile', 'grow', 'soften', 'seams', 'noise', 'noiseSize', 'quality']}>
      <Slider k="inflate" label="Air" hint="0 is flat, 1 is perfectly round" />
      <Slider k="depth" label="Thickness" hint="Straight sides between front and back" />
      <Slider k="spread" label="Reach" hint="How far in from the edge it keeps rising. Low values give a flat top with rounded edges." />
      <Slider k="noise" label="Noise" hint="Makes the surface lumpy and the outline uneven" />
      <More>
        <Slider k="noiseSize" label="Noise size" hint="From fine crumples to a few broad lumps" />
        <Slider k="profile" label="Profile" hint="Low is boxy, 0.5 is round, high is peaked" />
        <Slider k="grow" label="Thicken" hint="Moves the outline out or in" />
        <Slider k="soften" label="Soften corners" />
        {seams && <Slider k="seams" label="Seams" hint="Pinches the surface where colors meet, so each part puffs up on its own" />}
        <Segmented
          k="quality"
          label="Mesh"
          options={[
            { value: 'draft', label: 'Draft' },
            { value: 'normal', label: 'Normal' },
            { value: 'fine', label: 'Fine' },
          ]}
        />
      </More>
    </Section>
  )
}

function Motion() {
  const motion = useSetting('motion')
  const puff = useSetting('puff')
  const source = useSetting('source')
  const letterwise = useSetting('letterwise') && source === 'text'
  const solid = source === 'model'
  const poke = useSetting('poke')
  const playing = useStudio('playing')
  return (
    <Section
      title="Motion"
      keys={['motion', 'loop', 'turns', 'reverse', 'swingAngle', 'bob', 'breathe', 'twist', 'wave', 'waveCount', 'lightOrbit', 'fps', 'puff', 'puffTime', 'puffBounce', 'puffBreaths', 'puffCrinkle', 'letterwise', 'stagger', 'letterBob', 'poke', 'squish']}
    >
      <Segmented
        k="motion"
        label="Motion"
        hideLabel
        options={[
          { value: 'swing', label: 'Swing' },
          { value: 'spin', label: 'Spin' },
          { value: 'tumble', label: 'Tumble' },
          { value: 'still', label: 'Still' },
        ]}
      />
      {!playing && (
        <p className="note paused">
          Paused.
          <button type="button" className="reset" onClick={() => studio.setPlaying(true)}>
            Play
          </button>
          to see it move.
        </p>
      )}
      <Slider k="loop" label="Loop length" unit="s" />
      {motion === 'swing' && <Slider k="swingAngle" label="Swing angle" unit="°" />}
      {motion !== 'still' && <Slider k="turns" label={motion === 'swing' ? 'Swings per loop' : 'Turns per loop'} />}
      <Slider k="fps" label="Frame rate" hint="Low values look hand-cranked" />
      <Segmented
        k="puff"
        label="Puff up"
        options={[
          { value: 'off', label: 'Off' },
          { value: 'deflate', label: 'In and out' },
          { value: 'pop', label: 'Pop' },
        ]}
      />
      {puff !== 'off' && <Slider k="puffTime" label="Puff time" unit="s" hint="At most just under half the loop" />}
      {source === 'text' && (
        <Toggle
          k="letterwise"
          label="Letter by letter"
          hint="Every letter becomes a balloon of its own"
          also={puff === 'off' ? { puff: 'deflate' } : undefined}
        />
      )}
      {letterwise && puff !== 'off' && (
        <Slider k="stagger" label="Take turns" hint="0 puffs up all letters together, 1 starts the last one half a loop after the first" />
      )}
      {letterwise && <Slider k="letterBob" label="Letter bob" hint="Lets every letter float about on its own" />}
      <Toggle k="poke" label="Jiggle when pressed" hint="Press the artwork and it dents, then wobbles back" />
      {poke && <Slider k="squish" label="Squish" hint="How far it dents" />}
      <More>
        {puff !== 'off' && (
          <>
            <Slider k="puffBreaths" label="Breaths" hint="Blown up in one go, or in several" />
            <Slider k="puffBounce" label="Bounce" />
            {!solid && <Slider k="puffCrinkle" label="Crinkle" hint="Folds while it's half empty" />}
          </>
        )}
        <Slider k="wave" label="Wave" />
        <Slider k="waveCount" label="Wave count" />
        <Slider k="twist" label="Twist" unit="°" />
        <Slider k="breathe" label="Breathe" />
        <Slider k="bob" label="Bob" />
        <Toggle k="lightOrbit" label="Light circles round" />
        <Toggle k="reverse" label="Reverse" />
      </More>
    </Section>
  )
}

const VIEWS: { label: string; az: number; el: number }[] = [
  { label: 'Front', az: 0, el: 0 },
  { label: 'Angled', az: -35, el: 22 },
  { label: 'Side', az: -90, el: 0 },
  { label: 'Top', az: 0, el: 89 },
  { label: 'Low', az: -20, el: -28 },
]

function Camera() {
  const az = useSetting('camAz')
  const el = useSetting('camEl')
  return (
    <Section title="Camera" keys={['camAz', 'camEl', 'camRoll', 'zoom', 'panX', 'panY', 'fov']}>
      <div className="chips">
        {VIEWS.map((v) => (
          <button
            type="button"
            className="chip"
            key={v.label}
            aria-pressed={az === v.az && el === v.el}
            onClick={() => patch({ camAz: v.az, camEl: v.el, camRoll: 0 })}
          >
            {v.label}
          </button>
        ))}
      </div>
      <Slider k="camAz" label="Orbit" unit="°" />
      <Slider k="camEl" label="Height" unit="°" />
      <Slider k="zoom" label="Zoom" unit="×" />
      <More>
        <Slider k="fov" label="Lens" unit="°" hint="Narrow flattens the perspective, wide exaggerates it" />
        <Slider k="camRoll" label="Roll" unit="°" />
        <Slider k="panX" label="Shift across" />
        <Slider k="panY" label="Shift up" />
      </More>
    </Section>
  )
}

function Light() {
  return (
    <Section title="Light" keys={['lightAz', 'lightEl', 'key', 'ambient', 'rim', 'gloss', 'lightLocked']}>
      <div className="lightrow">
        <LightPad />
        <div className="rows">
          <Slider k="lightAz" label="Around" unit="°" />
          <Slider k="lightEl" label="Height" unit="°" />
          <Slider k="key" label="Strength" />
        </div>
      </div>
      <Slider k="ambient" label="Fill" hint="Light from everywhere, lifts the shadows" />
      <More>
        <Slider k="rim" label="Edge glow" />
        <Slider k="gloss" label="Shine" />
        <Toggle k="lightLocked" label="Moves with camera" />
      </More>
    </Section>
  )
}

function Tone() {
  return (
    <Section
      title="Contrast"
      keys={['brightness', 'contrast', 'gamma', 'floor', 'levels', 'dither', 'depthFade', 'textureMix', 'invert']}
    >
      <Slider k="contrast" label="Contrast" />
      <Slider k="brightness" label="Brightness" />
      <Toggle k="invert" label="Invert" hint="Dense characters in the shadows. Suits dark ink on light paper." />
      <More>
        <Slider k="gamma" label="Midtones" />
        <Slider k="floor" label="Shadow floor" hint="Keeps the darkest parts from going blank" />
        <Slider k="levels" label="Steps" hint="Limits shading to a few flat steps. 0 is off." />
        <Slider k="dither" label="Dither" />
        <Slider k="depthFade" label="Depth fade" hint="Dims whatever is further away" />
        <Slider k="textureMix" label="Surface color" hint="How much the original colors affect the shading" />
      </More>
    </Section>
  )
}

function Characters() {
  const charset = useSetting('charset')
  const match = useSetting('match')
  const outline = useSetting('outline')
  const font = useSetting('font')
  const chars = useMemo(() => splitChars(charset), [charset])
  return (
    <Section
      title="Characters"
      keys={['charset', 'sortByInk', 'match', 'sharpness', 'steady', 'shimmer', 'outline', 'outlineThreshold', 'edgeChars', 'backdrop']}
    >
      <div className="chips">
        {CHARSETS.map((c) => (
          <button
            type="button"
            className="chip"
            key={c.label}
            aria-pressed={charset === c.chars}
            onClick={() => patch({ charset: c.chars })}
          >
            {c.label}
          </button>
        ))}
      </div>
      <textarea
        className="mono charset"
        aria-label="Characters to use, include a space for blanks"
        rows={chars.length > 30 ? 3 : 1}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        style={{ fontFamily: fontStack(font) }}
        value={charset}
        onChange={(e) => patch({ charset: e.target.value.replace(/[\r\n]/g, '') })}
      />
      <Segmented
        k="match"
        label="Choose by"
        options={[
          { value: 'shape', label: 'Shape' },
          { value: 'tone', label: 'Tone' },
        ]}
      />
      <Segmented
        k="outline"
        label="Outlines"
        options={[
          { value: 'off', label: 'Off' },
          { value: 'over', label: 'On' },
          { value: 'only', label: 'Only' },
        ]}
      />
      <More>
        {match === 'shape' && (
          <>
            <Slider k="sharpness" label="Edge sharpness" hint="How strongly characters follow edges" />
            <Slider k="steady" label="Steadiness" hint="Stops flicker between near-identical matches" />
          </>
        )}
        {outline !== 'off' && (
          <>
            <Slider k="outlineThreshold" label="Outline limit" hint="Lower draws more lines" />
            <TextField k="edgeChars" label="Outline set" maxLength={8} mono />
          </>
        )}
        <Slider k="shimmer" label="Shimmer" />
        <TextField k="backdrop" label="Background" maxLength={2} mono />
        <Toggle k="sortByInk" label="Sort light to dense" hint="Off uses the characters in the order you typed them" />
      </More>
    </Section>
  )
}

function Type() {
  const font = useSetting('font')
  const weight = useSetting('fontWeight')
  useStudio('fontsVersion')
  return (
    <Section title="Type" keys={['font', 'fontWeight', 'fontSize', 'letterSpacing', 'lineHeight']}>
      <Slider k="fontSize" label="Font size" unit="px" />
      <Select label="Typeface" value={font} onChange={(v) => patch({ font: v })}>
        {[...MONO_FONTS, ...uploadedFonts].map((f) => (
          <option key={f.label}>{f.label}</option>
        ))}
      </Select>
      <label className="row toggle">
        <span>Bold</span>
        <input
          type="checkbox"
          role="switch"
          checked={weight >= 600}
          onChange={(e) => patch({ fontWeight: e.target.checked ? 700 : 400 })}
        />
      </label>
      <More>
        <Slider k="letterSpacing" label="Letter spacing" unit="×" />
        <Slider k="lineHeight" label="Line height" unit="×" />
        <div className="chips">
          <FileButton accept={FONT_ACCEPT} onFiles={(f) => void studio.addFiles(f, 'output')}>
            Add your own font
          </FileButton>
        </div>
      </More>
    </Section>
  )
}

function Color() {
  const background = useSetting('exportBackground')
  const mode = useSetting('colorMode')
  const ink = useSetting('ink')
  const paper = useSetting('paper')
  const paintable = useStudio('paintable')
  return (
    <Section title="Color" keys={['ink', 'paper', 'exportBackground', 'colorMode', 'ink2', 'gradientAngle', 'paints', 'saturation', 'shadowFade', 'trails']}>
      <ColorField k="ink" label="Characters" />
      <ColorField k="paper" label="Background" off={!background} also={{ exportBackground: true }}>
        <button
          type="button"
          className="chip"
          aria-label="No background"
          aria-pressed={!background}
          title="Leaves the background out, here and in what you export. Videos always have one."
          onClick={() => patch({ exportBackground: !background })}
        >
          None
        </button>
      </ColorField>
      <div className="palettes">
        {PALETTES.map(([i, p, second]) => (
          <button
            type="button"
            key={i + p}
            aria-label={`${i} on ${p}`}
            aria-pressed={ink === i && paper === p}
            style={{ background: p, color: i }}
            onClick={() => patch({ ink: i, paper: p, ink2: second })}
          >
            a
          </button>
        ))}
        <button type="button" className="chip" onClick={() => patch({ ink: paper, paper: ink })}>
          Swap
        </button>
      </div>
      <Select label="Color by" value={mode} onChange={(v) => patch({ colorMode: v as Settings['colorMode'] })}>
        <option value="solid">One color</option>
        <option value="vertical">Gradient</option>
        <option value="tone">Light and shadow</option>
        <option value="source">Full color</option>
        <option value="iridescent">Iridescent</option>
      </Select>
      {(mode === 'tone' || mode === 'vertical') && (
        <ColorField k="ink2" label={mode === 'tone' ? 'Shadows' : 'Fades to'} />
      )}
      {mode === 'vertical' && (
        <Slider k="gradientAngle" label="Angle" unit="°" hint="0° runs up, 90° to the right, 180° down" />
      )}
      {mode === 'source' && paintable && <PaletteField />}
      {mode === 'source' && !paintable && <p className="note">This artwork has colors of its own, so there&rsquo;s no palette to pick.</p>}
      {(mode === 'source' || mode === 'iridescent') && <Slider k="saturation" label="Saturation" />}
      <More>
        <Slider k="shadowFade" label="Fade shadows" hint="Makes sparse characters more see-through" />
        <Slider k="trails" label="Trails" unit="s" hint="Moving parts leave a fading ghost behind" />
      </More>
    </Section>
  )
}
