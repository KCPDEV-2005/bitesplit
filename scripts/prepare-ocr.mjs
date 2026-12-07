import { copyFile, mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const [major, minor] = process.versions.node.split('.').map(Number)
const supported = (major === 20 && minor >= 19) || (major === 22 && minor >= 12) || major > 22
if (!supported) {
  console.error(`BiteSplit requires Node 20.19+ or 22.12+. Found ${process.version}. With nvm, run nvm install and nvm use from the project folder.`)
  process.exit(1)
}

try {
  const require = createRequire(import.meta.url)
  const tesseractManifest = require.resolve('tesseract.js/package.json')
  const workerDir = join(dirname(tesseractManifest), 'dist')
  const coreDir = dirname(createRequire(tesseractManifest).resolve('tesseract.js-core/package.json'))
  const languageDir = join(dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int')

  const assets = {
    'worker.min.js': workerDir,
    'worker.min.js.LICENSE.txt': workerDir,
    'tesseract-core-lstm.wasm.js': coreDir,
    'tesseract-core-simd-lstm.wasm.js': coreDir,
    'tesseract-core-relaxedsimd-lstm.wasm.js': coreDir,
    LICENSE: coreDir,
    'eng.traineddata.gz': languageDir,
  }

  const dest = new URL('../public/ocr/', import.meta.url)
  await mkdir(dest, { recursive: true })
  await Promise.all(Object.entries(assets).map(([file, directory]) =>
    copyFile(join(directory, file), new URL(file, dest)),
  ))
} catch (error) {
  if (error.code !== 'ENOENT' && error.code !== 'MODULE_NOT_FOUND') throw error
  console.error('OCR files are missing. Run npm ci --include=dev from the project folder, then retry.')
  console.error(error.path ?? error.message.split('\n')[0])
  process.exitCode = 1
}
