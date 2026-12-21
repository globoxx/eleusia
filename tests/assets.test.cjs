const { test } = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { imageSize } = require('image-size')
const { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { createHttpApp } = require('../server/resources.ts')

const root = path.join(__dirname, '..')
const build = path.join(root, 'build')
const manifestPath = path.join(build, 'asset-manifest.json')

async function serve(t, buildFolder) {
  const server = createHttpApp(buildFolder).listen(0, '127.0.0.1')
  t.after(() => new Promise(resolve => server.close(resolve)))
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port
  return (route, options) => fetch(new URL(route, url), options)
}

test('sans compilation, les originaux, aperçus et archives restent disponibles', async t => {
  const empty = mkdtempSync(path.join(tmpdir(), 'eleusia-assets-'))
  t.after(() => rmSync(empty, { recursive: true, force: true }))
  const get = await serve(t, path.join(empty, 'build'))
  const home = await get('/')
  assert.equal(home.status, 503)
  assert.match(await home.text(), /npm run build/)
  const dir = path.join(root, 'public/images/words')
  const file = readdirSync(dir).find(name => name.includes(' ') && name.endsWith('.png'))
  for (const route of ['images', 'thumbnails']) {
    const response = await get('/' + route + '/words/' + encodeURIComponent(file))
    assert.equal(response.status, 200)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), readFileSync(path.join(dir, file)))
  }
  const download = await get('/images_to_download/words.zip')
  assert.equal(download.status, 200)
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), readFileSync(path.join(root, 'public/images_to_download/words.zip')))
})

test('les miniatures gardent le même chemin relatif et les images de jeu restent intactes', async t => {
  const get = await serve(t)
  for (const collection of ['objects', 'words']) {
    const dir = path.join(root, 'public/images', collection)
    const file = readdirSync(dir).find(name => name.endsWith('.png'))
    const original = readFileSync(path.join(dir, file))
    const item = collection + '/' + encodeURIComponent(file)
    const image = await get('/images/' + item)
    assert.equal(image.status, 200)
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), original)
    const preview = await get('/thumbnails/' + item)
    assert.equal(preview.status, 200)
    const content = Buffer.from(await preview.arrayBuffer())
    if (existsSync(path.join(build, 'thumbnails', collection, file))) {
      assert.ok(content.length < original.length)
      const { width, height } = imageSize(content)
      assert.ok(Math.max(width, height) <= 224)
    } else {
      assert.deepEqual(content, original)
    }
  }
})

test('les scripts versionnés sont compressés et réutilisables, le HTML reste revalidable',
  { skip: !existsSync(manifestPath) && 'Exécuter npm run build pour tester le client compilé.' }, async t => {
    const get = await serve(t)
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    const entry = manifest['index.html'].file
    const script = await get(entry, { headers: { 'Accept-Encoding': 'gzip' } })
    assert.equal(script.status, 200)
    assert.equal(script.headers.get('content-encoding'), 'gzip')
    assert.match(script.headers.get('cache-control'), /immutable/)
    assert.deepEqual(Buffer.from(await script.arrayBuffer()), readFileSync(path.join(build, entry)))
    const html = await get('/')
    assert.equal(html.status, 200)
    assert.ok((await html.text()).includes(entry))
    assert.doesNotMatch(html.headers.get('cache-control'), /immutable/)
  })

test('Vite conserve le chargement à la demande de l’IA et du graphique',
  { skip: !existsSync(manifestPath) && 'Exécuter npm run build pour tester le client compilé.' }, () => {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    const entry = manifest['index.html']
    for (const module of ['src/components/AIModel.ts', 'src/components/ScoreChart.tsx']) {
      assert.ok(entry.dynamicImports.includes(module), module)
      assert.equal(manifest[module].isDynamicEntry, true)
      assert.ok(existsSync(path.join(build, manifest[module].file)))
    }
  })
