/** @jest-environment node */
import * as tf from '@tensorflow/tfjs'
import MyModel from './AIModel'

// Exercise the real classifier on CPU, without a network call to MobileNet.
jest.mock('@tensorflow/tfjs', () => ({
  ...jest.requireActual('@tensorflow/tfjs'),
  loadGraphModel: jest.fn()
}))

const extractor = {
  predict: jest.fn(),
  dispose: jest.fn()
}

const decoded = jest.fn()
class TestImage {
  data = new Uint8Array([255, 0, 0, 255])
  width = 1
  height = 1
  onload!: () => void
  set src(url: string) {
    decoded(url)
    this.onload()
  }
}

beforeEach(async () => {
  Object.defineProperty(globalThis, 'Image', { value: TestImage, configurable: true })
  await tf.setBackend('cpu')
  extractor.predict.mockImplementation(() => tf.zeros([1, 1024]))
  jest.mocked(tf.loadGraphModel).mockResolvedValue(extractor as unknown as tf.GraphModel)
})

afterEach(async () => {
  await MyModel.dispose()
  Reflect.deleteProperty(globalThis, 'Image')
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
