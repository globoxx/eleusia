import { useEffect, useRef, useState } from 'react'
import FileDownloadOutlined from '@mui/icons-material/FileDownloadOutlined'
import ErrorOutlineRounded from '@mui/icons-material/ErrorOutlineRounded'
import { downloadCollection } from '../collectionArchive'

export default function CollectionDownload({ collection, images }: { collection: string, images: string[] }) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle')
  const request = useRef<AbortController | null>(null)
  const busy = status === 'loading'

  useEffect(() => () => request.current?.abort(), [])

  async function download() {
    if (!collection || request.current) return
    const controller = new AbortController()
    request.current = controller
    setStatus('loading')
    try {
      await downloadCollection(collection, images, controller.signal)
      if (!controller.signal.aborted) setStatus('idle')
    } catch {
      if (!controller.signal.aborted) setStatus('error')
    } finally {
      request.current = null
    }
  }

  return (
    <>
      <button type="button" className="btn settings-download" disabled={!collection || !images.length || busy}
        aria-label="Télécharger la collection" title="Télécharger la collection" aria-busy={busy} onClick={download}>
        {busy ? <span className="game-spinner" aria-hidden="true" /> : <FileDownloadOutlined />}
      </button>
      {status === 'error' && (
        <div className="app-alert download-error" role="alert">
          <ErrorOutlineRounded />
          <span>Téléchargement impossible.</span>
          <button type="button" onClick={download}>Réessayer</button>
        </div>
      )}
    </>
  )
}
