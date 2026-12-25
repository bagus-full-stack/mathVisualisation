"use client"

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Slider } from "@/components/ui/slider"
import PlotlyComponent from "@/components/plotly-component"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  bandFilter, changeSpeed, compress, denoise, detectPitch, downsample, echo, encodeWav, envelope, equalizer, fade, filter,
  modulatedDelay, noiseGate, normalize, peak, pitchShift, quantize, reverb, ringModulate, spectrogram, spectrumDb, tremolo,
} from "@/lib/audio"

const MAX_SECONDS = 30 // shortcut: mono, first 30 s only, main thread; move to a Web Worker to go longer

type Sound = { data: Float32Array; rate: number }
type Param = { label: string; min: number; max: number; step: number; def: number }
type Algo = { label: string; params?: Param[]; run: (s: Sound, p: number[]) => Float32Array }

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
}

const defaults = (k: string) => ALGOS[k].params?.map((p) => p.def) ?? []

const analyse = ({ data, rate }: Sound) => ({
  wave: envelope(data, rate),
  spectrum: spectrumDb(data, rate),
  spectrogram: spectrogram(data, rate),
  pitch: detectPitch(data, rate),
})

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

  const result = useMemo<Sound | null>(
    () => source && { data: ALGOS[deferred.algo].run(source, deferred.params), rate: source.rate },
    [source, deferred],
  )
  const before = useMemo(() => source && analyse(source), [source])
  const after = useMemo(() => result && analyse(result), [result])
  const sourceUrl = useWavUrl(source)
  const resultUrl = useWavUrl(result)

  const onFile = async (file?: File) => {
    if (!file) return
    const id = ++latest.current // a slower, older decode must not replace a newer one
    setError("")
    const ctx = new AudioContext()
    try {
      const buf = await ctx.decodeAudioData(await file.arrayBuffer())
      const data = new Float32Array(Math.min(buf.length, MAX_SECONDS * buf.sampleRate))
      for (let c = 0; c < buf.numberOfChannels; c++) {
        const channel = buf.getChannelData(c)
        for (let i = 0; i < data.length; i++) data[i] += channel[i] / buf.numberOfChannels
      }
      if (id === latest.current) setSource({ data, rate: buf.sampleRate })
    } catch {
      if (id === latest.current) setError("Fichier audio illisible.")
    } finally {
      ctx.close()
    }
  }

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

      {before && after && (
        <>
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
            ].map(({ title, s }) => (
              <PlotlyComponent
                key={title}
                data={[{ type: "heatmap", x: s.time, y: s.freq, z: s.z, zmin: -90, zmax: 0, colorscale: "Viridis", colorbar: { title: { text: "dB" } } }]}
                layout={{
                  title: { text: title },
                  xaxis: { title: { text: "Temps (s)" } },
                  yaxis: { title: { text: "Fréquence (Hz)" } },
                  height: 320,
                  margin: { l: 60, r: 10, b: 50, t: 40 },
                }}
                style={{ width: "100%" }}
              />
            ))}
          </div>
          {plot("Hauteur détectée (autocorrélation)", "Temps (s)", "Fréquence (Hz)", [
            { name: "Original", x: before.pitch.time, y: before.pitch.hz },
            { name: "Résultat", x: after.pitch.time, y: after.pitch.hz },
          ])}
        </>
      )}
    </div>
  )
}
