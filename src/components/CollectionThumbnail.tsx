import React from 'react'

// Keep the original URL in selections, labels and model inputs.
function CollectionThumbnail({ image }: { image: string }) {
  return <img src={image.replace(/^images\//, '/thumbnails/')} alt="" loading="lazy" decoding="async" />
}

export default React.memo(CollectionThumbnail)
