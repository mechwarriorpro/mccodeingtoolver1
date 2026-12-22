/**
 * Blockstate variant keys are the one asset file where the two Minecraft eras
 * disagree, and the disagreement is silent: get it wrong and the block places
 * with no texture while the game says nothing at all.
 *
 * The rule these check is narrow on purpose. A port may move a blockstate
 * *between* the two key shapes and may write the item model modern versions
 * expect as its own file. It may not touch a model reference, a texture path, a
 * property key, or a block's name — the mod's blocks have to stay exactly the
 * blocks they were.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { check, section, finish } from './helpers.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const url = (rel) => pathToFileURL(path.join(root, 'out-test/main', rel)).href

const bv = await import(url('mod/blockvariants.js'))

section('blockvariants')

/* ------------------------------------------------------------------ shape */

check('1.12 reads the legacy keys', bv.shapeFor('1.12.2') === 'legacy')
check('1.13 reads the modern keys', bv.shapeFor('1.13') === 'modern')
check('1.21.1 reads the modern keys', bv.shapeFor('1.21.1') === 'modern')
check('an unknown version is treated as modern rather than guessed legacy', bv.shapeFor('') === 'modern')

/* ---------------------------------------------------- legacy → modern */

const LEGACY = JSON.stringify(
  {
    variants: {
      normal: { model: 'icbm:block/missile_silo' },
      inventory: { model: 'icbm:item/missile_silo' }
    }
  },
  null,
  2
)

{
  const res = bv.convertBlockstate(LEGACY, { toMc: '1.21.1', name: 'missile_silo', hasItemModel: false })
  check('a legacy blockstate converts', res.ok && res.changed)
  const out = JSON.parse(res.text)
  check('normal became the "" key', out.variants[''] !== undefined && out.variants.normal === undefined)
  check(
    'the model reference is untouched',
    out.variants[''].model === 'icbm:block/missile_silo',
    `got ${JSON.stringify(out.variants)}`
  )
  check('the inventory key is gone from the blockstate', out.variants.inventory === undefined)
  check(
    'an item model is written from the inventory key, because 1.13+ has no inventory key',
    !!res.itemModel && res.itemModel.name === 'missile_silo'
  )
  check(
    'that item model points at the model the inventory key named',
    JSON.parse(res.itemModel.text).parent === 'icbm:item/missile_silo'
  )
}

{
  const res = bv.convertBlockstate(LEGACY, { toMc: '1.21.1', name: 'missile_silo', hasItemModel: true })
  check('an existing item model is not overwritten', res.itemModel === undefined)
  check('but the blockstate still converts', res.changed)
}

{
  const bare = JSON.stringify({ model: 'old:block/ore' })
  const res = bv.convertBlockstate(bare, { toMc: '1.21.1', name: 'ore', hasItemModel: true })
  const out = JSON.parse(res.text)
  check('the stateless one-liner becomes a "" variant', res.ok && res.changed && out.variants[''].model === 'old:block/ore')
}

{
  // A block that only ever declared `inventory` must not disappear.
  const only = JSON.stringify({ variants: { inventory: { model: 'old:block/thing' } } })
  const res = bv.convertBlockstate(only, { toMc: '1.21.1', name: 'thing', hasItemModel: true })
  const out = JSON.parse(res.text)
  check(
    'an inventory-only blockstate keeps a default state rather than vanishing',
    res.ok && res.changed && out.variants[''].model === 'old:block/thing',
    `got ${res.text}`
  )
}

{
  // Two spellings of the default state can only become one `""` key. The model
  // that loses must be named, not silently dropped.
  const both = JSON.stringify({ variants: { normal: { model: 'old:block/a' }, none: { model: 'old:block/b' } } })
  const res = bv.convertBlockstate(both, { toMc: '1.21.1', name: 'a', hasItemModel: true })
  const out = JSON.parse(res.text)
  check('one default wins', out.variants[''].model === 'old:block/a')
  check('the other is named in the notes rather than lost silently', res.notes.join(' ').includes('none'), res.notes.join(' | '))
}

/* ---------------------------------------------------- modern → legacy */

{
  const MODERN = JSON.stringify({ variants: { '': { model: 'new:block/lantern' } } })
  const res = bv.convertBlockstate(MODERN, { toMc: '1.12.2', name: 'lantern', hasItemModel: false })
  const out = JSON.parse(res.text)
  check('a modern stateless blockstate down-converts', res.ok && res.changed)
  check('to normal for the block', out.variants.normal?.model === 'new:block/lantern')
  check('and inventory for the item, which is how 1.12 finds it', out.variants.inventory?.model === 'new:block/lantern')
}

{
  const MODERN = JSON.stringify({ variants: { '': { model: 'new:block/lantern' } } })
  const res = bv.convertBlockstate(MODERN, { toMc: '1.12.2', name: 'lantern', hasItemModel: true })
  const out = JSON.parse(res.text)
  check('down-converting still supplies the inventory key', out.variants.inventory !== undefined)
}

/* ------------------------------------------------------- never touched */

{
  const PROPS = JSON.stringify({
    variants: {
      'facing=east,half=bottom': { model: 'm:block/stairs' },
      'facing=west,half=top': { model: 'm:block/stairs', y: 180 }
    }
  })
  const toModern = bv.convertBlockstate(PROPS, { toMc: '1.21.1', name: 'stairs', hasItemModel: true })
  check('property keys are left alone going forward', toModern.ok && !toModern.changed)
  const toLegacy = bv.convertBlockstate(PROPS, { toMc: '1.12.2', name: 'stairs', hasItemModel: true })
  check('property keys are left alone going back', toLegacy.ok && !toLegacy.changed)
  check('and the file is not rewritten at all', toModern.text === undefined && toLegacy.text === undefined)
}

{
  const MULTI = JSON.stringify({ multipart: [{ apply: { when: { water: 'true' }, model: 'm:block/water' } }] })
  const res = bv.convertBlockstate(MULTI, { toMc: '1.12.2', name: 'water', hasItemModel: true })
  check('multipart is never silently rewritten', res.ok && !res.changed && res.text === undefined)
  check('and it says so rather than pretending it converted', res.notes.join(' ').includes('multipart'))
}

{
  const res = bv.convertBlockstate('{ not json', { toMc: '1.21.1', name: 'x', hasItemModel: true })
  check('unparseable JSON is reported, not thrown', !res.ok && typeof res.error === 'string')
}

/* ----------------------------------------------------- rewriteAssetVariants */

{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bv-'))
  const assets = path.join(tmp, 'assets', 'icbm', 'blockstates')
  fs.mkdirSync(assets, { recursive: true })
  fs.mkdirSync(path.join(tmp, 'assets', 'icbm', 'models', 'block'), { recursive: true })
  fs.writeFileSync(path.join(assets, 'missile_silo.json'), LEGACY)
  const alreadyModern = JSON.stringify({ variants: { '': { model: 'm:block/concrete' } } })
  fs.writeFileSync(path.join(assets, 'concrete.json'), alreadyModern)
  // Not a blockstate — must not be walked into.
  fs.writeFileSync(path.join(tmp, 'assets', 'icbm', 'models', 'block', 'missile_silo.json'), '{"parent":"block/cube_all"}')

  const report = bv.rewriteAssetVariants({ resourcesRoot: tmp, modId: 'icbm', toMc: '1.21.1' })
  check('both blockstate files were scanned', report.scanned === 2, `scanned ${report.scanned}`)
  check('exactly one needed rewriting', report.changed === 1, `changed ${report.changed}`)
  check('the legacy file was rewritten on disk', JSON.parse(fs.readFileSync(path.join(assets, 'missile_silo.json'), 'utf8')).variants[''] !== undefined)
  check(
    'the already-modern file was left byte-identical',
    fs.readFileSync(path.join(assets, 'concrete.json'), 'utf8') === alreadyModern
  )
  check('one item model was written', report.itemModelsAdded.length === 1, JSON.stringify(report.itemModelsAdded))
  check(
    'the item model landed where the loader looks for it',
    fs.existsSync(path.join(tmp, 'assets', 'icbm', 'models', 'item', 'missile_silo.json'))
  )
  check('model files were not touched', fs.readFileSync(path.join(tmp, 'assets', 'icbm', 'models', 'block', 'missile_silo.json'), 'utf8').includes('cube_all'))
  check('the summary is a sentence a user can read', /blockstate/.test(report.summary), report.summary)
  check('no failures', report.failed.length === 0, JSON.stringify(report.failed))
  fs.rmSync(tmp, { recursive: true, force: true })
}

{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bv-'))
  const report = bv.rewriteAssetVariants({ resourcesRoot: tmp, toMc: '1.21.1' })
  check('a project with no assets says so instead of failing', report.scanned === 0 && /No assets/.test(report.summary), report.summary)
  fs.rmSync(tmp, { recursive: true, force: true })
}

{
  // A mod that is already on the target shape: the pass must be a no-op, not a
  // rewrite that churns timestamps on every file in the pack.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bv-'))
  const assets = path.join(tmp, 'assets', 'icbm', 'blockstates')
  fs.mkdirSync(assets, { recursive: true })
  const before = JSON.stringify({ variants: { '': { model: 'm:block/x' } } })
  fs.writeFileSync(path.join(assets, 'x.json'), before)
  const report = bv.rewriteAssetVariants({ resourcesRoot: tmp, modId: 'icbm', toMc: '1.21.1' })
  check('an already-modern file is not rewritten', report.changed === 0)
  check('and the summary says it was already right', /already/.test(report.summary), report.summary)
  fs.rmSync(tmp, { recursive: true, force: true })
}

finish('blockvariants')
