import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        // The Workbench MCP stdio server ships next to the app's main process: out/main/mcp.js.
        input: { index: 'src/main/index.ts', 'todo-worker': 'src/main/maker/todoWorker.ts', mcp: 'src/mcp/server.ts', 'aixel-import': 'src/main/aixel-import.ts' }
      }
    }
  },
  preload: {},
  renderer: {
    plugins: [react()]
  }
})
