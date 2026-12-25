"use client"

import { useEffect, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Slider } from "@/components/ui/slider"
import PlotlyComponent from "@/components/plotly-component"
import { fourierTerms, sinusoid } from "@/lib/audio-signals"

// Rebuilds a short segment by adding its sinusoids one at a time, strongest first.
export default function FourierBuildUp({ time, amp }: { time: number[]; amp: number[] }) {
  const terms = useMemo(() => fourierTerms(amp), [amp])
  const [count, setCount] = useState(1)
  const [playing, setPlaying] = useState(false)
  const k = Math.min(count, terms.length)

  useEffect(() => {
    if (!playing) return
    if (k >= terms.length) return setPlaying(false)
    const id = setTimeout(() => setCount(k + 1), 400)
    return () => clearTimeout(id)
  }, [playing, k, terms.length])

  const parts = terms.slice(0, k).map((t) => sinusoid(t, amp.length))
  const sum = amp.map((_, i) => parts.reduce((s, p) => s + p[i], 0))

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-4">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            if (!playing && k >= terms.length) setCount(1)
            setPlaying(!playing)
          }}
        >
          {playing ? "Pause" : "Animer"}
        </Button>
        <Label>Sinusoïdes additionnées : {k}</Label>
      </div>
      <Slider aria-label="Nombre de sinusoïdes" min={1} max={Math.max(1, terms.length)} step={1} value={[k]} onValueChange={(v) => { setPlaying(false); setCount(v[0]) }} />
      <PlotlyComponent
        data={[
          { type: "scatter", mode: "lines", name: "Signal", x: time, y: amp },
          { type: "scatter", mode: "lines", name: "Somme", x: time, y: sum },
          { type: "scatter", mode: "lines", name: "Dernière sinusoïde", x: time, y: parts[k - 1] ?? [], line: { width: 1, dash: "dot" } },
        ]}
        layout={{
          title: { text: "Série de Fourier : somme des sinusoïdes (original, 20 ms)" },
          xaxis: { title: { text: "Temps (ms)" } },
          yaxis: { title: { text: "Amplitude" } },
          height: 320,
          margin: { l: 60, r: 20, b: 50, t: 40 },
          legend: { orientation: "h", y: -0.3 },
        }}
        style={{ width: "100%" }}
      />
    </div>
  )
}
