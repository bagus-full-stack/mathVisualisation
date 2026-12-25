import {
  autoTune, autoWah, bandFilter, channelVocoder, dctCompress, firLowPass, harmonize, lms, scalogram, waveletDenoise, wiener, windowComparison, zoom, biquadLowPass, changeSpeed, compress, convolve, denoise, detectPitch, detectTempo, downsample, echo, envelope, equalizer, fade, filter, mfcc, modulatedDelay, noiseGate, normalize, peak, pitchShift, quantize, rephase, reverb, ringModulate, saturate, spectrogram, spectrumDb, syntheticIr, timeStretch, tremolo, trimSilence, vibrato, voiceAnalysis, wahwah,
} from "./audio.ts"
import {
  constantQ, detectChords, detectDtmf, envelopeOf, frequencyShift, hideMessage, limiter, muLaw, phaser, radio, revealMessage,
} from "./audio-signals.ts"

export type Sound = { data: Float32Array; rate: number }
type Param = { label: string; min: number; max: number; step: number; def: number }
type Algo = { label: string; params?: Param[]; file?: { label: string; seconds: number }; text?: { label: string; def: string }; run: (s: Sound, p: number[], ir?: Float32Array, text?: string) => Float32Array }

export const ALGOS: Record<string, Algo> = {
  gain: {
    label: "Volume (gain)",
    params: [{ label: "Gain", min: 0, max: 4, step: 0.05, def: 1 }],
    run: ({ data }, [g]) => data.map((v) => v * g),
  },
  normalize: { label: "Normalisation", run: ({ data }) => normalize(data) },
  fade: {
    label: "Fondu d'entrée et de sortie",
    params: [{ label: "Durée (s)", min: 0.1, max: 5, step: 0.1, def: 1 }],
    run: ({ data, rate }, [s]) => fade(data, s * rate),
  },
  reverse: { label: "Lecture inversée", run: ({ data }) => data.slice().reverse() },
  speed: {
    label: "Vitesse (et hauteur)",
    params: [{ label: "Facteur", min: 0.5, max: 2, step: 0.05, def: 1.5 }],
    run: ({ data }, [r]) => changeSpeed(data, r),
  },
  echo: {
    label: "Écho",
    params: [
      { label: "Retard (s)", min: 0.05, max: 1, step: 0.05, def: 0.3 },
      { label: "Atténuation", min: 0, max: 0.9, step: 0.05, def: 0.5 },
    ],
    run: ({ data, rate }, [d, a]) => echo(data, d * rate, a),
  },
  clip: {
    label: "Écrêtage (distorsion)",
    params: [{ label: "Seuil (% du pic)", min: 1, max: 100, step: 1, def: 30 }],
    run: ({ data }, [pct]) => {
      const t = (peak(data) * pct) / 100
      return data.map((v) => Math.max(-t, Math.min(t, v)))
    },
  },
  quantize: {
    label: "Quantification",
    params: [{ label: "Bits", min: 2, max: 16, step: 1, def: 4 }],
    run: ({ data }, [b]) => quantize(data, b),
  },
  downsample: {
    label: "Sous-échantillonnage (repliement)",
    params: [{ label: "Facteur", min: 1, max: 32, step: 1, def: 8 }],
    run: ({ data }, [k]) => downsample(data, k),
  },
  lowpass: {
    label: "Fourier : passe-bas",
    params: [{ label: "Fréquence de coupure (Hz)", min: 50, max: 8000, step: 50, def: 1000 }],
    run: ({ data, rate }, [c]) => filter(data, rate, c, true),
  },
  highpass: {
    label: "Fourier : passe-haut",
    params: [{ label: "Fréquence de coupure (Hz)", min: 50, max: 8000, step: 50, def: 1000 }],
    run: ({ data, rate }, [c]) => filter(data, rate, c, false),
  },
  tremolo: {
    label: "Trémolo",
    params: [
      { label: "Vitesse (Hz)", min: 0.5, max: 20, step: 0.5, def: 5 },
      { label: "Profondeur", min: 0, max: 1, step: 0.05, def: 0.8 },
    ],
    run: ({ data, rate }, [f, d]) => tremolo(data, rate, f, d),
  },
  ring: {
    label: "Modulation en anneau (robot)",
    params: [{ label: "Porteuse (Hz)", min: 20, max: 2000, step: 10, def: 200 }],
    run: ({ data, rate }, [f]) => ringModulate(data, rate, f),
  },
  gate: {
    label: "Porte de bruit",
    params: [{ label: "Seuil (dB)", min: -60, max: -6, step: 1, def: -36 }],
    run: ({ data, rate }, [t]) => noiseGate(data, rate, t),
  },
  compressor: {
    label: "Compresseur",
    params: [
      { label: "Seuil (dB)", min: -60, max: 0, step: 1, def: -24 },
      { label: "Ratio", min: 1, max: 20, step: 0.5, def: 4 },
    ],
    run: ({ data, rate }, [t, r]) => compress(data, rate, t, r),
  },
  bandpass: {
    label: "Fourier : passe-bande",
    params: [
      { label: "Coupure basse (Hz)", min: 50, max: 8000, step: 50, def: 300 },
      { label: "Coupure haute (Hz)", min: 50, max: 8000, step: 50, def: 3000 },
    ],
    run: ({ data, rate }, [a, b]) => bandFilter(data, rate, a, b, false),
  },
  bandstop: {
    label: "Fourier : coupe-bande",
    params: [
      { label: "Coupure basse (Hz)", min: 50, max: 8000, step: 50, def: 500 },
      { label: "Coupure haute (Hz)", min: 50, max: 8000, step: 50, def: 2000 },
    ],
    run: ({ data, rate }, [a, b]) => bandFilter(data, rate, a, b, true),
  },
  equalizer: {
    label: "Égaliseur 3 bandes",
    params: [
      { label: "Basses (dB)", min: -24, max: 12, step: 1, def: 0 },
      { label: "Médiums (dB)", min: -24, max: 12, step: 1, def: 0 },
      { label: "Aigus (dB)", min: -24, max: 12, step: 1, def: 0 },
    ],
    run: ({ data, rate }, [b, m, t]) => equalizer(data, rate, b, m, t),
  },
  flanger: {
    label: "Flanger",
    params: [
      { label: "Vitesse (Hz)", min: 0.05, max: 5, step: 0.05, def: 0.25 },
      { label: "Dosage", min: 0, max: 1, step: 0.05, def: 0.8 },
    ],
    run: ({ data, rate }, [f, m]) => modulatedDelay(data, rate, 0.001, 0.004, f, m),
  },
  chorus: {
    label: "Chorus",
    params: [
      { label: "Vitesse (Hz)", min: 0.1, max: 5, step: 0.1, def: 1.5 },
      { label: "Dosage", min: 0, max: 1, step: 0.05, def: 0.7 },
    ],
    run: ({ data, rate }, [f, m]) => modulatedDelay(data, rate, 0.02, 0.008, f, m),
  },
  reverb: {
    label: "Réverbération (Schroeder)",
    params: [
      { label: "Durée RT60 (s)", min: 0.2, max: 5, step: 0.1, def: 1.5 },
      { label: "Dosage", min: 0, max: 1, step: 0.05, def: 0.3 },
    ],
    run: ({ data, rate }, [t, m]) => reverb(data, rate, t, m),
  },
  denoise: {
    label: "Réduction de bruit (soustraction spectrale)",
    params: [{ label: "Force", min: 0, max: 6, step: 0.25, def: 2 }],
    run: ({ data }, [s]) => denoise(data, s),
  },
  pitch: {
    label: "Changement de hauteur (vocodeur de phase)",
    params: [{ label: "Demi-tons", min: -12, max: 12, step: 1, def: 4 }],
    run: ({ data }, [s]) => pitchShift(data, s),
  },
  vibrato: {
    label: "Vibrato",
    params: [
      { label: "Vitesse (Hz)", min: 0.5, max: 12, step: 0.5, def: 6 },
      { label: "Profondeur (ms)", min: 0, max: 10, step: 0.5, def: 3 },
    ],
    run: ({ data, rate }, [f, d]) => vibrato(data, rate, f, d / 1000),
  },
  wahwah: {
    label: "Wah-wah",
    params: [
      { label: "Vitesse (Hz)", min: 0.2, max: 8, step: 0.2, def: 2 },
      { label: "Résonance (Q)", min: 0.5, max: 15, step: 0.5, def: 5 },
    ],
    run: ({ data, rate }, [f, q]) => wahwah(data, rate, f, q),
  },
  saturate: {
    label: "Saturation douce (tanh)",
    params: [{ label: "Gain d'entrée", min: 1, max: 30, step: 0.5, def: 5 }],
    run: ({ data }, [d]) => saturate(data, d),
  },
  trim: {
    label: "Suppression des silences",
    params: [{ label: "Seuil (dB)", min: -60, max: -6, step: 1, def: -40 }],
    run: ({ data, rate }, [t]) => trimSilence(data, rate, t),
  },
  biquad: {
    label: "Biquad IIR : passe-bas résonant",
    params: [
      { label: "Fréquence de coupure (Hz)", min: 50, max: 8000, step: 50, def: 1000 },
      { label: "Résonance (Q)", min: 0.3, max: 20, step: 0.1, def: 4 },
    ],
    run: ({ data, rate }, [c, q]) => biquadLowPass(data, rate, c, q),
  },
  convolution: {
    label: "Réverbération par convolution",
    params: [
      { label: "Durée de la salle synthétique (s)", min: 0.2, max: 5, step: 0.1, def: 1.5 },
      { label: "Dosage", min: 0, max: 1, step: 0.05, def: 0.4 },
    ],
    file: { label: "Réponse impulsionnelle (facultatif, 5 s max ; sinon salle synthétique)", seconds: 5 },
    run: ({ data, rate }, [t, m], ir) => convolve(data, ir ?? syntheticIr(rate, t), m),
  },
  stretch: {
    label: "Changement de durée (vocodeur de phase)",
    params: [{ label: "Facteur de durée", min: 0.5, max: 2, step: 0.05, def: 1.5 }],
    run: ({ data }, [r]) => timeStretch(data, r),
  },
  robot: { label: "Robotisation (phase nulle)", run: ({ data }) => rephase(data, "robot") },
  whisper: { label: "Chuchotement (phase aléatoire)", run: ({ data }) => rephase(data, "whisper") },
  autotune: {
    label: "Auto-tune (voix seule)",
    params: [{ label: "Force", min: 0, max: 1, step: 0.05, def: 1 }],
    run: ({ data, rate }, [f]) => autoTune(data, rate, f),
  },
  autowah: {
    label: "Auto-wah (suit le volume)",
    params: [
      { label: "Sensibilité", min: 0.5, max: 4, step: 0.1, def: 1.5 },
      { label: "Résonance (Q)", min: 0.5, max: 15, step: 0.5, def: 5 },
    ],
    run: ({ data, rate }, [k, q]) => autoWah(data, rate, k, q),
  },
  harmonizer: {
    label: "Harmoniseur",
    params: [
      { label: "Intervalle (demi-tons)", min: -12, max: 12, step: 1, def: 7 },
      { label: "Dosage", min: 0, max: 1, step: 0.05, def: 0.7 },
    ],
    run: ({ data }, [s, m]) => harmonize(data, s, m),
  },
  fir: {
    label: "FIR : passe-bas par fenêtrage",
    params: [
      { label: "Fréquence de coupure (Hz)", min: 50, max: 8000, step: 50, def: 1000 },
      { label: "Nombre de coefficients", min: 11, max: 401, step: 2, def: 101 },
    ],
    run: ({ data, rate }, [c, n]) => firLowPass(data, rate, c, n),
  },
  wiener: {
    label: "Réduction de bruit (filtre de Wiener)",
    params: [{ label: "Force", min: 0.25, max: 6, step: 0.25, def: 2 }],
    run: ({ data }, [s]) => wiener(data, s),
  },
  dct: {
    label: "Compression par DCT",
    params: [{ label: "Coefficients gardés (%)", min: 0.5, max: 50, step: 0.5, def: 5 }],
    run: ({ data }, [p]) => dctCompress(data, p),
  },
  wavelet: {
    label: "Débruitage par ondelettes",
    params: [{ label: "Force du seuil", min: 0, max: 3, step: 0.1, def: 1 }],
    run: ({ data }, [s]) => waveletDenoise(data, s),
  },
  lms: {
    label: "Filtre adaptatif LMS",
    params: [{ label: "Pas d'adaptation", min: 0.001, max: 0.5, step: 0.001, def: 0.01 }],
    file: { label: "Signal de référence à annuler (facultatif ; sinon suppression du bruit large bande)", seconds: 30 },
    run: ({ data }, [mu], ref) => lms(data, mu, ref),
  },
  channelVocoder: {
    label: "Vocodeur à canaux",
    params: [
      { label: "Nombre de bandes", min: 4, max: 40, step: 1, def: 20 },
      { label: "Hauteur du synthétiseur (Hz)", min: 50, max: 500, step: 5, def: 110 },
    ],
    run: ({ data, rate }, [b, f]) => channelVocoder(data, rate, b, f),
  },
  phaser: {
    label: "Phaser",
    params: [
      { label: "Vitesse (Hz)", min: 0.1, max: 5, step: 0.1, def: 0.5 },
      { label: "Dosage", min: 0, max: 1, step: 0.05, def: 1 },
    ],
    run: ({ data, rate }, [f, m]) => phaser(data, rate, f, m),
  },
  limiter: {
    label: "Limiteur",
    params: [
      { label: "Plafond (dB)", min: -30, max: 0, step: 1, def: -12 },
      { label: "Relâchement (ms)", min: 10, max: 500, step: 10, def: 100 },
    ],
    run: ({ data, rate }, [c, r]) => limiter(data, rate, c, r),
  },
  shift: {
    label: "Décalage de fréquence (Hilbert)",
    params: [{ label: "Décalage (Hz)", min: -500, max: 500, step: 10, def: 100 }],
    run: ({ data, rate }, [f]) => frequencyShift(data, rate, f),
  },
  amSent: {
    label: "AM : signal émis (modulation)",
    params: [{ label: "Porteuse (Hz)", min: 2000, max: 16000, step: 500, def: 10000 }],
    run: ({ data, rate }, [c]) => radio(data, rate, "am", c, 0, false),
  },
  amReceived: {
    label: "AM : signal reçu et démodulé",
    params: [
      { label: "Porteuse (Hz)", min: 2000, max: 16000, step: 500, def: 10000 },
      { label: "Bruit du canal", min: 0, max: 1, step: 0.02, def: 0.1 },
    ],
    run: ({ data, rate }, [c, n]) => radio(data, rate, "am", c, n, true),
  },
  fmSent: {
    label: "FM : signal émis (modulation)",
    params: [{ label: "Porteuse (Hz)", min: 2000, max: 16000, step: 500, def: 10000 }],
    run: ({ data, rate }, [c]) => radio(data, rate, "fm", c, 0, false),
  },
  fmReceived: {
    label: "FM : signal reçu et démodulé",
    params: [
      { label: "Porteuse (Hz)", min: 2000, max: 16000, step: 500, def: 10000 },
      { label: "Bruit du canal", min: 0, max: 1, step: 0.02, def: 0.1 },
    ],
    run: ({ data, rate }, [c, n]) => radio(data, rate, "fm", c, n, true),
  },
  stego: {
    label: "Stéganographie : cacher un message",
    text: { label: "Message à cacher", def: "Bonjour MathViz" },
    run: ({ data }, _p, _ref, text) => hideMessage(data, text ?? ""),
  },
  mulaw: {
    label: "Codage µ-law (téléphonie)",
    params: [{ label: "Bits", min: 2, max: 8, step: 1, def: 8 }],
    run: ({ data }, [b]) => muLaw(data, b),
  },
}

const zoomWithEnvelope = (data: Float32Array, rate: number) => {
  const { time, amp } = zoom(data, rate)
  return { time, amp, envelope: envelopeOf(Float32Array.from(amp)) }
}

const analyse = ({ data, rate }: Sound) => {
  const cqt = constantQ(data, rate)
  return {
    wave: envelope(data, rate),
    spectrum: spectrumDb(data, rate),
    spectrogram: spectrogram(data, rate),
    pitch: detectPitch(data, rate),
    mfcc: mfcc(data, rate),
    tempo: detectTempo(data, rate),
    voice: voiceAnalysis(data, rate),
    windows: windowComparison(data, rate),
    zoom: zoomWithEnvelope(data, rate),
    cqt: (({ time, notes, z }) => ({ time, notes, z }))(cqt),
    chords: detectChords(data, rate, cqt),
    dtmf: detectDtmf(data, rate),
    message: revealMessage(data),
    scalogram: scalogram(data, rate),
  }
}

// Linear resampling, so an impulse response recorded at another rate keeps its duration.
const resample = (s: Sound, rate: number) => (s.rate === rate ? s.data : changeSpeed(s.data, s.rate / rate))

export type Analysis = ReturnType<typeof analyse>
export type Job = { source: Sound; effect?: { algo: string; params: number[]; ir: Sound | null; text?: string } }
export type Computed = { sound: Sound; analysis: Analysis }

// What the worker does for one message: apply the effect, if any, then analyse.
export function compute({ source, effect }: Job): Computed {
  const sound = effect
    ? { data: ALGOS[effect.algo].run(source, effect.params, effect.ir ? resample(effect.ir, source.rate) : undefined, effect.text), rate: source.rate }
    : source
  return { sound, analysis: analyse(sound) }
}
