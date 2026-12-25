import { test } from "node:test"
import assert from "node:assert/strict"
import { changeSpeed, echo, encodeWav, filter, normalize, quantize, spectrumDb } from "../lib/audio.ts"

const sine = (hz: number) => Float32Array.from({ length: 8000 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / 8000))
const rms = (x: Float32Array) => Math.sqrt(x.subarray(1000, 7000).reduce((s, v) => s + v * v, 0) / 6000)

test("filter: low-pass keeps the low tone, high-pass removes it", () => {
  const x = sine(100)
  assert.ok(rms(filter(x, 8000, 1000, true)) > 0.33)
  assert.ok(rms(filter(x, 8000, 1000, false)) < 0.02)
})

test("spectrumDb peaks at the tone frequency", () => {
  const { freq, db } = spectrumDb(sine(1000), 8000)
  assert.ok(Math.abs(freq[db.indexOf(Math.max(...db))] - 1000) < 20)
})

test("effects: values and lengths", () => {
  assert.deepEqual([...normalize(Float32Array.of(0.25, -0.5))], [0.5, -1])
  assert.deepEqual([...normalize(new Float32Array(2))], [0, 0])
  assert.deepEqual([...changeSpeed(Float32Array.of(0, 1, 2, 3), 2)], [0, 2])
  assert.deepEqual([...echo(Float32Array.of(1), 1, 0.5)], [1, 0.5, 0.25, 0.125, 0.0625, 0.03125])
  assert.deepEqual([...quantize(Float32Array.of(0.3, -0.8), 2)], [0.5, -1])
})

test("encodeWav: header and clipping", () => {
  const v = new DataView(encodeWav(Float32Array.of(2, -2), 8000))
  assert.equal(v.byteLength, 48)
  assert.equal(v.getUint32(24, true), 8000)
  assert.deepEqual([v.getInt16(44, true), v.getInt16(46, true)], [32767, -32767])
})
