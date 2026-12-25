import { parse } from "mathjs"

export const linspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a + (i * (b - a)) / (n - 1))

// Compiles once; anything that is not a finite real number (error, complex, pole) is null.
export function compileReal(expression: string, variable = "x") {
  const code = parse(expression).compile()
  return (value: number): number | null => {
    try {
      const y = code.evaluate({ [variable]: value })
      return typeof y === "number" && Number.isFinite(y) ? y : null
    } catch {
      return null
    }
  }
}

export function sample(expression: string, xs: number[]) {
  try {
    return xs.map(compileReal(expression))
  } catch {
    return xs.map(() => null) // expression still being typed
  }
}

// Where f changes sign on [a, b]. A sign change across a pole is not a root: there |f| grows as we close in.
export function signChanges(f: (x: number) => number | null, a: number, b: number, steps: number) {
  const h = (b - a) / steps
  const found: number[] = []
  for (let i = 1; i <= steps; i++) {
    let lo = a + (i - 1) * h
    let hi = a + i * h
    let flo = f(lo)
    const fhi = f(hi)
    if (flo === null || fhi === null || flo * fhi > 0 || (flo === 0 && fhi === 0)) continue
    for (let k = 0; k < 40 && flo !== 0; k++) {
      const mid = (lo + hi) / 2
      const fm = f(mid)
      if (fm === null) break
      if (flo * fm <= 0) hi = mid
      else [lo, flo] = [mid, fm]
    }
    const root = flo === 0 ? lo : (lo + hi) / 2
    const around = (d: number) => Math.max(Math.abs(f(root - d) ?? 0), Math.abs(f(root + d) ?? 0))
    // closing in on a pole makes |f| grow; on a root it shrinks and on a jump (derivative of abs) it stays
    if (around(h * 1e-6) > 2 * around(h * 1e-3)) continue
    if (!found.length || Math.abs(root - found[found.length - 1]) > h * 1.5) found.push(root)
  }
  return found
}

// Trapezoidal rule; null when a value is undefined or refining the grid changes the result (divergence).
export function integrate(f: (x: number) => number | null, a: number, b: number, steps = 1000) {
  const rule = (n: number) => {
    const h = (b - a) / n
    let sum = 0
    for (let i = 0; i <= n; i++) {
      const y = f(a + i * h)
      if (y === null) return null
      sum += i === 0 || i === n ? y / 2 : y
    }
    return sum * h
  }
  const coarse = rule(steps)
  const fine = rule(steps * 4)
  if (coarse === null || fine === null) return null
  return Math.abs(fine - coarse) > 1e-3 * (1 + Math.abs(fine)) ? null : fine
}

// Intervals where the slope is positive or negative; flat or undefined parts belong to neither.
export function monotonicity(slope: (x: number) => number | null, xs: number[]) {
  const increasing: [number, number][] = []
  const decreasing: [number, number][] = []
  let current: [number, number] | null = null
  let sign = 0
  for (let i = 1; i < xs.length; i++) {
    const d = slope((xs[i - 1] + xs[i]) / 2)
    const s = d === null || Math.abs(d) < 1e-12 ? 0 : Math.sign(d)
    if (s === 0) current = null
    else if (current && s === sign) current[1] = xs[i]
    else (s > 0 ? increasing : decreasing).push((current = [xs[i - 1], xs[i]]))
    sign = s
  }
  return { increasing, decreasing }
}

// x computed from its index, so rounding errors never drop the last row.
export function tableRows(expression: string, start: number, end: number, step: number, precision: number) {
  const count = Math.floor((end - start) / step + 1e-9) + 1
  const digits = Math.min(10, Math.max(0, Math.round(precision) || 0))
  const f = compileReal(expression)
  const rows: { x: number; y: number }[] = []
  for (let i = 0; i < count; i++) {
    const x = Number((start + i * step).toFixed(digits))
    const y = f(x)
    if (y !== null) rows.push({ x, y: Number(y.toFixed(digits)) })
  }
  return rows
}
