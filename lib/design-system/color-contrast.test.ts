import { readFileSync } from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

// Comments are stripped first: prose that mentions a token ("--muted: ...")
// would otherwise be parsed as a declaration and shadow the real value.
const css = readFileSync(path.join(process.cwd(), "app", "globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")

type Rgba = [number, number, number, number]

function tokenBlock(selector: string) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const match = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\n\\}`))
  if (!match) throw new Error(`Missing ${selector} token block`)

  return new Map(
    [...match[1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map((entry) => [`--${entry[1]}`, entry[2].trim()]),
  )
}

function resolveToken(tokens: Map<string, string>, name: string, seen = new Set<string>()): string {
  if (seen.has(name)) throw new Error(`Circular token reference: ${[...seen, name].join(" -> ")}`)
  seen.add(name)

  const value = tokens.get(name)
  if (!value) throw new Error(`Missing token ${name}`)

  // Inline references too, e.g. the alpha channel of the dark --card token.
  return value.replace(/var\((--[\w-]+)\)/g, (_, reference: string) => resolveToken(tokens, reference, new Set(seen)))
}

function parseColor(value: string): Rgba {
  const hex = value.match(/^#([0-9a-f]{6})$/i)
  if (hex) return [0, 2, 4].map((index) => Number.parseInt(hex[1].slice(index, index + 2), 16)).concat(1) as Rgba

  const rgb = value.match(/^rgb\((\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+)(%?))?\)$/)
  if (rgb) {
    const alpha = rgb[4] === undefined ? 1 : Number(rgb[4]) / (rgb[5] ? 100 : 1)
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), alpha]
  }

  throw new Error(`Expected six-digit hex or rgb(), received ${value}`)
}

function composite(top: Rgba, bottom: Rgba): Rgba {
  const [red, green, blue, alpha] = top
  return [red, green, blue].map((channel, index) => channel * alpha + bottom[index] * (1 - alpha)).concat(1) as Rgba
}

/**
 * Translucent tokens (every dark surface, dark soft tints) have no contrast of
 * their own, so each layer is flattened onto the ones beneath it, down to the
 * opaque page canvas.
 */
function flatten(tokens: Map<string, string>, layers: readonly string[]): Rgba {
  return [...layers].reverse().reduce<Rgba>(
    (below, layer) => composite(parseColor(resolveToken(tokens, layer)), below),
    parseColor(resolveToken(tokens, "--background")),
  )
}

function luminance([red, green, blue]: Rgba) {
  const [r, g, b] = [red, green, blue].map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(foreground: Rgba, background: Rgba) {
  const lighter = Math.max(luminance(foreground), luminance(background))
  const darker = Math.min(luminance(foreground), luminance(background))
  return (lighter + 0.05) / (darker + 0.05)
}

/** Perceptual distance (OKLab ×100). Contrast ratio misses hue, so it cannot tell two mid-tones apart. */
function distance(first: Rgba, second: Rgba) {
  const toLab = (color: Rgba) => {
    const [r, g, b] = color.slice(0, 3).map((channel) => {
      const value = channel / 255
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
    })
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ]
  }
  const [a, b] = [toLab(first), toLab(second)]
  return 100 * Math.hypot(...a.map((value, index) => value - b[index]))
}

// [foreground, ...surfaces from nearest to furthest]; the page canvas is implied.
const requiredPairs: ReadonlyArray<readonly [string, ...string[]]> = [
  ["--foreground", "--background"],
  ["--muted-foreground", "--background"],
  ["--muted-foreground", "--card"],
  ["--muted-foreground", "--muted", "--card"],
  ["--primary-foreground", "--primary"],
  ["--primary", "--card"],
  ["--primary", "--primary-soft", "--card"],
  ["--primary", "--primary-soft"],
  ["--primary", "--background"],
  ["--success-text", "--success-soft"],
  ["--warning-text", "--warning-soft"],
  ["--info-text", "--info-soft"],
  ["--destructive-text", "--destructive-soft"],
  ["--success-text", "--card"],
  ["--warning-text", "--card"],
  ["--info-text", "--card"],
  ["--destructive-text", "--card"],
  ["--success-foreground", "--success"],
  ["--warning-foreground", "--warning"],
  ["--info-foreground", "--info"],
  ["--destructive-foreground", "--destructive"],
]

const lightTokens = tokenBlock(":root")
const darkTokens = new Map([...lightTokens, ...tokenBlock(".dark")])
const paletteTokens: ReadonlyArray<readonly [string, Map<string, string>]> = [
  ["performance-green", new Map([...lightTokens, ...tokenBlock(".performance-green")])],
  ["electric-blue", new Map([...lightTokens, ...tokenBlock(".electric-blue")])],
  ["volt-lime", new Map([...lightTokens, ...tokenBlock(".volt-lime")])],
  ["iron-orange", new Map([...lightTokens, ...tokenBlock(".iron-orange")])],
  ["black-volt", new Map([...darkTokens, ...tokenBlock(".black-volt")])],
  ["crimson-performance", new Map([...lightTokens, ...tokenBlock(".crimson-performance")])],
]

const themeTokens: ReadonlyArray<readonly [string, Map<string, string>]> = [
  ["light", lightTokens],
  ...paletteTokens,
  ["dark", darkTokens],
]

describe("Volt Lime palette contract", () => {
  const tokens = new Map([...lightTokens, ...tokenBlock(".volt-lime")])

  it.each([
    ["--background", "#eaf0e4"],
    ["--card", "#ffffff"],
    ["--surface-subtle", "#f0f7e7"],
    ["--brand-accent", "#a3e635"],
    ["--brand-primary", "#3f6f0d"],
    ["--foreground", "#172012"],
    // Info stays blue even though --brand-accent is lime.
    ["--info", "#3b82f6"],
  ])("keeps %s at %s", (token, expected) => {
    expect(resolveToken(tokens, token)).toBe(expected)
  })
})

describe("Iron Orange palette contract", () => {
  const tokens = new Map([...lightTokens, ...tokenBlock(".iron-orange")])

  it.each([
    ["--brand-primary", "#f97316"],
    ["--brand-primary-hover", "#c2410c"],
    ["--brand-accent", "#ffb020"],
    ["--brand-primary-soft", "#ffe6d5"],
    ["--surface", "#fff7ed"],
    ["--background", "#f2ece6"],
    ["--card", "#ffffff"],
    ["--border", "#e4dcd4"],
    ["--foreground", "#171717"],
    ["--muted-foreground", "#5f6673"],
    ["--success", "#16a05d"],
    ["--destructive", "#dc2626"],
    // Info stays blue even though --brand-accent is amber.
    ["--info", "#3b82f6"],
  ])("keeps %s at %s", (token, expected) => {
    expect(resolveToken(tokens, token)).toBe(expected)
  })
})

describe("Black + Volt palette contract", () => {
  const tokens = new Map([...darkTokens, ...tokenBlock(".black-volt")])

  it.each([
    ["--brand-primary", "#b6f23a"],
    ["--brand-accent", "#c7ff32"],
    ["--brand-primary-hover", "#8bc926"],
    ["--background", "#0d0f0e"],
    ["--sidebar", "#101311"],
    ["--card", "#171a18"],
    ["--surface", "#1d211e"],
    ["--surface-subtle", "#242824"],
    ["--foreground", "#f7f9f7"],
    ["--text-secondary", "#a5ada7"],
    ["--ink-400", "#707872"],
    ["--border", "#2b302c"],
    ["--success", "#4ade80"],
    ["--warning", "#facc15"],
    ["--destructive", "#ff5a5f"],
    // Info stays blue even though --brand-accent is volt: the four semantic
    // roles have to stay distinguishable from each other and from the brand.
    ["--info", "#89c8ff"],
  ])("keeps %s at %s", (token, expected) => {
    expect(resolveToken(tokens, token)).toBe(expected)
  })
})

describe.each(themeTokens)("%s theme contrast", (_theme, tokens) => {
  it.each(requiredPairs)("keeps %s legible on %s", (foreground, ...surfaces) => {
    const background = flatten(tokens, surfaces)
    const text = composite(parseColor(resolveToken(tokens, foreground)), background)
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5)
  })

  // Three palettes once shipped a card in the soft accent's own colour, which
  // erased every soft button and icon chip that sat on a card.
  it("keeps cards, the canvas and the soft accent apart", () => {
    const card = flatten(tokens, ["--card"])
    expect(distance(card, flatten(tokens, []))).toBeGreaterThanOrEqual(4.5)
    expect(distance(card, flatten(tokens, ["--primary-soft", "--card"]))).toBeGreaterThanOrEqual(6)
  })

  it("keeps a secondary button visible on a card", () => {
    expect(distance(flatten(tokens, ["--card"]), flatten(tokens, ["--secondary", "--card"]))).toBeGreaterThanOrEqual(4)
  })

  it("keeps the primary apart from danger and info", () => {
    const primary = parseColor(resolveToken(tokens, "--primary"))
    expect(distance(primary, parseColor(resolveToken(tokens, "--destructive-text")))).toBeGreaterThanOrEqual(6)
    expect(distance(primary, parseColor(resolveToken(tokens, "--info")))).toBeGreaterThanOrEqual(6)
    expect(
      distance(flatten(tokens, ["--primary-soft", "--card"]), flatten(tokens, ["--destructive-soft", "--card"])),
    ).toBeGreaterThanOrEqual(4)
  })

  it("keeps chart colours visible on cards and apart from each other", () => {
    const card = flatten(tokens, ["--card"])
    const charts = [1, 2, 3, 4, 5].map((slot) => parseColor(resolveToken(tokens, `--chart-${slot}`)))
    charts.forEach((color, index) => {
      expect(contrast(color, card)).toBeGreaterThanOrEqual(3)
      charts.slice(index + 1).forEach((other) => expect(distance(color, other)).toBeGreaterThanOrEqual(10))
    })
  })

  it("defines distinct semantic surface roles", () => {
    expect(tokens.get("--surface")).toBeTruthy()
    expect(tokens.get("--surface-subtle")).toBeTruthy()
    expect(tokens.get("--surface-hover")).toBeTruthy()
  })

  /**
   * The four semantic solids are aliases, so a palette that overrides the
   * brand token behind one of them can silently collapse two roles onto the
   * same colour — Performance Green resolved Info and Success to the same
   * hex, because --info-token aliases --brand-accent and --ok aliases
   * --brand-secondary, which that palette set identically.
   */
  it("keeps the four semantic solids on distinct colours", () => {
    const solids = ["--success", "--warning", "--info", "--destructive"].map((token) =>
      resolveToken(tokens, token),
    )
    expect(new Set(solids).size).toBe(solids.length)
  })
})

/**
 * Share cards leave the app as PNGs, so they composite on their own canvas
 * rather than the page background, and they carry one palette across every
 * theme — the tokens are declared only in `:root` on purpose.
 */
describe("share card palette", () => {
  const shareTokens = [
    "--share-canvas",
    "--share-surface",
    "--share-border",
    "--share-foreground",
    "--share-secondary",
    "--share-muted",
    "--share-accent",
    "--share-accent-ink",
  ] as const

  const canvas = parseColor(resolveToken(lightTokens, "--share-canvas"))
  const surface = composite(parseColor(resolveToken(lightTokens, "--share-surface")), canvas)

  it.each([
    ["--share-foreground", "canvas"],
    ["--share-secondary", "canvas"],
    ["--share-muted", "canvas"],
    ["--share-muted", "surface"],
  ])("keeps %s legible on the %s", (token, layer) => {
    const background = layer === "canvas" ? canvas : surface
    const text = composite(parseColor(resolveToken(lightTokens, token)), background)
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5)
  })

  it("keeps the accent strip readable", () => {
    const accent = composite(parseColor(resolveToken(lightTokens, "--share-accent")), canvas)
    const ink = composite(parseColor(resolveToken(lightTokens, "--share-accent-ink")), accent)
    expect(contrast(ink, accent)).toBeGreaterThanOrEqual(4.5)
  })

  it("resolves identically in every theme", () => {
    const baseline = shareTokens.map((token) => resolveToken(lightTokens, token))
    for (const [, tokens] of themeTokens) {
      expect(shareTokens.map((token) => resolveToken(tokens, token))).toEqual(baseline)
    }
  })
})

describe("browser chrome canvas", () => {
  it("keeps the selectable light browser chrome colour in sync with --background", () => {
    const background = resolveToken(lightTokens, "--background").toLowerCase()
    const sources = [
      "app/layout.tsx",
      "components/providers/theme-provider.tsx",
    ]

    for (const source of sources) {
      const content = readFileSync(path.join(process.cwd(), source), "utf8").toLowerCase()
      expect(content, source).toContain(background)
    }
  })

  it("uses the light default canvas for the installed PWA splash and tiles", () => {
    const background = resolveToken(lightTokens, "--background").toLowerCase()
    const manifest = JSON.parse(readFileSync(path.join(process.cwd(), "public/manifest.json"), "utf8"))
    expect(manifest.background_color).toBe(background)
    expect(manifest.theme_color).toBe(background)
    const browserconfig = readFileSync(path.join(process.cwd(), "public/browserconfig.xml"), "utf8").toLowerCase()
    expect(browserconfig).toContain(`<tilecolor>${background}</tilecolor>`)
  })

  it("starts the browser chrome on the light canvas, matching the light default theme", () => {
    const background = resolveToken(lightTokens, "--background").toLowerCase()
    const layout = readFileSync(path.join(process.cwd(), "app/layout.tsx"), "utf8").toLowerCase()
    expect(layout).toContain(`themecolor: "${background}"`)
  })

  it.each(paletteTokens)("keeps %s browser chrome colour in sync with its background", (_theme, tokens) => {
    const background = resolveToken(tokens, "--background").toLowerCase()
    for (const source of ["app/layout.tsx", "components/providers/theme-provider.tsx"]) {
      const content = readFileSync(path.join(process.cwd(), source), "utf8").toLowerCase()
      expect(content, source).toContain(background)
    }
  })
})
