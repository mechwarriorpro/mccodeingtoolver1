/**
 * Compact & Optimise — one file for a whole pack's mods.
 *
 * The feature deletes the loose jars, so most of what is tested here is what
 * must be true *before* that happens: a backup that is byte-identical to the
 * pack, a container that reads back with every mod inside it, and a refusal to
 * remove anything when it does not.
 *
 * The metadata format is NeoForged's and is checked against the shape their
 * `ContainedVersionSerializer` actually reads — a field written as
 * `versionRange` instead of `range` parses to nothing and the pack silently
 * loads zero mods, which is the exact failure this suite exists to catch.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const url = (rel) => pathToFileURL(path.join(root, 'out-test/main', rel)).href

let passed = 0
const failures = []
function check(name, fn) {
  try {
    fn()
    passed++
    console.log(`  ok   ${name}`)
  } catch (e) {
    failures.push(name)
    console.log(`  FAIL ${name}\n       ${e.message}`)
  }
}
async function checkAsync(name, fn) {
  try {
    await fn()
    passed++
    console.log(`  ok   ${name}`)
  } catch (e) {
    failures.push(name)
    console.log(`  FAIL ${name}\n       ${e.message}`)
  }
}
const section = (name) => console.log(name)

const compact = await import(url('mod/compact.js'))
const modpack = await import(url('mod/modpack.js'))
const packupdate = await import(url('mod/packupdate.js'))
const packport = await import(url('mod/packport.js'))

/** A jar built with the product's own writer, so fixtures and code agree. */
function makeJar(entries, { stored = [] } = {}) {
  const prepared = Object.entries(entries).map(([name, body]) =>
    compact.freshEntry(name, Buffer.isBuffer(body) ? body : Buffer.from(body), stored.includes(name))
  )
  return compact.buildZip(prepared)
}

const mcmod = (id, version = '1.0.0') => JSON.stringify([{ modid: id, name: id, version }])
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'compact-test-'))

/* ------------------------------------------------------------- zip writing */

section('writing jars')

check('crc32 matches the zip format reference value', () => {
  assert.equal(compact.crc32(Buffer.from('123456789')), 0xcbf43926)
})

check('a written jar reads back entry for entry, with its bytes and CRC intact', () => {
  const body = Buffer.from('the quick brown fox')
  const jar = makeJar({ 'a.txt': body, 'dir/b.bin': Buffer.from([0, 1, 2, 255]) })
  const zip = new AdmZip(jar)
  const names = zip
    .getEntries()
    .filter((e) => !e.isDirectory)
    .map((e) => e.entryName)
    .sort()
  assert.deepEqual(names, ['a.txt', 'dir/b.bin'])
  // getData() re-checks the CRC against the header, so this is the real test.
  assert.deepEqual(zip.getEntry('a.txt').getData(), body)
  assert.deepEqual(zip.getEntry('dir/b.bin').getData(), Buffer.from([0, 1, 2, 255]))
})

check('a non-ASCII file name survives the round trip', () => {
  const jar = makeJar({ 'élan-v1.0.jar': Buffer.from('x') })
  assert.deepEqual(new AdmZip(jar).getEntry('élan-v1.0.jar').getData(), Buffer.from('x'))
})

/* --------------------------------------------------------------- optimising */

section('optimising')

check('junk entries are the ones that carry no behaviour', () => {
  assert.ok(compact.isJunkEntry('META-INF/FOO.SF'))
  assert.ok(compact.isJunkEntry('META-INF/FOO.RSA'))
  assert.ok(compact.isJunkEntry('__MACOSX/._a.txt'))
  assert.ok(compact.isJunkEntry('a/.DS_Store'))
  assert.ok(compact.isJunkEntry('META-INF/maven/g/a/pom.xml'))
  assert.equal(compact.isJunkEntry('com/example/Thing.class'), false)
  assert.equal(compact.isJunkEntry('assets/mod/lang/en_us.lang'), false)
  // A module descriptor can be reached through the module path; dropping it
  // would be a behaviour change, not a tidy-up.
  assert.equal(compact.isJunkEntry('module-info.class'), false)
})

check('optimising drops junk, deflates stored entries and keeps every byte', () => {
  const png = Buffer.from(Array.from({ length: 4096 }, (_, i) => i % 251))
  const src = path.join(tmp, 'raw.jar')
  const dest = path.join(tmp, 'out.jar')
  fs.writeFileSync(
    src,
    makeJar(
      {
        'com/x/Thing.class': Buffer.from('class bytes '.repeat(200)),
        'assets/m/t.png': png,
        'META-INF/Thing.SF': Buffer.from('signature'),
        '__MACOSX/._Thing': Buffer.from('junk')
      },
      { stored: ['assets/m/t.png'] }
    )
  )
  const res = compact.optimiseJar(src, dest)
  assert.equal(res.ok, true, res.error)
  assert.ok(res.dropped >= 2, `expected junk dropped, got ${res.dropped}`)
  assert.ok(res.after < res.before, `${res.before} -> ${res.after} should be smaller`)

  const out = new AdmZip(dest)
  const names = out.getEntries().filter((e) => !e.isDirectory).map((e) => e.entryName)
  assert.ok(!names.includes('META-INF/Thing.SF'), 'signature kept')
  assert.ok(!names.includes('__MACOSX/._Thing'), 'macOS junk kept')
  assert.deepEqual(out.getEntry('assets/m/t.png').getData(), png, 'asset changed')
  assert.equal(out.getEntry('assets/m/t.png').header.method, 8, 'stored entry was not deflated')
})

check('an entry the author already deflated is not made bigger', () => {
  // Re-deflating at a level we pick can only hurt: measured on a real pack,
  // ProjectRedBase grew 0.9% when every entry was recompressed.
  const payload = Buffer.from('compress me '.repeat(500))
  const src = path.join(tmp, 'deflated.jar')
  fs.writeFileSync(src, makeJar({ 'x.txt': payload }))
  const before = fs.statSync(src).size
  const dest = path.join(tmp, 'deflated-out.jar')
  assert.equal(compact.optimiseJar(src, dest).ok, true)
  assert.ok(fs.statSync(dest).size <= before + 64, 'deflated entry grew')
  assert.deepEqual(new AdmZip(dest).getEntry('x.txt').getData(), payload)
})

/* -------------------------------------------------------- jar-in-jar format */

section('the jar-in-jar format FML reads')

check('metadata uses the field names ContainedVersionSerializer looks up', () => {
  const json = JSON.parse(compact.jarJarMetadata([{ file: 'a.jar', path: `${compact.NESTED_PREFIX}a.jar`, artifact: 'a' }]))
  assert.equal(json.jars.length, 1)
  const entry = json.jars[0]
  assert.deepEqual(entry.identifier, { group: 'packed', artifact: 'a' })
  // `range`, not `versionRange` — the other name parses to a null range and
  // FML then loads nothing, with no error anyone would see.
  assert.equal(typeof entry.version.range, 'string', 'version.range is missing')
  assert.equal(entry.version.artifactVersion, '1.0.0')
  assert.equal(entry.path, 'META-INF/jarjar/a.jar')
  assert.equal(entry.isObfuscated, false)
})

check('a jar with mod metadata but no jarjar metadata does not verify', () => {
  const probe = path.join(tmp, 'container-probe.jar')
  fs.writeFileSync(
    probe,
    makeJar({
      'META-INF/MANIFEST.MF': Buffer.from('Manifest-Version: 1.0\r\n\r\n'),
      'META-INF/mods.toml': Buffer.from('modLoader="javafml"\n'),
      'META-INF/neoforge.mods.toml': Buffer.from('modLoader="javafml"\n')
    })
  )
  const v = compact.verifyContainer(probe)
  assert.equal(v.ok, false)
  assert.ok(v.problems.some((p) => p.includes('metadata.json')), v.problems.join('; '))
})

check('jar-in-jar is offered only on loaders that read it', () => {
  assert.equal(compact.jarJarSupported('1.21.1'), true)
  assert.equal(compact.jarJarSupported('1.20.1'), true)
  assert.equal(compact.jarJarSupported('1.18.2'), true)
  assert.equal(compact.jarJarSupported('1.16.5'), false)
  assert.equal(compact.jarJarSupported('1.7.10'), false)
  assert.equal(compact.jarJarSupported('1.2.5'), false)
  assert.equal(compact.jarJarSupported(undefined), false)
})

/* ------------------------------------------------------------- the pack */

section('compacting a pack')

const pack = path.join(tmp, 'pack')
const modsDir = path.join(pack, 'mods')
fs.mkdirSync(modsDir, { recursive: true })
fs.mkdirSync(path.join(pack, 'config'), { recursive: true })
fs.writeFileSync(path.join(pack, 'config', 'options.txt'), 'fov:70\n')

const originalA = makeJar(
  {
    'mcmod.info': mcmod('moda', '2.1.0'),
    'com/a/A.class': Buffer.from('AAAA '.repeat(300)),
    'assets/moda/lang/en_us.lang': Buffer.from('item.moda.x=Thing\n'),
    'META-INF/A.SF': Buffer.from('sig')
  },
  { stored: ['assets/moda/lang/en_us.lang'] }
)
const originalB = makeJar({ 'mcmod.info': mcmod('modb'), 'com/b/B.class': Buffer.from('BBBB '.repeat(120)) })
const originalC = makeJar({ 'mcmod.info': mcmod('modc'), 'com/c/C.class': Buffer.from('CCCC '.repeat(80)) })

fs.writeFileSync(path.join(modsDir, 'moda-2.1.0.jar'), originalA)
fs.writeFileSync(path.join(modsDir, 'modb.jar'), originalB)
fs.writeFileSync(path.join(modsDir, 'modc.zip'), originalC)
fs.writeFileSync(path.join(modsDir, 'moda-copy.jar'), originalA) // byte-identical duplicate

const compactResult = compact.compactPack({ packRoot: pack, mcVersion: '1.21.1' })

check('compacting backs up the pack before touching anything', () => {
  assert.equal(compactResult.ok, true, compactResult.error)
  assert.ok(compactResult.backupDir, 'no backup was taken')
  assert.ok(fs.existsSync(path.join(compactResult.backupDir, 'BACKUP.json')), 'backup has no manifest')
  // The backup is the safety net, so it has to be the real bytes.
  assert.deepEqual(fs.readFileSync(path.join(compactResult.backupDir, 'mods', 'moda-2.1.0.jar')), originalA, 'backup differs from the original')
  assert.deepEqual(fs.readFileSync(path.join(compactResult.backupDir, 'mods', 'modc.zip')), originalC, 'backup differs from the original')
  assert.equal(fs.existsSync(path.join(compactResult.backupDir, 'config', 'options.txt')), true, 'backup is not the whole pack')
})

check('the pack ends up as exactly one file', () => {
  assert.deepEqual(fs.readdirSync(modsDir), [compact.CONTAINER_NAME])
})

check('the container verifies and names every mod it holds', () => {
  const container = path.join(modsDir, compact.CONTAINER_NAME)
  const v = compact.verifyContainer(container)
  assert.equal(v.ok, true, v.problems.join('; '))
  // Four files went in; the byte-identical duplicate is stored once.
  assert.equal(v.nested, 3, `expected 3 nested jars, got ${v.nested}`)
  const json = JSON.parse(new AdmZip(container).getEntry(compact.METADATA_PATH).getData().toString('utf8'))
  assert.deepEqual(
    json.jars.map((j) => j.identifier.artifact).sort(),
    ['moda-2.1.0', 'modb', 'modc'],
    'unexpected artifacts'
  )
})

check('a byte-identical duplicate is stored once, and the result says so', () => {
  assert.deepEqual(compactResult.duplicates, ['moda-copy.jar'], JSON.stringify(compactResult.duplicates))
  assert.equal(compactResult.filesBefore, 4)
  assert.equal(compactResult.filesAfter, 1)
  assert.equal(compactResult.nested, 3)
  const manifest = compact.readCompactManifest(path.join(modsDir, compact.CONTAINER_NAME))
  assert.deepEqual(manifest.files, ['moda-2.1.0.jar', 'modb.jar', 'modc.zip'])
})

check('the pack still lists every mod it holds after compacting', () => {
  const scan = modpack.scanModsFolder(modsDir)
  const files = scan.mods.map((m) => m.file).sort()
  assert.deepEqual(files, ['000-compact.jar!moda-2.1.0.jar', '000-compact.jar!modb.jar', '000-compact.jar!modc.zip'])
  const moda = scan.mods.find((m) => m.modId === 'moda')
  assert.ok(moda, `moda not identified: ${JSON.stringify(scan.mods.map((m) => m.modId))}`)
  assert.equal(moda.version, '2.1.0')
  assert.equal(moda.entry, 'META-INF/jarjar/moda-2.1.0.jar')
  assert.equal(moda.path, path.join(modsDir, compact.CONTAINER_NAME), 'path must stay the file on disk')
})

check('a packed mod is refused for in-place work, not silently corrupted', () => {
  const container = path.join(modsDir, compact.CONTAINER_NAME)
  const nested = {
    file: `${compact.CONTAINER_NAME}!modb.jar`,
    path: container,
    entry: 'META-INF/jarjar/modb.jar',
    status: 'missing-build',
    reason: 'x',
    selected: true
  }

  const swapped = packupdate.replaceJar(path.join(modsDir, `${compact.CONTAINER_NAME}!modb.jar`), path.join(tmp, 'raw.jar'))
  assert.equal(swapped.ok, false)
  assert.match(swapped.error, /Restore/)

  assert.deepEqual(packport.portingMods({ mods: [nested], files: [] }), [], 'a packed mod must not be offered for porting')
})

await checkAsync('porting a packed mod refuses rather than decompiling the container', async () => {
  const nested = {
    file: `${compact.CONTAINER_NAME}!modb.jar`,
    path: path.join(modsDir, compact.CONTAINER_NAME),
    entry: 'META-INF/jarjar/modb.jar',
    status: 'missing-build',
    reason: 'x',
    selected: true
  }
  const r = await packport.portModToTarget({
    packRoot: pack,
    mod: nested,
    target: { mcVersion: '1.21.1', loader: 'neoforge' },
    build: false
  })
  assert.equal(r.ok, false)
  assert.match(r.error, /Restore/)
})

check('the plan says the pack is compacted rather than failing per mod', () => {
  const plan = packupdate.planPackUpdate({
    root: pack,
    current: { mcVersion: '1.21.1', family: 'neoforge' },
    target: { mcVersion: '1.21.1', family: 'neoforge', loaderVersion: '21.1.265' },
    files: packupdate.surveyPack(pack).files,
    mods: [
      {
        file: '000-compact.jar!modb.jar',
        path: path.join(modsDir, compact.CONTAINER_NAME),
        entry: 'META-INF/jarjar/modb.jar',
        status: 'missing-build',
        reason: 'x',
        selected: true
      }
    ]
  })
  assert.ok(plan.summary.some((s) => s.includes('compacted')), plan.summary.join('\n'))
})

check('compacting twice refuses and leaves the pack alone', () => {
  const before = fs.readFileSync(path.join(modsDir, compact.CONTAINER_NAME))
  const res = compact.compactPack({ packRoot: pack, mcVersion: '1.21.1' })
  assert.equal(res.ok, false)
  assert.match(res.error, /already exists/)
  assert.deepEqual(fs.readFileSync(path.join(modsDir, compact.CONTAINER_NAME)), before)
})

check('a legacy pack gets a warning, because its loader cannot read jar-in-jar', () => {
  const legacy = path.join(tmp, 'legacy')
  fs.mkdirSync(path.join(legacy, 'mods'), { recursive: true })
  fs.writeFileSync(path.join(legacy, 'mods', 'old.jar'), originalB)
  const res = compact.compactPack({ packRoot: legacy, mcVersion: '1.7.10' })
  assert.equal(res.ok, true, res.error)
  assert.match(res.warning, /1\.18\.2/)
  assert.equal(compact.isCompacted(legacy).compacted, true)
})

/* --------------------------------------------------------------- restoring */

section('restoring')

check('restore puts every mod back byte for byte, under its original name', () => {
  const res = compact.restoreCompact({ packRoot: pack })
  assert.equal(res.ok, true, res.error)
  // Three unique mods plus the byte-identical duplicate: the duplicate was
  // not packed twice, but it is not forgotten either — it comes back from the
  // backup, which is what a backup is for.
  assert.equal(res.restored, 4)
  assert.deepEqual(fs.readdirSync(modsDir).sort(), ['moda-2.1.0.jar', 'moda-copy.jar', 'modb.jar', 'modc.zip'])
  // Straight out of the backup, so the files are the ones the pack had —
  // not a re-zipped, re-deflated version of them.
  for (const [file, original] of [
    ['moda-2.1.0.jar', originalA],
    ['moda-copy.jar', originalA],
    ['modb.jar', originalB],
    ['modc.zip', originalC]
  ]) {
    assert.deepEqual(fs.readFileSync(path.join(modsDir, file)), original, `${file} is not byte-identical to what it was`)
  }
  assert.equal(fs.existsSync(path.join(modsDir, compact.CONTAINER_NAME)), false, 'container not removed')
  assert.equal(compact.isCompacted(pack).compacted, false)
  assert.equal(modpack.scanModsFolder(modsDir).mods.length, 4, 'the pack should scan as four loose mods again')
})

check('restore still works when the backup folder has been deleted', () => {
  // The container is enough on its own: without a backup to prefer, the copy
  // packed inside it goes back — the same entries and the same contents.
  const legacy = path.join(tmp, 'legacy')
  for (const n of fs.readdirSync(legacy)) {
    if (n.startsWith('.backup-')) fs.rmSync(path.join(legacy, n), { recursive: true, force: true })
  }
  const res = compact.restoreCompact({ packRoot: legacy })
  assert.equal(res.ok, true, res.error)
  assert.equal(res.restored, 1)
  const want = new AdmZip(originalB)
  const got = new AdmZip(path.join(legacy, 'mods', 'old.jar'))
  const names = want
    .getEntries()
    .filter((e) => !e.isDirectory && !compact.isJunkEntry(e.entryName))
    .map((e) => e.entryName)
    .sort()
  const have = got
    .getEntries()
    .filter((e) => !e.isDirectory)
    .map((e) => e.entryName)
    .sort()
  assert.deepEqual(have, names, 'entries differ')
  for (const n of names) assert.deepEqual(got.getEntry(n).getData(), want.getEntry(n).getData(), `${n} changed`)
  assert.equal(compact.isCompacted(legacy).compacted, false)
})

check('the backup survives a restore, so nothing is unrecoverable', () => {
  const backups = fs.readdirSync(pack).filter((n) => n.startsWith('.backup-'))
  assert.ok(backups.length >= 1, 'backup folder missing')
  assert.ok(fs.existsSync(path.join(pack, backups[0], 'BACKUP.json')))
})

/* -------------------------------------------------------------- verifying */

section('verification catches a damaged container')

check('a container whose nested jar is missing does not verify, and is not restored', () => {
  const broken = path.join(tmp, 'broken')
  fs.mkdirSync(path.join(broken, 'mods'), { recursive: true })
  const brokenJar = path.join(broken, 'mods', compact.CONTAINER_NAME)
  fs.writeFileSync(
    brokenJar,
    compact.buildZip([
      compact.freshEntry('META-INF/MANIFEST.MF', Buffer.from('Manifest-Version: 1.0\r\n\r\n')),
      compact.freshEntry('META-INF/neoforge.mods.toml', Buffer.from('modLoader="javafml"\n')),
      compact.freshEntry(
        compact.METADATA_PATH,
        Buffer.from(
          JSON.stringify({
            jars: [
              {
                identifier: { group: 'packed', artifact: 'ghost' },
                version: { range: '[1,)', artifactVersion: '1.0.0' },
                path: 'META-INF/jarjar/ghost.jar',
                isObfuscated: false
              }
            ]
          })
        )
      )
    ])
  )
  const v = compact.verifyContainer(brokenJar)
  assert.equal(v.ok, false)
  assert.ok(v.problems.some((p) => p.includes('ghost.jar')), v.problems.join('; '))
  const res = compact.restoreCompact({ packRoot: broken })
  assert.equal(res.ok, false, 'a damaged container must not be restored over a pack')
})

check('a plain jar is not mistaken for a container', () => {
  const plain = path.join(tmp, 'plain.jar')
  fs.writeFileSync(plain, makeJar({ 'mcmod.info': mcmod('plain') }))
  assert.deepEqual(modpack.nestedJarsIn(plain), [])
})

if (failures.length) fs.writeFileSync(path.join(root, 'test-failures.txt'), `${failures.length} failing check(s) in compact\n`)
console.log(failures.length ? `\n${failures.length} check(s) failed` : `\nall compact checks passed`)
process.exit(failures.length ? 1 : 0)
