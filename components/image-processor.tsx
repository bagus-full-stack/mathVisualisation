"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Slider } from "@/components/ui/slider"
import PlotlyComponent from "@/components/plotly-component"
import { ALGOS, type ImageJob, type ImageOut } from "@/lib/image-algos"
import { useWorker } from "@/lib/use-worker"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

const MAX_SIDE = 1024 // shortcut: downscale big uploads to keep per-pixel JS loops fast, raise if needed

const createWorker = () => new Worker(new URL("../lib/image.worker.ts", import.meta.url))

const defaults = (k: string) => ALGOS[k].params?.map((p) => p.def) ?? []

export default function ImageProcessor() {
  const srcRef = useRef<HTMLCanvasElement>(null)
  const outRef = useRef<HTMLCanvasElement>(null)
  const [source, setSource] = useState<ImageData | null>(null)
  const [algo, setAlgo] = useState("gray")
  const [params, setParams] = useState<number[]>(defaults("gray"))
  const [error, setError] = useState("")
  const { out, busy, failed } = useWorker<ImageJob, ImageOut>(createWorker, useMemo(() => (source ? { source, algo, params } : null), [source, algo, params]))
  const hists = out?.hists

  const onFile = (file?: File) => {
    if (!file) return
    setError("")
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height))
      const c = srcRef.current!
      c.width = Math.round(img.width * scale)
      c.height = Math.round(img.height * scale)
      const ctx = c.getContext("2d", { willReadFrequently: true })!
      ctx.drawImage(img, 0, 0, c.width, c.height)
      setSource(ctx.getImageData(0, 0, c.width, c.height))
      URL.revokeObjectURL(url)
    }
    img.onerror = () => {
      setError("Fichier image illisible.")
      URL.revokeObjectURL(url)
    }
    img.src = url
  }

  useEffect(() => {
    const c = outRef.current
    if (!out || !c) return
    c.width = out.image.width
    c.height = out.image.height
    c.getContext("2d")!.putImageData(out.image, 0, 0)
  }, [out])

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="image-file">Image</Label>
          <Input id="image-file" type="file" accept="image/*" onChange={(e) => onFile(e.target.files?.[0])} />
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <div className="space-y-2">
          <Label>Algorithme</Label>
          <Select value={algo} onValueChange={(k) => { setAlgo(k); setParams(defaults(k)) }}>
            <SelectTrigger>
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
          <canvas ref={srcRef} className="w-full h-auto rounded border" />
        </div>
        <div>
          <p className="text-sm text-muted-foreground mb-1">Résultat</p>
          <canvas ref={outRef} className="w-full h-auto rounded border" />
        </div>
      </div>

      <p role="status" className="text-sm text-muted-foreground">
        {busy ? "Calcul en cours…" : ""}
      </p>
      {failed && <p className="text-sm text-destructive">Le calcul a échoué.</p>}

      {hists && (
        <PlotlyComponent
          data={[
            { type: "scatter", mode: "lines", fill: "tozeroy", name: "Original", x: hists.src.map((_, i) => i), y: hists.src },
            { type: "scatter", mode: "lines", fill: "tozeroy", name: "Résultat", x: hists.out.map((_, i) => i), y: hists.out },
          ]}
          layout={{
            title: "Histogramme de luminance",
            xaxis: { title: "Niveau (0-255)" },
            yaxis: { title: "Pixels" },
            height: 280,
            margin: { l: 60, r: 20, b: 50, t: 40 },
            legend: { orientation: "h", y: -0.3 },
          }}
          style={{ width: "100%" }}
        />
      )}
    </div>
  )
}
