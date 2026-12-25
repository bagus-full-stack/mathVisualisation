import { test } from "node:test"
import assert from "node:assert/strict"
import {
  bandFilter, changeSpeed, compress, denoise, detectPitch, echo, encodeWav, equalizer, filter, modulatedDelay,
  noiseGate, normalize, pitchShift, quantize, reverb, ringModulate, spectrogram, spectrumDb, tremolo,
  autoTune, biquadLowPass, biquadResponse, convolve, detectTempo, generate, mfcc, rephase, saturate, syntheticIr, timeStretch,
  trimSilence, vibrato, voiceAnalysis, wahwah,
  autoWah, channelVocoder, dctCompress, firLowPass, firResponse, harmonize, lms, scalogram, waveletDenoise, wiener, windowComparison,
} from "../lib/audio.ts"
import { ALGOS, compute } from "../lib/audio-algos.ts"
import {
  analytic, constantQ, detectChords, detectDtmf, dtmfTones, fourierTerms, frequencyShift, hideMessage, limiter, muLaw, parseWav,
  phaser, radio, revealMessage, sinusoid,
} from "../lib/audio-signals.ts"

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
  const y = denoise(x, 3)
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

const median = (x: Float32Array) => {
  const v = detectPitch(x, 8000).hz.filter((f): f is number => f !== null).sort((a, b) => a - b)
  return v[v.length >> 1]
}

test("vibrato, wah-wah, saturation, silences", () => {
  const x = sine(500)
  assert.deepEqual([...vibrato(x, 8000, 5, 0)], [...x])
  assert.ok(rms(wahwah(sine(100), 8000, 2, 5)) < 0.1)
  assert.ok(Math.abs(saturate(Float32Array.of(1, 0), 5)[0] - 1) < 1e-6)
  const gap = Float32Array.from(x, (v, i) => (i < 4000 ? v : 0))
  assert.equal(trimSilence(gap, 8000, -40).length, 4000)
})

test("biquad: filtering matches its response curve", () => {
  assert.ok(rms(biquadLowPass(sine(100), 8000, 1000, 0.707)) > 0.34)
  assert.ok(rms(biquadLowPass(sine(3000), 8000, 500, 0.707)) < 0.02)
  const { db } = biquadResponse(8000, 1000, 4)
  assert.ok(Math.abs(Math.max(...db) - 12) < 0.5)
})

test("convolution: a unit impulse changes nothing", () => {
  const x = sine(300)
  const y = convolve(x, Float32Array.of(1), 1)
  assert.equal(y.length, x.length)
  assert.ok(Math.abs(y[1234] - x[1234]) < 1e-4)
  assert.equal(convolve(x, syntheticIr(8000, 0.5), 0.5).length, 8000 + 4000 - 1)
})

test("timeStretch, rephase, autoTune", () => {
  const long = timeStretch(sine(220), 1.5)
  assert.equal(long.length, 12000)
  assert.ok(Math.abs(median(long) - 220) < 3)
  assert.ok(rms(rephase(sine(500), "robot")) > 0.05)
  assert.ok(rms(rephase(sine(500), "whisper")) > 0.05)
  // 227 Hz sits between A3 (220) and A#3 (233.08), closer to A#3
  const tuned = autoTune(sine(227), 8000, 1)
  assert.ok(Math.abs(median(tuned) - 233.08) < 2, String(median(tuned)))
  assert.ok(Math.abs(median(autoTune(sine(227), 8000, 0)) - 227) < 2)
})

test("generate, tempo, mfcc, voice analysis", () => {
  assert.deepEqual([...generate("square", 2000, 8000, 0.0005)], [0.5, 0.5, -0.5, -0.5])
  const clicks = Float32Array.from({ length: 8000 * 6 }, (_, i) => (i % 4000 < 200 ? Math.sin(i) : 0))
  assert.ok(Math.abs(detectTempo(clicks, 8000)! - 120) < 2)
  assert.equal(detectTempo(new Float32Array(8000 * 6), 8000), null)
  assert.equal(detectTempo(sine(100), 8000), null)
  const m = mfcc(sine(440), 8000)
  assert.equal(m.z.length, 12)
  assert.equal(m.z[0].length, m.time.length)
  // noise through one resonance at 1000 Hz: LPC must find that formant
  const noise = generate("noise", 0, 8000, 1)
  const r = 0.97
  const c = 2 * r * Math.cos((2 * Math.PI * 1000) / 8000)
  const voice = new Float32Array(noise.length)
  for (let i = 0; i < voice.length; i++) voice[i] = 0.05 * noise[i] + c * (voice[i - 1] ?? 0) - r * r * (voice[i - 2] ?? 0)
  const { formants } = voiceAnalysis(voice, 8000)
  assert.ok(formants.some((f) => Math.abs(f - 1000) < 60), String(formants))
  assert.deepEqual(voiceAnalysis(new Float32Array(4000), 8000).formants, [])
})

test("compute: every algorithm runs with its default settings", () => {
  const source = { data: sine(220), rate: 8000 }
  for (const [name, algo] of Object.entries(ALGOS)) {
    const effect = { algo: name, params: algo.params?.map((p) => p.def) ?? [], ir: null }
    const { sound, analysis } = compute({ source, effect })
    assert.ok(sound.data.length > 0 && sound.data.every(Number.isFinite), name)
    assert.ok(analysis.spectrum.db.every(Number.isFinite), name)
  }
  assert.equal(compute({ source }).sound, source)
})

const noisy = () => {
  const noise = generate("noise", 0, 8000, 1)
  return sine(500).map((v, i) => v + 0.1 * noise[i])
}
const distance = (a: Float32Array, b: Float32Array) => rms(a.map((v, i) => v - b[i]))

test("denoisers bring a noisy tone closer to the clean one", () => {
  // Wiener learns the noise from a silent lead-in
  const gated = sine(500).map((v, i) => (i < 2000 ? 0 : v))
  const x = noisy().map((v, i) => v - sine(500)[i] + gated[i])
  assert.ok(distance(wiener(x, 2), gated) < distance(x, gated), "wiener")
  // wavelets suit piecewise signals, not pure tones
  const steps = generate("square", 20, 8000, 1)
  const n = noisy()
  const pure = sine(500)
  const rough = steps.map((v, i) => v + n[i] - pure[i])
  assert.ok(distance(waveletDenoise(rough, 1), steps) < 0.6 * distance(rough, steps), "wavelet")
  assert.ok(distance(lms(noisy(), 0.01), sine(500)) < distance(noisy(), sine(500)), "lms")
})

test("lms with a reference removes it from the signal", () => {
  const voice = sine(500)
  const noise = generate("noise", 0, 8000, 1)
  const x = voice.map((v, i) => v + 0.6 * (noise[i - 3] ?? 0))
  assert.ok(distance(lms(x, 0.05, noise), voice) < 0.7 * distance(x, voice))
})

test("transforms: perfect reconstruction when nothing is removed", () => {
  const x = noisy()
  assert.ok(distance(dctCompress(x, 100), x) < 1e-4)
  assert.ok(distance(waveletDenoise(x, 0), x) < 1e-4)
  assert.ok(distance(dctCompress(x, 2), x) > 0.01)
  assert.equal(scalogram(x, 8000).z.length, 8)
})

test("FIR low-pass and its response", () => {
  assert.ok(rms(firLowPass(sine(100), 8000, 1000, 101)) > 0.34)
  assert.ok(rms(firLowPass(sine(3000), 8000, 500, 101)) < 0.01)
  assert.ok(Math.abs(firResponse(8000, 1000, 101).db[0]) < 0.1)
})

test("new generators, windows, auto-wah, harmonizer, channel vocoder", () => {
  // the additive square tends to +-0.5
  assert.ok(Math.abs(generate("additive", 100, 8000, 0.1, { harmonics: 20 })[20] - 0.5) < 0.05)
  assert.deepEqual([...generate("fm", 440, 8000, 0.1, { index: 0 })], [...generate("sine", 440, 8000, 0.1)])
  const pluck = generate("pluck", 200, 8000, 1)
  assert.ok(Math.abs(median(pluck) - 200) < 4)
  assert.ok(rms(pluck.subarray(0, 8000)) > 0.01 && Math.abs(pluck[7999]) < 0.2)
  const { freq, curves } = windowComparison(sine(1010), 8000)
  const far = freq.findIndex((f) => f > 2000)
  assert.equal(curves.length, 4)
  assert.ok(curves[0].db[far] > curves[3].db[far] + 20, "rectangular leaks more than Blackman")
  assert.ok(rms(autoWah(sine(2500), 8000, 1.5, 5)) > 0.02)
  assert.deepEqual([...harmonize(sine(220), 7, 0)], [...sine(220)])
  assert.ok(rms(channelVocoder(sine(500), 8000, 16, 110)) > 0.1)
})

test("phaser, limiter, µ-law", () => {
  const x = sine(500)
  assert.ok(Math.abs(rms(phaser(x, 8000, 1, 0)) - rms(x)) < 1e-6)
  const loud = x.map((v, i) => (i % 1000 === 500 ? 1.8 : v))
  const y = limiter(loud, 8000, -12, 50)
  assert.ok(peakOf(y) <= 10 ** (-12 / 20) + 1e-6)
  assert.ok(rms(limiter(x, 8000, 0, 50)) > 0.35)
  assert.ok(distance(muLaw(x, 8), x) < 0.01)
  assert.ok(distance(muLaw(x, 3), x) > distance(muLaw(x, 8), x))
})

test("Hilbert: analytic signal and frequency shift", () => {
  const [re, im] = analytic(sine(500))
  assert.ok(Math.abs(Math.hypot(re[4000], im[4000]) - 0.5) < 0.01)
  const { freq, db } = spectrumDb(frequencyShift(sine(500), 8000, 300), 8000)
  assert.ok(Math.abs(freq[db.indexOf(Math.max(...db))] - 800) < 20)
})

test("AM and FM: the received sound matches the sent one", () => {
  for (const type of ["am", "fm"] as const) {
    const y = radio(sine(200), 8000, type, 2000, 0, true)
    assert.ok(distance(y, sine(200)) < 0.05, `${type} ${distance(y, sine(200))}`)
    assert.ok(distance(radio(sine(200), 8000, type, 2000, 0, false), sine(200)) > 0.2)
  }
})

test("DTMF keys are recognised, a plain tone is not", () => {
  assert.equal(detectDtmf(dtmfTones("0612#*AD99", 8000), 8000), "0612#*AD99")
  assert.equal(detectDtmf(sine(770), 8000), "")
})

test("constant-Q and chords", () => {
  const chord = (notes: number[]) => Float32Array.from({ length: 8000 }, (_, i) => notes.reduce((s, f) => s + 0.2 * Math.sin((2 * Math.PI * f * i) / 8000), 0))
  const { notes, magnitude } = constantQ(chord([440]), 8000)
  const column = magnitude.map((row) => row[10])
  assert.equal(notes[column.indexOf(Math.max(...column))], "La4")
  assert.equal(detectChords(chord([261.63, 329.63, 392]), 8000).chords[0].chord, "Do")
  assert.equal(detectChords(chord([220, 261.63, 329.63]), 8000).chords[0].chord, "Lam")
  assert.equal(detectChords(new Float32Array(8000), 8000).chords.length, 0)
})

test("steganography survives a WAV round trip", () => {
  const hidden = hideMessage(sine(300).map((v) => v * 1.9), "héllo 👋")
  const back = parseWav(encodeWav(hidden, 8000))!
  assert.equal(back.rate, 8000)
  assert.equal(revealMessage(back.data), "héllo 👋")
  assert.equal(revealMessage(sine(300)), null)
  assert.equal(revealMessage(hideMessage(new Float32Array(60), "too long for this")), "to")
  assert.equal(parseWav(new ArrayBuffer(10)), null)
})

test("Fourier terms rebuild the segment", () => {
  const x = Array.from({ length: 100 }, (_, i) => 0.5 * Math.cos((2 * Math.PI * 3 * i) / 100) + 0.2 * Math.sin((2 * Math.PI * 7 * i) / 100))
  const terms = fourierTerms(x, 2)
  assert.deepEqual(terms.map((t) => t.k), [3, 7])
  const [a, b] = terms.map((t) => sinusoid(t, x.length))
  assert.ok(x.every((v, i) => Math.abs(v - a[i] - b[i]) < 1e-9))
})
