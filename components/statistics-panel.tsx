"use client"

import { useState, useEffect, useCallback } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { derivative } from "mathjs"
import { compileReal, linspace, monotonicity, signChanges } from "@/lib/analysis"
import { ordered } from "@/lib/utils"

interface StatisticsPanelProps {
  functionExpression: string
  xRange: [number, number]
}

export default function StatisticsPanel({ functionExpression, xRange }: StatisticsPanelProps) {
  const [stats, setStats] = useState<{
    min: { x: number; y: number } | null
    max: { x: number; y: number } | null
    average: number | null
    inflectionPoints: { x: number; y: number }[]
    domain: string
    range: string
    increasing: string[]
    decreasing: string[]
  }>({
    min: null,
    max: null,
    average: null,
    inflectionPoints: [],
    domain: "",
    range: "",
    increasing: [],
    decreasing: [],
  })
  const [error, setError] = useState("")

  const calculateStatistics = useCallback(() => {
    try {
      const [lo, hi] = ordered(xRange)
      const xValues = linspace(lo, hi, 1000)
      const f = compileReal(functionExpression)

      // Only real, finite results: outside their domain sqrt or log give complex numbers
      const points = xValues.flatMap((x) => {
        const y = f(x)
        return y === null ? [] : [{ x, y }]
      })

      if (points.length === 0) {
        throw new Error("Aucune valeur valide calculée")
      }

      // Find min and max
      const { x: minX, y: minY } = points.reduce((a, b) => (b.y < a.y ? b : a))
      const { x: maxX, y: maxY } = points.reduce((a, b) => (b.y > a.y ? b : a))
      const average = points.reduce((sum, p) => sum + p.y, 0) / points.length

      const derivativeExpr = derivative(functionExpression, "x").toString()
      const secondDerivativeExpr = derivative(derivativeExpr, "x").toString()
      const { increasing, decreasing } = monotonicity(compileReal(derivativeExpr), xValues)
      const inflectionPoints = signChanges(compileReal(secondDerivativeExpr), lo, hi, 999).flatMap((x) => {
        const y = f(x)
        return y === null ? [] : [{ x, y }]
      })

      // Format intervals for display
      const formatIntervals = (intervals: [number, number][]) => {
        return intervals.map(([start, end]) => `[${start.toFixed(2)}, ${end.toFixed(2)}]`)
      }

      setStats({
        min: { x: minX, y: minY },
        max: { x: maxX, y: maxY },
        average,
        inflectionPoints,
        domain: `[${lo}, ${hi}]`,
        range: `[${minY.toFixed(2)}, ${maxY.toFixed(2)}]`,
        increasing: formatIntervals(increasing),
        decreasing: formatIntervals(decreasing),
      })

      setError("")
    } catch (_e) {
      setError("Erreur lors du calcul des statistiques")
      console.error(_e)
    }
  }, [functionExpression, xRange])

  useEffect(() => {
    if (!functionExpression) return
    calculateStatistics()
  }, [functionExpression, xRange, calculateStatistics])



  return (
    <Card>
      <CardHeader>
        <CardTitle>Analyse statistique</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <Label className="font-medium">Fonction</Label>
            <div className="p-2 bg-muted rounded-md mt-1">f(x) = {functionExpression}</div>
          </div>

          <div>
            <Label className="font-medium">Domaine étudié</Label>
            <div className="p-2 bg-muted rounded-md mt-1">{stats.domain}</div>
          </div>

          <div>
            <Label className="font-medium">Minimum</Label>
            <div className="p-2 bg-muted rounded-md mt-1">
              {stats.min ? `(${stats.min.x.toFixed(2)}, ${stats.min.y.toFixed(4)})` : "Non trouvé"}
            </div>
          </div>

          <div>
            <Label className="font-medium">Maximum</Label>
            <div className="p-2 bg-muted rounded-md mt-1">
              {stats.max ? `(${stats.max.x.toFixed(2)}, ${stats.max.y.toFixed(4)})` : "Non trouvé"}
            </div>
          </div>

          <div>
            <Label className="font-medium">Image</Label>
            <div className="p-2 bg-muted rounded-md mt-1">{stats.range}</div>
          </div>

          <div>
            <Label className="font-medium">Moyenne de f(x)</Label>
            <div className="p-2 bg-muted rounded-md mt-1">
              {stats.average !== null ? stats.average.toFixed(4) : "Non calculé"}
            </div>
          </div>

          <div className="md:col-span-2">
            <Label className="font-medium">Intervalles de croissance</Label>
            <div className="p-2 bg-muted rounded-md mt-1">
              {stats.increasing.length > 0 ? stats.increasing.join(", ") : "Aucun"}
            </div>
          </div>

          <div className="md:col-span-2">
            <Label className="font-medium">Intervalles de décroissance</Label>
            <div className="p-2 bg-muted rounded-md mt-1">
              {stats.decreasing.length > 0 ? stats.decreasing.join(", ") : "Aucun"}
            </div>
          </div>

          <div className="md:col-span-2">
            <Label className="font-medium">Points d&apos;inflexion</Label>
            <div className="p-2 bg-muted rounded-md mt-1">
              {stats.inflectionPoints.length > 0
                ? stats.inflectionPoints.map((p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)})`).join(", ")
                : "Non trouvés"}
            </div>
          </div>
        </div>
        <>
        {error && <p className="text-red-500 text-sm mt-4">{error}</p>}
        </>
      </CardContent>
    </Card>
  )
}

