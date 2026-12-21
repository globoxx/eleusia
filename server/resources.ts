import compression from 'compression'
import cors from 'cors'
import express from 'express'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import type { ImageSets } from '../src/protocol'

const publicFolder = path.join(__dirname, '..', 'public')
const imagesFolder = path.join(publicFolder, 'images')

export function readImages(): ImageSets {
  const sets: ImageSets = Object.create(null)
  for (const folder of readdirSync(imagesFolder, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue
    sets[folder.name] = readdirSync(path.join(imagesFolder, folder.name), { withFileTypes: true })
      .filter(file => file.isFile() && /\.(png|jpg)$/i.test(file.name))
      .map(file => path.posix.join('images', folder.name, file.name))
  }
  return sets
}

export function createHttpApp(buildFolder = path.join(__dirname, '..', 'build')) {
  const app = express()
  app.use(cors())

  // The catalogue and original images are available before the first client build.
  const originals = express.static(imagesFolder, { maxAge: '1h' })
  app.use('/images', originals)
  app.use('/thumbnails', express.static(path.join(buildFolder, 'thumbnails'), { maxAge: '1h' }), originals)
  app.use('/images_to_download', express.static(path.join(publicFolder, 'images_to_download')))

  app.use(compression())
  // Only content-hashed files can be cached across deployments.
  app.use('/static', express.static(path.join(buildFolder, 'static'), { immutable: true, maxAge: '1y' }))
  app.use(express.static(buildFolder))
  app.get('/', (_req, res) => {
    res.status(503).type('text').send('Client non compilé. Lancez npm run build ou, en développement, npm start.')
  })
  return app
}
