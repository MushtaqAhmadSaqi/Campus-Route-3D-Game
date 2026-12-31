import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const VIRTUAL_MODELS_ID = 'virtual:campus-models'
const RESOLVED_VIRTUAL_MODELS_ID = `\0${VIRTUAL_MODELS_ID}`
const MODELS_DIR = fileURLToPath(new URL('./public/models', import.meta.url))
const PLAYER_GLB_PATH = path.join(MODELS_DIR, 'player.glb')

function hasPlayerGlb(): boolean {
  try {
    const stat = fs.statSync(PLAYER_GLB_PATH)
    return stat.isFile() && stat.size > 12
  } catch {
    return false
  }
}

function campusModelsPlugin(): Plugin {
  return {
    name: 'campus-models-manifest',
    resolveId(id) {
      if (id === VIRTUAL_MODELS_ID) {
        return RESOLVED_VIRTUAL_MODELS_ID
      }
      return null
    },
    load(id) {
      if (id === RESOLVED_VIRTUAL_MODELS_ID) {
        return `export const HAS_PLAYER_GLB = ${JSON.stringify(hasPlayerGlb())};\n`
      }
      return null
    },
    configureServer(server) {
      server.watcher.add(MODELS_DIR)
      const onModelChange = (eventName: string, filePath: string) => {
        if (eventName !== 'add' && eventName !== 'unlink') return
        if (path.resolve(filePath) !== path.resolve(PLAYER_GLB_PATH)) return
        const mod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_MODELS_ID)
        if (mod) {
          server.moduleGraph.invalidateModule(mod)
        }
        server.ws.send({ type: 'full-reload' })
      }
      server.watcher.on('all', onModelChange)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), campusModelsPlugin()],
})
