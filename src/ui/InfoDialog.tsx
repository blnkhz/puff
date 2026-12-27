import { useState } from 'react'
import { Dialog } from './Dialog'

const Out = ({ href, children }: { href: string; children: string }) => (
  <a href={href} target="_blank" rel="noopener">
    {children}
  </a>
)

function About() {
  return (
    <>
      <p>
        puff inflates text, doodles and SVGs, and plays them back as animated ASCII. 3D models work too, they just come
        already inflated.
      </p>
      <p>
        Drag the artwork to turn it, scroll to zoom, and press Space to play or pause. If the settings are a bit much, press
        Surprise me until something good happens.
      </p>
      <p>
        Made by <Out href="https://blnkhz.me">blnkhz</Out> with three.js.
      </p>
    </>
  )
}

function Privacy() {
  return (
    <>
      <p>
        puff has no backend. The files you open and everything you make stay in your browser. Your latest work is saved there
        too, so it&rsquo;s still around when you come back.
      </p>
      <p>
        The site is hosted by Cloudflare, and I use their Web Analytics to see how many people visit, from which countries and
        sites, and on what kind of device. It uses no cookies and{' '}
        <Out href="https://developers.cloudflare.com/web-analytics/about/">doesn&rsquo;t collect personal data</Out>.
      </p>
    </>
  )
}

/** About and Privacy share one small window, with a button to go between them. */
export function InfoDialog({ onClose }: { onClose: () => void }) {
  const [privacy, setPrivacy] = useState(false)
  return (
    <Dialog title={privacy ? 'Privacy' : 'About puff'} small onClose={onClose}>
      <div className="info-text">{privacy ? <Privacy /> : <About />}</div>
      <button type="button" className="reset" onClick={() => setPrivacy(!privacy)}>
        {privacy ? 'About puff' : 'Privacy'}
      </button>
    </Dialog>
  )
}
