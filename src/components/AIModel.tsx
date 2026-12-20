import * as tf from '@tensorflow/tfjs'

const modelUrl = 'https://www.kaggle.com/models/google/mobilenet-v3/TfJs/small-100-224-feature-vector/1'
type ImageElement = HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | ImageData

async function load() {
  const extractor = await tf.loadGraphModel(modelUrl, { fromTFHub: true })
  const model = tf.sequential()
  try {
    tf.tidy(() => { extractor.predict(tf.zeros([1, 224, 224, 3])) })
    model.add(tf.layers.dense({ inputShape: [1024], units: 128, activation: 'relu' }))
    model.add(tf.layers.dense({ units: 2, activation: 'softmax' }))
    model.compile({ optimizer: 'adam', loss: 'binaryCrossentropy', metrics: ['accuracy'] })
    return { extractor, model }
  } catch (error) {
    model.dispose()
    extractor.dispose()
    throw error
  }
}

function features(extractor: tf.GraphModel, image: ImageElement) {
  const input = tf.browser.fromPixels(image).resizeBilinear([224, 224], true).div(255).expandDims()
  return (extractor.predict(input) as tf.Tensor).squeeze()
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

function dispose() {
  const pending = loading
  const fit = training
  loading = undefined
  training = undefined
  if (!pending) return
  void pending.then(async ({ model, extractor }) => {
    await fit?.catch(() => undefined)
    model.dispose()
    extractor.dispose()
  }, () => undefined)
}

async function trainModel(images: ImageElement[], labels: number[]) {
  const pending = loading
  if (!pending) throw new Error('Modèle indisponible')
  const { model, extractor } = await pending
  if (loading !== pending) return

  const [xs, ys] = tf.tidy(() => [
    tf.stack(images.map(image => features(extractor, image))),
    tf.oneHot(tf.tensor1d(labels, 'int32'), 2)
  ])
  try {
    training = model.fit(xs, ys, { epochs: 10, batchSize: 5, shuffle: true })
    await training
  } finally {
    xs.dispose()
    ys.dispose()
    if (loading === pending) training = undefined
  }
}

async function predictImage(image: ImageElement) {
  const pending = loading
  if (!pending) throw new Error('Modèle indisponible')
  const { model, extractor } = await pending
  if (loading !== pending) throw new Error('Partie terminée')
  return tf.tidy(() => {
    const input = features(extractor, image).expandDims()
    return (model.predict(input) as tf.Tensor).dataSync()
  })
}

const MyModel = { initialize, dispose, trainModel, predictImage }
export default MyModel
