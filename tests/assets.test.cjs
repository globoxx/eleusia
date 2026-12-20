const { test } = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { imageSize } = require('image-size')
const { readFileSync, readdirSync, existsSync } = require('node:fs')
const path = require('node:path')
const { createGameServer } = require('../server.ts')

const root = path.join(__dirname, '..')
const build = path.join(root, 'build')

test('les miniatures gardent le même chemin relatif et les images de jeu restent intactes', async t => {
  const { httpServer, io } = createGameServer({ intervalMs: 0 })
  t.after(() => new Promise(resolve => io.close(resolve)))
  httpServer.listen(0, '127.0.0.1')
  await once(httpServer, 'listening')
  const url = 'http://127.0.0.1:' + httpServer.address().port
  for (const collection of ['objects', 'words']) {
    const dir = path.join(root, 'public/images', collection)
    const file = readdirSync(dir).find(name => name.endsWith('.png'))
    const original = readFileSync(path.join(dir, file))
    const item = collection + '/' + encodeURIComponent(file)
    const image = await fetch(url + '/images/' + item)
    assert.equal(image.status, 200)
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), original)
    const preview = await fetch(url + '/thumbnails/' + item)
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
  { skip: !existsSync(path.join(build, 'asset-manifest.json')) }, async t => {
    const { httpServer, io } = createGameServer({ intervalMs: 0 })
    t.after(() => new Promise(resolve => io.close(resolve)))
    httpServer.listen(0, '127.0.0.1')
    await once(httpServer, 'listening')
    const url = 'http://127.0.0.1:' + httpServer.address().port
    const manifest = JSON.parse(readFileSync(path.join(build, 'asset-manifest.json'), 'utf8'))
    const script = await fetch(url + manifest.files['main.js'], { headers: { 'Accept-Encoding': 'gzip' } })
    assert.equal(script.headers.get('content-encoding'), 'gzip')
    assert.match(script.headers.get('cache-control'), /immutable/)
    assert.deepEqual(Buffer.from(await script.arrayBuffer()), readFileSync(path.join(build, manifest.files['main.js'])))
    const html = await fetch(url + '/', { method: 'HEAD' })
    assert.doesNotMatch(html.headers.get('cache-control'), /immutable/)
  })
