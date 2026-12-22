/**
 * The third kind of mod in a pack update: one with no build for the target.
 *
 * Those used to be listed and left behind, so a pack came out of a convert
 * missing exactly the mods that made it the pack. Now each one can be
 * decompiled, ported to the target version and loader, built, and put back over
 * the original file. What is checked here is the part that does not need a JDK
 * or a network: which mods are chosen, where their projects live, and — the
 * thing that would quietly wreck a pack later — that the generated projects are
 * invisible to the pack survey, so no future update rewrites them.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const url = (rel) => pathToFileURL(path.join(root, 'out-test/main', rel)).href

const pp = await import(url('mod/packport.js'))
const pack = await import(url('mod/packupdate.js'))

/*
 * Local runner: accepts either an expression (false means fail) or a function
 * that asserts. helpers.mjs's `check` only takes an expression, and a function
 * passed to it is always truthy — which would make every check below pass
 * without running.
 */
let failed = 0
function check(name, cond) {
  try {
    const ok = typeof cond === 'function' ? (cond(), true) : !!cond
    if (!ok) throw new Error('condition was false')
    console.log(`  ok   ${name}`)
  } catch (e) {
    failed++
    console.log(`  FAIL ${name}\n       ${e.message}`)
    if (process.env.GITHUB_ACTIONS) {
      console.log(`::error file=tests,title=${name.replace(/[%:]/g, ' ')}::${String(e.message).replace(/%/g, '%25').slice(0, 300)}`)
    }
  }
}

console.log('packport')

/* --------------------------------------------------------- which loader */

check('neoforge maps to neoforge', pp.loaderForFamily('neoforge').loader === 'neoforge')
check('forge maps to forge', pp.loaderForFamily('forge').loader === 'forge')
check('fabric maps to fabric', pp.loaderForFamily('fabric').loader === 'fabric')
check('quilt is refused with a reason rather than silently downgraded', () => {
  const r = pp.loaderForFamily('quilt')
  assert.equal(r.loader, undefined)
  assert.match(r.error, /Quilt/)
})
check('an unknown loader is refused with a reason', () => {
  const r = pp.loaderForFamily('unknown')
  assert.equal(r.loader, undefined)
  assert.ok(r.error.length > 10)
})

/* -------------------------------------------------------- which mods */

function planWith(mods) {
  return {
    root: '/pack',
    target: { mcVersion: '1.21.1', family: 'neoforge', loaderVersion: '21.1.80' },
    current: { mcVersion: '1.7.10', family: 'forge', loaderVersion: '10.13.4.1566' },
    mods,
    loaderFiles: [],
    legacyLeftovers: [],
    backup: { needed: true, dir: '/pack/.backup-x' },
    summary: []
  }
}

const MODS = [
  { file: 'mods/buildcraft.jar', path: '/pack/mods/buildcraft.jar', status: 'update', reason: 'r', selected: true },
  { file: 'mods/already.jar', path: '/pack/mods/already.jar', status: 'keep', reason: 'r', selected: false },
  { file: 'mods/oldonly.jar', path: '/pack/mods/oldonly.jar', modId: 'oldonly', status: 'missing-build', reason: 'r', selected: false },
  { file: 'mods/ancient.jar', path: '/pack/mods/ancient.jar', modId: 'ancient', status: 'missing-build', reason: 'r', selected: false }
]

check('only mods with no build are ported', () => {
  const got = pp.portingMods(planWith(MODS)).map((m) => m.file)
  assert.deepEqual(got, ['mods/oldonly.jar', 'mods/ancient.jar'], JSON.stringify(got))
})

check('an explicit list narrows it to the ones ticked', () => {
  const got = pp.portingMods(planWith(MODS), ['mods/ancient.jar']).map((m) => m.file)
  assert.deepEqual(got, ['mods/ancient.jar'], JSON.stringify(got))
})

check('a plan with nothing to port returns nothing, not everything', () => {
  assert.deepEqual(pp.portingMods(planWith(MODS.slice(0, 2))), [])
})

/* ------------------------------------------------------ where they live */

{
  const target = { mcVersion: '1.21.1', loader: 'neoforge' }
  const dir = pp.portProjectDir('/pack', { modId: 'oldonly', file: 'mods/oldonly.jar' }, target)

  // `path.relative` rather than a `startsWith('/pack')`: on Windows the same
  // join comes back with backslashes, and a check that only passes on POSIX
  // would take the release build down over a separator.
  const rel = path.relative('/pack', dir)
  check('the project lives inside the pack, so it travels with it', !!rel && !rel.startsWith('..') && !path.isAbsolute(rel), `${dir}  (relative to the pack: ${rel})`)
  check('under a dot-folder, where the survey does not look', dir.includes(`${path.sep}.ported${path.sep}`), dir)
  check('named for the mod, version and loader, so two ports do not collide', () => {
    const other = pp.portProjectDir('/pack', { modId: 'oldonly', file: 'mods/oldonly.jar' }, { mcVersion: '1.20.1', loader: 'forge' })
    assert.notEqual(other, dir)
    assert.match(dir, /oldonly-1\.21\.1-neoforge/)
  })
  check('a mod id that is not a folder name is sanitised, not rejected', () => {
    const odd = pp.portProjectDir('/pack', { modId: 'Some Mod!', file: 'mods/x.jar' }, target)
    assert.ok(!/Some Mod!/.test(odd), odd)
    assert.ok(/[A-Za-z0-9._-]+$/.test(odd), odd)
  })
  check('a jar with no mod id still gets a usable folder', () => {
    const odd = pp.portProjectDir('/pack', { file: 'mods/ICBM Classic 1.7.10.jar' }, target)
    assert.ok(odd.includes('.ported'), odd)
    assert.ok(!/[ *!]/.test(path.basename(odd)), path.basename(odd))
  })
}

/* ------------------------------------- the survey must not see the projects */

{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-'))
  fs.mkdirSync(path.join(tmp, 'mods'), { recursive: true })
  fs.mkdirSync(path.join(tmp, '.ported', 'oldonly-1.21.1-neoforge', 'src'), { recursive: true })
  fs.writeFileSync(path.join(tmp, 'mods', 'oldonly.jar'), 'jar')
  fs.writeFileSync(path.join(tmp, '.ported', 'oldonly-1.21.1-neoforge', 'build.gradle'), 'plugins {}')
  fs.writeFileSync(path.join(tmp, '.ported', 'oldonly-1.21.1-neoforge', 'src', 'A.java'), 'class A {}')

  const survey = pack.surveyPack(tmp)
  check('a generated port project is invisible to the pack survey', () => {
    const seen = survey.files.filter((f) => f.rel.includes('.ported'))
    assert.deepEqual(seen, [], JSON.stringify(seen))
  })
  check('the mods folder is still surveyed', () => {
    assert.ok(survey.files.some((f) => f.rel === 'mods/oldonly.jar'))
  })
  fs.rmSync(tmp, { recursive: true, force: true })
}

/* ------------------------------------------------------------ reporting */

{
  const results = [
    { file: 'mods/a.jar', ok: true, stage: 'install' },
    { file: 'mods/b.jar', ok: true, stage: 'install' },
    { file: 'mods/c.jar', ok: false, stage: 'build', error: 'nope' }
  ]
  const summary = pp.portSummary(results)
  check('the summary counts what got through and what did not', () => {
    assert.match(summary, /2 mods ported/)
    assert.match(summary, /1 did not make it/)
    assert.match(summary, /at build/, 'the stage is what tells the user where to look')
  })
  check('an empty run says so', () => assert.match(pp.portSummary([]), /nothing to port/))
  check('a single mod is not pluralised wrongly', () => {
    assert.match(pp.portSummary([{ file: 'a.jar', ok: true, stage: 'install' }]), /1 mod ported/)
  })
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall packport checks passed')
process.exit(failed ? 1 : 0)
