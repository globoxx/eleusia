// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as tf from '@tensorflow/tfjs'
import MyModel from './AIModel'

// Exercise the real classifier on CPU, without a network call to MobileNet.
vi.mock('@tensorflow/tfjs', async importOriginal => ({
  ...await importOriginal<typeof import('@tensorflow/tfjs')>(),
  loadGraphModel: vi.fn()
}))

const extractor = {
  predict: vi.fn(),
  dispose: vi.fn()
}

const decoded = vi.fn()
class TestImage {
  data = new Uint8Array([255, 0, 0, 255])
  width = 1
  height = 1
  naturalWidth = 2
  naturalHeight = 1
  onload!: () => void
  set src(url: string) {
    decoded(url)
    this.onload()
  }
}

beforeEach(async () => {
  vi.stubGlobal('Image', TestImage)
  await tf.setBackend('cpu')
  extractor.predict.mockImplementation(() => tf.zeros([1, 1024]))
  vi.mocked(tf.loadGraphModel).mockResolvedValue(extractor as unknown as tf.GraphModel)
})

afterEach(async () => {
  vi.restoreAllMocks()
  await MyModel.dispose()
  vi.unstubAllGlobals()
})

test.each([[300, 10], [800, 10], [1500, 5], [2000, 4]])(
  'Avec un passage de %i ms, le tour de 10 s permet %i passages sur tout l’historique',
  async (duration, epochs) => {
    const session = await MyModel.initialize()
    // Six examples require two batches. Advance the test clock as the real
    // optimizer updates its weights, independently of CPU speed.
    const elapsed = () => session.model.optimizer.iterations * duration / 2
    vi.spyOn(performance, 'now').mockImplementation(elapsed)
    const images = Array.from({ length: 6 }, (_, i) => i + '.jpg')
    const labels = [1, 0, 1, 1, 0, 1]
    expect(await MyModel.trainModel(images, labels, () => 10000 - elapsed())).toBe(true)
    expect(session.model.optimizer.iterations).toBe(epochs * 2)
    expect(session.features.size).toBe(6)
    expect(await MyModel.predictImage('next.jpg')).toHaveLength(2)
    // A previous early stop must not shorten a subsequent, longer round.
    expect(await MyModel.trainModel(images, labels, () => 30000)).toBe(true)
    expect(session.model.optimizer.iterations).toBe((epochs + 10) * 2)
  }
)

test('La réserve empêche une prédiction sans apprentissage et préserve les acquis de la partie', async () => {
  const session = await MyModel.initialize()
  expect(await MyModel.trainModel(['a.jpg'], [1], () => 2000)).toBe(false)
  expect(decoded).not.toHaveBeenCalled()
  let left = 4000
  decoded.mockImplementationOnce(() => { left = 1500 })
  expect(await MyModel.trainModel(['a.jpg', 'b.jpg'], [1, 0], () => left)).toBe(false)
  expect(session.model.optimizer.iterations).toBe(0)
  expect(await MyModel.trainModel(['a.jpg', 'b.jpg'], [1, 0])).toBe(true)
  expect(decoded.mock.calls.flat()).toEqual(['a.jpg', 'b.jpg'])
  const prediction = await MyModel.predictImage('c.jpg')
  expect(await MyModel.trainModel(['a.jpg', 'b.jpg', 'c.jpg'], [1, 0, 1], () => 1900)).toBe(true)
  expect(session.model.optimizer.iterations).toBe(10)
  expect(await MyModel.predictImage('c.jpg')).toEqual(prediction)
})

test('Chaque image est décodée et extraite une seule fois par partie', async () => {
  const before = tf.memory().numTensors
  await MyModel.initialize()
  expect(extractor.predict).toHaveBeenCalledTimes(1) // warm-up
  await MyModel.trainModel(['a.jpg'], [1])
  expect(await MyModel.predictImage('b.jpg')).toHaveLength(2)
  const twoExamples = tf.memory().numTensors
  await MyModel.trainModel(['a.jpg', 'b.jpg'], [1, 0])
  await MyModel.predictImage('c.jpg')
  expect(tf.memory().numTensors).toBe(twoExamples + 1)
  await MyModel.trainModel(['a.jpg', 'b.jpg', 'c.jpg'], [1, 0, 1])
  expect(decoded.mock.calls.flat()).toEqual(['a.jpg', 'b.jpg', 'c.jpg'])
  expect(extractor.predict).toHaveBeenCalledTimes(4)
  expect(tf.memory().numTensors).toBe(twoExamples + 1)

  await MyModel.dispose()
  expect(extractor.dispose).toHaveBeenCalledTimes(1)
  expect(tf.memory().numTensors).toBe(before)
  await MyModel.initialize()
  await MyModel.predictImage('a.jpg')
  expect(decoded).toHaveBeenCalledTimes(4)
})

test('La fermeture en cours de décodage empêche de recréer un vecteur après libération', async () => {
  const before = tf.memory().numTensors
  await MyModel.initialize()
  decoded.mockImplementationOnce(() => { void MyModel.dispose() })
  await expect(MyModel.predictImage('test.jpg')).rejects.toThrow('Partie terminée')
  expect(extractor.predict).toHaveBeenCalledTimes(1)
  expect(tf.memory().numTensors).toBe(before)
})

test('Le PNG est posé sur blanc à sa taille native avant le redimensionnement et le vecteur est réutilisé', async () => {
  const steps: string[] = []
  const context = {
    fillStyle: '',
    fillRect: vi.fn(() => steps.push(context.fillStyle)),
    drawImage: vi.fn(() => steps.push('image'))
  }
  // Simulate the two pixels read back from the canvas. TensorFlow runs on CPU.
  const canvas = {
    width: 0, height: 0, getContext: () => context,
    data: new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255])
  }
  vi.stubGlobal('document', { createElement: () => canvas })
  await MyModel.initialize()
  extractor.predict.mockImplementationOnce((input: tf.Tensor) => {
    expect(input.shape).toEqual([1, 224, 224, 3])
    const pixels = input.dataSync()
    expect(Array.from(pixels.slice(0, 3))).toEqual([0, 0, 0])
    expect(Array.from(pixels.slice(-3))).toEqual([1, 1, 1])
    return tf.zeros([1, 1024])
  })
  await MyModel.predictImage('texte.png')
  await MyModel.trainModel(['texte.png'], [1])
  expect(steps).toEqual(['#fff', 'image'])
  expect(context.fillRect).toHaveBeenCalledWith(0, 0, 2, 1)
  expect(context.drawImage).toHaveBeenCalledWith(expect.any(TestImage), 0, 0)
  expect(canvas.width).toBe(0)
})

test('Si le fond blanc est impossible, aucun vecteur erroné n’est conservé', async () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) })
  const session = await MyModel.initialize()
  await expect(MyModel.trainModel(['forme.png'], [0])).rejects.toThrow('préparer l’image')
  expect(session.features.size).toBe(0)
  expect(extractor.predict).toHaveBeenCalledTimes(1)
  await MyModel.predictImage('photo.jpg')
  expect(session.features.has('photo.jpg')).toBe(true)
})
