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

// Applies a per-bin gain in each frame, knowing the noise magnitude spectrum,
// averaged over the quietest 10 % of the frames.
function suppressNoise(x: Float32Array, gain: (mag: number, noise: number, k: number) => number) {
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
      const g = mag ? gain(mag, noise[Math.min(k, N - k)], Math.min(k, N - k)) : 0
      re[k] *= g
      im[k] *= g
    }
    overlapAdd(out, norm, s, w, re, im)
  }
  return out.map((v, i) => (norm[i] ? v / norm[i] : 0))
}

export const denoise = (x: Float32Array, strength: number) =>
  suppressNoise(x, (mag, noise) => Math.max(0.05, 1 - (strength * noise) / mag))

// Wiener gain SNR / (1 + SNR), the SNR being smoothed over frames ("decision-directed").
export function wiener(x: Float32Array, strength: number) {
  const clean = new Float64Array(1024)
  return suppressNoise(x, (mag, noise, k) => {
    const n = strength * noise * noise || 1e-12
    const snr = 0.95 * (clean[k] / n) + 0.05 * Math.max((mag * mag) / n - 1, 0)
    const g = Math.max(0.05, snr / (1 + snr))
    clean[k] = (g * mag) ** 2
    return g
  })
}

// Phase vocoder: multiplies the duration by r without changing the pitch.
export function timeStretch(x: Float32Array, r: number) {
  const N = 2048
  const hop = N / 4
  const w = hann(N)
  const length = Math.round(x.length * r)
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
  return out.map((v, i) => (norm[i] > 1e-6 ? v / norm[i] : 0))
}

// Time stretch by r, then resample by r: same duration, pitch multiplied by r.
export function pitchShift(x: Float32Array, semitones: number) {
  const r = 2 ** (semitones / 12)
  const stretched = timeStretch(x, r)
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

// Linear interpolation at a fractional index, zero outside the signal.
const at = (x: Float32Array, t: number) => {
  const k = Math.floor(t)
  return (x[k] ?? 0) + (t - k) * ((x[k + 1] ?? 0) - (x[k] ?? 0))
}

export const vibrato = (x: Float32Array, sampleRate: number, hz: number, depth: number) =>
  x.map((_, i) => at(x, i - (depth * sampleRate * (1 + Math.sin((2 * Math.PI * hz * i) / sampleRate))) / 2))

// Biquad coefficients from the RBJ audio EQ cookbook, normalised by a0: [b0, b1, b2, a1, a2].
function biquadCoefs(sampleRate: number, hz: number, q: number, type: "low" | "band") {
  const w = (2 * Math.PI * Math.min(hz, 0.45 * sampleRate)) / sampleRate
  const alpha = Math.sin(w) / (2 * q)
  const c = Math.cos(w)
  const b = type === "low" ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : [alpha, 0, -alpha]
  return [...b, -2 * c, 1 - alpha].map((v) => v / (1 + alpha))
}

function runBiquad(x: Float32Array, coefs: (i: number) => number[]) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  return x.map((v, i) => {
    const [b0, b1, b2, a1, a2] = coefs(i)
    const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1
    x1 = v
    y2 = y1
    y1 = y
    return y
  })
}

export function biquadLowPass(x: Float32Array, sampleRate: number, hz: number, q: number) {
  const c = biquadCoefs(sampleRate, hz, q, "low")
  return runBiquad(x, () => c)
}

export function biquadResponse(sampleRate: number, hz: number, q: number, points = 300) {
  const [b0, b1, b2, a1, a2] = biquadCoefs(sampleRate, hz, q, "low")
  const freq = Array.from({ length: points }, (_, i) => 20 * (sampleRate / 40) ** (i / (points - 1)))
  const db = freq.map((f) => {
    const w = (2 * Math.PI * f) / sampleRate
    const mag = (c0: number, c1: number, c2: number) =>
      Math.hypot(c0 + c1 * Math.cos(w) + c2 * Math.cos(2 * w), c1 * Math.sin(w) + c2 * Math.sin(2 * w))
    return 20 * Math.log10(mag(b0, b1, b2) / mag(1, a1, a2) + 1e-12)
  })
  return { freq, db }
}

// Band-pass whose centre sweeps between 400 and 2000 Hz.
export const wahwah = (x: Float32Array, sampleRate: number, hz: number, q: number) =>
  runBiquad(x, (i) => biquadCoefs(sampleRate, 400 * 5 ** ((1 + Math.sin((2 * Math.PI * hz * i) / sampleRate)) / 2), q, "band"))

export const saturate = (x: Float32Array, drive: number) => x.map((v) => Math.tanh(drive * v) / Math.tanh(drive))

// Drops every 20 ms block whose RMS is under the threshold.
export function trimSilence(x: Float32Array, sampleRate: number, thresholdDb: number) {
  const size = Math.max(1, Math.round(0.02 * sampleRate))
  const t = dbToGain(thresholdDb)
  const out = new Float32Array(x.length)
  let n = 0
  for (let s = 0; s < x.length; s += size) {
    const block = x.subarray(s, s + size)
    if (Math.sqrt(block.reduce((a, v) => a + v * v, 0) / block.length) >= t) {
      out.set(block, n)
      n += block.length
    }
  }
  return out.slice(0, n)
}

// Deterministic uniform noise in (0, 1).
function random(seed = 1) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647
}

// Exponentially decaying noise: a generic room, down 60 dB after `seconds`.
export function syntheticIr(sampleRate: number, seconds: number) {
  const next = random()
  return Float32Array.from({ length: Math.round(seconds * sampleRate) }, (_, i) => (2 * next() - 1) * 10 ** ((-3 * i) / (seconds * sampleRate)))
}

// FFT convolution with an impulse response; the wet signal is brought to the peak level of the dry one.
export function convolve(x: Float32Array, ir: Float32Array, mix: number) {
  const n = x.length + ir.length - 1
  const size = pow2(n)
  const [re, im] = forward(x, size)
  const [hr, hi] = forward(ir, size)
  for (let i = 0; i < size; i++) {
    const r = re[i] * hr[i] - im[i] * hi[i]
    im[i] = re[i] * hi[i] + im[i] * hr[i]
    re[i] = r
  }
  fft(re, im, true)
  const wet = Float32Array.from(re.subarray(0, n))
  const level = peak(wet) ? peak(x) / peak(wet) : 0
  return wet.map((v, i) => (1 - mix) * (x[i] ?? 0) + mix * level * v)
}

// Phase replaced by zero (robot voice) or by noise (whisper).
export function rephase(x: Float32Array, mode: "robot" | "whisper") {
  const N = mode === "robot" ? 1024 : 512
  const hop = N / 4
  const w = hann(N)
  const next = random()
  const out = new Float32Array(x.length)
  const norm = new Float32Array(x.length)
  for (let s = hop - N; s < x.length; s += hop) {
    const [re, im] = frame(x, s, w)
    for (let k = 0; k <= N / 2; k++) {
      const mag = Math.hypot(re[k], im[k])
      // zero phase centred in the frame: (-1)^k
      const p = mode === "robot" ? Math.PI * (k % 2) : 2 * Math.PI * next()
      re[k] = mag * Math.cos(p)
      im[k] = k === 0 || k === N / 2 ? 0 : mag * Math.sin(p)
      if (k > 0 && k < N / 2) {
        re[N - k] = re[k]
        im[N - k] = -im[k]
      }
    }
    overlapAdd(out, norm, s, w, re, im)
  }
  return out.map((v, i) => (norm[i] ? v / norm[i] : 0))
}

// TD-PSOLA: two-period grains re-spaced so the pitch lands on the nearest semitone (A = 440 Hz).
export function autoTune(x: Float32Array, sampleRate: number, strength: number) {
  const track = detectPitch(x, sampleRate, 1000)
  const step = track.time.length > 1 ? track.time[1] - track.time[0] : 1
  const f0 = (i: number) => track.hz[Math.min(track.hz.length - 1, Math.floor(i / sampleRate / step))] ?? null
  const period = (i: number) => {
    const f = f0(i)
    return Math.max(2, Math.round(f ? sampleRate / f : 0.01 * sampleRate))
  }
  // one analysis mark per period, snapped to the local maximum
  const marks = [0]
  for (let m = 0; m < x.length; ) {
    const p = period(m)
    let best = m + p
    for (let i = m + Math.round(0.8 * p); i <= m + Math.round(1.2 * p) && i < x.length; i++) if (x[i] > (x[best] ?? -Infinity)) best = i
    marks.push((m = best))
  }
  const out = new Float32Array(x.length)
  const norm = new Float32Array(x.length)
  let k = 0
  for (let s = 0; s < x.length; ) {
    while (k + 1 < marks.length && Math.abs(marks[k + 1] - s) <= Math.abs(marks[k] - s)) k++
    const p = period(marks[k])
    const centre = Math.round(s)
    for (let i = -p; i < p; i++) {
      const to = centre + i
      if (to < 0 || to >= x.length) continue
      const w = 0.5 + 0.5 * Math.cos((Math.PI * i) / p)
      out[to] += w * (x[marks[k] + i] ?? 0)
      norm[to] += w
    }
    const f = f0(s)
    if (f) {
      const note = 12 * Math.log2(f / 440)
      s += sampleRate / (f * 2 ** ((strength * (Math.round(note) - note)) / 12))
    } else s += p
  }
  return out.map((v, i) => (norm[i] > 1e-3 ? v / norm[i] : 0))
}

export type Shape = "sine" | "square" | "saw" | "noise" | "additive" | "fm" | "pluck" | "dtmf"
export type ShapeOptions = { harmonics?: number; ratio?: number; index?: number }

export function generate(shape: Shape, hz: number, sampleRate: number, seconds = 3, { harmonics = 9, ratio = 2, index = 3 }: ShapeOptions = {}) {
  const next = random()
  const out = new Float32Array(Math.round(seconds * sampleRate))
  if (shape === "dtmf") return out // built by dtmfTones, from keys instead of a frequency
  if (shape === "pluck") {
    // Karplus-Strong: a burst of noise in a delay line, low-passed at each turn
    const d = Math.max(2, Math.round(sampleRate / hz))
    for (let i = 0; i < out.length; i++) out[i] = i < d ? next() - 0.5 : 0.498 * (out[i - d] + out[i - d + 1])
    return out
  }
  // shortcut: naive square and saw alias at high frequencies, use band-limited synthesis if it matters
  return out.map((_, i) => {
    const p = (hz * i) / sampleRate
    const w = 2 * Math.PI * p
    if (shape === "sine") return 0.5 * Math.sin(w)
    if (shape === "square") return p % 1 < 0.5 ? 0.5 : -0.5
    if (shape === "saw") return (p % 1) - 0.5
    if (shape === "fm") return 0.5 * Math.sin(w + index * Math.sin(ratio * w))
    if (shape === "additive") {
      // Fourier series of the square wave: odd harmonics weighted by 1 / n
      let sum = 0
      for (let k = 0; k < harmonics; k++) {
        const n = 2 * k + 1
        if (n * hz < sampleRate / 2) sum += Math.sin(n * w) / n
      }
      return (2 / Math.PI) * sum
    }
    return next() - 0.5
  })
}

// Levinson-Durbin recursion: all-pole model A(z) of one windowed frame, and its residual energy.
function lpc(s: Float64Array, order: number) {
  const r = Array.from({ length: order + 1 }, (_, lag) => {
    let sum = 0
    for (let i = lag; i < s.length; i++) sum += s[i] * s[i - lag]
    return sum
  })
  const a = new Float64Array(order + 1)
  a[0] = 1
  let error = r[0] * (1 + 1e-9) || 1e-12
  for (let i = 1; i <= order; i++) {
    let acc = r[i]
    for (let j = 1; j < i; j++) acc += a[j] * r[i - j]
    const k = -acc / error
    const prev = a.slice()
    for (let j = 1; j <= i; j++) a[j] = prev[j] + k * prev[i - j]
    error *= 1 - k * k
  }
  return { a, error }
}

// Loudest frame: its spectrum, cepstrum, cepstral and LPC envelopes, and formants below 5 kHz.
export function voiceAnalysis(x: Float32Array, sampleRate: number) {
  const N = 2048
  let start = 0
  let loudest = -1
  for (let s = 0; s < x.length; s += N / 2) {
    let e = 0
    for (let i = s; i < Math.min(x.length, s + N); i++) e += x[i] * x[i]
    if (e > loudest) [loudest, start] = [e, s]
  }
  const w = hann(N)
  const db = (p: number) => 10 * Math.log10(p + 1e-12)
  const [re, im] = frame(x, start, w)
  const freq = Array.from({ length: N / 2 }, (_, k) => (k * sampleRate) / N)
  const spectrum = freq.map((_, k) => db(re[k] ** 2 + im[k] ** 2))

  // cepstrum = inverse transform of the log magnitude; its low quefrencies give the envelope
  const cr = Float64Array.from(re, (v, k) => Math.log(Math.hypot(v, im[k]) + 1e-6))
  const ci = new Float64Array(N)
  fft(cr, ci, true)
  const cut = Math.round(0.002 * sampleRate)
  const lr = cr.map((v, i) => (i < cut || i > N - cut ? v : 0))
  const li = new Float64Array(N)
  fft(lr, li, false)
  const cepstralEnvelope = freq.map((_, k) => (20 / Math.LN10) * lr[k])
  const quefrency: number[] = []
  const cepstrum: number[] = []
  for (let i = cut / 2; i < Math.min(N / 2, 0.02 * sampleRate); i++) {
    quefrency.push((1000 * i) / sampleRate)
    cepstrum.push(cr[i])
  }

  // pre-emphasis makes the formants easier to model; it is divided out of the envelope afterwards
  const s = w.map((v, i) => v * ((x[start + i] ?? 0) - 0.97 * (x[start + i - 1] ?? 0)))
  const { a, error } = lpc(s, Math.round(sampleRate / 1000) + 2)
  const ar = new Float64Array(N)
  const ai = new Float64Array(N)
  ar.set(a)
  fft(ar, ai, false)
  const lpcEnvelope = freq.map((_, k) => {
    const emphasis = 1 + 0.97 ** 2 - 2 * 0.97 * Math.cos((2 * Math.PI * k) / N)
    return db(error / (ar[k] ** 2 + ai[k] ** 2) / Math.max(emphasis, 1e-3))
  })
  const poles = freq.map((_, k) => 1 / (ar[k] ** 2 + ai[k] ** 2))
  const formants = loudest > 0 ? freq.filter((f, k) => f > 90 && f < 5000 && poles[k] > poles[k - 1] && poles[k] >= poles[k + 1]).slice(0, 4) : []
  return { freq, spectrum, cepstralEnvelope, lpcEnvelope, formants, quefrency, cepstrum }
}

// Tempo from the autocorrelation of energy onsets, 60 to 200 BPM; null if too short or without rhythm.
export function detectTempo(x: Float32Array, sampleRate: number) {
  const hop = Math.round(0.01 * sampleRate)
  const frames = Math.floor(x.length / hop)
  if (frames < 400) return null
  const energy = Array.from({ length: frames }, (_, f) => {
    let e = 0
    for (let i = f * hop; i < (f + 1) * hop; i++) e += x[i] * x[i]
    return Math.log(e / hop + 1e-6)
  })
  const onset = energy.map((e, i) => Math.max(0, e - (energy[i - 1] ?? e)))
  const mean = onset.reduce((a, v) => a + v, 0) / frames
  const o = onset.map((v) => v - mean)
  const perSecond = sampleRate / hop
  const corr = (lag: number) => {
    let sum = 0
    for (let i = lag; i < frames; i++) sum += o[i] * o[i - lag]
    return sum / (frames - lag)
  }
  const zero = corr(0)
  let best = 0
  let score = 0
  for (let lag = Math.floor((60 / 200) * perSecond); lag <= Math.ceil(perSecond); lag++) {
    // neighbours are summed (beats rarely fall on whole frames) and tempi near 120 BPM are preferred
    const c = (corr(lag - 1) + corr(lag) + corr(lag + 1)) * Math.exp(-0.5 * Math.log2((60 * perSecond) / lag / 120) ** 2)
    if (c > score) [score, best] = [c, lag]
  }
  if (!best || score < 0.1 * zero) return null
  // back onto the true peak: the neighbour sum is flat around an isolated one
  best = [best - 1, best, best + 1].reduce((a, b) => (corr(b) > corr(a) ? b : a))
  const [l, m, r] = [corr(best - 1), corr(best), corr(best + 1)]
  const bend = l - 2 * m + r
  const shift = bend < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (l - r)) / bend)) : 0
  return (60 * perSecond) / (best + shift)
}

// Mel-frequency cepstral coefficients 1 to 12, as z[coefficient][time].
export function mfcc(x: Float32Array, sampleRate: number, columns = 300) {
  const N = 2048
  const bands = 26
  const w = hann(N)
  const hop = Math.max(N / 4, Math.ceil(x.length / columns))
  const mel = (f: number) => 2595 * Math.log10(1 + f / 700)
  const top = mel(Math.min(8000, sampleRate / 2))
  const edges = Array.from({ length: bands + 2 }, (_, i) => (N / sampleRate) * 700 * (10 ** ((top * i) / (bands + 1) / 2595) - 1))
  const time: number[] = []
  const coefficient = Array.from({ length: 12 }, (_, i) => i + 1)
  const z: number[][] = coefficient.map(() => [])
  for (let s = 0; s < x.length; s += hop) {
    const [re, im] = frame(x, s - N / 2, w)
    const energies = Array.from({ length: bands }, (_, b) => {
      const [lo, mid, hi] = edges.slice(b, b + 3)
      let e = 0
      for (let k = Math.ceil(lo); k < hi; k++) e += (re[k] ** 2 + im[k] ** 2) * (k < mid ? (k - lo) / (mid - lo) : (hi - k) / (hi - mid))
      return Math.log(e + 1e-6)
    })
    time.push(s / sampleRate)
    coefficient.forEach((c, i) => z[i].push(energies.reduce((a, e, b) => a + e * Math.cos((Math.PI * c * (b + 0.5)) / bands), 0)))
  }
  return { time, coefficient, z }
}

// Envelope follower moving the centre of a band-pass from 300 to 3000 Hz.
export function autoWah(x: Float32Array, sampleRate: number, sensitivity: number, q: number) {
  const top = peak(x) || 1
  const attack = Math.exp(-1 / (0.01 * sampleRate))
  const release = Math.exp(-1 / (0.15 * sampleRate))
  let level = 0
  return runBiquad(x, (i) => {
    const a = Math.abs(x[i]) / top
    const k = a > level ? attack : release
    level = k * level + (1 - k) * a
    return biquadCoefs(sampleRate, 300 * 10 ** Math.min(1, sensitivity * level), q, "band")
  })
}

export function harmonize(x: Float32Array, semitones: number, mix: number) {
  const copy = pitchShift(x, semitones)
  return x.map((v, i) => (v + mix * copy[i]) / (1 + mix))
}

export const WINDOWS: Record<string, (p: number) => number> = {
  Rectangulaire: () => 1,
  Hann: (p) => 0.5 - 0.5 * Math.cos(p),
  Hamming: (p) => 0.54 - 0.46 * Math.cos(p),
  Blackman: (p) => 0.42 - 0.5 * Math.cos(p) + 0.08 * Math.cos(2 * p),
}

// Spectrum of the same 1024 samples (the loudest ones) under each window, zero-padded to show the side lobes.
export function windowComparison(x: Float32Array, sampleRate: number) {
  const N = 1024
  const size = 8192
  const start = loudestFrame(x, N)
  const freq = Array.from({ length: size / 2 }, (_, k) => (k * sampleRate) / size)
  const curves = Object.entries(WINDOWS).map(([name, shape]) => {
    const re = new Float64Array(size)
    const im = new Float64Array(size)
    let sum = 0
    for (let i = 0; i < N; i++) {
      const w = shape((2 * Math.PI * i) / N)
      sum += w
      re[i] = w * (x[start + i] ?? 0)
    }
    fft(re, im, false)
    return { name, db: freq.map((_, k) => 20 * Math.log10((2 * Math.hypot(re[k], im[k])) / sum + 1e-7)) }
  })
  return { freq, curves }
}

function loudestFrame(x: Float32Array, N: number) {
  let start = 0
  let loudest = -1
  for (let s = 0; s < x.length; s += N / 2) {
    let e = 0
    for (let i = s; i < Math.min(x.length, s + N); i++) e += x[i] * x[i]
    if (e > loudest) [loudest, start] = [e, s]
  }
  return start
}

// The raw samples around the loudest part, to see the shape of a few periods.
export function zoom(x: Float32Array, sampleRate: number, seconds = 0.02) {
  const start = loudestFrame(x, 1024)
  const part = x.subarray(start, start + Math.round(seconds * sampleRate))
  return { time: Array.from(part, (_, i) => (1000 * i) / sampleRate), amp: Array.from(part) }
}

// Windowed-sinc low-pass taps (Hamming window), unit gain at 0 Hz.
export function firTaps(sampleRate: number, hz: number, taps: number) {
  const n = 2 * Math.floor(taps / 2) + 1
  const fc = Math.min(hz, 0.49 * sampleRate) / sampleRate
  const h = Float32Array.from({ length: n }, (_, i) => {
    const t = i - (n - 1) / 2
    const sinc = t === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * t) / (Math.PI * t)
    return sinc * WINDOWS.Hamming((2 * Math.PI * i) / (n - 1))
  })
  const sum = h.reduce((a, v) => a + v, 0)
  return h.map((v) => v / sum)
}

export function firLowPass(x: Float32Array, sampleRate: number, hz: number, taps: number) {
  const h = firTaps(sampleRate, hz, taps)
  const half = (h.length - 1) / 2 // linear phase: the constant delay is removed
  return x.map((_, i) => {
    let y = 0
    for (let k = 0; k < h.length; k++) y += h[k] * (x[i + half - k] ?? 0)
    return y
  })
}

export function firResponse(sampleRate: number, hz: number, taps: number, points = 300) {
  const h = firTaps(sampleRate, hz, taps)
  const freq = Array.from({ length: points }, (_, i) => 20 * (sampleRate / 40) ** (i / (points - 1)))
  const db = freq.map((f) => {
    const w = (2 * Math.PI * f) / sampleRate
    let re = 0
    let im = 0
    for (let k = 0; k < h.length; k++) {
      re += h[k] * Math.cos(w * k)
      im += h[k] * Math.sin(w * k)
    }
    return 20 * Math.log10(Math.hypot(re, im) + 1e-12)
  })
  return { freq, db }
}

// Block DCT-II through an FFT of the mirrored block; only the largest `percent` % of coefficients survive.
export function dctCompress(x: Float32Array, percent: number) {
  const N = 1024
  const keep = Math.max(1, Math.round((percent / 100) * N))
  const out = new Float32Array(x.length)
  const cos = Float64Array.from({ length: N }, (_, k) => Math.cos((Math.PI * k) / (2 * N)))
  const sin = Float64Array.from({ length: N }, (_, k) => Math.sin((Math.PI * k) / (2 * N)))
  for (let s = 0; s < x.length; s += N) {
    const re = new Float64Array(2 * N)
    const im = new Float64Array(2 * N)
    for (let i = 0; i < N; i++) re[i] = re[2 * N - 1 - i] = x[s + i] ?? 0
    fft(re, im, false)
    const c = Float64Array.from({ length: N }, (_, k) => (re[k] * cos[k] + im[k] * sin[k]) / 2)
    const threshold = Float64Array.from(c, Math.abs).sort()[N - keep]
    re.fill(0)
    im.fill(0)
    for (let k = 0; k < N; k++) {
      if (Math.abs(c[k]) < threshold) continue
      re[k] = 2 * c[k] * cos[k]
      im[k] = 2 * c[k] * sin[k]
      if (k) {
        re[2 * N - k] = re[k]
        im[2 * N - k] = -im[k]
      }
    }
    fft(re, im, true)
    for (let i = 0; i < N && s + i < x.length; i++) out[s + i] = re[i]
  }
  return out
}

// Daubechies 4 wavelet, periodic. `n` samples of `a` become n/2 approximations then n/2 details.
const DB4 = [1 + Math.sqrt(3), 3 + Math.sqrt(3), 3 - Math.sqrt(3), 1 - Math.sqrt(3)].map((v) => v / (4 * Math.SQRT2))
const DB4_HIGH = [DB4[3], -DB4[2], DB4[1], -DB4[0]]

function dwtStep(a: Float32Array, n: number, inverse: boolean) {
  const out = new Float32Array(n)
  for (let i = 0; i < n / 2; i++) {
    for (let k = 0; k < 4; k++) {
      const j = (2 * i + k) % n
      if (inverse) out[j] += DB4[k] * a[i] + DB4_HIGH[k] * a[n / 2 + i]
      else {
        out[i] += DB4[k] * a[j]
        out[n / 2 + i] += DB4_HIGH[k] * a[j]
      }
    }
  }
  a.set(out)
}

const LEVELS = 8

function dwt(x: Float32Array) {
  const c = new Float32Array(Math.max(1, Math.ceil(x.length / 2 ** LEVELS)) * 2 ** LEVELS)
  c.set(x)
  for (let l = 0, n = c.length; l < LEVELS; l++, n /= 2) dwtStep(c, n, false)
  return c
}

// Non-negative garrote thresholding of the details (less bias than soft thresholding on tones); the noise level comes from the median of the finest ones.
export function waveletDenoise(x: Float32Array, strength: number) {
  const c = dwt(x)
  const n = c.length
  const finest = Float32Array.from(c.subarray(n / 2), Math.abs).sort()
  const t = strength * (finest[finest.length >> 1] / 0.6745) * Math.sqrt(2 * Math.log(n))
  for (let i = n >> LEVELS; i < n; i++) c[i] = Math.abs(c[i]) > t ? c[i] - (t * t) / c[i] : 0
  for (let l = LEVELS - 1; l >= 0; l--) dwtStep(c, n >> l, true)
  return c.slice(0, x.length)
}

// Energy of each level over time, z[level][time] in dB; level 1 holds the highest frequencies.
export function scalogram(x: Float32Array, sampleRate: number, columns = 300) {
  const c = dwt(x)
  const cols = Math.min(columns, c.length >> LEVELS)
  const level = Array.from({ length: LEVELS }, (_, i) => i + 1)
  const z = level.map((l) => {
    const size = c.length >> l
    return Array.from({ length: cols }, (_, t) => {
      const from = size + Math.floor((t * size) / cols)
      const to = size + Math.floor(((t + 1) * size) / cols)
      let e = 0
      for (let i = from; i < to; i++) e += c[i] * c[i]
      return 10 * Math.log10(e / Math.max(1, to - from) + 1e-9)
    })
  })
  return { time: Array.from({ length: cols }, (_, t) => (t * c.length) / cols / sampleRate), level, z }
}

// Normalised LMS. With a reference (noise or far-end sound), its filtered image is removed from x.
// Without one, x predicts itself from its past: the periodic part is kept, the noise is not.
export function lms(x: Float32Array, step: number, reference?: Float32Array, taps = 128) {
  const delay = reference ? 0 : 32
  const ref = reference ?? x
  const h = new Float64Array(taps)
  const out = new Float32Array(x.length)
  let power = 0
  for (let n = 0; n < x.length; n++) {
    power += (ref[n - delay] ?? 0) ** 2 - (ref[n - delay - taps] ?? 0) ** 2
    let y = 0
    for (let k = 0; k < taps; k++) y += h[k] * (ref[n - delay - k] ?? 0)
    const error = x[n] - y
    const g = (step * error) / (Math.max(power, 0) + 1e-3)
    for (let k = 0; k < taps; k++) h[k] += g * (ref[n - delay - k] ?? 0)
    out[n] = reference ? error : y
  }
  return out
}

// Channel vocoder: the band levels of x (the voice) shape a sawtooth + noise carrier.
export function channelVocoder(x: Float32Array, sampleRate: number, bands: number, carrierHz: number) {
  const N = 1024
  const w = hann(N)
  const saw = generate("saw", carrierHz, sampleRate, x.length / sampleRate)
  const next = random(7)
  const carrier = saw.map((v) => v + 0.1 * (next() - 0.5))
  const edges = Array.from({ length: bands + 1 }, (_, b) => Math.round(((80 * (sampleRate / 160) ** (b / bands)) * N) / sampleRate))
  edges[0] = 0
  edges[bands] = N / 2 + 1
  const out = new Float32Array(x.length)
  const norm = new Float32Array(x.length)
  for (let s = N / 4 - N; s < x.length; s += N / 4) {
    const [vr, vi] = frame(x, s, w)
    const [cr, ci] = frame(carrier, s, w)
    const re = new Float64Array(N)
    const im = new Float64Array(N)
    for (let b = 0; b < bands; b++) {
      let voice = 0
      let base = 1e-12
      for (let k = edges[b]; k < edges[b + 1]; k++) {
        voice += vr[k] ** 2 + vi[k] ** 2
        base += cr[k] ** 2 + ci[k] ** 2
      }
      const g = Math.sqrt(voice / base)
      for (let k = edges[b]; k < edges[b + 1]; k++) {
        re[k] = g * cr[k]
        im[k] = g * ci[k]
        if (k > 0 && k < N / 2) {
          re[N - k] = re[k]
          im[N - k] = -im[k]
        }
      }
    }
    overlapAdd(out, norm, s, w, re, im)
  }
  return out.map((v, i) => (norm[i] ? v / norm[i] : 0))
}
