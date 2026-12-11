/**
 * Seeds the starter templates in program-templates/catalog.ts: plans for
 * beginner, intermediate and advanced trainees, some in an influencer's style.
 *
 * Each template becomes a Program owned by the author you name, so that coach
 * can keep refining it in the program builder, and is published as a template
 * unless --draft is given. Exercises are matched by name against the shared
 * library (system exercises and approved shares), because variation ids differ
 * between environments.
 *
 *   npm --prefix backend run seed:program-templates -- --dry-run --author-email coach@example.com
 *   npm --prefix backend run seed:program-templates -- --apply --author-email coach@example.com
 *
 * Options:
 *   --override <slot>=<variationId>  Pin a slot to a variation. Repeatable.
 *   --accept-fuzzy                   Apply even when a slot matched by words only.
 *   --draft                          Create the programs without publishing them.
 *
 * Read the dry-run report first: "fuzzy" rows matched by words, not by name,
 * and are worth a look. --apply refuses to run while any slot is missing.
 *
 * Idempotent: a template whose name the author already has (not archived) is
 * skipped, so a rerun only adds what is new.
 *
 * On deploy (see .github/workflows/deploy-backend.yml) the built script runs
 * with --apply --skip-unconfigured, configured from backend/.env:
 *   PROGRAM_TEMPLATES_AUTHOR_EMAIL   the author; unset means the step is skipped
 *   PROGRAM_TEMPLATES_OVERRIDES      "<slot>=<variationId>,…", same as --override
 *   PROGRAM_TEMPLATES_ACCEPT_FUZZY   "true", same as --accept-fuzzy
 * Command-line options win over the environment.
 */
import { ExerciseShareStatus, UserRole } from "@prisma/client"

import { readExternalSourceMetadata } from "../lib/exercise-media"
import { prisma } from "../lib/prisma"
import { PROGRAM_TEMPLATE_CATALOG, listCatalogSlots } from "./program-templates/catalog"
import { buildTemplateProgramData, resolveSlot, type LibraryVariation, type SlotResolution } from "./program-templates/build"

const args = process.argv.slice(2)

function hasFlag(name: string) {
  return args.includes(`--${name}`)
}

function readValues(name: string) {
  const flag = `--${name}`
  return args.flatMap((arg, index) => {
    if (arg.startsWith(`${flag}=`)) return [arg.slice(flag.length + 1)]
    if (arg === flag && args[index + 1] && !args[index + 1].startsWith("--")) return [args[index + 1]]
    return []
  })
}

function envValue(name: string) {
  const value = process.env[name]?.trim()
  return value ? value : undefined
}

function parseOverrides() {
  const knownSlots = new Set(listCatalogSlots().map((slot) => slot.key))
  const overrides = new Map<string, string>()
  const fromEnv = (envValue("PROGRAM_TEMPLATES_OVERRIDES") ?? "").split(",").map((item) => item.trim()).filter(Boolean)

  // Environment first, so a --override for the same slot replaces it.
  for (const value of [...fromEnv, ...readValues("override")]) {
    const [slotKey, variationId] = value.split("=")
    if (!slotKey || !variationId) throw new Error(`--override expects <slot>=<variationId>, got "${value}".`)
    if (!knownSlots.has(slotKey)) throw new Error(`Unknown slot "${slotKey}". Known: ${Array.from(knownSlots).join(", ")}`)
    overrides.set(slotKey, variationId)
  }

  return overrides
}

function readDisplayName(metadata: unknown) {
  const displayName = readExternalSourceMetadata(metadata)?.displayName
  return typeof displayName === "string" && displayName.trim() ? displayName.trim() : null
}

async function loadSharedLibrary(): Promise<LibraryVariation[]> {
  if (!prisma) throw new Error("DATABASE_URL is not configured.")

  // What every trainee can open: a coach's private exercise would show up in
  // the plan of someone who could not otherwise see it.
  const variations = await prisma.variation.findMany({
    select: {
      displayMetadata: true,
      equipment: true,
      exercise: { select: { name: true } },
      id: true,
      isDefault: true,
      name: true,
      sortOrder: true,
    },
    where: {
      exercise: { OR: [{ createdById: null }, { shareStatus: ExerciseShareStatus.shared }] },
    },
  })

  return variations.map((variation) => ({
    displayName: readDisplayName(variation.displayMetadata),
    equipment: variation.equipment,
    exerciseName: variation.exercise.name,
    id: variation.id,
    isDefault: variation.isDefault,
    sortOrder: variation.sortOrder,
    variationName: variation.name,
  }))
}

function printResolutions(resolutions: SlotResolution[]) {
  console.log("\nExercise slots")
  for (const resolution of resolutions) {
    if (resolution.match === "missing") {
      console.log(`  ✗ ${resolution.slotKey.padEnd(26)} MISSING — add --override ${resolution.slotKey}=<variationId>`)
      continue
    }
    const marker = resolution.match === "fuzzy" ? "?" : "✓"
    const via = resolution.alias ? ` via "${resolution.alias}"` : ""
    console.log(`  ${marker} ${resolution.slotKey.padEnd(26)} ${resolution.match.padEnd(8)} ${resolution.label}${via}  [${resolution.variationId}]`)
  }
}

async function main() {
  const apply = hasFlag("apply")
  if (apply === hasFlag("dry-run")) throw new Error("Choose exactly one of --dry-run or --apply.")
  const authorEmail = readValues("author-email")[0] ?? envValue("PROGRAM_TEMPLATES_AUTHOR_EMAIL")
  if (!authorEmail) {
    if (hasFlag("skip-unconfigured")) {
      console.log("PROGRAM_TEMPLATES_AUTHOR_EMAIL is not set: starter templates not seeded.")
      return
    }
    throw new Error("--author-email (or PROGRAM_TEMPLATES_AUTHOR_EMAIL) is required: the coach who will own and maintain the templates.")
  }
  if (!prisma) throw new Error("DATABASE_URL is not configured.")

  const author = await prisma.user.findFirst({
    select: { email: true, id: true, name: true, role: true },
    where: { email: { equals: authorEmail, mode: "insensitive" } },
  })
  if (!author) throw new Error(`No user with email ${authorEmail}.`)
  if (author.role === UserRole.trainee) throw new Error("The author must be a coach or an admin, not a trainee.")
  if (author.role === UserRole.admin) {
    console.warn("! The author is an admin: the programs cannot be edited in the coach program builder.")
  }

  const overrides = parseOverrides()
  const library = await loadSharedLibrary()
  console.log(`Shared library: ${library.length} variations. Author: ${author.name} <${author.email}> (${author.role}).`)

  const resolutions = listCatalogSlots().map((slot) => resolveSlot(slot, library, overrides.get(slot.key)))
  printResolutions(resolutions)

  const missing = resolutions.filter((resolution) => resolution.match === "missing")
  const fuzzy = resolutions.filter((resolution) => resolution.match === "fuzzy")
  const resolved = new Map(
    resolutions.flatMap((resolution) => (resolution.match === "missing" ? [] : [[resolution.slotKey, resolution.variationId] as const])),
  )

  const existing = await prisma.program.findMany({
    select: { id: true, name: true },
    where: {
      archivedAt: null,
      createdById: author.id,
      name: { in: PROGRAM_TEMPLATE_CATALOG.map((template) => template.name) },
    },
  })
  const existingNames = new Set(existing.map((program) => program.name))

  console.log("\nTemplates")
  for (const template of PROGRAM_TEMPLATE_CATALOG) {
    const state = existingNames.has(template.name) ? "exists, skipped" : "to create"
    console.log(`  ${template.difficulty.padEnd(13)} ${template.name}  (${template.workouts.length} sessions/week, ${template.durationWeeks} weeks) — ${state}`)
  }

  if (!apply) {
    console.log("\nDry run. Re-run with --apply to write.")
    return
  }

  if (missing.length > 0) {
    throw new Error(`${missing.length} slot(s) missing. Pin them with --override before applying.`)
  }
  const acceptFuzzy = hasFlag("accept-fuzzy") || envValue("PROGRAM_TEMPLATES_ACCEPT_FUZZY") === "true"
  if (fuzzy.length > 0 && !acceptFuzzy) {
    throw new Error(`${fuzzy.length} slot(s) matched by words only. Check them above, then pass --accept-fuzzy or --override.`)
  }

  const publish = !hasFlag("draft")
  for (const template of PROGRAM_TEMPLATE_CATALOG) {
    if (existingNames.has(template.name)) continue

    const program = await prisma.program.create({
      data: buildTemplateProgramData(template, resolved, { authorId: author.id, publish }),
      select: { id: true },
    })
    console.log(`  + ${template.name} → ${program.id}${publish ? " (published)" : " (draft)"}`)
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(() => prisma?.$disconnect())
