import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './fontFaces'
import './styles.css'

function hasWebGL2() {
  const gl = document.createElement('canvas').getContext('webgl2')
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  return !!gl
}

const root = document.getElementById('root')!
if (hasWebGL2()) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
} else {
  // The introduction in index.html says what puff is, which is more use than an app that can't draw.
  root.querySelector('.intro')!.classList.add('stays')
  root.querySelector<HTMLElement>('.cannot')!.hidden = false
}
