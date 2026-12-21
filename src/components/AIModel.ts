import * as tf from '@tensorflow/tfjs'

const modelUrl = 'https://www.kaggle.com/models/google/mobilenet-v3/TfJs/small-100-224-feature-vector/1'

async function load() {
  const extractor = await tf.loadGraphModel(modelUrl, { fromTFHub: true })
  const model = tf.sequential()
  try {
    tf.tidy(() => { extractor.predict(tf.zeros([1, 224, 224, 3])) })
    model.add(tf.layers.dense({ inputShape: [1024], units: 128, activation: 'relu' }))
    model.add(tf.layers.dense({ units: 2, activation: 'softmax' }))
    model.compile({ optimizer: 'adam', loss: 'binaryCrossentropy', metrics: ['accuracy'] })
    return { extractor, model, features: new Map<string, tf.Tensor>() }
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
    const input = tf.browser.fromPixels(image).resizeBilinear([224, 224], true).div(255).expandDims()
    return (session.extractor.predict(input) as tf.Tensor).squeeze()
  })
  session.features.set(url, vector)
  return vector
}

async function trainModel(images: string[], labels: number[]) {
  const pending = loading
  if (!pending) throw new Error('Modèle indisponible')
  const session = await pending
  if (loading !== pending) return

  // Limit concurrent decodes when catching up after a slow model download.
  const vectors: tf.Tensor[] = []
  for (const url of images) {
    vectors.push(session.features.get(url) ?? await extractVector(session, url))
    if (loading !== pending) return
  }
  const [xs, ys] = tf.tidy(() => [
    tf.stack(vectors),
    tf.oneHot(tf.tensor1d(labels, 'int32'), 2)
  ])
  try {
    training = session.model.fit(xs, ys, { epochs: 10, batchSize: 5, shuffle: true, yieldEvery: 32 })
    await training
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
