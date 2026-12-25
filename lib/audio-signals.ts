import { fft, pow2 } from "./fft.ts"
import { filter, peak } from "./audio.ts"

// Six first-order all-pass filters in series, swept by a sine, mixed with the dry signal.
export function phaser(x: Float32Array, sampleRate: number, hz: number, mix: number) {
  const x1 = new Float64Array(6)
  const y1 = new Float64Array(6)
  return x.map((v, i) => {
    const f = 200 * 10 ** ((1 + Math.sin((2 * Math.PI * hz * i) / sampleRate)) / 2)
    const t = Math.tan((Math.PI * Math.min(f, 0.45 * sampleRate)) / sampleRate)
    const a = (t - 1) / (t + 1)
    let s = v
    for (let k = 0; k < 6; k++) {
      const y = a * s + x1[k] - a * y1[k]
      x1[k] = s
      y1[k] = y
      s = y
    }
    return (v + mix * s) / (1 + mix)
  })
}

// Look-ahead limiter: the gain ramps down before each peak, so |output| never exceeds the ceiling.
export function limiter(x: Float32Array, sampleRate: number, ceilingDb: number, releaseMs: number) {
  const ceiling = 10 ** (ceilingDb / 20)
  const L = Math.max(1, Math.round(0.005 * sampleRate))
  const need = x.map((v) => (Math.abs(v) > ceiling ? ceiling / Math.abs(v) : 1))
  // ahead[i] = smallest gain needed in [i, i + L), with a monotonic queue
  const ahead = new Float64Array(x.length)
  const queue: number[] = []
  let head = 0
  for (let i = x.length - 1; i >= 0; i--) {
    while (queue.length > head && need[queue[queue.length - 1]] >= need[i]) queue.pop()
    queue.push(i)
    while (queue[head] >= i + L) head++
    ahead[i] = need[queue[head]]
  }
  const release = 1 - Math.exp(-1 / ((releaseMs / 1000) * sampleRate))
  let sum = 0
  let gain = 1
  return x.map((v, i) => {
    sum += ahead[i] - (i >= L ? ahead[i - L] : 0)
    // every term of this average covers sample i, so it cannot exceed need[i]
    const target = sum / Math.min(i + 1, L)
    gain = Math.min(target, gain + (1 - gain) * release)
    return v * gain
  })
}

// Analytic signal x + j·H(x): negative frequencies removed, positive ones doubled.
export function analytic(x: Float32Array): [Float64Array, Float64Array] {
  const n = pow2(x.length + 4096)
  const re = new Float64Array(n)
  const im = new Float64Array(n)
  re.set(x)
  fft(re, im, false)
  for (let i = 1; i < n; i++) {
    const g = i < n / 2 ? 2 : i > n / 2 ? 0 : 1
    re[i] *= g
    im[i] *= g
  }
  fft(re, im, true)
  return [re.subarray(0, x.length), im.subarray(0, x.length)]
}

export const envelopeOf = (x: Float32Array) => {
  const [re, im] = analytic(x)
  return Array.from(re, (v, i) => Math.hypot(v, im[i]))
}

// Single-sideband shift: every frequency moves by the same number of hertz.
export function frequencyShift(x: Float32Array, sampleRate: number, hz: number) {
  const [re, im] = analytic(x)
  return x.map((_, i) => {
    const w = (2 * Math.PI * hz * i) / sampleRate
    return re[i] * Math.cos(w) - im[i] * Math.sin(w)
  })
}

// Radio link: the sound (normalised, band-limited) modulates a carrier; with `receive`,
// noise is added on the way and the sound is demodulated again.
export function radio(x: Float32Array, sampleRate: number, type: "am" | "fm", carrierHz: number, noise: number, receive: boolean) {
  const carrier = Math.min(carrierHz, 0.4 * sampleRate)
  const band = Math.min(4000, carrier / 2, (sampleRate / 2 - carrier) / 2)
  const top = peak(x) || 1
  const message = filter(x, sampleRate, band, true).map((v) => v / top)
  const deviation = Math.min(band, carrier / 2)
  let phase = 0
  let seed = 1
  const sent = message.map((m, i) => {
    const w = (2 * Math.PI * carrier * i) / sampleRate
    if (type === "am") return 0.5 * (1 + 0.8 * m) * Math.cos(w)
    phase += (2 * Math.PI * deviation * m) / sampleRate
    return 0.8 * Math.cos(w + phase)
  })
  if (!receive) return sent
  const noisy = sent.map((v) => v + noise * ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5))
  const [re, im] = analytic(noisy)
  const out = noisy.map((_, i) => {
    // AM: the envelope. FM: the rate of rotation of the analytic signal.
    if (type === "am") return (2 * Math.hypot(re[i], im[i]) - 1) / 0.8
    if (i === 0) return 0
    const turn = Math.atan2(im[i] * re[i - 1] - re[i] * im[i - 1], re[i] * re[i - 1] + im[i] * im[i - 1])
    return ((turn * sampleRate) / (2 * Math.PI) - carrier) / deviation
  })
  return filter(out, sampleRate, band, true).map((v) => v * top)
}

// µ-law companding (telephony), quantised on `bits` bits, then expanded.
export function muLaw(x: Float32Array, bits: number) {
  const q = 2 ** (bits - 1)
  return x.map((v) => {
    const c = Math.log1p(255 * Math.min(1, Math.abs(v))) / Math.log(256)
    return (Math.sign(v) * (256 ** (Math.round(c * q) / q) - 1)) / 255
  })
}

const ROWS = [697, 770, 852, 941]
const COLUMNS = [1209, 1336, 1477, 1633]
const KEYS = ["123A", "456B", "789C", "*0#D"]

// 120 ms of two tones then 80 ms of silence per key; unknown characters are ignored.
export function dtmfTones(keys: string, sampleRate: number) {
  const found = [...keys.toUpperCase()].flatMap((key) => {
    const r = KEYS.findIndex((row) => row.includes(key))
    return r < 0 ? [] : [[ROWS[r], COLUMNS[KEYS[r].indexOf(key)]]]
  })
  const slot = Math.round(0.2 * sampleRate)
  const out = new Float32Array(slot * found.length)
  found.forEach(([low, high], n) => {
    for (let i = 0; i < 0.12 * sampleRate; i++) {
      const t = (2 * Math.PI * i) / sampleRate
      out[n * slot + i] = 0.25 * (Math.sin(low * t) + Math.sin(high * t))
    }
  })
  return out
}

// Power of one frequency in x[start, start + n) (Goertzel).
function goertzel(x: Float32Array, start: number, n: number, sampleRate: number, hz: number) {
  const c = 2 * Math.cos((2 * Math.PI * hz) / sampleRate)
  let s1 = 0
  let s2 = 0
  for (let i = start; i < start + n; i++) [s1, s2] = [(x[i] ?? 0) + c * s1 - s2, s1]
  return s1 * s1 + s2 * s2 - c * s1 * s2
}

// Telephone keys heard in the signal.
export function detectDtmf(x: Float32Array, sampleRate: number) {
  const n = Math.round(0.04 * sampleRate)
  const hop = Math.round(n / 4)
  let keys = ""
  let previous = ""
  let pressed = ""
  for (let s = 0; s + n <= x.length; s += hop) {
    let energy = 0
    for (let i = s; i < s + n; i++) energy += x[i] * x[i]
    let key = ""
    if (energy / n > 1e-4) {
      const best = (group: number[]) => {
        const power = group.map((f) => goertzel(x, s, n, sampleRate, f))
        const [first, second] = [...power].sort((a, b) => b - a)
        return { index: power.indexOf(first), power: first, clear: first > 4 * second }
      }
      const row = best(ROWS)
      const column = best(COLUMNS)
      // a pure tone of energy E over n samples has Goertzel power E·n/2
      if (row.clear && column.clear && row.power + column.power > 0.35 * energy * n) key = KEYS[row.index][column.index]
    }
    // two identical frames press a key, a frame without any releases it
    if (key && key === previous && key !== pressed) keys += pressed = key
    if (!key && !previous) pressed = ""
    previous = key
  }
  return keys
}

export const NOTES = ["Do", "Do#", "Ré", "Ré#", "Mi", "Fa", "Fa#", "Sol", "Sol#", "La", "La#", "Si"]

// Constant-Q transform from C2 to B6: one bin per semitone, each with 17 periods of its own note.
export function constantQ(x: Float32Array, sampleRate: number, columns = 150) {
  const hop = Math.max(Math.round(0.05 * sampleRate), Math.ceil(x.length / columns))
  const time: number[] = []
  for (let s = 0; s < x.length; s += hop) time.push(s / sampleRate)
  const notes = Array.from({ length: 60 }, (_, i) => `${NOTES[i % 12]}${2 + Math.floor(i / 12)}`)
  const magnitude = notes.map((_, i) => {
    const hz = 65.406 * 2 ** (i / 12)
    if (hz > 0.45 * sampleRate) return time.map(() => 0)
    const n = Math.round((17 * sampleRate) / hz)
    const window = Float64Array.from({ length: n }, (_, k) => 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / n))
    const cos = window.map((w, k) => w * Math.cos((2 * Math.PI * hz * k) / sampleRate))
    const sin = window.map((w, k) => w * Math.sin((2 * Math.PI * hz * k) / sampleRate))
    return time.map((_, c) => {
      const start = c * hop - (n >> 1)
      let re = 0
      let im = 0
      for (let k = Math.max(0, -start); k < n && start + k < x.length; k++) {
        re += x[start + k] * cos[k]
        im += x[start + k] * sin[k]
      }
      return (4 * Math.hypot(re, im)) / n
    })
  })
  return { time, notes, z: magnitude.map((row) => row.map((v) => 20 * Math.log10(v + 1e-6))), magnitude }
}

// Chromagram (energy per pitch class) and the major or minor triad closest to each column.
export function detectChords(x: Float32Array, sampleRate: number, cqt = constantQ(x, sampleRate)) {
  const { time, magnitude } = cqt
  const chroma = NOTES.map((_, p) => time.map((_, c) => magnitude.reduce((sum, row, i) => (i % 12 === p ? sum + row[c] ** 2 : sum), 0)))
  const labels = time.map((_, c) => {
    // averaged with the neighbouring columns to ride over attacks
    const v = chroma.map((row) => Math.sqrt((row[c - 1] ?? row[c]) + row[c] + (row[c + 1] ?? row[c])))
    const norm = Math.hypot(...v)
    if (norm < 0.02) return ""
    let best = ""
    let score = 0.75
    for (let root = 0; root < 12; root++) {
      for (const [suffix, third] of [["", 4], ["m", 3]] as const) {
        const s = (v[root] + v[(root + third) % 12] + v[(root + 7) % 12]) / (Math.sqrt(3) * norm)
        if (s > score) [best, score] = [NOTES[root] + suffix, s]
      }
    }
    return best
  })
  // a chord is reported once it holds for 3 columns
  const chords: { time: number; chord: string }[] = []
  labels.forEach((chord, c) => {
    if (chord && chord === labels[c + 1] && chord === labels[c + 2] && chords[chords.length - 1]?.chord !== chord) chords.push({ time: time[c], chord })
  })
  const top = Math.max(1e-12, ...chroma.flat())
  return { time, notes: NOTES, z: chroma.map((row) => row.map((v) => Math.sqrt(v / top))), chords }
}

const MAGIC = [0x4d, 0x56, 0x31] // "MV1"
const sample = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 32767)

// Writes the message in the least significant bit of the 16-bit samples: MV1, length, UTF-8 bytes.
export function hideMessage(x: Float32Array, message: string) {
  const bytes = new TextEncoder().encode(message).slice(0, Math.max(0, Math.min(65535, Math.floor(x.length / 8) - 5)))
  const payload = [...MAGIC, bytes.length >> 8, bytes.length & 255, ...bytes]
  const out = x.map((v) => sample(v) / 32767)
  for (let i = 0; i < payload.length * 8 && i < x.length; i++) {
    const bit = (payload[i >> 3] >> (7 - (i % 8))) & 1
    out[i] = ((sample(x[i]) & ~1) | bit) / 32767
  }
  return out
}

export function revealMessage(x: Float32Array) {
  const byte = (at: number) => {
    let v = 0
    for (let i = 0; i < 8; i++) v = (v << 1) | (sample(x[at * 8 + i] ?? 0) & 1)
    return v
  }
  if (!MAGIC.every((m, i) => byte(i) === m)) return null
  const length = (byte(3) << 8) | byte(4)
  if ((5 + length) * 8 > x.length) return null
  return new TextDecoder().decode(Uint8Array.from({ length }, (_, i) => byte(5 + i)))
}

// Exact samples of a mono 16-bit PCM WAV, as encodeWav writes it; null for anything else.
// The browser decoder rescales and resamples, which would destroy a hidden message.
export function parseWav(buffer: ArrayBuffer) {
  if (buffer.byteLength < 44) return null
  const v = new DataView(buffer)
  const tag = (at: number) => String.fromCharCode(...new Uint8Array(buffer, at, 4))
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE" || tag(12) !== "fmt " || tag(36) !== "data") return null
  if (v.getUint16(20, true) !== 1 || v.getUint16(22, true) !== 1 || v.getUint16(34, true) !== 16) return null
  const rate = v.getUint32(24, true)
  if (rate < 3000 || rate > 384000) return null
  const n = Math.floor(Math.min(v.getUint32(40, true), buffer.byteLength - 44) / 2)
  return { data: Float32Array.from({ length: n }, (_, i) => v.getInt16(44 + 2 * i, true) / 32767), rate }
}

// The K strongest sinusoids of a short segment and their running sum, for the build-up animation.
export function fourierTerms(x: number[], count = 40) {
  const n = x.length
  return Array.from({ length: Math.floor(n / 2) + 1 }, (_, k) => {
    let re = 0
    let im = 0
    for (let i = 0; i < n; i++) {
      re += x[i] * Math.cos((2 * Math.PI * k * i) / n)
      im -= x[i] * Math.sin((2 * Math.PI * k * i) / n)
    }
    const scale = k === 0 || 2 * k === n ? 1 / n : 2 / n
    return { k, amplitude: scale * Math.hypot(re, im), phase: Math.atan2(im, re) }
  })
    .sort((a, b) => b.amplitude - a.amplitude)
    .slice(0, count)
}

export const sinusoid = ({ k, amplitude, phase }: { k: number; amplitude: number; phase: number }, n: number) =>
  Array.from({ length: n }, (_, i) => amplitude * Math.cos((2 * Math.PI * k * i) / n + phase))
