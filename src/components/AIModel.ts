import * as tf from '@tensorflow/tfjs'

const modelUrl = 'https://www.kaggle.com/models/google/mobilenet-v3/TfJs/small-100-224-feature-vector/1'
const predictionReserveMs = 2000

async function load() {
  const extractor = await tf.loadGraphModel(modelUrl, { fromTFHub: true })
  const model = tf.sequential()
  try {
    tf.tidy(() => { extractor.predict(tf.zeros([1, 224, 224, 3])) })
    model.add(tf.layers.dense({ inputShape: [1024], units: 128, activation: 'relu' }))
    model.add(tf.layers.dense({ units: 2, activation: 'softmax' }))
    model.compile({ optimizer: 'adam', loss: 'binaryCrossentropy', metrics: ['accuracy'] })
    return { extractor, model, features: new Map<string, tf.Tensor>(), trained: false }
  } catch (error) {
    model.dispose()
    extractor.dispose()
    throw error
  }
}

// A game owns its model. Do not dispose its weights mid-fit if the host exits.
let loading: ReturnType<typeof load> | undefined
let training: Promise<tf.History> | undefined

function initialize() {
  if (!loading) {
    const task = load()
    loading = task
    task.catch(() => { if (loading === task) loading = undefined })
  }
  return loading
}

async function dispose() {
  const pending = loading
  const fit = training
  loading = undefined
  training = undefined
  if (!pending) return
  const session = await pending.catch(() => undefined)
  if (!session) return
  await fit?.catch(() => undefined)
  for (const vector of session.features.values()) vector.dispose()
  session.features.clear()
  session.model.dispose()
  session.extractor.dispose()
}

// fromPixels drops alpha. Composite at native resolution before resizing so
// translucent edges and black text match the white game board.
function pixelsForModel(image: HTMLImageElement, url: string) {
  // JPEGs are opaque and can be much larger than the transparent collections.
  if (/\.jpe?g$/i.test(url)) return tf.browser.fromPixels(image)

  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Impossible de préparer l’image pour l’IA')
  try {
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0)
    return tf.browser.fromPixels(canvas)
  } finally {
    canvas.width = 0
  }
}

// MobileNet is frozen. Reuse the prediction's vector when training on that
// image next round. Retain only one vector per original image in this game.
async function extractVector(session: Awaited<ReturnType<typeof load>>, url: string) {
  const pending = loading
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = url
  })
  if (!pending || loading !== pending) throw new Error('Partie terminée')
  const vector = tf.tidy(() => {
    const input = pixelsForModel(image, url).resizeBilinear([224, 224], true).div(255).expandDims()
    return (session.extractor.predict(input) as tf.Tensor).squeeze()
  })
  session.features.set(url, vector)
  return vector
}

// A late start can still use weights learned in this game. Never vote with
// a freshly initialized classifier that hasn't seen any corrections.
async function trainModel(images: string[], labels: number[], remainingMs: () => number = () => Infinity) {
  const pending = loading
  if (!pending) throw new Error('Modèle indisponible')
  const session = await pending
  if (loading !== pending) return false

  // Limit concurrent decodes when catching up after a slow model download.
  const vectors: tf.Tensor[] = []
  for (const url of images) {
    if (remainingMs() <= predictionReserveMs) return session.trained
    vectors.push(session.features.get(url) ?? await extractVector(session, url))
    if (loading !== pending) return false
  }
  if (remainingMs() <= predictionReserveMs) return session.trained
  const [xs, ys] = tf.tidy(() => [
    tf.stack(vectors),
    tf.oneHot(tf.tensor1d(labels, 'int32'), 2)
  ])
  try {
    if (remainingMs() <= predictionReserveMs) return session.trained
    let started = performance.now()
    training = session.model.fit(xs, ys, {
      epochs: 10, batchSize: 5, shuffle: true, yieldEvery: 32,
      callbacks: {
        // Finish a pass over the whole history before deciding on another.
        onEpochEnd() {
          const now = performance.now()
          const duration = now - started
          started = now
          if (loading !== pending || remainingMs() < predictionReserveMs + duration) {
            session.model.stopTraining = true
          }
        }
      }
    })
    await training
    session.trained = true
    return loading === pending
  } finally {
    xs.dispose()
    ys.dispose()
    if (loading === pending) training = undefined
  }
}

async function predictImage(url: string) {
  const pending = loading
  if (!pending) throw new Error('Modèle indisponible')
  const session = await pending
  if (loading !== pending) throw new Error('Partie terminée')
  const vector = session.features.get(url) ?? await extractVector(session, url)
  if (loading !== pending) throw new Error('Partie terminée')
  const prediction = tf.tidy(() => session.model.predict(vector.expandDims()) as tf.Tensor)
  try {
    return await prediction.data()
  } finally {
    prediction.dispose()
  }
}

const AIModel = { initialize, dispose, trainModel, predictImage }
export default AIModel
