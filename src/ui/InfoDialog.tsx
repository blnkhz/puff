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
        Surprise me until something good happens, or start from one of <Out href="/ascii-animation">these examples</Out>.
      </p>
      <p>
        When you like what you see, Export saves it as a GIF, a video, an image, a web page or plain text. Turn
        off Background there if you want a transparent GIF or image. It can also go live on your site or play in a terminal.
      </p>
      <p>
        Every animation is a seamless loop. For videos, pick 9:16 for TikTok, Reels, Shorts and Stories, 4:5 for Instagram and
        Facebook, 1:1 for any feed, or 16:9 for YouTube.
      </p>
      <p>
        9:16 also has a Safe zone setting for TikTok, Reels and Stories. It shows roughly where the app&rsquo;s buttons and
        captions go, and Fit moves your piece out of their way.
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
