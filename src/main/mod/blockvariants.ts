/**
 * Blockstate and item-model JSON in the format the *target* version reads.
 *
 * A blockstate file is the one asset file where the two eras genuinely disagree
 * about shape, and getting it wrong is silent: the game loads, the block places,
 * and it has no texture. Nothing else in the pack says a word.
 *
 *   - **1.12 and earlier** — `{"variants": {"normal": {...}, "inventory": {...}}}`,
 *     or the stateless `{"model": "..."}`. The `inventory` key is how the *item*
 *     form of a block gets its model; there is no separate item model required.
 *   - **1.13 and later** — `{"variants": {"": {...}}}` for a block with no
 *     properties, `{"variants": {"facing=north": {...}}}` for one with them, and
 *     no `inventory` key at all: the item model lives in `models/item/<name>.json`.
 *
 * The property form (`facing=north`) is the same in both eras, so it is never
 * touched. What changes is the *era keys* — `normal`/`none`/`inventory` against
 * `""` — plus the item model that modern versions expect to find as its own file.
 *
 * This module never rewrites a model reference, a texture path or a property
 * key. It moves the same models into the keys the target version looks up, and
 * writes the one file the target needs that the source kept inline. That is the
 * whole job: the mod's blocks stay exactly the blocks they were.
 */

import fs from 'node:fs'
import path from 'node:path'
import { atLeast } from './assets'

/** Which era's blockstate keys a Minecraft version reads. */
export type VariantShape = 'legacy' | 'modern'

/** Pre-1.13 reads `normal`/`inventory`; 1.13+ reads `""`. Unknown → modern. */
export function shapeFor(mcVersion: string): VariantShape {
  return atLeast(mcVersion, '1.13') ? 'modern' : 'legacy'
}

/** The keys that mean "the default state" in the legacy format. */
const LEGACY_DEFAULT_KEYS = ['normal', 'none'] as const
/** How the legacy format spells the item form of a block. */
const LEGACY_INVENTORY_KEY = 'inventory'

type VariantValue = Record<string, unknown>

/**
 * What a single blockstate file becomes, or why it did not move.
 *
 * `changed` is false both when the file was already right and when it could not
 * be converted — the two are not the same, and `notes` is what tells them apart.
 */
export interface BlockstateConversion {
  ok: boolean
  error?: string
  /** The new file contents, present only when they differ from the input. */
  text?: string
  changed: boolean
  /** One line per decision, shown to the user rather than inferred. */
  notes: string[]
  /**
   * An item model to write because the target era has no `inventory` key.
   *
   * The inventory variant is the only place a 1.12 block keeps its item model,
   * so dropping it without writing this file is how a port makes every block
   * untextured *as an item* while the block itself is fine.
   */
  itemModel?: { name: string; text: string }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function stringify(value: unknown): string {
  return JSON.stringify(value, null, 2) + '\n'
}

/** An era key is one that means something different after 1.13, not a property. */
function isEraKey(key: string): boolean {
  return key === '' || key === 'normal' || key === 'none' || key === 'inventory'
}

/**
 * Move one blockstate file into the target version's key shape.
 *
 * `name` is the block's file name without `.json` — it is what an item model
 * created from an `inventory` key has to be called to be found.
 * `hasItemModel` says whether `models/item/<name>.json` already exists, so an
 * existing item model is never overwritten.
 */
export function convertBlockstate(
  raw: string,
  opts: { toMc: string; name: string; hasItemModel: boolean }
): BlockstateConversion {
  const target = shapeFor(opts.toMc)
  const notes: string[] = []

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (e) {
    return { ok: false, error: (e as Error).message, changed: false, notes: [] }
  }
  if (!isPlainObject(parsed)) {
    return { ok: false, error: 'not a JSON object', changed: false, notes: [] }
  }

  // ---- multipart: modern only --------------------------------------------
  if ('multipart' in parsed) {
    if (target === 'legacy') {
      notes.push(
        'multipart blockstates have no 1.12 equivalent — left exactly as it is, ' +
          'so this block will need its states written as a variant map by hand.'
      )
    }
    return { ok: true, changed: false, notes }
  }

  // ---- the stateless one-liner -------------------------------------------
  if (!('variants' in parsed)) {
    if (!('model' in parsed)) {
      return { ok: true, changed: false, notes: ['no variants and no model — nothing to move'] }
    }
    if (target === 'modern') {
      const model = (parsed as VariantValue).model
      notes.push('stateless `{"model": …}` became a `""` variant, which is what 1.13+ looks up')
      return { ok: true, changed: true, text: stringify({ variants: { '': { model } } }), notes }
    }
    notes.push('already the pre-1.13 stateless shape')
    return { ok: true, changed: false, notes }
  }

  const variants = (parsed as VariantValue).variants
  if (!isPlainObject(variants)) {
    return { ok: false, error: '`variants` is not an object', changed: false, notes: [] }
  }

  const keys = Object.keys(variants)
  if (!keys.length) {
    return { ok: true, changed: false, notes: ['an empty variant map — nothing to move'] }
  }
  const eraKeys = keys.filter(isEraKey)
  if (!eraKeys.length) {
    // Every key is a property combination (`facing=north`), which both eras read
    // the same way. Touching it would be churn with no benefit.
    notes.push('every key is a property combination, which both versions read the same way')
    return { ok: true, changed: false, notes }
  }

  const out: Record<string, VariantValue> = {}
  let changed = false
  let inventoryModel: string | null = null

  if (target === 'modern') {
    // normal/none → "", inventory → its own item model file.
    let defaultKey: string | null = null
    for (const key of keys) {
      const value = variants[key]
      if (!isPlainObject(value)) {
        out[key] = value as VariantValue
        continue
      }
      if (key === LEGACY_INVENTORY_KEY) {
        if (typeof value.model === 'string') inventoryModel = value.model
        changed = true
        continue
      }
      if ((LEGACY_DEFAULT_KEYS as readonly string[]).includes(key)) {
        if (defaultKey !== null) {
          /*
           * Two spellings of the default state in one file. Only one can become
           * `""`, so the other has to be dropped — but silently losing a model
           * is exactly what this pass must not do, so it is named instead.
           */
          const kept = out['']
          if (JSON.stringify(kept) !== JSON.stringify(value)) {
            const lost = typeof value.model === 'string' ? value.model : JSON.stringify(value)
            const keptModel = kept && typeof kept.model === 'string' ? kept.model : 'its own model'
            notes.push(
              `\`${key}\` named a different model (\`${lost}\`) and was folded into \`""\`, which kept \`${keptModel}\``
            )
          }
          changed = true
          continue
        }
        defaultKey = key
        out[''] = value
        changed = true
        continue
      }
      out[key] = value
    }
    if (defaultKey === null && Object.keys(out).length === 0 && inventoryModel) {
      // A block that only ever declared `inventory`: the item model was the
      // block model too, so it becomes the default state rather than vanishing.
      out[''] = { model: inventoryModel }
      changed = true
      notes.push('only an `inventory` key was present — it became the default `""` state')
    }
    if (changed) {
      notes.push(
        eraKeys
          .filter((k) => k !== LEGACY_INVENTORY_KEY)
          .map((k) => `\`${k}\` → \`"\``)
          .join(', ') || 'the legacy keys were folded into `""`'
      )
    }
    if (inventoryModel && !opts.hasItemModel) {
      notes.push(`an item model was written for it, because 1.13+ has no \`inventory\` key`)
    }
    const itemModel =
      inventoryModel && !opts.hasItemModel
        ? { name: opts.name, text: stringify({ parent: inventoryModel }) }
        : undefined
    if (!changed && !itemModel) return { ok: true, changed: false, notes }
    return {
      ok: true,
      changed,
      text: changed ? stringify({ variants: out }) : undefined,
      notes,
      itemModel
    }
  }

  // ---- target is legacy ---------------------------------------------------
  // "" → normal + inventory, both pointing at the same model. Property keys are
  // copied verbatim; they are the same in 1.12.
  let hadDefault = false
  for (const key of keys) {
    const value = variants[key]
    if (key === '') {
      hadDefault = true
      out['normal'] = value as VariantValue
      out[LEGACY_INVENTORY_KEY] = value as VariantValue
      changed = true
      continue
    }
    if (key === LEGACY_INVENTORY_KEY && hadDefault) continue
    out[key] = value as VariantValue
  }
  if (changed) {
    notes.push('`""` → `normal` + `inventory`, which is how 1.12 looks up a stateless block')
  }
  if (!changed) return { ok: true, changed: false, notes }
  return { ok: true, changed: true, text: stringify({ variants: out }), notes }
}

/** One file's outcome, for the report the user reads. */
export interface VariantFileReport {
  /** Path relative to the resource root, forward slashes. */
  rel: string
  changed: boolean
  notes: string[]
  itemModelAdded?: string
}

export interface VariantRewriteReport {
  /** Blockstate files looked at. */
  scanned: number
  /** Files whose keys actually moved. */
  changed: number
  /** Item models written because the target has no `inventory` key. */
  itemModelsAdded: string[]
  files: VariantFileReport[]
  /** One sentence for the plan and the migration report. */
  summary: string
  /** Files that could not be read or converted, by relative path. */
  failed: { rel: string; error: string }[]
}

/**
 * Walk a resource tree and put every blockstate file into the target shape.
 *
 * Only `blockstates/*.json` under `assets/` are touched — models, textures,
 * lang files, recipes and data are copied through untouched by the port, and
 * rewriting a model file here would be the opposite of what this option is for.
 *
 * `modId` limits the walk to one mod's assets (a ported project normally has
 * exactly one); leaving it out converts every mod present.
 */
export function rewriteAssetVariants(opts: {
  resourcesRoot: string
  modId?: string
  toMc: string
}): VariantRewriteReport {
  const report: VariantRewriteReport = {
    scanned: 0,
    changed: 0,
    itemModelsAdded: [],
    files: [],
    summary: '',
    failed: []
  }
  const assetsRoot = path.join(opts.resourcesRoot, 'assets')
  let mods: string[] = []
  try {
    mods = fs.readdirSync(assetsRoot, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .filter((n) => !opts.modId || n === opts.modId)
  } catch {
    report.summary = 'No assets folder, so there are no block variants to bring across.'
    return report
  }

  for (const mod of mods) {
    const dir = path.join(assetsRoot, mod, 'blockstates')
    let names: string[] = []
    try {
      names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort()
    } catch {
      continue
    }
    for (const file of names) {
      const full = path.join(dir, file)
      const rel = `assets/${mod}/blockstates/${file}`
      const name = file.replace(/\.json$/i, '')
      let raw: string
      try {
        raw = fs.readFileSync(full, 'utf8')
      } catch (e) {
        report.failed.push({ rel, error: (e as Error).message })
        continue
      }
      report.scanned++
      const itemModelPath = path.join(opts.resourcesRoot, 'assets', mod, 'models', 'item', `${name}.json`)
      const hasItemModel = fs.existsSync(itemModelPath)
      const res = convertBlockstate(raw, { toMc: opts.toMc, name, hasItemModel })
      if (!res.ok) {
        report.failed.push({ rel, error: res.error ?? 'could not be converted' })
        continue
      }
      if (res.changed && res.text) {
        try {
          fs.writeFileSync(full, res.text, 'utf8')
          report.changed++
        } catch (e) {
          report.failed.push({ rel, error: (e as Error).message })
          continue
        }
      }
      if (res.itemModel) {
        try {
          fs.mkdirSync(path.dirname(itemModelPath), { recursive: true })
          fs.writeFileSync(itemModelPath, res.itemModel.text, 'utf8')
          const added = `assets/${mod}/models/item/${name}.json`
          report.itemModelsAdded.push(added)
          report.files.push({ rel, changed: !!res.changed, notes: res.notes, itemModelAdded: added })
          continue
        } catch (e) {
          report.failed.push({ rel, error: (e as Error).message })
          continue
        }
      }
      if (res.changed || res.notes.length) {
        report.files.push({ rel, changed: res.changed, notes: res.notes })
      }
    }
  }

  const target = shapeFor(opts.toMc)
  if (!report.scanned) {
    report.summary = 'No blockstate files to convert.'
  } else if (!report.changed && !report.itemModelsAdded.length) {
    report.summary = `All ${report.scanned} blockstate file(s) already use the ${target === 'modern' ? '1.13+' : 'pre-1.13'} keys.`
  } else {
    const bits = [`${report.changed} of ${report.scanned} blockstate file(s) rewritten for ${target === 'modern' ? '1.13+' : 'pre-1.13'} keys`]
    if (report.itemModelsAdded.length) {
      bits.push(`${report.itemModelsAdded.length} item model(s) written from the old \`inventory\` keys`)
    }
    report.summary = `${bits.join('; ')}.`
  }
  return report
}
