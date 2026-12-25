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

// Multiplies every frequency by a real gain (zero phase).
function spectralGain(x: Float32Array, sampleRate: number, gain: (f: number) => number) {
  const size = pow2(x.length + 4096) // padding keeps the circular wrap-around out of the signal
  const [re, im] = forward(x, size)
  for (let i = 0; i < size; i++) {
    const g = gain((Math.min(i, size - i) * sampleRate) / size)
    re[i] *= g
    im[i] *= g
  }
  fft(re, im, true)
  return Float32Array.from(re.subarray(0, x.length))
}

// Gaussian low-pass response, -3 dB at the cutoff.
const low = (f: number, cutoff: number) => Math.exp(-(Math.LN2 / 2) * (f / cutoff) ** 2)

export const filter = (x: Float32Array, sampleRate: number, cutoffHz: number, lowPass: boolean) =>
  spectralGain(x, sampleRate, (f) => (lowPass ? low(f, cutoffHz) : 1 - low(f, cutoffHz)))

// Keeps (stop = false) or removes (stop = true) what lies between the two cutoffs, given in any order.
export function bandFilter(x: Float32Array, sampleRate: number, a: number, b: number, stop: boolean) {
  const [lo, hi] = [Math.min(a, b), Math.max(a, b)]
  return spectralGain(x, sampleRate, (f) => {
    const pass = (1 - low(f, lo)) * low(f, hi)
    return stop ? 1 - pass : pass
  })
}

const dbToGain = (db: number) => 10 ** (db / 20)

// 3 bands: below 250 Hz, 250 Hz to 4 kHz, above 4 kHz. Gains in dB.
export function equalizer(x: Float32Array, sampleRate: number, bass: number, mid: number, treble: number) {
  return spectralGain(x, sampleRate, (f) => {
    const l = low(f, 250)
    const h = 1 - low(f, 4000)
    return l * dbToGain(bass) + (1 - l - h) * dbToGain(mid) + h * dbToGain(treble)
  })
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

export const tremolo = (x: Float32Array, sampleRate: number, hz: number, depth: number) =>
  x.map((v, i) => v * (1 - (depth * (1 + Math.sin((2 * Math.PI * hz * i) / sampleRate))) / 2))

export const ringModulate = (x: Float32Array, sampleRate: number, hz: number) =>
  x.map((v, i) => v * Math.sin((2 * Math.PI * hz * i) / sampleRate))

// Envelope follower (5 ms attack, 100 ms release) driving a level-dependent gain.
function dynamics(x: Float32Array, sampleRate: number, gain: (level: number) => number) {
  const attack = Math.exp(-1 / (0.005 * sampleRate))
  const release = Math.exp(-1 / (0.1 * sampleRate))
  let level = 0
  return x.map((v) => {
    const a = Math.abs(v)
    const k = a > level ? attack : release
    level = k * level + (1 - k) * a
    return v * gain(level)
  })
}

export const noiseGate = (x: Float32Array, sampleRate: number, thresholdDb: number) => {
  const t = dbToGain(thresholdDb)
  return dynamics(x, sampleRate, (l) => (l < t ? (l / t) ** 4 : 1))
}

export const compress = (x: Float32Array, sampleRate: number, thresholdDb: number, ratio: number) => {
  const t = dbToGain(thresholdDb)
  return dynamics(x, sampleRate, (l) => (l > t ? (l / t) ** (1 / ratio - 1) : 1))
}

// Delay swept by a sine between base and base + depth (seconds): short = flanger, long = chorus.
export function modulatedDelay(x: Float32Array, sampleRate: number, base: number, depth: number, hz: number, mix: number) {
  return x.map((v, i) => {
    const d = (base + (depth * (1 + Math.sin((2 * Math.PI * hz * i) / sampleRate))) / 2) * sampleRate
    const t = i - d
    if (t < 0) return v
    const k = Math.floor(t)
    return (v + mix * (x[k] + (t - k) * ((x[k + 1] ?? x[k]) - x[k]))) / (1 + mix)
  })
}

// Schroeder reverb: 4 parallel feedback combs then 2 all-pass filters. rt60 = time to decay by 60 dB.
export function reverb(x: Float32Array, sampleRate: number, rt60: number, mix: number) {
  const n = x.length + Math.round(rt60 * sampleRate)
  let wet = new Float32Array(n)
  for (const seconds of [0.0297, 0.0371, 0.0411, 0.0437]) {
    const d = Math.max(1, Math.round(seconds * sampleRate))
    const g = 10 ** ((-3 * seconds) / rt60)
    const comb = new Float32Array(n)
    for (let i = d; i < n; i++) {
      comb[i] = (x[i - d] ?? 0) + g * comb[i - d]
      wet[i] += comb[i] / 4
    }
  }
  for (const seconds of [0.005, 0.0017]) {
    const d = Math.max(1, Math.round(seconds * sampleRate))
    const out = new Float32Array(n)
    for (let i = 0; i < n; i++) out[i] = -0.7 * wet[i] + (i < d ? 0 : wet[i - d] + 0.7 * out[i - d])
    wet = out
  }
  return wet.map((v, i) => (1 - mix) * (x[i] ?? 0) + mix * v)
}

const hann = (n: number) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n))

// Spectrum of the windowed frame starting at `start`; samples outside the signal are zero.
function frame(x: Float32Array, start: number, w: Float64Array): [Float64Array, Float64Array] {
  const re = w.map((v, i) => v * (x[start + i] ?? 0))
  const im = new Float64Array(w.length)
  fft(re, im, false)
  return [re, im]
}

// Weighted overlap-add of one spectrum into `out`; `norm` collects the squared window.
function overlapAdd(out: Float32Array, norm: Float32Array, start: number, w: Float64Array, re: Float64Array, im: Float64Array) {
  fft(re, im, true)
  for (let i = 0; i < w.length; i++) {
    const at = start + i
    if (at < 0 || at >= out.length) continue
    out[at] += re[i] * w[i]
    norm[at] += w[i] * w[i]
  }
}

// Spectral subtraction. The noise spectrum is averaged over the quietest 10 % of the frames.
export function denoise(x: Float32Array, sampleRate: number, strength: number) {
  const N = 1024
  const hop = N / 4
  const w = hann(N)
  const starts: number[] = []
  for (let s = hop - N; s < x.length; s += hop) starts.push(s)
  const energy = (s: number) => {
    let e = 0
    for (let i = Math.max(0, s); i < Math.min(x.length, s + N); i++) e += x[i] * x[i]
    return e
  }
  const inside = starts.filter((s) => s >= 0 && s + N <= x.length)
  const quiet = inside
    .map((s) => [energy(s), s])
    .sort((a, b) => a[0] - b[0])
    .slice(0, Math.ceil(inside.length / 10))
  const noise = new Float64Array(N)
  for (const [, s] of quiet) {
    const [re, im] = frame(x, s, w)
    for (let k = 0; k < N; k++) noise[k] += Math.hypot(re[k], im[k]) / quiet.length
  }
  const out = new Float32Array(x.length)
  const norm = new Float32Array(x.length)
  for (const s of starts) {
    const [re, im] = frame(x, s, w)
    for (let k = 0; k < N; k++) {
      const mag = Math.hypot(re[k], im[k])
      const g = mag ? Math.max(0.05, 1 - (strength * noise[k]) / mag) : 0
      re[k] *= g
      im[k] *= g
    }
    overlapAdd(out, norm, s, w, re, im)
  }
  return out.map((v, i) => (norm[i] ? v / norm[i] : 0))
}

// Phase vocoder: stretch the duration by r without changing the pitch, then resample by r.
export function pitchShift(x: Float32Array, semitones: number) {
  const r = 2 ** (semitones / 12)
  const N = 2048
  const hop = N / 4
  const w = hann(N)
  const length = Math.ceil(x.length * r) + 1
  const out = new Float32Array(length)
  const norm = new Float32Array(length)
  const last = new Float64Array(N / 2 + 1)
  const phase = new Float64Array(N / 2 + 1)
  let previous = 0
  for (let at = hop - N, first = true; at < length; at += hop, first = false) {
    // frame centres are mapped from output time back to input time
    const start = Math.round((at + N / 2) / r - N / 2)
    const [re, im] = frame(x, start, w)
    const step = start - previous
    previous = start
    for (let k = 0; k <= N / 2; k++) {
      const mag = Math.hypot(re[k], im[k])
      const p = Math.atan2(im[k], re[k])
      const omega = (2 * Math.PI * k) / N
      if (first || step === 0) phase[k] = p
      else {
        let delta = p - last[k] - omega * step
        delta -= 2 * Math.PI * Math.round(delta / (2 * Math.PI))
        phase[k] += hop * (omega + delta / step)
      }
      last[k] = p
      re[k] = mag * Math.cos(phase[k])
      im[k] = mag * Math.sin(phase[k])
      if (k > 0 && k < N / 2) {
        re[N - k] = re[k]
        im[N - k] = -im[k]
      }
    }
    overlapAdd(out, norm, at, w, re, im)
  }
  const stretched = out.map((v, i) => (norm[i] > 1e-6 ? v / norm[i] : 0))
  const shifted = new Float32Array(x.length)
  shifted.set(changeSpeed(stretched, r).subarray(0, x.length))
  return shifted
}

// z[frequency][time] in dB.
export function spectrogram(x: Float32Array, sampleRate: number, columns = 300) {
  const N = 1024
  const w = hann(N)
  const hop = Math.max(N / 4, Math.ceil(x.length / columns))
  const time: number[] = []
  const freq = Array.from({ length: N / 2 }, (_, k) => (k * sampleRate) / N)
  const z: number[][] = freq.map(() => [])
  for (let s = 0; s < x.length; s += hop) {
    const [re, im] = frame(x, s - N / 2, w)
    time.push(s / sampleRate)
    for (let k = 0; k < N / 2; k++) z[k].push(20 * Math.log10((4 * Math.hypot(re[k], im[k])) / N + 1e-6))
  }
  return { time, freq, z }
}

// Fundamental frequency over time by normalised autocorrelation, 60 to 1000 Hz; null when unvoiced.
export function detectPitch(x: Float32Array, sampleRate: number, points = 150) {
  const min = Math.floor(sampleRate / 1000)
  const max = Math.ceil(sampleRate / 60)
  const size = max // one period of the lowest note
  const hop = Math.max(size / 2, Math.ceil(x.length / points))
  const time: number[] = []
  const hz: (number | null)[] = []
  for (let s = 0; s + size + max < x.length; s += Math.round(hop)) {
    const r = new Float64Array(max + 2)
    let e0 = 0
    for (let i = 0; i < size; i++) e0 += x[s + i] ** 2
    time.push(s / sampleRate)
    if (Math.sqrt(e0 / size) < 0.01) {
      hz.push(null)
      continue
    }
    for (let lag = min - 1; lag <= max + 1; lag++) {
      let xy = 0
      let yy = 0
      for (let i = 0; i < size; i++) {
        const y = x[s + i + lag] ?? 0
        xy += x[s + i] * y
        yy += y * y
      }
      r[lag] = xy / Math.sqrt(e0 * yy || 1)
    }
    let best = 0
    for (let lag = min; lag <= max; lag++) best = Math.max(best, r[lag])
    // the first peak close to the best one avoids picking an octave below
    let lag = min
    while (lag <= max && !(r[lag] >= 0.9 * best && r[lag] >= r[lag - 1] && r[lag] >= r[lag + 1])) lag++
    if (best < 0.5 || lag > max) {
      hz.push(null)
      continue
    }
    const bend = r[lag - 1] - 2 * r[lag] + r[lag + 1]
    hz.push(sampleRate / (lag + (bend ? (0.5 * (r[lag - 1] - r[lag + 1])) / bend : 0)))
  }
  return { time, hz }
}
