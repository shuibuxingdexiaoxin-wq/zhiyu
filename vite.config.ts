import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { copyFileSync, mkdirSync, cpSync, readFileSync, writeFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'
export default defineConfig({
  base: process.env.ZHIYU_BASE || '/zhiyu/',
  plugins: [
    react(),
    {
      name: 'offline-files',
      apply: 'build',
      closeBundle() {
        const dest = 'dist/ocr/'
        mkdirSync(dest, { recursive: true })
        for (const n of [180, 192, 512])
          writeFileSync(
            'dist/icon-' + n + '.png',
            new Resvg(readFileSync('public/logo.svg'), { fitTo: { mode: 'width', value: n } })
              .render()
              .asPng(),
          )
        const copy = (from: string, to: string) => copyFileSync('node_modules/' + from, dest + to)
        copy('tesseract.js/dist/worker.min.js', 'worker.js')
        copy('tesseract.js-core/tesseract-core-lstm.wasm.js', 'core.js')
        for (const l of ['eng', 'chi_sim'])
          copy('@tesseract.js-data/' + l + '/4.0.0_best_int/' + l + '.traineddata.gz', l + '.traineddata.gz')
        for (const f of ['cmaps', 'standard_fonts', 'wasm'])
          cpSync('node_modules/pdfjs-dist/' + f, 'dist/pdf/' + f, { recursive: true })
      },
    },
  ],
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
})
