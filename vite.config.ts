import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build, defineConfig, type Plugin } from 'vite'

const path = (file: string) => fileURLToPath(new URL(file, import.meta.url))

/** Leaves out parts of three.js that only get in the way on other people's pages. */
const trimThree: Plugin = {
  name: 'trim-three',
  transform(code, id) {
    // It lists every Draco decoder it might use, which would all be packed. We name the one we want.
    if (id.endsWith('/DRACOLoader.js')) {
      return code.replace(/new URL\( '[^']+', import\.meta\.url \)\.toString\(\)/g, "''")
    }
    // It warns when a page has two copies. Two embeds are fine, and so is a site with its own.
    if (id.endsWith('/three.core.js')) {
      return code.replace('if ( window.__THREE__ )', 'if ( false )').replace('window.__THREE__ = REVISION;', '')
    }
  },
}

/**
 * Packs the embed player into single files that exported embeds are made from. The one
 * with the 3D model loaders is much larger, so only pieces with an uploaded model use it.
 */
function embedPlayer(): Plugin {
  const files = { 'embed/puff.js': false, 'embed/puff-models.js': true }
  const pack = async (models: boolean) => {
    const result = await build({
      configFile: false,
      publicDir: false,
      logLevel: 'error',
      define: { __MODEL_FILES__: String(models), 'process.env.NODE_ENV': '"production"' },
      plugins: [trimThree],
      build: {
        write: false,
        target: 'es2022',
        lib: { entry: path('src/embed/element.ts'), name: 'puff', formats: ['iife'], fileName: () => 'puff.js' },
      },
    })
    const { output } = (Array.isArray(result) ? result[0] : result) as { output: { type: string; code?: string }[] }
    return output.find((o) => o.type === 'chunk')!.code!
  }
  return {
    name: 'embed-player',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = (req.url ?? '').split('?')[0].slice(1)
        if (!Object.hasOwn(files, name)) return next()
        pack(files[name as keyof typeof files]).then((code) => {
          res.setHeader('Content-Type', 'text/javascript')
          res.end(code)
        }, next)
      })
    },
    async generateBundle() {
      for (const [fileName, models] of Object.entries(files)) {
        this.emitFile({ type: 'asset', fileName, source: await pack(models) })
      }
    },
  }
}

/**
 * Puts the site's address, "homepage" in package.json, wherever %SITE% stands in index.html
 * and in the files for search engines and AI assistants in seo/.
 */
function siteFiles(): Plugin {
  const files = { 'robots.txt': 'text/plain', 'sitemap.xml': 'application/xml', 'llms.txt': 'text/plain' }
  const site = new URL(JSON.parse(readFileSync(path('package.json'), 'utf8')).homepage).origin
  const fill = (text: string) => text.replaceAll('%SITE%', site)
  const read = (name: string) => fill(readFileSync(path(`seo/${name}`), 'utf8'))
  return {
    name: 'site-files',
    transformIndexHtml: { order: 'pre', handler: fill },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = (req.url ?? '').split('?')[0].slice(1)
        if (!Object.hasOwn(files, name)) return next()
        res.setHeader('Content-Type', `${files[name as keyof typeof files]}; charset=utf-8`)
        res.end(read(name))
      })
    },
    generateBundle() {
      for (const fileName of Object.keys(files)) this.emitFile({ type: 'asset', fileName, source: read(fileName) })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), embedPlayer(), siteFiles()],
  define: { __MODEL_FILES__: 'true' },
  build: {
    rolldownOptions: {
      input: ['index.html', 'ascii-animation.html', 'ascii-loading-animation.html', 'terminal-ascii-art.html', 'embed.html'].map(path),
    },
  },
})
