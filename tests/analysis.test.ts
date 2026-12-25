import { test } from "node:test"
import assert from "node:assert/strict"
import { compileReal, integrate, linspace, monotonicity, sample, signChanges, tableRows } from "../lib/analysis.ts"
import { computeImage } from "../lib/image-algos.ts"
import { rateLimited } from "../lib/share.ts"

test("a pole is not a critical point, and its integral has no value", () => {
  assert.deepEqual(signChanges(compileReal("-2/x^3"), -10, 10, 500), [])
  assert.deepEqual(signChanges(compileReal("1/x"), -10, 10, 501), [])
  assert.equal(integrate(compileReal("1/x"), -1, 1), null)
  assert.equal(integrate(compileReal("1/x^2"), -1, 1), null)
  assert.ok(Math.abs(integrate(compileReal("x^2"), -1, 1)! - 2 / 3) < 1e-5)
})

test("real roots and jumps are found", () => {
  const roots = signChanges(compileReal("3*x^2 - 3"), -10, 10, 500)
  assert.deepEqual(roots.map((x) => Math.round(x * 1000) / 1000), [-1, 1])
  assert.equal(signChanges(compileReal("sign(x)"), -10, 10, 501).length, 1)
})

test("table keeps its last row despite rounding", () => {
  assert.deepEqual(tableRows("x", 0, 0.3, 0.1, 4).map((r) => r.x), [0, 0.1, 0.2, 0.3])
})

test("a constant neither increases nor decreases", () => {
  assert.deepEqual(monotonicity(compileReal("0"), linspace(-1, 1, 11)), { increasing: [], decreasing: [] })
  assert.equal(monotonicity(compileReal("2*x"), linspace(-1, 1, 11)).increasing.length, 1)
})

test("complex, undefined and unfinished expressions give null", () => {
  assert.deepEqual(sample("sqrt(x)", [-1, 4]), [null, 2])
  assert.deepEqual(sample("sin(", [0]), [null])
})

test("image algorithms run outside the page", () => {
  const source = { width: 2, height: 1, data: new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]) }
  globalThis.ImageData ??= class {
    data: Uint8ClampedArray
    width: number
    height: number
    constructor(data: Uint8ClampedArray, width: number, height: number) {
      this.data = data
      this.width = width
      this.height = height
    }
  } as unknown as typeof ImageData
  const out = computeImage({ source: source as ImageData, algo: "invert", params: [] })
  assert.equal(out.image.data[0], 255)
  assert.equal(out.hists.src.length, 256)
})

test("sharing is limited per address", () => {
  for (let i = 0; i < 10; i++) assert.equal(rateLimited("a", 1000), false)
  assert.equal(rateLimited("a", 1000), true)
  assert.equal(rateLimited("b", 1000), false)
  assert.equal(rateLimited("a", 62_000), false)
})
