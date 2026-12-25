import { fft, pow2 } from "./fft.ts"

// All effects take mono samples in [-1, 1] and return a new array.

export function peak(x: Float32Array) {
  let m = 0
  for (const v of x) m = Math.max(m, Math.abs(v))
  return m
}

export const normalize = (x: Float32Array) => {
  const m = peak(x)
  return m ? x.map((v) => v / m) : x.slice()
}

export function fade(x: Float32Array, len: number) {
  const n = Math.min(Math.round(len), Math.floor(x.length / 2))
  const out = x.slice()
  for (let i = 0; i < n; i++) {
    out[i] *= i / n
    out[x.length - 1 - i] *= i / n
  }
  return out
}

// Linear interpolation: rate > 1 is faster and higher pitched.
export function changeSpeed(x: Float32Array, rate: number) {
  const out = new Float32Array(Math.floor(x.length / rate))
  for (let i = 0; i < out.length; i++) {
    const t = i * rate
    const k = Math.floor(t)
    out[i] = x[k] + (t - k) * ((x[k + 1] ?? x[k]) - x[k])
  }
  return out
}

// Feedback echo y[n] = x[n] + a·y[n-d], with a tail of 5 repeats.
export function echo(x: Float32Array, delay: number, decay: number) {
  const d = Math.max(1, Math.round(delay))
  const out = new Float32Array(x.length + 5 * d)
  out.set(x)
  for (let i = d; i < out.length; i++) out[i] += decay * out[i - d]
  return out
}

export const quantize = (x: Float32Array, bits: number) => {
  const q = 2 ** (bits - 1)
  return x.map((v) => Math.round(v * q) / q)
}

// Sample-and-hold without anti-aliasing filter, so the aliasing is audible.
export const downsample = (x: Float32Array, k: number) => x.map((_, i) => x[i - (i % k)])

function forward(x: Float32Array, size: number): [Float64Array, Float64Array] {
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  re.set(x)
  fft(re, im, false)
  return [re, im]
}

// Gaussian frequency filter, -3 dB at the cutoff (high-pass = 1 - low-pass).
export function filter(x: Float32Array, sampleRate: number, cutoffHz: number, low: boolean) {
  const size = pow2(x.length + 4096) // padding keeps the circular wrap-around out of the signal
  const [re, im] = forward(x, size)
  for (let i = 0; i < size; i++) {
    const f = (Math.min(i, size - i) * sampleRate) / size
    const g = Math.exp(-(Math.LN2 / 2) * (f / cutoffHz) ** 2)
    re[i] *= low ? g : 1 - g
    im[i] *= low ? g : 1 - g
  }
  fft(re, im, true)
  return Float32Array.from(re.subarray(0, x.length))
}

// Mean magnitude in dB over `bins` equal bands from 0 to Nyquist.
export function spectrumDb(x: Float32Array, sampleRate: number, bins = 512) {
  const size = pow2(Math.max(x.length, 2 * bins))
  const [re, im] = forward(x, size)
  const width = size / 2 / bins
  const freq: number[] = []
  const db: number[] = []
  for (let b = 0; b < bins; b++) {
    let power = 0
    for (let i = b * width; i < (b + 1) * width; i++) power += re[i] ** 2 + im[i] ** 2
    freq.push((((b + 0.5) * width) / size) * sampleRate)
    db.push(10 * Math.log10(power / width / x.length + 1e-12))
  }
  return { freq, db }
}

// Min/max pairs per bucket: a waveform of millions of samples drawn with a few thousand points.
export function envelope(x: Float32Array, sampleRate: number, buckets = 1000) {
  const size = Math.max(1, Math.ceil(x.length / buckets))
  const time: number[] = []
  const amp: number[] = []
  for (let s = 0; s < x.length; s += size) {
    let min = x[s]
    let max = x[s]
    for (let i = s + 1; i < Math.min(x.length, s + size); i++) {
      min = Math.min(min, x[i])
      max = Math.max(max, x[i])
    }
    time.push(s / sampleRate, s / sampleRate)
    amp.push(min, max)
  }
  return { time, amp }
}

// 16-bit mono PCM WAV; samples outside [-1, 1] are clipped.
export function encodeWav(x: Float32Array, sampleRate: number) {
  const v = new DataView(new ArrayBuffer(44 + x.length * 2))
  const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  text(0, "RIFF")
  v.setUint32(4, 36 + x.length * 2, true)
  text(8, "WAVEfmt ")
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, sampleRate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  text(36, "data")
  v.setUint32(40, x.length * 2, true)
  x.forEach((s, i) => v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, s)) * 32767), true))
  return v.buffer
}
