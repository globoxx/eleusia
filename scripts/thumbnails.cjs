// Generate display-only previews after Vite has copied public/ to build/.
// Missing previews are served from the original collection by Express.
const { mkdir, readdir, stat, writeFile } = require('node:fs/promises')
const path = require('node:path')
const sharp = require('sharp')

async function thumbnails(root) {
  const images = path.join(root, 'images')
  let count = 0
  for (const folder of await readdir(images, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue
    const source = path.join(images, folder.name)
    const dest = path.join(root, 'thumbnails', folder.name)
    const files = (await readdir(source)).filter(name => /\.(jpg|png)$/i.test(name))
    await mkdir(dest, { recursive: true })
    // Bound the number of originals decoded concurrently.
    for (let i = 0; i < files.length; i += 4) {
      await Promise.all(files.slice(i, i + 4).map(async name => {
        const file = path.join(source, name)
        // WebKit can leave transparent word previews blank. Preserve every
        // letter at native resolution even when the opaque PNG is larger.
        if (folder.name === 'words' && /\.png$/i.test(name)) {
          await sharp(file).flatten({ background: '#fff' }).toColourspace('srgb')
            .png().toFile(path.join(dest, name))
          count++
          return
        }
        const { size } = await stat(file)
        if (size < 20 * 1024) return
        const preview = sharp(file).rotate().resize({
          width: 224, height: 224, fit: 'inside', withoutEnlargement: true
        })
        const output = await (/\.png$/i.test(name)
          ? preview.png({ palette: true })
          : preview.jpeg({ quality: 82 })).toBuffer()
        if (output.length >= size) return
        await writeFile(path.join(dest, name), output)
        count++
      }))
    }
  }
  console.log(`${count} miniatures générées.`)
}

thumbnails(path.resolve('build')).catch(error => {
  console.error(error)
  process.exitCode = 1
})
