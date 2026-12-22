/**
 * Compact & Optimise — every mod in a pack, in one file.
 *
 * A pack with hundreds of mods is hundreds of files: slow to copy, easy to
 * lose one, and each carries bytes nothing reads (signatures, `__MACOSX`,
 * entries the author left stored instead of deflated). This turns the whole
 * `mods/` folder into a single jar that Forge and NeoForge still load, by the
 * loaders' own jar-in-jar mechanism:
 *
 *   META-INF/MANIFEST.MF
 *   META-INF/neoforge.mods.toml   ← so FML treats the container as a mod at all
 *   META-INF/mods.toml           ← the same for pre-split Forge
 *   META-INF/jarjar/metadata.json ← every nested jar, with its maven identity
 *   META-INF/jarjar/<mod>.jar     ← the optimised mods themselves
 *
 * The metadata format is NeoForged's, read from
 * `neoforged/JarJar` `MetadataIOHandler` and `Constants`:
 * `{"jars":[{"identifier":{group,artifact},"version":{range,artifactVersion},
 * "path","isObfuscated"}]}` at `META-INF/jarjar/metadata.json`. Getting a field
 * name wrong here does not fail loudly — FML logs and loads nothing, so the
 * pack silently has no mods.
 *
 * Two rules run the whole thing:
 *
 *   1. **Backup first.** Nothing is deleted until a copy of the pack exists.
 *   2. **Nothing is removed until the container verifies.** The originals are
 *      only deleted after every nested jar has been read back out of the
 *      container and opened.
 *
 * Jar-in-jar is Forge 1.18.2+ and NeoForge. A 1.2.5 or 1.7.10 pack has no
 * loader that reads it, so `jarJarSupported` says so before anything happens.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import AdmZip from 'adm-zip'
import { resolveModsDir } from './modpack'

/** The one file the pack's mods end up in. Sorted first, so it is obvious. */
export const CONTAINER_NAME = '000-compact.jar'
/** The container's own mod id — it has to be a mod for FML to read its metadata. */
export const CONTAINER_MOD_ID = 'packcompact'
export const NESTED_PREFIX = 'META-INF/jarjar/'
export const METADATA_PATH = 'META-INF/jarjar/metadata.json'
/** Our own record of what went in, so Restore puts the exact names back. */
export const MANIFEST_PATH = 'META-INF/compact.json'
const MODS_TOML = 'META-INF/mods.toml'
const NEOFORGE_MODS_TOML = 'META-INF/neoforge.mods.toml'
const JAR_EXT = /\.(jar|zip)$/i

/* ------------------------------------------------------------------ junk */

/**
 * Bytes that carry no behaviour. Dropping them is free space: a signature
 * file is already wrong the moment the jar is rewritten, and `__MACOSX` is
 * never read by anything on any platform.
 *
 * `module-info.class` is deliberately **not** here — a jar loaded as a
 * GAMELIBRARY can be reached through the module path, and removing it would
 * be a behaviour change in a feature whose whole contract is "nothing
 * changes but the packaging".
 */
const JUNK: RegExp[] = [
  /^__MACOSX\//i,
  /(^|\/)\.DS_Store$/i,
  /(^|\/)Thumbs\.db$/i,
  /(^|\/)\.git\//i,
  /(^|\/)\.github\//i,
  /^META-INF\/[^/]+\.(SF|RSA|DSA|EC)$/i,
  /^META-INF\/maven\//i,
  /^META-INF\/DEPENDENCIES$/i,
  /^META-INF\/INDEX\.LIST$/i,
  /(^|\/)\.idea\//i,
  /(^|\/)nbproject\//i
]

export function isJunkEntry(name: string): boolean {
  return JUNK.some((re) => re.test(name))
}

/* ------------------------------------------------------------- zip writer */

interface PreparedEntry {
  name: string
  method: 0 | 8
  crc: number
  /** Uncompressed size. */
  size: number
  /** Bytes to write: the compressed stream, or the raw data when stored. */
  data: Buffer
}

/**
 * CRC-32, as the zip format wants it.
 *
 * Written out rather than taken from `zlib.crc32` because that only exists on
 * Node 20.15+, and a wrong CRC produces a jar that opens in our own tests and
 * fails in the game — the worst place to discover a version assumption.
 */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(buf: Buffer): number {
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function dosDateTime(d: Date): { time: number; date: number } {
  const year = Math.max(1980, d.getFullYear())
  return {
    time: ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((d.getSeconds() / 2) & 0x1f),
    date: ((year - 1980) << 9) | (((d.getMonth() + 1) & 0x0f) << 5) | (d.getDate() & 0x1f)
  }
}

/**
 * Choose how each entry of an existing jar should be written out.
 *
 * An already-deflated entry keeps the author's compressed bytes: they are the
 * smallest thing we can be sure of, and re-running a compressor at a level we
 * pick can only make them bigger — measured, `ProjectRedBase` grew 0.9% when
 * every entry was recompressed. A **stored** entry is the opposite case: it is
 * sitting there uncompressed and deflating it is a pure win (485 such entries
 * across one pack, `NEIPlugins` alone 27% smaller).
 */
export function prepareEntries(zip: AdmZip): PreparedEntry[] {
  const out: PreparedEntry[] = []
  const seen = new Set<string>()
  for (const e of zip.getEntries()) {
    if (e.isDirectory) continue
    const name = e.entryName
    if (isJunkEntry(name)) continue
    // Duplicate names are invalid in a jar; the first copy is the one every
    // reader has already been using, so it is the one that stays.
    if (seen.has(name)) continue
    seen.add(name)

    const header = e.header
    const raw = e.getData()
    if (raw.length === 0) {
      out.push({ name, method: 0, crc: crc32(raw), size: 0, data: Buffer.alloc(0) })
      continue
    }
    if (header.method === 8 && header.size > 0) {
      const original = e.getCompressedData()
      if (original && original.length > 0) {
        out.push({ name, method: 8, crc: crc32(raw), size: raw.length, data: original })
        continue
      }
    }
    const deflated = zlib.deflateRawSync(raw, { level: 9 })
    if (deflated.length < raw.length) out.push({ name, method: 8, crc: crc32(raw), size: raw.length, data: deflated })
    else out.push({ name, method: 0, crc: crc32(raw), size: raw.length, data: raw })
  }
  return out
}

/** An entry we are creating from scratch — a nested jar, or our own metadata. */
export function freshEntry(name: string, data: Buffer, store = false): PreparedEntry {
  const crc = crc32(data)
  if (store || data.length === 0) return { name, method: 0, crc, size: data.length, data }
  const deflated = zlib.deflateRawSync(data, { level: 9 })
  if (deflated.length < data.length) return { name, method: 8, crc, size: data.length, data: deflated }
  return { name, method: 0, crc, size: data.length, data }
}

/**
 * Write a jar from prepared entries.
 *
 * Hand-rolled rather than delegated to adm-zip because adm-zip cannot take a
 * pre-compressed stream: it re-deflates everything at zlib's default level,
 * which is exactly the regression `prepareEntries` exists to avoid.
 */
export function buildZip(entries: PreparedEntry[]): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0

  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8')
    // Bit 11 marks the name as UTF-8; without it a mod called `é` reads back
    // as mojibake and the loader looks for a file that is not there.
    const flags = /^[\x20-\x7e]*$/.test(e.name) ? 0 : 0x800
    const { time, date } = dosDateTime(new Date())

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt16LE(e.method, 8)
    local.writeUInt16LE(time, 10)
    local.writeUInt16LE(date, 12)
    local.writeUInt32LE(e.crc, 14)
    local.writeUInt32LE(e.data.length, 18)
    local.writeUInt32LE(e.size, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    locals.push(local, name, e.data)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(flags, 8)
    central.writeUInt16LE(e.method, 10)
    central.writeUInt16LE(time, 12)
    central.writeUInt16LE(date, 14)
    central.writeUInt32LE(e.crc, 16)
    central.writeUInt32LE(e.data.length, 20)
    central.writeUInt32LE(e.size, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, name)

    offset += local.length + name.length + e.data.length
  }

  const centralDirectory = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralDirectory.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...locals, centralDirectory, eocd])
}

/* ------------------------------------------------------------- optimise */

export interface OptimiseResult {
  ok: boolean
  before: number
  after: number
  dropped: number
  recompressed: number
  error?: string
}

/** Recompress one mod: junk out, stored entries deflated, everything else kept. */
export function optimiseJar(srcPath: string, destPath: string): OptimiseResult {
  let zip: AdmZip
  try {
    zip = new AdmZip(srcPath)
  } catch {
    return { ok: false, before: 0, after: 0, dropped: 0, recompressed: 0, error: `${path.basename(srcPath)} could not be opened as a jar` }
  }
  const before = fs.statSync(srcPath).size
  const entries = zip.getEntries()
  const kept = prepareEntries(zip)
  const dropped = entries.filter((e) => !e.isDirectory).length - kept.length
  const recompressed = kept.filter((e) => e.method === 8).length
  try {
    fs.writeFileSync(destPath, buildZip(kept))
  } catch (err) {
    return { ok: false, before, after: 0, dropped, recompressed, error: (err as Error).message }
  }
  const after = fs.statSync(destPath).size
  // Round-trip before anyone depends on it: a jar that does not open back up
  // must never reach the pack.
  try {
    const check = new AdmZip(destPath)
    if (check.getEntries().filter((e) => !e.isDirectory).length !== kept.length) {
      return { ok: false, before, after, dropped, recompressed, error: `${path.basename(srcPath)} did not survive the rewrite` }
    }
  } catch (err) {
    return { ok: false, before, after, dropped, recompressed, error: `${path.basename(srcPath)} did not survive the rewrite: ${(err as Error).message}` }
  }
  return { ok: true, before, after, dropped, recompressed }
}

/* ------------------------------------------------------------ container */

export interface NestedJar {
  /** Original file name in the pack, e.g. `buildcraft-2.2.11.jar`. */
  file: string
  /** Where it lives inside the container. */
  path: string
  artifact: string
}

/** Maven artifact ids only accept `[a-zA-Z0-9._-]`; file names do not. */
function artifactFor(file: string): string {
  const base = path.basename(file).replace(JAR_EXT, '')
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return slug || 'mod'
}

/**
 * The metadata FML reads to find the jars inside.
 *
 * `range` — not `versionRange`: `ContainedVersionSerializer` looks up the
 * `range` key, and a metadata file written with the other name parses to a
 * null range and loads nothing.
 */
export function jarJarMetadata(nested: NestedJar[]): string {
  return `${JSON.stringify(
    {
      jars: nested.map((n) => ({
        identifier: { group: 'packed', artifact: n.artifact },
        // Any real FML version is >= 1, so this admits every loader while
        // still being a legal Maven range.
        version: { range: '[1,)', artifactVersion: '1.0.0' },
        path: n.path,
        isObfuscated: false
      }))
    },
    null,
    2
  )}\n`
}

/**
 * The container's own mod metadata.
 *
 * NeoForge reads `META-INF/neoforge.mods.toml` and nothing else
 * (`JarModsDotTomlModFileReader.MODS_TOML`); Forge reads `META-INF/mods.toml`.
 * Both are written, each loader taking the one it knows, so the same file
 * works on either.
 */
function modsToml(): string {
  return `modLoader="javafml"
loaderVersion="[1,)"
license="All Rights Reserved"

[[mods]]
modId="${CONTAINER_MOD_ID}"
version="1.0.0"
displayName="Packed Mods"
description='''Every mod in this pack, compressed into a single file by MC Forge Agent. Use Restore in the Update tab to unpack it again.'''
`
}

function manifest(): string {
  // 72-byte line limit is a hard jar rule; every line here is short.
  return 'Manifest-Version: 1.0\r\nCreated-By: MC Forge Agent\r\nImplementation-Version: 1.0.0\r\nFMLModType: MOD\r\n\r\n'
}

/** Read the container's own record of what was packed into it. */
export function readCompactManifest(jarPath: string): {
  files: string[]
  /** Byte-identical duplicates: dropped from the container, not forgotten. */
  dropped?: string[]
  createdAt?: string
  pack?: string
} | null {
  try {
    const entry = new AdmZip(jarPath).getEntry(MANIFEST_PATH)
    if (!entry) return null
    const parsed = JSON.parse(entry.getData().toString('utf8')) as { files?: string[]; dropped?: string[] }
    return {
      files: Array.isArray(parsed.files) ? parsed.files : [],
      dropped: Array.isArray(parsed.dropped) ? parsed.dropped : []
    }
  } catch {
    return null
  }
}

export interface VerifyResult {
  ok: boolean
  nested: number
  problems: string[]
}

/**
 * Read the container back and check it is what was promised.
 *
 * Every nested path named in the metadata has to exist, every one has to open
 * as a jar, and the mod metadata has to be there — otherwise FML would find a
 * file it cannot treat as a mod and quietly load nothing from it.
 */
export function verifyContainer(jarPath: string): VerifyResult {
  const problems: string[] = []
  let zip: AdmZip
  try {
    zip = new AdmZip(jarPath)
  } catch {
    return { ok: false, nested: 0, problems: [`${path.basename(jarPath)} could not be opened`] }
  }
  const has = (n: string): boolean => zip.getEntry(n) !== null

  if (!has(NEOFORGE_MODS_TOML) && !has(MODS_TOML)) problems.push('no neoforge.mods.toml or mods.toml — FML would not treat it as a mod')
  if (!has('META-INF/MANIFEST.MF')) problems.push('no manifest')

  const metaEntry = zip.getEntry(METADATA_PATH)
  if (!metaEntry) return { ok: false, nested: 0, problems: [...problems, 'no jarjar/metadata.json'] }

  let nested: NestedJar[]
  try {
    const parsed = JSON.parse(metaEntry.getData().toString('utf8')) as { jars?: NestedJar[] }
    nested = Array.isArray(parsed.jars) ? parsed.jars : []
  } catch (err) {
    return { ok: false, nested: 0, problems: [...problems, `metadata.json is not readable JSON: ${(err as Error).message}`] }
  }
  if (nested.length === 0) problems.push('metadata.json names no jars')

  const seenPaths = new Set<string>()
  const seenArtifacts = new Set<string>()
  for (const n of nested) {
    if (!n.path || !has(n.path)) problems.push(`metadata names ${n.path ?? '(no path)'}, which is not in the jar`)
    else if (seenPaths.has(n.path)) problems.push(`${n.path} is named twice`)
    else {
      seenPaths.add(n.path)
      const bytes = zip.readFile(n.path)
      if (!bytes) problems.push(`${n.path} could not be read out of the jar`)
      else {
        try {
          const inner = new AdmZip(bytes)
          if (inner.getEntries().filter((e) => !e.isDirectory).length === 0) problems.push(`${n.path} is empty`)
        } catch {
          problems.push(`${n.path} is not a readable jar`)
        }
      }
    }
    const id = n.artifact ? `${n.artifact}` : n.path
    if (seenArtifacts.has(id)) problems.push(`artifact ${id} is declared twice`)
    if (n.artifact) seenArtifacts.add(id)
  }

  const record = readCompactManifest(jarPath)
  if (!record) problems.push('no compact.json — Restore would not know the original file names')
  else if (record.files.length !== nested.length) problems.push(`compact.json lists ${record.files.length} files, metadata lists ${nested.length}`)

  return { ok: problems.length === 0, nested: nested.length, problems }
}

/* --------------------------------------------------------------- backup */

export interface BackupResult {
  ok: boolean
  dir?: string
  copied: number
  bytes: number
  error?: string
}

/**
 * A copy of the whole pack, taken before anything is touched.
 *
 * The pack's own `.backup-*` folders, `.ported` projects and `.git` are left
 * out: copying a backup inside itself is how a backup grows without bound.
 */
export function backupPack(root: string, reason: string): BackupResult {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const dest = path.join(root, `.backup-${stamp}`)
  const skip = (rel: string): boolean => {
    const top = rel.split(path.sep)[0]
    return top.startsWith('.backup-') || top === '.ported' || top === '.git'
  }
  let copied = 0
  let bytes = 0
  try {
    const walk = (dir: string, rel: string): void => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const childRel = rel ? path.join(rel, e.name) : e.name
        if (skip(childRel)) continue
        const from = path.join(dir, e.name)
        if (e.isDirectory()) {
          walk(from, childRel)
          continue
        }
        if (!e.isFile()) continue
        const to = path.join(dest, childRel)
        fs.mkdirSync(path.dirname(to), { recursive: true })
        fs.copyFileSync(from, to)
        copied++
        bytes += fs.statSync(to).size
      }
    }
    walk(root, '')
    fs.mkdirSync(dest, { recursive: true })
    fs.writeFileSync(
      path.join(dest, 'BACKUP.json'),
      `${JSON.stringify({ createdAt: new Date().toISOString(), pack: root, reason, files: copied, bytes }, null, 2)}\n`
    )
  } catch (err) {
    fs.rmSync(dest, { recursive: true, force: true })
    return { ok: false, copied: 0, bytes: 0, error: (err as Error).message }
  }
  return { ok: true, dir: dest, copied, bytes }
}

/** Every `.backup-*` folder in the pack, newest first. */
function listBackups(root: string): string[] {
  try {
    return fs
      .readdirSync(root, { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name.startsWith('.backup-'))
      .map((e) => e.name)
      .sort()
      .reverse()
      .map((name) => path.join(root, name))
  } catch {
    return []
  }
}

/* ------------------------------------------------------------- compacting */

/**
 * Jar-in-jar arrived with Forge 1.18.2 and is how NeoForge ships. Nothing
 * older reads `jarjar/metadata.json`, so compacting a 1.2.5 pack would leave
 * it with one file and no mods — the check exists to say that out loud before
 * the pack is changed rather than after it will not start.
 */
export function jarJarSupported(mcVersion?: string): boolean {
  if (!mcVersion) return false
  const parts = mcVersion.split('.').map((n) => Number.parseInt(n, 10))
  const [major = 0, minor = 0] = parts
  if (Number.isNaN(major)) return false
  if (major > 1) return true
  if (major === 1 && minor >= 18) return true
  if (major === 1 && minor === 18) return true
  return false
}

export interface CompactResult {
  ok: boolean
  error?: string
  /** Not a hard failure: the pack still works, it just cannot be loaded. */
  warning?: string
  backupDir?: string
  filesBefore?: number
  filesAfter?: number
  bytesBefore?: number
  bytesAfter?: number
  dropped?: number
  duplicates?: string[]
  nested?: number
  container?: string
}

/**
 * Back up the pack, optimise every mod, put them all in one file, verify it,
 * and only then remove the originals.
 *
 * The order is the feature: a crash at any point before the swap leaves the
 * pack exactly as it was, because nothing has been deleted yet.
 */
export function compactPack(opts: { packRoot: string; mcVersion?: string; onLine?: (line: string) => void }): CompactResult {
  const { packRoot } = opts
  const say = (s: string): void => opts.onLine?.(s)
  const modsDir = resolveModsDir(packRoot).dir
  const containerPath = path.join(modsDir, CONTAINER_NAME)

  if (fs.existsSync(containerPath)) {
    return { ok: false, error: `${CONTAINER_NAME} already exists — Restore it before compacting again.` }
  }

  const files: string[] = []
  const walk = (dir: string, depth: number, rel: string): void => {
    if (depth > 4) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const childRel = rel ? path.posix.join(rel, e.name) : e.name
      if (e.isDirectory()) {
        if (e.name === '.git' || e.name === '__MACOSX') continue
        walk(path.join(dir, e.name), depth + 1, childRel)
        continue
      }
      if (JAR_EXT.test(e.name)) files.push(childRel)
    }
  }
  walk(modsDir, 0, '')

  if (files.length === 0) return { ok: false, error: `No mod files in ${path.relative(packRoot, modsDir)}` }

  const warning = jarJarSupported(opts.mcVersion)
    ? undefined
    : `Jar-in-jar needs Forge 1.18.2 or NeoForge, and this pack is on ${opts.mcVersion ?? 'an unknown version'}. Compacting it will stop its current launcher from reading its mods.`

  say(`backing up the pack (${files.length} mod file(s))…`)
  const backup = backupPack(packRoot, 'compact')
  if (!backup.ok) return { ok: false, error: `Backup failed: ${backup.error} — nothing was changed.` }
  say(`backup: ${path.relative(packRoot, backup.dir ?? '')} (${backup.copied} files)`)

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'compact-'))
  try {
    const optimised: { file: string; tmp: string; bytes: Buffer; before: number; after: number }[] = []
    let dropped = 0
    for (const rel of files) {
      const src = path.join(modsDir, rel)
      const tmp = path.join(work, path.basename(rel))
      const res = optimiseJar(src, tmp)
      if (!res.ok) return { ok: false, error: res.error, backupDir: backup.dir }
      dropped += res.dropped
      optimised.push({ file: rel, tmp, bytes: fs.readFileSync(tmp), before: res.before, after: res.after })
      say(`  ${rel}: ${res.before} -> ${res.after} bytes (${res.dropped} junk entry/entries dropped)`)
    }

    // Byte-identical files are the same mod shipped twice. One copy is loaded
    // by the loader either way; two is a duplicate-mod-id waiting to happen.
    const byHash = new Map<string, number>()
    const duplicates: string[] = []
    const unique: typeof optimised = []
    for (const o of optimised) {
      const hash = crypto.createHash('sha256').update(o.bytes).digest('hex')
      if (byHash.has(hash)) duplicates.push(o.file)
      else {
        byHash.set(hash, unique.length)
        unique.push(o)
      }
    }
    if (duplicates.length) say(`  ${duplicates.length} duplicate file(s) dropped: ${duplicates.join(', ')}`)

    const nested: NestedJar[] = []
    const usedArtifacts = new Set<string>()
    const containerEntries: ReturnType<typeof freshEntry>[] = [freshEntry('META-INF/MANIFEST.MF', Buffer.from(manifest(), 'utf8'))]
    for (const o of unique) {
      let artifact = artifactFor(o.file)
      while (usedArtifacts.has(artifact)) artifact = `${artifact}-2`
      usedArtifacts.add(artifact)
      const inner = `${NESTED_PREFIX}${path.basename(o.file)}`
      nested.push({ file: o.file, path: inner, artifact })
      // Nested jars are already zip data: storing them costs no second
      // compression pass and never grows them.
      containerEntries.push(freshEntry(inner, o.bytes, true))
    }

    containerEntries.push(
      freshEntry(NEOFORGE_MODS_TOML, Buffer.from(modsToml(), 'utf8')),
      freshEntry(MODS_TOML, Buffer.from(modsToml(), 'utf8')),
      freshEntry(METADATA_PATH, Buffer.from(jarJarMetadata(nested), 'utf8')),
      freshEntry(
        MANIFEST_PATH,
        Buffer.from(
          `${JSON.stringify(
            {
              createdAt: new Date().toISOString(),
              pack: packRoot,
              mcVersion: opts.mcVersion ?? null,
              files: nested.map((n) => n.file),
              // Not packed twice — one copy loads either way — but named here
              // so Restore puts them back instead of losing them.
              dropped: duplicates
            },
            null,
            2
          )}\n`,
          'utf8'
        )
      )
    )

    const containerTmp = path.join(work, CONTAINER_NAME)
    fs.writeFileSync(containerTmp, buildZip(containerEntries))

    say(`verifying ${CONTAINER_NAME}…`)
    const verified = verifyContainer(containerTmp)
    if (!verified.ok) {
      return { ok: false, error: `The container did not verify, so the pack was left alone: ${verified.problems.join('; ')}`, backupDir: backup.dir }
    }

    // Everything the container holds has been read back and opened. Only now
    // are the loose files safe to remove.
    for (const o of optimised) fs.rmSync(path.join(modsDir, o.file), { force: true })
    fs.renameSync(containerTmp, containerPath)

    const bytesBefore = optimised.reduce((n, o) => n + o.before, 0)
    const bytesAfter = fs.statSync(containerPath).size
    return {
      ok: true,
      backupDir: backup.dir,
      filesBefore: files.length,
      filesAfter: 1,
      bytesBefore,
      bytesAfter,
      dropped,
      duplicates,
      nested: nested.length,
      container: containerPath,
      warning
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}

/* -------------------------------------------------------------- restore */

export interface RestoreResult {
  ok: boolean
  error?: string
  restored: number
  bytes: number
}

/** Put every mod back where it was and remove the container. */
export function restoreCompact(opts: { packRoot: string }): RestoreResult {
  const modsDir = resolveModsDir(opts.packRoot).dir
  const containerPath = path.join(modsDir, CONTAINER_NAME)
  if (!fs.existsSync(containerPath)) return { ok: false, error: `No ${CONTAINER_NAME} in ${path.relative(opts.packRoot, modsDir)}`, restored: 0, bytes: 0 }

  const verified = verifyContainer(containerPath)
  if (!verified.ok) return { ok: false, error: `The container is damaged: ${verified.problems.join('; ')}`, restored: 0, bytes: 0 }

  let zip: AdmZip
  try {
    zip = new AdmZip(containerPath)
  } catch (err) {
    return { ok: false, error: (err as Error).message, restored: 0, bytes: 0 }
  }
  const record = readCompactManifest(containerPath)
  const metaEntry = zip.getEntry(METADATA_PATH)
  const nested = metaEntry
    ? (JSON.parse(metaEntry.getData().toString('utf8')) as { jars?: NestedJar[] }).jars ?? []
    : []

  // The recorded names are what the pack had; the metadata paths are what the
  // container has. Pair them in order — compact writes them in the same order.
  const names = record?.files ?? nested.map((n) => path.basename(n.path))
  if (names.length !== nested.length) {
    return { ok: false, error: `The container records ${names.length} files but holds ${nested.length}`, restored: 0, bytes: 0 }
  }

  /*
   * Prefer the backup's copy of a file: that is the jar exactly as it was
   * before compaction, so Restore gives the pack back byte for byte instead of
   * a re-zipped version of it. The bytes inside the container are the fallback
   * for when the backup folder has been deleted — still the same entries and
   * the same contents, just optimised.
   */
  const backups = listBackups(opts.packRoot)
  const relInPack = (abs: string): string => path.relative(opts.packRoot, abs).split(path.sep).join('/')
  const findBackup = (abs: string): string | null => {
    const rel = relInPack(abs)
    for (const b of backups) {
      const p = path.join(b, rel)
      if (fs.existsSync(p)) return p
    }
    return null
  }

  // Duplicates were dropped rather than packed, so the container has no copy
  // of them: they exist only in a backup, and restoring without one would
  // quietly lose them.
  const dropped = record?.dropped ?? []
  const lost = dropped.filter((name) => !findBackup(path.join(modsDir, name)))
  if (lost.length) {
    return {
      ok: false,
      error: `${lost.join(', ')}: dropped when compacting and no .backup-* folder is left to restore them from`,
      restored: 0,
      bytes: 0
    }
  }

  let restored = 0
  let bytes = 0
  const write = (target: string, data: Buffer | null): string | null => {
    const from = findBackup(target)
    const body = from ? fs.readFileSync(from) : data
    if (!body) return `${path.basename(target)}: no copy in the backup and missing from the container`
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, body)
    restored++
    bytes += body.length
    return null
  }
  try {
    for (let i = 0; i < nested.length; i++) {
      const failed = write(path.join(modsDir, names[i]), zip.readFile(nested[i].path))
      if (failed) return { ok: false, error: failed, restored, bytes }
    }
    for (const name of dropped) {
      const failed = write(path.join(modsDir, name), null)
      if (failed) return { ok: false, error: failed, restored, bytes }
    }

    fs.rmSync(containerPath, { force: true })
  } catch (err) {
    return { ok: false, error: (err as Error).message, restored, bytes }
  }
  return { ok: true, restored, bytes }
}

/** Is this pack currently compacted? */
export function isCompacted(packRoot: string): { compacted: boolean; nested: number; container?: string } {
  try {
    const modsDir = resolveModsDir(packRoot).dir
    const containerPath = path.join(modsDir, CONTAINER_NAME)
    if (!fs.existsSync(containerPath)) return { compacted: false, nested: 0 }
    const v = verifyContainer(containerPath)
    return { compacted: true, nested: v.nested, container: containerPath }
  } catch {
    return { compacted: false, nested: 0 }
  }
}
