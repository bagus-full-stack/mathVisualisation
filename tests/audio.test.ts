import { test } from "node:test"
import assert from "node:assert/strict"
import {
  bandFilter, changeSpeed, compress, denoise, detectPitch, echo, encodeWav, equalizer, filter, modulatedDelay,
  noiseGate, normalize, pitchShift, quantize, reverb, ringModulate, spectrogram, spectrumDb, tremolo,
} from "../lib/audio.ts"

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

test("band filters and equalizer act on the right frequencies", () => {
  assert.ok(rms(bandFilter(sine(1000), 8000, 2000, 500, false)) > 0.23)
  assert.ok(rms(bandFilter(sine(1000), 8000, 500, 2000, true)) < 0.12)
  assert.ok(Math.abs(rms(equalizer(sine(1000), 8000, 0, 0, 0)) - rms(sine(1000))) < 0.01)
  assert.ok(rms(equalizer(sine(1000), 8000, 0, -24, 0)) < 0.05)
})

test("modulations and dynamics", () => {
  const x = sine(500)
  assert.deepEqual([...tremolo(x, 8000, 5, 0)], [...x])
  assert.equal(ringModulate(x, 8000, 100)[0], 0)
  assert.ok(rms(noiseGate(x, 8000, -40)) > 0.3)
  assert.ok(rms(noiseGate(x, 8000, -3)) < 0.1)
  assert.ok(rms(compress(x, 8000, -24, 4)) < 0.6 * rms(x))
  assert.deepEqual([...compress(x, 8000, -24, 1)], [...x])
  assert.deepEqual([...modulatedDelay(x, 8000, 0.01, 0.004, 1, 0)], [...x])
  const wet = reverb(x, 8000, 0.5, 0.5)
  assert.equal(wet.length, 12000)
  assert.ok(peakOf(wet.subarray(8000, 9000)) > 0.01 && peakOf(wet) < 4)
})

test("denoise lowers the noise and keeps the tone", () => {
  let seed = 1
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.04
  const x = sine(1000).map((v, i) => (i < 2000 ? 0 : v) + noise())
  const y = denoise(x, 8000, 3)
  assert.ok(peakOf(y.subarray(0, 1500)) < 0.5 * peakOf(x.subarray(0, 1500)))
  assert.ok(rms(y.subarray(0)) > 0.25)
})

test("detectPitch and pitchShift", () => {
  const median = (x: Float32Array) => {
    const v = detectPitch(x, 8000).hz.filter((f): f is number => f !== null).sort((a, b) => a - b)
    return v[v.length >> 1]
  }
  assert.ok(Math.abs(median(sine(220)) - 220) < 2)
  const up = pitchShift(sine(220), 12)
  assert.equal(up.length, 8000)
  assert.ok(Math.abs(median(up) - 440) < 5)
  assert.ok(rms(up) > 0.25)
  assert.ok(detectPitch(new Float32Array(8000), 8000).hz.every((f) => f === null))
})

test("spectrogram: brightest row is the tone", () => {
  const { freq, z } = spectrogram(sine(1000), 8000)
  const mid = z.map((row) => row[Math.floor(row.length / 2)])
  assert.ok(Math.abs(freq[mid.indexOf(Math.max(...mid))] - 1000) < 8)
})

function peakOf(x: Float32Array) {
  return x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
}
