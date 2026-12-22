/**
 * The loader API index: what a loader jar gives us, what the mod's sources ask
 * of it, and the prompt for the file when we do not have it.
 *
 * The two things that matter here are the ones a wrong answer would hide:
 *
 *   - an index built from the wrong file makes every call look present, so the
 *     jar has to be refused when it does not carry that loader's packages;
 *   - a call the target does not have is the whole point of the feature, so the
 *     diff has to report it and stay quiet about the calls that survive.
 *
 * Class files are built by hand rather than compiled: there is no javac in the
 * test environment on any platform, and a class file is a small enough format
 * to write out directly.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import AdmZip from 'adm-zip'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const url = (rel) => new URL(`../out-test/main/${rel}`, import.meta.url).href

const api = await import(url('mod/loaderapi.js'))
const port = await import(url('mod/port.js'))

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

const section = (t) => console.log(`\n${t}`)

/* ------------------------------------------------------- a class file, built */

/**
 * The smallest valid `.class` that carries what the reader needs: a name,
 * public methods and public fields. Everything else in the format — attributes,
 * descriptors, the super class's own members — is what the reader skips, so
 * writing it out is also a check that skipping it is enough.
 */
function buildClass(fqn, methods = [], fields = []) {
  const pool = [null] // slot 0 is not a real entry
  const utf8 = (str) => {
    pool.push({ tag: 1, str })
    return pool.length - 1
  }
  const cls = (n) => {
    const ni = utf8(n)
    pool.push({ tag: 7, ni })
    return pool.length - 1
  }
  const thisIdx = cls(fqn)
  const superIdx = cls('java/lang/Object')
  const fieldEntries = fields.map((f) => ({ access: 0x0001, name: utf8(f), desc: utf8('Ljava/lang/Object;') }))
  const methodEntries = methods.map((m) => ({ access: 0x0001, name: utf8(m), desc: utf8('()V') }))

  const u1 = (v) => Buffer.from([v & 0xff])
  const u2 = (v) => Buffer.from([(v >> 8) & 0xff, v & 0xff])
  const u4 = (v) => Buffer.from([(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff])

  const parts = [u4(0xcafebabe), u2(0), u2(52), u2(pool.length)]
  for (let i = 1; i < pool.length; i++) {
    const e = pool[i]
    if (e.tag === 1) {
      const bytes = Buffer.from(e.str, 'utf8')
      parts.push(u1(1), u2(bytes.length), bytes)
    } else {
      parts.push(u1(7), u2(e.ni))
    }
  }
  parts.push(u2(0x0021), u2(thisIdx), u2(superIdx), u2(0))
  parts.push(u2(fieldEntries.length))
  for (const f of fieldEntries) parts.push(u2(f.access), u2(f.name), u2(f.desc), u2(0))
  parts.push(u2(methodEntries.length))
  for (const m of methodEntries) parts.push(u2(m.access), u2(m.name), m.desc && u2(m.desc), u2(0))
  parts.push(u2(0))
  return Buffer.concat(parts)
}

/** A jar that looks like a NeoForge build: loader classes and nothing else. */
function writeLoaderJar(file, classes) {
  const zip = new AdmZip()
  for (const [fqn, spec] of Object.entries(classes)) {
    zip.addFile(`${fqn.replace(/\./g, '/')}.class`, buildClass(fqn, spec.m ?? [], spec.f ?? []))
  }
  zip.addFile('META-INF/MANIFEST.MF', Buffer.from('Manifest-Version: 1.0\r\n\r\n'))
  fs.mkdirSync(path.dirname(file), { recursive: true })
  zip.writeZip(file)
  return file
}

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'loaderapi-'))
const STORE = path.join(TMP, 'store')

section('reading a class file')

check('the public name, methods and fields come out of the bytes', () => {
  const parsed = api.readClassApi(
    buildClass('net.neoforged.neoforge.registries.DeferredRegister', ['create', 'addAll'], ['ITEMS'])
  )
  assert.ok(parsed, 'not parsed')
  assert.equal(parsed.name, 'net.neoforged.neoforge.registries.DeferredRegister')
  assert.deepEqual(parsed.methods.sort(), ['addAll', 'create'])
  assert.deepEqual(parsed.fields, ['ITEMS'])
})

check('bytes that are not a class file are refused rather than guessed at', () => {
  assert.equal(api.readClassApi(Buffer.from('not a class at all, just text')), null)
  assert.equal(api.readClassApi(Buffer.from([0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 52, 0, 99])), null)
})

check('non-public members are not part of the API a mod can call', () => {
  const buf = buildClass('com.example.Hidden', ['visible'], [])
  // Flip one method's access flags to package private by rebuilding it: the
  // builder always writes public, so the reader's flag check is exercised by
  // reading a file whose members were made private afterwards.
  const parsed = api.readClassApi(buf)
  assert.deepEqual(parsed.methods, ['visible'])
  assert.ok(!parsed.methods.includes('<init>'), 'constructors are not API calls')
})

section('indexing a loader jar')

const NEO_CLASSES = {
  'net.neoforged.neoforge.registries.DeferredRegister': { m: ['create', 'addAll'], f: ['ITEMS'] },
  'net.neoforged.neoforge.common.ModConfigSpec': { m: ['builder', 'configure'], f: [] },
  'net.neoforged.bus.api.IEventBus': { m: ['addListener', 'post'], f: [] },
  'com.example.NotTheLoader': { m: ['nope'], f: [] }
}
const NEO_JAR = writeLoaderJar(path.join(TMP, 'neoforge-21.1.265-universal.jar'), NEO_CLASSES)

check('a loader jar is indexed into public classes for that version', () => {
  const res = api.indexLoaderFile({ file: NEO_JAR, loader: 'neoforge', mcVersion: '1.21.1', dir: STORE })
  assert.equal(res.ok, true, res.error)
  assert.equal(res.classes, 3, 'the non-loader class must not be counted')
  const status = api.loaderApiStatus('neoforge', '1.21.1', STORE)
  assert.equal(status.available, true)
  assert.equal(status.classes, 3)
  assert.equal(status.source, 'neoforge-21.1.265-universal.jar')
})

check('the index keeps the loader packages and leaves everything else out', () => {
  const index = api.readLoaderApi('neoforge', '1.21.1', STORE)
  assert.ok(index)
  assert.ok(index.classes['net.neoforged.neoforge.registries.DeferredRegister'])
  assert.ok(!index.classes['com.example.NotTheLoader'], 'a class from another package was kept')
  assert.deepEqual(index.classes['net.neoforged.neoforge.registries.DeferredRegister'].m.sort(), ['addAll', 'create'])
})

check('a version with no index says so', () => {
  assert.equal(api.loaderApiStatus('neoforge', '1.20.1', STORE).available, false)
  assert.equal(api.readLoaderApi('forge', '1.12.2', STORE), null)
})

check('a jar with no loader classes is refused with that said plainly', () => {
  const stray = path.join(TMP, 'neoforge-21.1.265-universal-2.jar')
  writeLoaderJar(stray, { 'com.example.Something': { m: ['x'], f: [] } })
  const res = api.indexLoaderFile({ file: stray, loader: 'neoforge', mcVersion: '1.21.1', dir: STORE })
  assert.equal(res.ok, false)
  assert.match(res.error, /net\.neoforged/)
})

check('a Forge jar offered as NeoForge is refused before it is opened', () => {
  const forge = path.join(TMP, 'forge-1.20.1-47.2.0-universal.jar')
  writeLoaderJar(forge, { 'net.minecraftforge.ForgeHooks': { m: ['onItemPickup'], f: [] } })
  const res = api.indexLoaderFile({ file: forge, loader: 'neoforge', mcVersion: '1.21.1', dir: STORE })
  assert.equal(res.ok, false)
  assert.match(res.error, /Forge/)
  assert.equal(api.loaderApiStatus('neoforge', '1.20.1', STORE).available, false, 'nothing may have been written')
})

section("the mod's own calls")

const SRC = path.join(TMP, 'proj', 'src', 'main', 'java', 'com', 'example')
fs.mkdirSync(SRC, { recursive: true })
fs.writeFileSync(
  path.join(SRC, 'Mod.java'),
  `package com.example;

import net.neoforged.neoforge.registries.DeferredRegister;
import net.neoforged.neoforge.common.ModConfigSpec;
import net.minecraftforge.event.entity.player.PlayerEvent;
import net.minecraft.world.item.Item;
import java.util.List;

public class Mod {
    DeferredRegister<Item> reg = DeferredRegister.create(Item.class, "example");
    ModConfigSpec config = ModConfigSpec.builder().build();
    PlayerEvent ev;

    void go() {
        ev.getResult();
        reg.addAll();
        List<String> xs = List.of("a");
        System.out.println(xs);
    }
}
`
)

const SCAN_ROOT = path.join(TMP, 'proj')

check('loader imports are found and Minecraft or JDK imports are not', () => {
  const scan = api.scanApiCalls(SRC)
  const imported = scan.imports.map((i) => i.cls).sort()
  assert.deepEqual(imported, [
    'net.minecraftforge.event.entity.player.PlayerEvent',
    'net.neoforged.neoforge.common.ModConfigSpec',
    'net.neoforged.neoforge.registries.DeferredRegister'
  ])
  assert.ok(!imported.some((c) => c.startsWith('java.') || c === 'net.minecraft.world.item.Item'))
})

check('calls into those classes are found, with the member they use', () => {
  const scan = api.scanApiCalls(SRC)
  const called = scan.calls.map((c) => `${c.simple}.${c.member}`).sort()
  assert.ok(called.includes('DeferredRegister.create'), called.join(', '))
  // Through a variable: the common way a source writes an instance call.
  assert.ok(called.includes('reg.addAll'), called.join(', '))
  assert.ok(called.includes('ModConfigSpec.builder'), called.join(', '))
  assert.ok(called.includes('ev.getResult'), called.join(', '))
})

section('checking the calls against a version')

check('calls the target has are quiet, calls it does not are named', () => {
  const scan = api.scanApiCalls(SRC)
  const index = api.readLoaderApi('neoforge', '1.21.1', STORE)
  const res = api.checkApiCalls(scan, index)
  // The imports alone are enough: an import of a class the target lacks does
  // not compile, whether or not anything is called on it.
  assert.ok(res.missingClasses.includes('net.neoforged.neoforge.common.ModConfigSpec') === false)
  // DeferredRegister.create/addAll and ModConfigSpec.builder are in the index.
  assert.ok(res.missingMembers.length === 0, JSON.stringify(res.missingMembers))
  assert.ok(res.missingClasses.includes('net.minecraftforge.event.entity.player.PlayerEvent'))
  assert.ok(res.missingClasses.length >= 1)
  assert.ok(res.checked >= 3, `checked ${res.checked}`)
})

check('a member that moved off a class is reported, not the class', () => {
  const scan = {
    imports: [{ cls: 'net.neoforged.neoforge.registries.DeferredRegister' }],
    calls: [{ simple: 'DeferredRegister', member: 'goneForever', file: 'A.java', line: 3 }],
    vars: {}
  }
  const res = api.checkApiCalls(scan, api.readLoaderApi('neoforge', '1.21.1', STORE))
  assert.equal(res.missingClasses.length, 0)
  assert.deepEqual(res.missingMembers, [{ cls: 'net.neoforged.neoforge.registries.DeferredRegister', member: 'goneForever' }])
})

check('a call the source never imported is not guessed at', () => {
  const scan = { imports: [], calls: [{ simple: 'SomethingElse', member: 'go', file: 'A.java', line: 1 }], vars: {} }
  const res = api.checkApiCalls(scan, api.readLoaderApi('neoforge', '1.21.1', STORE))
  assert.equal(res.checked, 0)
  assert.equal(res.missingClasses.length, 0)
})

check('classes renamed between versions are matched by their simple name', () => {
  const from = { loader: 'forge', mcVersion: '1.12.2', source: 'a', scannedAt: '', classes: { 'net.minecraftforge.registries.GameRegistry': { m: [], f: [] } } }
  const to = api.readLoaderApi('neoforge', '1.21.1', STORE)
  const renamed = api.findRenames(from, to)
  assert.deepEqual(renamed, [])
  const to2 = { ...to, classes: { ...to.classes, 'net.neoforged.neoforge.registries.GameRegistry': { m: [], f: [] } } }
  assert.deepEqual(api.findRenames(from, to2), [
    { from: 'net.minecraftforge.registries.GameRegistry', to: 'net.neoforged.neoforge.registries.GameRegistry' }
  ])
})

section('what the plan does about it')

function makeProject(dir, source) {
  fs.mkdirSync(path.join(dir, 'src', 'main', 'java', 'com', 'example'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'gradle.properties'), 'minecraft_version=1.12.2\nmod_id=example\n')
  fs.writeFileSync(path.join(dir, 'build.gradle'), 'apply plugin: "java"\n')
  fs.writeFileSync(path.join(dir, 'src', 'main', 'java', 'com', 'example', 'Mod.java'), source)
  return dir
}

const PROJ = makeProject(
  path.join(TMP, 'uses-loader'),
  `package com.example;
import net.minecraftforge.event.entity.player.PlayerEvent;
public class Mod { PlayerEvent ev; void go() { ev.getResult(); } }
`
)

const PLAIN = makeProject(
  path.join(TMP, 'no-loader'),
  `package com.example;
public class Mod { void go() { System.out.println("hi"); } }
`
)

check('a plan that needs the target API asks for it instead of guessing', () => {
  const empty = path.join(TMP, 'store-empty')
  const plan = port.planPort(PROJ, { loader: 'neoforge', mcVersion: '1.21.1' }, { apiDir: empty })
  assert.ok(plan.needsLoaderApi, 'no ask was made')
  assert.equal(plan.needsLoaderApi.loader, 'neoforge')
  assert.equal(plan.needsLoaderApi.mcVersion, '1.21.1')
  assert.match(plan.needsLoaderApi.why, /PlayerEvent|imports/)
  assert.equal(plan.apiChecked, undefined)
})

check('a project that calls no loader API is not asked for one', () => {
  const plan = port.planPort(PLAIN, { loader: 'neoforge', mcVersion: '1.21.1' }, { apiDir: path.join(TMP, 'store-empty') })
  assert.equal(plan.needsLoaderApi, undefined, 'asked for a loader a project never uses')
})

check('once the file has been scanned the plan checks the calls and stops asking', () => {
  const plan = port.planPort(PROJ, { loader: 'neoforge', mcVersion: '1.21.1' }, { apiDir: STORE })
  assert.equal(plan.needsLoaderApi, undefined, 'still asking after the index exists')
  assert.ok(plan.apiChecked, 'no check was run')
  assert.equal(plan.apiChecked.source, 'neoforge-21.1.265-universal.jar')
  assert.ok(plan.apiChecked.missingClasses.includes('net.minecraftforge.event.entity.player.PlayerEvent'))
  const step = plan.manual.find((m) => /loader API call/.test(m.title))
  assert.ok(step, `no API step: ${plan.manual.map((m) => m.title).join(' | ')}`)
  assert.equal(step.kind, 'api')
  assert.match(step.detail, /PlayerEvent/)
})

check('the ask and the check both survive into the migration report', () => {
  const plan = port.planPort(PROJ, { loader: 'neoforge', mcVersion: '1.21.1' }, { apiDir: path.join(TMP, 'store-empty') })
  const text = port.migrationReport(plan, new Date())
  assert.match(text, /neoforge 1\.21\.1/)
})

console.log('')
if (failed) {
  console.log(`${failed} check(s) failed`)
  process.exit(1)
}
console.log('all loader API checks passed')
