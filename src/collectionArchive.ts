// The collections are ordinary single-volume ZIPs. Read only the first
// signature, end record and directory, without inflating the image data.
export async function matchesCollection(zip: Blob, images: string[]): Promise<boolean> {
  if (zip.size < 22 || !images.length) return false
  const header = new DataView(await zip.slice(0, 4).arrayBuffer())
  if (header.getUint32(0, true) !== 0x04034b50) return false

  // The 22-byte end record can be followed by a comment of up to 65535 bytes.
  const tail = new DataView(await zip.slice(-(22 + 65535)).arrayBuffer())
  let end = tail.byteLength - 22
  while (end >= 0 && (tail.getUint32(end, true) !== 0x06054b50 ||
    end + 22 + tail.getUint16(end + 20, true) !== tail.byteLength)) end--
  if (end < 0 || tail.getUint32(end + 4, true) !== 0) return false
  const count = tail.getUint16(end + 10, true)
  const size = tail.getUint32(end + 12, true)
  const offset = tail.getUint32(end + 16, true)
  if (tail.getUint16(end + 8, true) !== count || count < images.length ||
    offset + size !== zip.size - tail.byteLength + end) return false

  const directory = new DataView(await zip.slice(offset, offset + size).arrayBuffer())
  const expected = new Set(images.map(image => image.slice(image.lastIndexOf('/') + 1)))
  const decoder = new TextDecoder()
  let pos = 0
  for (let i = 0; i < count; i++) {
    if (pos + 46 > size || directory.getUint32(pos, true) !== 0x02014b50) return false
    const nameLength = directory.getUint16(pos + 28, true)
    const extraLength = directory.getUint16(pos + 30, true)
    const commentLength = directory.getUint16(pos + 32, true)
    const localOffset = directory.getUint32(pos + 42, true)
    const compressedSize = directory.getUint32(pos + 20, true)
    if (pos + 46 + nameLength > size || localOffset + 30 + nameLength + compressedSize > offset) return false
    const name = decoder.decode(new Uint8Array(directory.buffer, pos + 46, nameLength))
    // Some collections store their images in a subdirectory.
    if (!name.endsWith('/') && (!compressedSize || !expected.delete(name.slice(name.lastIndexOf('/') + 1)))) return false
    pos += 46 + nameLength + extraLength + commentLength
  }
  return pos === size && expected.size === 0
}

export async function downloadCollection(collection: string, images: string[], signal: AbortSignal) {
  const response = await fetch(`/images_to_download/${collection}.zip`, { signal, cache: 'no-store' })
  if (response.status !== 200) throw new Error('Archive indisponible')
  const zip = await response.blob()
  if (!await matchesCollection(zip, images)) throw new Error('Archive invalide')
  if (signal.aborted) return

  const link = document.createElement('a')
  link.download = 'images.zip'
  link.href = URL.createObjectURL(zip)
  document.body.append(link)
  try {
    link.click()
  } finally {
    link.remove()
    // Give the browser time to take ownership of the download.
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
}
