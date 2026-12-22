/**
 * The mod loader's API, for a specific Minecraft version — and the prompt that
 * gets it when we do not have it.
 *
 * A port that only knows "APIs change between versions" tells the user to go
 * and find out what broke. To say *which* calls broke, the tool has to know what
 * the loader actually exposes at the target version. Nobody can carry that table
 * in source: Forge, NeoForge and Fabric each publish dozens of builds a year.
 *
 * So the table is built on demand. When a plan needs it and there is no index
 * for the target, the plan comes back with `needsLoaderApi` and the Update tab
 * asks the user to pick the loader's own jar (or a maven zip of it) — one file,
 * scanned once, remembered under the app's data folder. Nothing is downloaded
 * behind the user's back, and a plan never waits on a download it was not asked
 * for.
 *
 * What "scanning their API calls" means, concretely:
 *
 *   1. read every `.class` under the loader's own packages out of the jar and
 *      keep the public classes, methods and fields — that is the API surface;
 *   2. read the mod's sources for the loader classes it imports and the members
 *      it calls on them;
 *   3. report the calls the target does not have.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { userDataDir } from '../config'
import type { Loader } from '../versions/catalog'

/**
 * Packages a loader owns. A mod's calls into the loader are all through these,
 * which is what makes a jar identifiable as belonging to one.
 */
export const LOADER_PACKAGES: Record<Loader, string[]> = {
  neoforge: ['net/neoforged/', 'net/minecraftforge/'],
  forge: ['net/minecraftforge/', 'cpw/mods/fml/'],
  fabric: ['net/fabricmc/']
}

/** The package that has to be there for the file to be that loader at all. */
const PRIMARY_PACKAGE: Record<Loader, string> = {
  neoforge: 'net/neoforged/',
  forge: 'net/minecraftforge/',
  fabric: 'net/fabricmc/'
}

/**
 * What a file is called, used to catch the obvious mistake of indexing a Forge
 * jar when NeoForge was asked for. Both ship `net/minecraftforge` classes, so
 * the package alone cannot tell them apart — the file name can.
 */
const FILE_HINTS: Record<Loader, RegExp> = {
  neoforge: /neoforge|neoforged/i,
  forge: /(^|[-_])forge[-_]|forge-/i,
  // Fabric's own jar is `fabric-loader-…` and fabric-api is `fabric-api-…`;
  // the package check below is what actually decides, this only helps word an
  // error when the file names the wrong loader outright.
  fabric: /fabric/i
}

export interface LoaderApiIndex {
  loader: Loader
  mcVersion: string
  /** File name the index was built from, so the UI can say where it came from. */
  source: string
  scannedAt: string
  /** Fully qualified class name → its public members. */
  classes: Record<string, { m: string[]; f: string[] }>
}

/* --------------------------------------------------------------- storage */

/** Where indexes live. Overridable so tests never write into a real profile. */
export function apiStoreDir(override?: string): string {
  if (override) return override
  try {
    return path.join(userDataDir(), 'loader-api')
  } catch {
    // Not running under Electron — the unit tests. Nothing is written here
    // unless a caller passes its own directory.
    return path.join(os.homedir(), '.mc-forge-agent', 'loader-api')
  }
}

export function loaderApiPath(loader: Loader, mcVersion: string, dir?: string): string {
  return path.join(apiStoreDir(dir), `${loader}-${mcVersion}.json`)
}

export interface LoaderApiStatus {
  available: boolean
  path?: string
  classes?: number
  source?: string
}

export function loaderApiStatus(loader: Loader, mcVersion: string, dir?: string): LoaderApiStatus {
  const file = loaderApiPath(loader, mcVersion, dir)
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as LoaderApiIndex
    const classes = Object.keys(parsed.classes ?? {}).length
    if (!classes) return { available: false, path: file }
    return { available: true, path: file, classes, source: parsed.source }
  } catch {
    return { available: false, path: file }
  }
}

export function readLoaderApi(loader: Loader, mcVersion: string, dir?: string): LoaderApiIndex | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(loaderApiPath(loader, mcVersion, dir), 'utf8')) as LoaderApiIndex
    return parsed && parsed.classes ? parsed : null
  } catch {
    return null
  }
}

/* --------------------------------------------------------- class reading */

export interface ClassApi {
  /** Dotted fully qualified name, e.g. `net.neoforged.neoforge.registries.DeferredRegister`. */
  name: string
  methods: string[]
  fields: string[]
}

/**
 * Public members of one `.class` file, read straight out of the class file.
 *
 * A loader jar has no source and no index file, so the class format is the only
 * description of the API that exists. This reads just enough of it: the
 * constant pool (so names can be resolved), the class name, and each field and
 * method's access flags and name. Descriptors and attributes are skipped — the
 * plan needs to know *whether a member exists*, not its signature, and keeping
 * signatures would make an index of a whole loader tens of megabytes.
 *
 * Synthetic and bridge members are left out: they are compiler artifacts a mod
 * never calls deliberately, and counting them would hide real removals.
 */
export function readClassApi(buf: Buffer): ClassApi | null {
  try {
    if (buf.length < 10 || buf.readUInt32BE(0) !== 0xcafebabe) return null
    let o = 8 // magic, minor, major
    const cpCount = buf.readUInt16BE(o)
    o += 2
    const utf8: string[] = []
    /** Pool index of a CONSTANT_Class → index of its UTF-8 name. */
    const classNames: number[] = []
    for (let i = 1; i < cpCount; i++) {
      const tag = buf[o]
      o += 1
      if (tag === 1) {
        const len = buf.readUInt16BE(o)
        o += 2
        utf8[i] = buf.toString('utf8', o, o + len)
        o += len
      } else if (tag === 7) {
        classNames[i] = buf.readUInt16BE(o)
        o += 2
      } else if (tag === 3 || tag === 4) o += 4
      else if (tag === 5 || tag === 6) {
        o += 8
        i++ // long and double take two pool slots
      } else if (tag === 8 || tag === 16 || tag === 19 || tag === 20) o += 2
      else if (tag === 9 || tag === 10 || tag === 11 || tag === 12 || tag === 17 || tag === 18) o += 4
      else if (tag === 15) o += 3
      else return null // a tag this reader does not know: refuse rather than drift
    }

    const u2 = (): number => {
      const v = buf.readUInt16BE(o)
      o += 2
      return v
    }
    const skipAttributes = (): void => {
      const n = u2()
      for (let i = 0; i < n; i++) {
        u2()
        const len = buf.readUInt32BE(o)
        o += 4 + len
      }
    }
    const readMembers = (): string[] => {
      const n = u2()
      const out: string[] = []
      for (let i = 0; i < n; i++) {
        const access = u2()
        const nameIndex = u2()
        u2() // descriptor
        skipAttributes()
        const ACC_PUBLIC = 0x0001
        const ACC_BRIDGE = 0x0040
        const ACC_SYNTHETIC = 0x1000
        if (!(access & ACC_PUBLIC) || access & ACC_BRIDGE || access & ACC_SYNTHETIC) continue
        const name = utf8[nameIndex]
        if (name && name !== '<init>' && name !== '<clinit>') out.push(name)
      }
      return out
    }

    u2() // class access flags
    const thisClass = u2()
    u2() // super class
    const interfaces = u2()
    o += interfaces * 2
    const fields = readMembers()
    const methods = readMembers()

    const nameIndex = classNames[thisClass]
    const raw = nameIndex != null ? utf8[nameIndex] : undefined
    if (!raw) return null
    return { name: raw.replace(/\//g, '.'), methods, fields }
  } catch {
    return null
  }
}

/* ------------------------------------------------------------- indexing */

export interface IndexResult {
  ok: boolean
  error?: string
  classes?: number
  path?: string
}

/**
 * Build (or rebuild) the API index for one loader build.
 *
 * `file` is whatever the user picked: a loader jar, a universal jar, or a zip
 * of a maven directory. It has to contain the loader's own packages — a random
 * jar with no `net/neoforged` in it is refused with that said plainly, because
 * an index built from the wrong file would make every call look missing.
 */
export function indexLoaderFile(opts: { file: string; loader: Loader; mcVersion: string; dir?: string }): IndexResult {
  const { file, loader, mcVersion } = opts
  if (!fs.existsSync(file)) return { ok: false, error: `There is no file at ${file}.` }
  if (!/\.(jar|zip)$/i.test(file)) return { ok: false, error: 'That is not a jar or zip file.' }

  const base = path.basename(file)
  // The name check runs first: a Forge jar would happily index as NeoForge,
  // because both ship `net.minecraftforge` classes, and then every NeoForge call
  // would be reported as present.
  if (loader === 'neoforge' && /(^|[-_])forge[-_]/i.test(base) && !FILE_HINTS.neoforge.test(base)) {
    return { ok: false, error: `${base} looks like a Forge file. NeoForge needs its own jar — pick the neoforge one.` }
  }
  if (loader === 'forge' && FILE_HINTS.neoforge.test(base)) {
    return { ok: false, error: `${base} looks like a NeoForge file. Pick the Forge jar instead.` }
  }
  let zip: AdmZip
  try {
    zip = new AdmZip(file)
  } catch (e) {
    return { ok: false, error: `${base} could not be opened as a zip: ${(e as Error).message}` }
  }

  const packages = LOADER_PACKAGES[loader]
  const classes: LoaderApiIndex['classes'] = {}
  let sawPrimary = false
  let scanned = 0
  const entries = zip.getEntries().filter((e) => !e.isDirectory && e.entryName.endsWith('.class'))
  for (const e of entries) {
    const rel = e.entryName.replace(/\\/g, '/')
    if (rel.startsWith('META-INF/versions/')) continue // a bundled JDK, not the API
    if (!packages.some((p) => rel.startsWith(p))) continue
    if (rel.startsWith(PRIMARY_PACKAGE[loader])) sawPrimary = true
    const parsed = readClassApi(e.getData())
    if (!parsed) continue
    classes[parsed.name] = { m: parsed.methods, f: parsed.fields }
    scanned++
    // A whole loader is tens of thousands of classes; the loader's own packages
    // are a few thousand, and reading them all is the point of the scan.
    if (scanned > 60000) break
  }

  if (!sawPrimary || Object.keys(classes).length === 0) {
    return {
      ok: false,
      error: `${base} has no ${PRIMARY_PACKAGE[loader].replace(/\/$/, '').replace(/\//g, '.')} classes in it, so it is not a ${loader} file.`
    }
  }

  const index: LoaderApiIndex = {
    loader,
    mcVersion,
    source: base,
    scannedAt: new Date().toISOString(),
    classes
  }
  const target = loaderApiPath(loader, mcVersion, opts.dir)
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, `${JSON.stringify(index)}\n`, 'utf8')
  } catch (e) {
    return { ok: false, error: `Could not save the index: ${(e as Error).message}` }
  }
  return { ok: true, classes: Object.keys(classes).length, path: target }
}

/* ------------------------------------------------------- the mod's calls */

export interface ApiCall {
  /** Simple name as written in the source, resolved later against the imports. */
  simple: string
  member?: string
  /** Fully qualified, when the source spelled it out. */
  fqn?: string
  file: string
  line: number
}

export interface ApiScan {
  /** Loader classes the sources import by name. */
  imports: { cls: string; wildcard?: boolean; member?: string }[]
  /** Every `.method(` and `.FIELD` occurrence, resolved later. */
  calls: ApiCall[]
  /** Local variable name → the simple name of its loader type. */
  vars: Record<string, string>
}

const LOADER_IMPORT = /^\s*import\s+(static\s+)?([\w.]+(?:\.\*)?)\s*;/
const isLoaderPackage = (fqn: string): boolean => {
  const dotted = fqn.replace(/\//g, '.')
  return Object.values(LOADER_PACKAGES)
    .flat()
    .some((p) => dotted.startsWith(p.replace(/\//g, '.')))
}

/**
 * Which loader APIs the mod's own sources call.
 *
 * Only the loader's packages count: calls into Minecraft itself are a mappings
 * problem, already covered by the version notes, and would drown the list. What
 * is wanted here is the integration surface — the event handlers, registry calls
 * and hooks that a loader change actually touches.
 *
 * Calls are found two ways, because sources write them two ways: by type
 * (`DeferredRegister.create(`) and through a variable (`ev.getResult()`, where
 * `ev` is declared as a loader type). The second is the common case, so the
 * declarations that bind a variable to a loader type are collected alongside.
 */
export function scanApiCalls(sourceRoot: string): ApiScan {
  const imports: ApiScan['imports'] = []
  const calls: ApiCall[] = []
  const vars: Record<string, string> = {}
  /** Simple names of the loader types imported so far, so only those bind. */
  const loaderTypes = new Set<string>()
  let files = 0

  const walk = (dir: string): void => {
    if (files > 3000) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (e.name === 'build' || e.name === 'out' || e.name === '.gradle') continue
        walk(p)
        continue
      }
      if (!e.name.endsWith('.java')) continue
      files++
      let text: string
      try {
        text = fs.readFileSync(p, 'utf8')
      } catch {
        continue
      }
      const rel = path.relative(sourceRoot, p).split(path.sep).join('/')
      const lines = text.split(/\r?\n/)
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]
        const imp = LOADER_IMPORT.exec(line)
        if (imp) {
          const fqn = imp[2]
          if (!isLoaderPackage(fqn)) continue
          if (imp[1]) {
            // `import static net.minecraftforge...Class.member;`
            const cut = fqn.lastIndexOf('.')
            const cls = fqn.slice(0, cut)
            const member = fqn.slice(cut + 1)
            if (member !== '*') imports.push({ cls, member })
            else imports.push({ cls, wildcard: true })
          } else if (fqn.endsWith('.*')) {
            imports.push({ cls: fqn.slice(0, -2), wildcard: true })
          } else {
            imports.push({ cls: fqn })
          }
          const simple = fqn.slice(fqn.lastIndexOf('.') + 1)
          if (simple !== '*') loaderTypes.add(simple)
          continue
        }

        // `PlayerEvent ev;` / `DeferredRegister<Item> reg = …` — only a loader
        // type is recorded, so `List<String> xs` never becomes a candidate.
        for (const m of line.matchAll(/\b([A-Z]\w*)(?:\s*<[^;=]*>)?\s+([a-zA-Z_$][\w$]*)\s*[=;]/g)) {
          if (loaderTypes.has(m[1])) vars[m[2]] = m[1]
        }

        // `net.minecraftforge.foo.Bar.baz(` written out in full.
        for (const m of line.matchAll(/\b(net\.(?:minecraftforge|neoforged|fabricmc)|cpw\.mods\.fml)(?:\.[\w]+)+\.[A-Z]\w*/g)) {
          const fqn = m[0]
          const at = fqn.lastIndexOf('.')
          calls.push({ simple: '', fqn: fqn.slice(0, at), member: fqn.slice(at + 1), file: rel, line: i + 1 })
        }

        // `DeferredRegister.create(`, `ev.getResult()`. The type or variable on
        // the left is resolved later; a member starting with a capital is a
        // nested type being instantiated (`ModConfigSpec.Builder()`), not a call.
        for (const m of line.matchAll(/\b([A-Za-z_$][\w$]*)\s*\.\s*([a-z]\w*)\s*\(/g)) {
          calls.push({ simple: m[1], member: m[2], file: rel, line: i + 1 })
        }
        // `DeferredRegister.ITEMS` — the constants a mod reads off a class.
        for (const m of line.matchAll(/\b([A-Za-z_$][\w$]*)\s*\.\s*([A-Z][A-Z0-9_]{2,})\b/g)) {
          calls.push({ simple: m[1], member: m[2], file: rel, line: i + 1 })
        }
      }
    }
  }
  walk(sourceRoot)
  return { imports, calls, vars }
}

/** What checking the mod's calls against one loader build produced. */
export interface LoaderApiFindings {
  /** File the index was built from, so the UI can say where the answer came from. */
  source: string
  /** Public classes in the target's index. */
  classes: number
  /** How many of the mod's loader references could be resolved against it. */
  checked: number
  missingClasses: string[]
  missingMembers: { cls: string; member: string }[]
  /** Classes the source loader had that the target does not, matched by simple name. */
  renamed: { from: string; to: string }[]
}

export interface ApiCheck {
  /** How many of the mod's loader references were resolved against the index. */
  checked: number
  missingClasses: string[]
  missingMembers: { cls: string; member: string }[]
}

/**
 * Which of those references the target loader does not have.
 *
 * An imported class the target does not contain is the interesting answer: an
 * import of a missing class is a compile error, and that class is an
 * integration point to rewrite rather than rename. A member missing from a
 * class that exists is the smaller case — a method renamed or dropped between
 * versions.
 */
export function checkApiCalls(scan: ApiScan, index: LoaderApiIndex): ApiCheck {
  const bySimple = new Map<string, string[]>()
  for (const i of scan.imports) {
    const simple = i.cls.slice(i.cls.lastIndexOf('.') + 1)
    const list = bySimple.get(simple) ?? []
    list.push(i.cls)
    bySimple.set(simple, list)
  }
  const known = new Set(Object.keys(index.classes))
  const missingClasses = new Set<string>()
  const missingMembers = new Map<string, { cls: string; member: string }>()
  let checked = 0

  // An import of a class the target does not have is a compile error whether or
  // not anything is called on it, so the imports count on their own.
  for (const i of scan.imports) {
    if (i.wildcard) continue
    checked++
    if (!known.has(i.cls)) missingClasses.add(i.cls)
  }

  // Tolerated rather than required: a caller that only has imports and calls
  // (a synthetic scan, or one built before variables were tracked) still works.
  const vars = scan.vars ?? {}
  const resolve = (c: ApiCall): string | null => {
    if (c.fqn) return c.fqn
    const direct = bySimple.get(c.simple)
    const viaVar = vars[c.simple] ? bySimple.get(vars[c.simple]) : undefined
    const candidates = direct ?? viaVar
    if (!candidates || candidates.length === 0) return null
    // With one import the answer is unambiguous; with several, prefer the one
    // the target actually knows, and otherwise take the first — reporting a
    // possible miss is better than silently checking nothing.
    return candidates.find((cand) => known.has(cand)) ?? candidates[0]
  }

  for (const c of scan.calls) {
    const cls = resolve(c)
    if (!cls) continue
    checked++
    const entry = index.classes[cls]
    if (!entry) {
      missingClasses.add(cls)
      continue
    }
    if (!c.member) continue
    if (entry.m.includes(c.member) || entry.f.includes(c.member)) continue
    missingMembers.set(`${cls}.${c.member}`, { cls, member: c.member })
  }

  return {
    checked,
    missingClasses: [...missingClasses].sort(),
    missingMembers: [...missingMembers.values()].sort((a, b) => `${a.cls}.${a.member}`.localeCompare(`${b.cls}.${b.member}`))
  }
}

/** Classes in one index that the other lacks, matched by simple name. */
export function findRenames(from: LoaderApiIndex | null, to: LoaderApiIndex): { from: string; to: string }[] {
  if (!from) return []
  const targetBySimple = new Map<string, string[]>()
  for (const name of Object.keys(to.classes)) {
    const simple = name.slice(name.lastIndexOf('.') + 1)
    const list = targetBySimple.get(simple) ?? []
    list.push(name)
    targetBySimple.set(simple, list)
  }
  const out: { from: string; to: string }[] = []
  for (const name of Object.keys(from.classes)) {
    if (to.classes[name]) continue
    const simple = name.slice(name.lastIndexOf('.') + 1)
    const hit = targetBySimple.get(simple)
    if (hit?.length === 1 && hit[0] !== name) out.push({ from: name, to: hit[0] })
  }
  return out.sort((a, b) => a.from.localeCompare(b.from)).slice(0, 40)
}
