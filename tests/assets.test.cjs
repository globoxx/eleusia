const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { once } = require('node:events')
const { imageSize } = require('image-size')
const sharp = require('sharp')
const { existsSync, mkdtempSync, openAsBlob, readFileSync, readdirSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { createHttpApp, readImages } = require('../server/resources.ts')
const { matchesCollection } = require('../src/collectionArchive.ts')

const root = path.join(__dirname, '..')
const build = path.join(root, 'build')
const manifestPath = path.join(build, 'asset-manifest.json')

test('chaque ZIP distribué contient les images attendues de sa collection', async () => {
  for (const [name, images] of Object.entries(readImages())) {
    const zip = await openAsBlob(path.join(root, 'public/images_to_download', name + '.zip'))
    assert.equal(await matchesCollection(zip, images), true, name)
  }
})

test('une archive incomplète, une autre collection ou un répertoire endommagé sont refusés', async () => {
  const { words, shapes } = readImages()
  const bytes = readFileSync(path.join(root, 'public/images_to_download/words.zip'))
  const zip = new Blob([bytes])
  assert.equal(await matchesCollection(zip, shapes), false)
  assert.equal(await matchesCollection(zip, words.slice(1)), false)
  assert.equal(await matchesCollection(zip.slice(0, -1), words), false)
  const directory = bytes.readUInt32LE(bytes.length - 6)
  for (const offset of [0, directory, directory + 42, directory + 46, bytes.length - 22]) {
    const damaged = Buffer.from(bytes)
    damaged.writeUInt32LE(0xffffffff, offset)
    assert.equal(await matchesCollection(new Blob([damaged]), words), false, 'position ' + offset)
  }
})

test('chaque collection contient des images distinctes, quel que soit le nom du fichier', () => {
  const duplicates = []
  for (const files of Object.values(readImages())) {
    const originals = new Map()
    for (const file of files) {
      const bytes = readFileSync(path.join(root, 'public', file))
      const digest = createHash('sha256').update(bytes).digest('hex')
      const original = originals.get(digest)
      if (original) duplicates.push([original, file])
      else originals.set(digest, file)
    }
  }
  assert.deepEqual(duplicates, [], 'Images en double dans une même collection')
})

test('chaque carte de Formes est visible sur le fond blanc du plateau', async () => {
  for (const file of readImages().shapes) {
    const pixels = await sharp(path.join(root, 'public', file))
      .flatten({ background: '#fff' }).raw().toBuffer()
    assert.ok(pixels.some(channel => channel < 255), file + ' est vide')
  }
})

test('chaque carte de Mots contient du texte visible sans toucher les bords latéraux', async () => {
  for (const file of readImages().words) {
    const image = sharp(path.join(root, 'public', file))
    const { data, info: { width } } = await image
      .flatten({ background: '#fff' }).greyscale().raw().toBuffer({ resolveWithObject: true })
    assert.ok(data.some(pixel => pixel < 255), file + ' est vide')
    for (let row = 0; row < data.length; row += width) {
      assert.ok(data[row] === 255 && data[row + width - 1] === 255, file + ' touche un bord latéral')
    }
  }
})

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
  const file = readdirSync(dir).find(name => name.endsWith('.png'))
  assert.ok(file)
  // Keep testing URL decoding without depending on a copy named "… (1).png".
  const encoded = encodeURIComponent(file).replace('.', '%2E')
  for (const route of ['images', 'thumbnails']) {
    const response = await get('/' + route + '/words/' + encoded)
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
    const generated = path.join(build, 'thumbnails', collection, file)
    if (existsSync(generated)) {
      assert.deepEqual(content, readFileSync(generated))
      if (collection !== 'words') {
        assert.ok(content.length < original.length)
        const { width, height } = imageSize(content)
        assert.ok(Math.max(width, height) <= 224)
      }
    } else {
      assert.deepEqual(content, original)
    }
  }
})

test('les vignettes de Mots sont opaques et identiques aux originaux sur fond blanc',
  { skip: !existsSync(manifestPath) && 'Exécuter npm run build pour générer les vignettes.' }, async () => {
    for (const file of readImages().words) {
      const preview = sharp(path.join(build, 'thumbnails', 'words', path.basename(file)))
      const { hasAlpha, width, height } = await preview.metadata()
      assert.equal(hasAlpha, false, file)
      const { data, info } = await sharp(path.join(root, 'public', file))
        .flatten({ background: '#fff' }).raw().toBuffer({ resolveWithObject: true })
      assert.deepEqual([width, height], [info.width, info.height], file)
      assert.ok(data.equals(await preview.raw().toBuffer()), file)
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
    const html = readFileSync(path.join(build, 'index.html'), 'utf8')
    for (const module of ['src/components/AIModel.ts', 'src/components/ScoreChart.tsx']) {
      assert.ok(entry.dynamicImports.includes(module), module)
      assert.equal(manifest[module].isDynamicEntry, true)
      assert.ok(existsSync(path.join(build, manifest[module].file)))
      const { name, file } = manifest[module]
      assert.ok(html.includes(`<meta name="module-${name}" content="/${file}">`))
    }
  })
