"use client"

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Slider } from "@/components/ui/slider"
import PlotlyComponent from "@/components/plotly-component"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  autoTune, bandFilter, biquadLowPass, biquadResponse, changeSpeed, compress, convolve, denoise, detectPitch, detectTempo, downsample,
  echo, encodeWav, envelope, equalizer, fade, filter, generate, mfcc, modulatedDelay, noiseGate, normalize, peak, pitchShift, quantize,
  rephase, reverb, ringModulate, saturate, spectrogram, spectrumDb, syntheticIr, timeStretch, tremolo, trimSilence, vibrato,
  voiceAnalysis, wahwah,
} from "@/lib/audio"
import { Button } from "@/components/ui/button"

const MAX_SECONDS = 30 // shortcut: mono, first 30 s only, main thread; move to a Web Worker to go longer

type Sound = { data: Float32Array; rate: number }
type Param = { label: string; min: number; max: number; step: number; def: number }
type Algo = { label: string; params?: Param[]; run: (s: Sound, p: number[], ir?: Float32Array) => Float32Array }

const ALGOS: Record<string, Algo> = {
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
    run: ({ data, rate }, [s]) => denoise(data, rate, s),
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
}

const defaults = (k: string) => ALGOS[k].params?.map((p) => p.def) ?? []

const analyse = ({ data, rate }: Sound) => ({
  wave: envelope(data, rate),
  spectrum: spectrumDb(data, rate),
  spectrogram: spectrogram(data, rate),
  pitch: detectPitch(data, rate),
  mfcc: mfcc(data, rate),
  tempo: detectTempo(data, rate),
  voice: voiceAnalysis(data, rate),
})

const SHAPES = { sine: "Sinus", square: "Carré", saw: "Dent de scie", noise: "Bruit blanc" }

// Decodes a file to mono, keeping at most `seconds`.
async function decode(file: File, seconds: number): Promise<Sound> {
  const ctx = new AudioContext()
  try {
    const buf = await ctx.decodeAudioData(await file.arrayBuffer())
    const data = new Float32Array(Math.min(buf.length, seconds * buf.sampleRate))
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const channel = buf.getChannelData(c)
      for (let i = 0; i < data.length; i++) data[i] += channel[i] / buf.numberOfChannels
    }
    return { data, rate: buf.sampleRate }
  } finally {
    ctx.close()
  }
}

// Linear resampling, so an impulse response recorded at another rate keeps its duration.
const resample = (s: Sound, rate: number) => (s.rate === rate ? s.data : changeSpeed(s.data, s.rate / rate))

function useWavUrl(sound: Sound | null) {
  const [url, setUrl] = useState("")
  useEffect(() => {
    if (!sound) return setUrl("")
    const u = URL.createObjectURL(new Blob([encodeWav(sound.data, sound.rate)], { type: "audio/wav" }))
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [sound])
  return url
}

export default function AudioProcessor() {
  const [source, setSource] = useState<Sound | null>(null)
  const [algo, setAlgo] = useState("gain")
  const [params, setParams] = useState<number[]>(defaults("gain"))
  const [error, setError] = useState("")
  const deferred = useDeferredValue(useMemo(() => ({ algo, params }), [algo, params]))
  const latest = useRef(0)
  const latestIr = useRef(0)
  const [ir, setIr] = useState<Sound | null>(null)
  const [irError, setIrError] = useState("")
  const [shape, setShape] = useState<keyof typeof SHAPES>("sine")
  const [hz, setHz] = useState("440")

  const result = useMemo<Sound | null>(
    () => source && { data: ALGOS[deferred.algo].run(source, deferred.params, ir ? resample(ir, source.rate) : undefined), rate: source.rate },
    [source, deferred, ir],
  )
  const before = useMemo(() => source && analyse(source), [source])
  const after = useMemo(() => result && analyse(result), [result])
  const sourceUrl = useWavUrl(source)
  const resultUrl = useWavUrl(result)

  const onFile = async (file?: File) => {
    if (!file) return
    const id = ++latest.current // a slower, older decode must not replace a newer one
    setError("")
    try {
      const sound = await decode(file, MAX_SECONDS)
      if (id === latest.current) setSource(sound)
    } catch {
      if (id === latest.current) setError("Fichier audio illisible.")
    }
  }

  const onIr = async (file?: File) => {
    const id = ++latestIr.current
    setIrError("")
    if (!file) return setIr(null)
    try {
      const sound = await decode(file, 5)
      if (id === latestIr.current) setIr(sound)
    } catch {
      if (id !== latestIr.current) return
      setIr(null)
      setIrError("Réponse impulsionnelle illisible.")
    }
  }

  const onGenerate = () => {
    latest.current++
    setError("")
    const f = Math.min(8000, Math.max(20, Number(hz.replace(",", ".")) || 440))
    setHz(String(f))
    setSource({ data: generate(shape, f, 44100), rate: 44100 })
  }

  const heatmap = (title: string, y: string, data: Record<string, unknown>) => (
    <PlotlyComponent
      key={title}
      data={[{ type: "heatmap", colorscale: "Viridis", ...data }]}
      layout={{
        title: { text: title },
        xaxis: { title: { text: "Temps (s)" } },
        yaxis: { title: { text: y } },
        height: 320,
        margin: { l: 60, r: 10, b: 50, t: 40 },
      }}
      style={{ width: "100%" }}
    />
  )

  const bpm = (t: number | null) => (t ? `${Math.round(t)} BPM` : "non détecté")

  const plot = (title: string, x: string, y: string, traces: { name: string; x: number[]; y: (number | null)[] }[]) => (
    <PlotlyComponent
      data={traces.map((t) => ({ type: "scatter", mode: "lines", opacity: 0.7, line: { width: 1 }, ...t }))}
      layout={{
        title: { text: title },
        xaxis: { title: { text: x } },
        yaxis: { title: { text: y } },
        height: 300,
        margin: { l: 60, r: 20, b: 50, t: 40 },
        legend: { orientation: "h", y: -0.3 },
      }}
      style={{ width: "100%" }}
    />
  )

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="audio-file">Fichier audio (30 premières secondes, en mono)</Label>
          <Input id="audio-file" type="file" accept="audio/*" onChange={(e) => onFile(e.target.files?.[0])} />
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <div className="space-y-2">
          <Label>Algorithme</Label>
          <Select value={algo} onValueChange={(k) => { setAlgo(k); setParams(defaults(k)) }}>
            <SelectTrigger aria-label="Algorithme">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(ALGOS).map(([k, a]) => (
                <SelectItem key={k} value={k}>
                  {a.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-2">
          <Label>Ou générer un signal</Label>
          <Select value={shape} onValueChange={(v) => setShape(v as keyof typeof SHAPES)}>
            <SelectTrigger aria-label="Forme du signal" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(SHAPES).map(([k, label]) => (
                <SelectItem key={k} value={k}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="signal-hz">Fréquence (Hz, 20 à 8000)</Label>
          <Input id="signal-hz" inputMode="decimal" className="w-32" value={hz} disabled={shape === "noise"} onChange={(e) => setHz(e.target.value)} />
        </div>
        <Button type="button" variant="outline" onClick={onGenerate}>Générer 3 s</Button>
      </div>

      {algo === "convolution" && (
        <div className="space-y-2">
          <Label htmlFor="ir-file">Réponse impulsionnelle (facultatif, 5 s max ; sinon salle synthétique)</Label>
          <Input id="ir-file" type="file" accept="audio/*" onChange={(e) => onIr(e.target.files?.[0])} />
          {irError && <p className="text-sm text-destructive">{irError}</p>}
          {ir && (
            <p className="text-sm text-muted-foreground">
              Fichier chargé : la durée de salle synthétique est ignorée.{" "}
              <Button type="button" variant="link" className="h-auto p-0" onClick={() => setIr(null)}>Revenir à la salle synthétique</Button>
            </p>
          )}
        </div>
      )}

      {ALGOS[algo].params?.map((p, i) => (
        <div key={p.label} className="space-y-2">
          <Label>{p.label}: {params[i]}</Label>
          <Slider min={p.min} max={p.max} step={p.step} value={[params[i]]} onValueChange={(v) => setParams((prev) => prev.map((x, n) => (n === i ? Number(v[0].toFixed(2)) : x)))} />
        </div>
      ))}

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <p className="text-sm text-muted-foreground mb-1">Original</p>
          <audio controls src={sourceUrl || undefined} aria-label="Original" className="w-full" />
        </div>
        <div>
          <p className="text-sm text-muted-foreground mb-1">Résultat</p>
          <audio controls src={resultUrl || undefined} aria-label="Résultat" className="w-full" />
        </div>
      </div>

      {algo === "biquad" && source && (() => {
        const r = biquadResponse(source.rate, params[0], params[1])
        return (
          <PlotlyComponent
            data={[{ type: "scatter", mode: "lines", x: r.freq, y: r.db }]}
            layout={{
              title: { text: "Réponse en fréquence du filtre" },
              xaxis: { title: { text: "Fréquence (Hz)" }, type: "log" },
              yaxis: { title: { text: "Gain (dB)" }, range: [-60, 30] },
              height: 280,
              margin: { l: 60, r: 20, b: 50, t: 40 },
            }}
            style={{ width: "100%" }}
          />
        )
      })()}

      {before && after && (
        <>
          <p className="text-sm">Tempo estimé — original : {bpm(before.tempo)} ; résultat : {bpm(after.tempo)}</p>
          {plot("Forme d'onde", "Temps (s)", "Amplitude", [
            { name: "Original", x: before.wave.time, y: before.wave.amp },
            { name: "Résultat", x: after.wave.time, y: after.wave.amp },
          ])}
          {plot("Spectre", "Fréquence (Hz)", "Niveau (dB)", [
            { name: "Original", x: before.spectrum.freq, y: before.spectrum.db },
            { name: "Résultat", x: after.spectrum.freq, y: after.spectrum.db },
          ])}
          <div className="grid gap-4 md:grid-cols-2">
            {[
              { title: "Spectrogramme : original", s: before.spectrogram },
              { title: "Spectrogramme : résultat", s: after.spectrogram },
            ].map(({ title, s }) =>
              heatmap(title, "Fréquence (Hz)", { x: s.time, y: s.freq, z: s.z, zmin: -90, zmax: 0, colorbar: { title: { text: "dB" } } }),
            )}
            {[
              { title: "MFCC : original", m: before.mfcc },
              { title: "MFCC : résultat", m: after.mfcc },
            ].map(({ title, m }) => heatmap(title, "Coefficient", { x: m.time, y: m.coefficient, z: m.z }))}
          </div>
          {plot("Hauteur détectée (autocorrélation)", "Temps (s)", "Fréquence (Hz)", [
            { name: "Original", x: before.pitch.time, y: before.pitch.hz },
            { name: "Résultat", x: after.pitch.time, y: after.pitch.hz },
          ])}
          {[
            { title: "original", v: before.voice },
            { title: "résultat", v: after.voice },
          ].map(({ title, v }) => (
            <div key={title}>
              {plot(`Enveloppe spectrale (${title}), trame la plus forte`, "Fréquence (Hz)", "Niveau (dB)", [
                { name: "Spectre", x: v.freq, y: v.spectrum },
                { name: "Enveloppe cepstrale", x: v.freq, y: v.cepstralEnvelope },
                { name: "Enveloppe LPC", x: v.freq, y: v.lpcEnvelope },
              ])}
              <p className="text-sm text-muted-foreground">
                Formants (LPC) : {v.formants.length ? v.formants.map((f) => `${Math.round(f)} Hz`).join(", ") : "aucun"}
              </p>
            </div>
          ))}
          {plot("Cepstre", "Quéfrence (ms)", "Amplitude", [
            { name: "Original", x: before.voice.quefrency, y: before.voice.cepstrum },
            { name: "Résultat", x: after.voice.quefrency, y: after.voice.cepstrum },
          ])}
        </>
      )}
    </div>
  )
}
