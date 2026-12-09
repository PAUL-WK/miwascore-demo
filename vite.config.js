import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const demo = env.VITE_DEMO_MODE !== 'false'
  return {
  // Demo build uses relative paths + hash routing so it can be hosted as static files anywhere
  base: demo ? './' : '/',
  plugins: [vue()],
  server: {
    host: '::',
    port: 8092,
    hmr: { overlay: false },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
    dedupe: ['vue', 'vue-router', 'pinia', 'ol'],
  },
  optimizeDeps: {
    esbuildOptions: { target: 'es2020' },
  },
}
})
