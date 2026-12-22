import { join, sep } from 'node:path'
import { MANIFEST, writeManifest } from './scan.js'

const SETTLE_MS = 200

export default function behaviorTreeEditor({ folder = 'behavior-tree-editor' } = {}) {
  if (!/^[\w-]+$/.test(folder)) throw new Error('behavior-tree-editor: "folder" must be one folder name inside the public directory')
  let directory
  return {
    name: 'behavior-tree-editor',
    configResolved({ publicDir }) {
      if (!publicDir) throw new Error('behavior-tree-editor: the characters folder needs a public directory (publicDir)')
      directory = join(publicDir, folder)
      writeManifest(directory)
    },
    configureServer(server) {
      let timer
      server.watcher.add(directory)
      server.watcher.on('all', (_, file) => {
        if (!file.startsWith(directory + sep) || file === join(directory, MANIFEST)) return
        clearTimeout(timer)
        timer = setTimeout(() => writeManifest(directory), SETTLE_MS)
      })
      server.httpServer?.on('close', () => clearTimeout(timer))
    },
  }
}
