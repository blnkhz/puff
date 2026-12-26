import '../fontFaces'
import { isLink, readLink, settingsFrom, unpackSvg } from '../share'
import { Player } from './player'

// The page behind the paste-in <iframe>. Everything it needs is in the address.
const host = document.getElementById('stage')!
let player: Player | null = null

function show() {
  player?.dispose()
  const { hash } = location
  const link = readLink(isLink(hash) ? hash : '#v=1')
  const params = new URLSearchParams(hash.slice(1))
  const settings = settingsFrom(link)
  const size = (params.get('size') ?? '').split('x').map(Number)
  const react = params.get('react')
  const background = params.get('background') !== '0'
  document.body.style.background = background ? settings.paper : 'transparent'
  if (settings.source === 'text') document.title = settings.text

  player = new Player(host, {
    settings,
    size: size.length === 2 && size.every((n) => n >= 10 && n <= 10_000) ? [size[0], size[1]] : [800, 500],
    background,
    react: react === 'drag' || react === 'none' ? react : 'follow',
    intro: params.get('intro') === '1',
    assets: { markup: link.svg ? unpackSvg(link.svg) : undefined },
  })
  player.ready.catch((err) => console.error(err))
}

show()
window.addEventListener('hashchange', show)
