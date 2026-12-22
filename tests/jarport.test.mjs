/**
 * Updating a mod from its jar.
 *
 * The Update tab accepts a built mod jar as well as a project folder. The
 * properties that matter are:
 *
 *  1. A jar is identified from its own metadata (the files the loader reads),
 *     not from its file name — the name is only a labelled fallback.
 *  2. Version ranges become the version they start at, because that is the
 *     oldest game the jar claims to run on.
 *  3. Resources are extracted without classes, signatures or loader metadata,
 *     which are regenerated for the target.
 *  4. A jar with no classes, or that is not a zip at all, is refused with a
 *     reason rather than decompiled into an empty project.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import AdmZip from 'adm-zip'

const jarport = await import('../out-test/main/mod/jarport.js')

let passed = 0
function check(name, fn) {
  try {
    fn()
    passed++
    console.log(`  ok   ${name}`)
  } catch (e) {
    console.log(`  FAIL ${name}\n       ${e.message}`)
    process.exitCode = 1
  }
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mcb-jarport-'))

function makeJar(name, entries) {
  const file = path.join(root, name)
  const zip = new AdmZip()
  for (const [entry, body] of Object.entries(entries)) zip.addFile(entry, Buffer.from(body))
  zip.writeZip(file)
  return file
}

const NEOFORGE_TOML = [
  'modLoader="javafml"',
  'loaderVersion="[4,)"',
  'license="MIT"',
  '[[mods]]',
  'modId="coolmod"',
  'version="2.3.1"',
  'displayName="Cool Mod"',
  '[[dependencies.coolmod]]',
  'modId="minecraft"',
  'mandatory=true',
  'versionRange="[1.20.1,1.21)"',
  'ordering="NONE"',
  'side="BOTH"',
  ''
].join('\n')

const FABRIC_JSON = JSON.stringify({
  schemaVersion: 1,
  id: 'clothmod',
  version: '0.4.0',
  name: 'Cloth Mod',
  depends: { minecraft: '>=1.21', 'fabricloader': '>=0.15' }
})

console.log('version ranges become the version they start at')

check('[1.20.1,1.21) starts at 1.20.1', () => assert.equal(jarport.normalizeMcVersion('[1.20.1,1.21)'), '1.20.1'))
check('[1.20.1,) starts at 1.20.1', () => assert.equal(jarport.normalizeMcVersion('[1.20.1,)'), '1.20.1'))
check('>=1.21 starts at 1.21', () => assert.equal(jarport.normalizeMcVersion('>=1.21'), '1.21'))
check('>=1.21- starts at 1.21', () => assert.equal(jarport.normalizeMcVersion('>=1.21-'), '1.21'))
check('^1.20.1 starts at 1.20.1', () => assert.equal(jarport.normalizeMcVersion('^1.20.1'), '1.20.1'))
check('a plain version is itself', () => assert.equal(jarport.normalizeMcVersion('1.20.1'), '1.20.1'))
check('empty and missing are null, not empty strings', () => {
  assert.equal(jarport.normalizeMcVersion(''), null)
  assert.equal(jarport.normalizeMcVersion(undefined), null)
  assert.equal(jarport.normalizeMcVersion('no digits here'), null)
})

console.log('a jar is read from its own metadata')

const neoJar = makeJar('coolmod-1.20.1-2.3.1.jar', {
  'META-INF/neoforge.mods.toml': NEOFORGE_TOML,
  'com/example/coolmod/CoolMod.class': 'fake-class-bytes',
  'assets/coolmod/lang/en_us.json': '{"item.coolmod.gem":"Gem"}',
  'data/coolmod/recipes/gem.json': '{}'
})

check('isJarPath accepts an existing jar', () => assert.equal(jarport.isJarPath(neoJar), true))
check('isJarPath accepts a .zip too, which is how a 1.2.5 pack ships its mods', () => {
  const zipped = path.join(root, 'oldmod.zip')
  new AdmZip().writeZip(zipped)
  assert.equal(jarport.isJarPath(zipped), true)
  fs.rmSync(zipped, { force: true })
})
check('isJarPath rejects a folder and a missing file', () => {
  assert.equal(jarport.isJarPath(root), false)
  assert.equal(jarport.isJarPath(path.join(root, 'nope.jar')), false)
  assert.equal(jarport.isJarPath(path.join(root, 'notes.txt')), false)
})

check('a NeoForge jar is detected as neoforge 1.20.1', () => {
  const p = jarport.detectJarProject(neoJar)
  assert.equal(p.sourceKind, 'jar')
  assert.equal(p.loader, 'neoforge')
  assert.equal(p.mcVersion, '1.20.1')
  assert.equal(p.modId, 'coolmod')
  assert.equal(p.modName, 'Cool Mod')
  assert.equal(p.version, '2.3.1')
  assert.equal(p.jarFile, 'coolmod-1.20.1-2.3.1.jar')
  assert.ok(p.jarSize > 0)
  assert.equal(p.dir, neoJar)
})

const fabricJar = makeJar('clothmod-0.4.0.jar', {
  'fabric.mod.json': FABRIC_JSON,
  'com/example/cloth/Cloth.class': 'fake-class-bytes'
})

check('a Fabric jar is detected as fabric with its minecraft range', () => {
  const p = jarport.detectJarProject(fabricJar)
  assert.equal(p.loader, 'fabric')
  assert.equal(p.mcVersion, '1.21')
  assert.equal(p.modId, 'clothmod')
  assert.equal(p.version, '0.4.0')
})

const legacyJar = makeJar('icbm-6.4.1.jar', {
  'mcmod.info': JSON.stringify([{ modid: 'icbm', name: 'ICBM Classic', version: '6.4.1', dependencies: ['forge'] }]),
  'com/builtbroken/icbm/ICBM.class': 'fake-class-bytes'
})

check('a pre-1.13 jar is forge with mcmod.info as legacy metadata', () => {
  const p = jarport.detectJarProject(legacyJar)
  assert.equal(p.loader, 'forge')
  assert.equal(p.modId, 'icbm')
  assert.deepEqual(p.legacyFiles, ['mcmod.info'])
})

const bareJar = makeJar('mystery-1.21.1-3.0.0.jar', {
  'com/example/Mystery.class': 'fake-class-bytes'
})

check('a jar with no metadata falls back to its file name, labelled as a guess', () => {
  const p = jarport.detectJarProject(bareJar)
  assert.equal(p.modId, 'mystery')
  assert.equal(p.mcVersion, '1.21.1')
  assert.ok(p.evidence.some((e) => /guess/i.test(e)), 'the guess is labelled, not presented as fact')
})

console.log('resources come out without classes or metadata')

check('META-INF/services entries are carried, other META-INF files are not', () => {
  const jar = makeJar('svc-1.20.1-1.0.0.jar', {
    'META-INF/services/com.example.Spi': 'com.example.Impl\n',
    'META-INF/MANIFEST.MF': 'Manifest-Version: 1.0\n',
    'META-INF/mods.toml': 'modLoader="javafml"\n',
    'com/example/Impl.class': 'bytes'
  })
  const dest = path.join(root, 'svc-out')
  jarport.extractJarResources(jar, dest)
  assert.ok(fs.existsSync(path.join(dest, 'META-INF/services/com.example.Spi')), 'ServiceLoader file was dropped')
  assert.ok(!fs.existsSync(path.join(dest, 'META-INF/MANIFEST.MF')))
  assert.ok(!fs.existsSync(path.join(dest, 'META-INF/mods.toml')))
})

check('assets and data are extracted, classes and toml are not', () => {
  const dest = path.join(root, 'resources-out')
  const copied = jarport.extractJarResources(neoJar, dest)
  assert.ok(copied >= 2, `expected at least 2 resources, got ${copied}`)
  assert.ok(fs.existsSync(path.join(dest, 'assets/coolmod/lang/en_us.json')))
  assert.ok(fs.existsSync(path.join(dest, 'data/coolmod/recipes/gem.json')))
  assert.ok(!fs.existsSync(path.join(dest, 'META-INF/neoforge.mods.toml')))
  assert.ok(!fs.existsSync(path.join(dest, 'com/example/coolmod/CoolMod.class')))
})

console.log('jars that cannot be updated are refused with a reason')

const emptyJar = makeJar('empty-1.0.0.jar', { 'assets/x/lang/en_us.json': '{}' })
const notZip = path.join(root, 'not-a-jar.jar')
fs.writeFileSync(notZip, 'this is not a zip file at all')

check('a jar with no classes is refused', async () => {
  const res = await jarport.prepareJarProject(emptyJar)
  assert.equal(res.ok, false)
  assert.match(res.error, /no classes/i)
})

check('a file that is not a zip is refused', async () => {
  const res = await jarport.prepareJarProject(notZip)
  assert.equal(res.ok, false)
  assert.match(res.error, /could not be opened/i)
})

check('a non-jar path is refused', async () => {
  const res = await jarport.prepareJarProject(path.join(root, 'missing.jar'))
  assert.equal(res.ok, false)
  assert.match(res.error, /not a jar/i)
})

check('countJarClasses counts classes and reports -1 for a non-zip', () => {
  assert.ok(jarport.countJarClasses(neoJar) >= 1)
  assert.equal(jarport.countJarClasses(emptyJar), 0)
  assert.equal(jarport.countJarClasses(notZip), -1)
})

console.log('staging folders do not grow without limit')

check('old staging folders are pruned, the current one is always kept', () => {
  // The staging root is under the test user-data dir (the electron stub), so
  // this exercises the real function without touching a real profile.
  const stagingRoot = path.join(jarport.stagingRoot())
  fs.rmSync(stagingRoot, { recursive: true, force: true })
  fs.mkdirSync(stagingRoot, { recursive: true })
  const made = []
  for (let i = 0; i < 9; i++) {
    const dir = path.join(stagingRoot, `mod-${i}`)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'x.java'), 'x')
    // Distinct mtimes, so ordering is deterministic.
    const when = new Date(Date.now() - (9 - i) * 60_000)
    fs.utimesSync(dir, when, when)
    made.push(dir)
  }
  const current = made[0] // the *oldest*, which must survive as `except`
  jarport.pruneStaging(3, current)
  const left = fs.readdirSync(stagingRoot).sort()
  assert.ok(left.includes(path.basename(current)), 'the folder in use was deleted')
  assert.ok(left.length <= 3, `expected at most 3 folders, found ${left.length}`)
  assert.ok(left.includes('mod-8'), 'the newest folder should be kept')
  assert.ok(!left.includes('mod-1'), 'an old folder should have been pruned')
})

check('pruning a missing root is not an error', () => {
  fs.rmSync(path.join(jarport.stagingRoot()), { recursive: true, force: true })
  jarport.pruneStaging(3)
})

console.log('mod ids from file names are made valid')

check('a dashed id from a file name becomes a valid mod id', () => {
  assert.equal(jarport.validModId('icbm-classic'), 'icbm_classic')
  assert.equal(jarport.validModId('Cool-Mod 2'), 'cool_mod_2')
  assert.equal(jarport.validModId('  __x__  '), 'x')
})

check('an id that would start with a digit or be empty is still legal', () => {
  assert.match(jarport.validModId('1mod'), /^[a-z]/)
  assert.match(jarport.validModId('!!!'), /^[a-z]/)
  assert.ok(jarport.validModId('a'.repeat(80)).length <= 48)
})

check('an id already valid is left alone', () => {
  assert.equal(jarport.validModId('coolmod'), 'coolmod')
  assert.equal(jarport.validModId('icbm_classic'), 'icbm_classic')
})

check('a dashed id from a file name is made valid before it reaches the new project', () => {
  const p = jarport.detectJarProject(makeJar('my-cool-mod-1.20.1-1.0.0.jar', { 'com/x/Y.class': 'bytes' }))
  assert.equal(p.modId, 'my-cool-mod')
  assert.equal(jarport.validModId(p.modId), 'my_cool_mod')
})

console.log('\nthe decompiler\u2019s resource copies are moved out of the source tree')

check('a stray resource is moved into the resources tree, not left in the sources', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'mcb-tidy-'))
  const javaRoot = path.join(base, 'src', 'main', 'java')
  const resRoot = path.join(base, 'src', 'main', 'resources')
  fs.mkdirSync(path.join(javaRoot, 'a', 'b'), { recursive: true })
  fs.mkdirSync(resRoot, { recursive: true })
  fs.writeFileSync(path.join(javaRoot, 'a', 'Thing.java'), 'class Thing {}')
  fs.writeFileSync(path.join(javaRoot, 'a', 'b', 'thing.png'), 'png')
  const res = jarport.tidyStagedSources(javaRoot, resRoot)
  assert.equal(res.moved, 1)
  assert.ok(fs.existsSync(path.join(javaRoot, 'a', 'Thing.java')), 'the source was moved with it')
  assert.ok(fs.existsSync(path.join(resRoot, 'a', 'b', 'thing.png')), 'the resource did not arrive')
  assert.ok(!fs.existsSync(path.join(javaRoot, 'a', 'b', 'thing.png')), 'the copy is still in the source tree')
  assert.ok(!fs.existsSync(path.join(javaRoot, 'a', 'b')), 'the emptied folder was not pruned')
})

check('a resource that was already extracted keeps the extracted copy', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'mcb-tidy-'))
  const javaRoot = path.join(base, 'src', 'main', 'java')
  const resRoot = path.join(base, 'src', 'main', 'resources')
  fs.mkdirSync(javaRoot, { recursive: true })
  fs.mkdirSync(resRoot, { recursive: true })
  fs.writeFileSync(path.join(javaRoot, 'mcmod.info'), 'the decompiler\u2019s copy')
  fs.writeFileSync(path.join(resRoot, 'mcmod.info'), 'the extracted copy')
  const res = jarport.tidyStagedSources(javaRoot, resRoot)
  assert.equal(res.removed, 1)
  assert.equal(fs.readFileSync(path.join(resRoot, 'mcmod.info'), 'utf8'), 'the extracted copy')
  assert.ok(!fs.existsSync(path.join(javaRoot, 'mcmod.info')), 'the duplicate is gone')
})

check('running it again on an already tidy tree does nothing', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'mcb-tidy-'))
  const javaRoot = path.join(base, 'src', 'main', 'java')
  const resRoot = path.join(base, 'src', 'main', 'resources')
  fs.mkdirSync(path.join(javaRoot, 'a'), { recursive: true })
  fs.mkdirSync(path.join(resRoot, 'a'), { recursive: true })
  fs.writeFileSync(path.join(javaRoot, 'a', 'Thing.java'), 'class Thing {}')
  fs.writeFileSync(path.join(resRoot, 'a', 'thing.png'), 'png')
  jarport.tidyStagedSources(javaRoot, resRoot)
  const again = jarport.tidyStagedSources(javaRoot, resRoot)
  assert.deepEqual(again, { moved: 0, removed: 0 })
  assert.ok(fs.existsSync(path.join(javaRoot, 'a', 'Thing.java')))
  assert.ok(fs.existsSync(path.join(resRoot, 'a', 'thing.png')))
})

console.log(`\n${passed} jarport checks passed`)
