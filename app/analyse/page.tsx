"use client"

import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { derivative, simplify } from "mathjs"
import { compileReal, integrate, signChanges } from "@/lib/analysis"
import { ordered } from "@/lib/utils"
import { NumberInput } from "@/components/ui/number-input"

interface AnalysisResult {
  original: string
  simplified: string
  derivative: string
  simplifiedDerivative: string
  secondDerivative: string
  simplifiedSecondDerivative: string
  criticalPoints: string
  criticalPointsRange: string
  definiteIntegral: string
}

export default function AnalysePage() {
  const [functionInput, setFunctionInput] = useState("x^3 - 3*x")
  const [variable, setVariable] = useState("x")
  const [xRange, setXRange] = useState<[number, number]>([-10, 10])
  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null)
  const [error, setError] = useState("")

  // Show a worked example on arrival instead of an empty results card.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { analyzeFunction() }, [])

  const analyzeFunction = () => {
    try {
      setError("")

      const derivativeExpr = derivative(functionInput, variable).toString()
      const secondDerivativeExpr = derivative(derivativeExpr, variable).toString()

      const simplifiedFunction = simplify(functionInput).toString()
      const simplifiedDerivative = simplify(derivativeExpr).toString()
      const simplifiedSecondDerivative = simplify(secondDerivativeExpr).toString()

      // no symbolic solver or integrator in mathjs: both are computed numerically
      const [lo, hi] = ordered(xRange)
      let criticalPoints: string
      try {
        const slope = compileReal(derivativeExpr, variable)
        const points = signChanges(slope, lo, hi, 500).map((x) => Number(x.toFixed(4)))
        criticalPoints =
          points.length > 0
            ? points.map((x) => `${variable} ≈ ${x}`).join(", ")
            : `Aucun point critique trouvé sur [${lo}, ${hi}]`
      } catch {
        criticalPoints = "Impossible à calculer les points critiques"
      }

      let definiteIntegral: string
      try {
        definiteIntegral = integrate(compileReal(functionInput, variable), -1, 1)?.toFixed(6) ?? "Non définie ou divergente"
      } catch {
        definiteIntegral = "Impossible à calculer numériquement"
      }

      setAnalysisResult({
        original: functionInput,
        simplified: simplifiedFunction,
        derivative: derivativeExpr,
        simplifiedDerivative,
        secondDerivative: secondDerivativeExpr,
        simplifiedSecondDerivative,
        criticalPoints,
        criticalPointsRange: `[${ordered(xRange)[0]}, ${ordered(xRange)[1]}]`,
        definiteIntegral,
      })
    } catch (_e) {
      setError("Erreur: Fonction invalide ou impossible à analyser")
      console.error(_e)
    }
  }

  return (
    <div className="container mx-auto p-4 md:p-8">
      <h1 className="text-3xl font-bold mb-6 text-center">Analyse de Fonctions</h1>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Entrée de la fonction</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div>
                <Label htmlFor="function">Fonction à analyser</Label>
                <Input id="function" value={functionInput} onChange={(e) => setFunctionInput(e.target.value)} placeholder="ex: x^2 - 2*x + 1" className={error ? "border-red-500" : ""} />
                {error && <p className="text-red-500 text-sm mt-1">{error}</p>}
              </div>

              <div>
                <Label htmlFor="variable">Variable</Label>
                <Input id="variable" value={variable} onChange={(e) => setVariable(e.target.value)} placeholder="x" />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="range-min">Plage min</Label>
                  <NumberInput id="range-min" value={xRange[0]} onValueChange={(v) => setXRange([v, xRange[1]])} />
                </div>
                <div>
                  <Label htmlFor="range-max">Plage max</Label>
                  <NumberInput id="range-max" value={xRange[1]} onValueChange={(v) => setXRange([xRange[0], v])} />
                </div>
              </div>

              <Button onClick={analyzeFunction} className="w-full">Analyser la fonction</Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Résultats de l&apos;analyse</CardTitle>
          </CardHeader>
          <CardContent>
            <>
              {analysisResult ? (
                <div className="space-y-4">
                  <div>
                    <Label>Fonction originale</Label>
                    <div className="p-2 bg-muted rounded-md mt-1">{analysisResult.original}</div>
                  </div>

                  <div>
                    <Label>Fonction simplifiée</Label>
                    <div className="p-2 bg-muted rounded-md mt-1">{analysisResult.simplified}</div>
                  </div>

                  <div>
                    <Label>Dérivée première</Label>
                    <div className="p-2 bg-muted rounded-md mt-1">{analysisResult.simplifiedDerivative}</div>
                  </div>

                  <div>
                    <Label>Dérivée seconde</Label>
                    <div className="p-2 bg-muted rounded-md mt-1">{analysisResult.simplifiedSecondDerivative}</div>
                  </div>

                  <div>
                    <Label>Points critiques (sur {analysisResult.criticalPointsRange})</Label>
                    <div className="p-2 bg-muted rounded-md mt-1">{analysisResult.criticalPoints}</div>
                  </div>

                  <div>
                    <Label>Intégrale définie (de -1 à 1)</Label>
                    <div className="p-2 bg-muted rounded-md mt-1">{analysisResult.definiteIntegral}</div>
                  </div>
                </div>
              ) : (
                <div className="text-center text-muted-foreground p-4">
                  Entrez une fonction et cliquez sur &quot;Analyser&quot; pour voir les résultats
                </div>
              )}
            </>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
