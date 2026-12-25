"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Slider } from "@/components/ui/slider"
import PlotlyComponent from "@/components/plotly-component"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  biquadResponse, encodeWav, firResponse, generate, type Shape,
} from "@/lib/audio"
import { ALGOS, type Computed, type Job, type Sound } from "@/lib/audio-algos"
import { Button } from "@/components/ui/button"

const MAX_SECONDS = 30 // shortcut: mono, first 30 s only; raise once long files have been timed

const defaults = (k: string) => ALGOS[k].params?.map((p) => p.def) ?? []

const SHAPES: Record<Shape, string> = {
  sine: "Sinus",
  square: "Carré",
  saw: "Dent de scie",
  noise: "Bruit blanc",
  additive: "Synthèse additive (carré)",
  fm: "Synthèse FM",
  pluck: "Corde pincée (Karplus-Strong)",
}

// Extra settings of the generators that need them.
const SHAPE_FIELDS: Partial<Record<Shape, { key: "harmonics" | "ratio" | "index"; label: string; min: number; max: number }[]>> = {
  additive: [{ key: "harmonics", label: "Harmoniques (1 à 100)", min: 1, max: 100 }],
  fm: [
    { key: "ratio", label: "Rapport modulante / porteuse (0,1 à 10)", min: 0.1, max: 10 },
    { key: "index", label: "Indice de modulation (0 à 20)", min: 0, max: 20 },
  ],
}

const number = (text: string, min: number, max: number, fallback: number) => {
  const n = Number(text.replace(",", "."))
  return text.trim() && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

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

// One worker per job: a newer job terminates the previous one, so stale computations never pile up.
function useWorker(job: Job | null) {
  const [state, setState] = useState<{ job: Job; out: Computed | null }>()
  useEffect(() => {
    if (!job) return
    const worker = new Worker(new URL("../lib/audio.worker.ts", import.meta.url))
    worker.onmessage = (e: MessageEvent<Computed>) => {
      setState({ job, out: e.data })
      worker.terminate()
    }
    worker.onerror = () => {
      setState({ job, out: null })
      worker.terminate()
    }
    worker.postMessage(job)
    return () => worker.terminate()
  }, [job])
  const done = state?.job === job
  // the previous output stays on screen while the next one is computed
  return { out: state?.out ?? null, busy: !!job && !done, failed: !!job && done && !state?.out }
}

export default function AudioProcessor() {
  const [source, setSource] = useState<Sound | null>(null)
  const [algo, setAlgo] = useState("gain")
  const [params, setParams] = useState<number[]>(defaults("gain"))
  const [error, setError] = useState("")
  const latest = useRef(0)
  const latestIr = useRef(0)
  const [ir, setIr] = useState<Sound | null>(null)
  const [irError, setIrError] = useState("")
  const [shape, setShape] = useState<Shape>("sine")
  const [hz, setHz] = useState("440")
  const [extra, setExtra] = useState({ harmonics: "9", ratio: "2", index: "3" })

  const original = useWorker(useMemo(() => (source ? { source } : null), [source]))
  const processed = useWorker(useMemo(() => (source ? { source, effect: { algo, params, ir } } : null), [source, algo, params, ir]))
  const before = original.out?.analysis
  const after = processed.out?.analysis
  const busy = original.busy || processed.busy
  const sourceUrl = useWavUrl(source)
  const resultUrl = useWavUrl(processed.out?.sound ?? null)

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
      const sound = await decode(file, ALGOS[algo].file?.seconds ?? 5)
      if (id === latestIr.current) setIr(sound)
    } catch {
      if (id !== latestIr.current) return
      setIr(null)
      setIrError("Fichier audio illisible.")
    }
  }

  const onGenerate = () => {
    latest.current++
    setError("")
    const f = number(hz, 20, 8000, 440)
    setHz(String(f))
    const options = Object.fromEntries((SHAPE_FIELDS[shape] ?? []).map((o) => [o.key, number(extra[o.key], o.min, o.max, o.min)]))
    setSource({ data: generate(shape, f, 44100, 3, options), rate: 44100 })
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
          <Select value={algo} onValueChange={(k) => {
              setAlgo(k)
              setParams(defaults(k))
              // an uploaded file only means something to the algorithm it was chosen for
              latestIr.current++
              setIr(null)
              setIrError("")
            }}>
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
          <Select value={shape} onValueChange={(v) => setShape(v as Shape)}>
            <SelectTrigger aria-label="Forme du signal" className="w-64">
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
        {SHAPE_FIELDS[shape]?.map((o) => (
          <div key={o.key} className="space-y-2">
            <Label htmlFor={o.key}>{o.label}</Label>
            <Input id={o.key} inputMode="decimal" className="w-32" value={extra[o.key]} onChange={(e) => setExtra((prev) => ({ ...prev, [o.key]: e.target.value }))} />
          </div>
        ))}
        <Button type="button" variant="outline" onClick={onGenerate}>Générer 3 s</Button>
      </div>

      {ALGOS[algo].file && (
        <div key={algo} className="space-y-2">
          <Label htmlFor="ir-file">{ALGOS[algo].file?.label}</Label>
          <Input id="ir-file" type="file" accept="audio/*" onChange={(e) => onIr(e.target.files?.[0])} />
          {irError && <p className="text-sm text-destructive">{irError}</p>}
          {ir && (
            <p className="text-sm text-muted-foreground">
              Fichier chargé.{" "}
              <Button type="button" variant="link" className="h-auto p-0" onClick={() => setIr(null)}>Retirer le fichier</Button>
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

      {(algo === "biquad" || algo === "fir") && source && (() => {
        // both filters at the same cutoff: Q = 0.707 (flat biquad) and 101 taps when not the selected one
        const iir = biquadResponse(source.rate, params[0], algo === "biquad" ? params[1] : Math.SQRT1_2)
        const fir = firResponse(source.rate, params[0], algo === "fir" ? params[1] : 101)
        return (
          <PlotlyComponent
            data={[
              { type: "scatter", mode: "lines", name: "Biquad IIR", x: iir.freq, y: iir.db },
              { type: "scatter", mode: "lines", name: "FIR", x: fir.freq, y: fir.db },
            ]}
            layout={{
              title: { text: "Réponse en fréquence : IIR et FIR" },
              xaxis: { title: { text: "Fréquence (Hz)" }, type: "log" },
              yaxis: { title: { text: "Gain (dB)" }, range: [-80, 30] },
              height: 300,
              margin: { l: 60, r: 20, b: 50, t: 40 },
              legend: { orientation: "h", y: -0.3 },
            }}
            style={{ width: "100%" }}
          />
        )
      })()}

      <p role="status" className="text-sm text-muted-foreground">
        {busy ? "Calcul en cours…" : ""}
      </p>
      {(original.failed || processed.failed) && <p className="text-sm text-destructive">Le calcul a échoué.</p>}

      {before && after && (
        <>
          <p className="text-sm">Tempo estimé — original : {bpm(before.tempo)} ; résultat : {bpm(after.tempo)}</p>
          {plot("Forme d'onde", "Temps (s)", "Amplitude", [
            { name: "Original", x: before.wave.time, y: before.wave.amp },
            { name: "Résultat", x: after.wave.time, y: after.wave.amp },
          ])}
          {plot("Forme d'onde agrandie (20 ms, partie la plus forte)", "Temps (ms)", "Amplitude", [
            { name: "Original", x: before.zoom.time, y: before.zoom.amp },
            { name: "Résultat", x: after.zoom.time, y: after.zoom.amp },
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
          <div className="grid gap-4 md:grid-cols-2">
            {[
              { title: "Ondelettes : original", w: before.scalogram },
              { title: "Ondelettes : résultat", w: after.scalogram },
            ].map(({ title, w }) => heatmap(title, "Niveau (1 = aigu)", { x: w.time, y: w.level, z: w.z, zmin: -80, zmax: 0 }))}
          </div>
          {[
            { title: "original", w: before.windows },
            { title: "résultat", w: after.windows },
          ].map(({ title, w }) => (
            <div key={title}>
              {plot(`Comparaison de fenêtres (${title})`, "Fréquence (Hz)", "Niveau (dB)", w.curves.map((v) => ({ name: v.name, x: w.freq, y: v.db })))}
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
