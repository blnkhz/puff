import react from '@vitejs/plugin-react'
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

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), embedPlayer()],
  define: { __MODEL_FILES__: 'true' },
  build: { rolldownOptions: { input: [path('index.html'), path('embed.html')] } },
})
