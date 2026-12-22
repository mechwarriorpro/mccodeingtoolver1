/**
 * Updating a mod from its jar, not from its project folder.
 *
 * Plenty of mods only exist as a built jar — a release download, a pack's
 * `mods/` folder, a file someone handed you. The Update tab used to accept
 * only a project folder, so those jars had nowhere to go.
 *
 * The flow here reuses the project port instead of inventing a second one:
 *
 *   1. `detectJarProject` reads the jar's own metadata (the same files the
 *      loader reads) and returns a `DetectedProject` with `sourceKind: 'jar'`,
 *      so the UI can show what the jar is before anything happens to it.
 *   2. `prepareJarProject` decompiles the jar with Vineflower into a staging
 *      project under the app's user-data folder, extracts its resources, and
 *      writes the `gradle.properties` / build stub that `detectProject`
 *      understands. From there `planPort` and `convertProject` work unchanged.
 *   3. The staging folder is cached by jar path + size + mtime + the version
 *      the jar was built for, so planning and then converting do not decompile
 *      twice, and a corrected version does not reuse the old answer.
 *   4. A jar that declares no Minecraft version cannot be compared against a
 *      target, and the person holding it is the only one who knows. The version
 *      they type is written into the staging project and remembered with it.
 *
 * The jar itself is never modified. Decompiled code is not the original
 * source — names may be renamed and comments are gone — and the staging
 * project says so in `JAR-PORT.md`, so nobody mistakes it for the author's
 * own tree.
 */

import AdmZip from 'adm-zip'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { userDataDir } from '../config'
import { decompileJar } from '../github/references'
import { inferGroup } from './fork'
import { inferFromFileName, readModJar } from './modpack'
import { detectProject, type DetectedProject } from './port'
import { resolveEra, javaForVersion } from '../versions/eras'
import type { Loader } from '../versions/catalog'

/** True when `p` names an existing regular file with a `.jar` extension. */
export function isJarPath(p: string): boolean {
  /*
   * `.zip` as well as `.jar`. They are the same archive, and a 1.2.5 Technic
   * pack ships 28 of its 31 mods as `.zip` — refusing them made every mod in
   * such a pack unportable with "That is not a jar file".
   */
  if (!p || !/\.(jar|zip)$/i.test(p)) return false
  try {
    return fs.statSync(p).isFile()
  } catch {
    return false
  }
}

/**
 * Turn a Minecraft version range into the version it starts at.
 *
 * Jars rarely declare a single version: NeoForge writes `[1.20.1,1.21)`,
 * Fabric writes `>=1.21`, old Forge writes `[1.12.2,1.13)`. The port needs
 * one version to compare against, and the low end of the range is the honest
 * answer — it is the oldest game the jar claims to run on.
 */
export function normalizeMcVersion(raw: string | undefined | null): string | null {
  if (!raw) return null
  const text = String(raw).trim()
  if (!text) return null
  // Maven range: take the low bound, dropping a leading `[`/`(` and any
  // comparator characters (`>=`, `^`, `~`) that precede it.
  const range = text.match(/[\[(]?\s*[>=^~]*\s*(\d+(?:\.\d+)*)/)
  if (!range) return null
  return range[1]
}

/**
 * Make a mod id valid for the loaders that will read it.
 *
 * A real mod id never contains a dash — loaders require `[a-z0-9_]` — but an id
 * *guessed from a file name* does (`icbm-classic`). Writing that into the
 * staging project would carry an invalid id into the new project, where it
 * would break both the build and every existing world/config.
 */
export function validModId(raw: string): string {
  const id = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48)
  return /^[a-z]/.test(id) ? id : `mod_${id}`.slice(0, 48)
}

/** Sanitise a mod id / file stem into a folder-safe slug. */
function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return slug || 'mod'
}

/**
 * Read what a jar is, without decompiling it.
 *
 * Metadata first (the loader's own files), file name second — a jar with no
 * readable metadata is still evidence, but it is labelled as a guess in
 * `evidence` rather than presented as fact.
 */
export function detectJarProject(jarPath: string): DetectedProject {
  const stat = fs.statSync(jarPath)
  const file = path.basename(jarPath)
  const evidence: string[] = [`jar: ${file}`]
  const mod = readModJar(jarPath)

  let modId = mod.modId ?? null
  let modName = mod.name ?? null
  let version = mod.version ?? null
  // Quilt jars carry fabric.mod.json, and the port only generates Fabric, so a
  // Quilt mod is reported as a Fabric one rather than as something unportable.
  const loader: Loader | 'unknown' =
    mod.loader === 'unknown' ? 'unknown' : mod.loader === 'quilt' ? 'fabric' : mod.loader

  const mcDep = mod.depends.find((d) => d.modId === 'minecraft')
  let mcVersion = normalizeMcVersion(mcDep?.versionRange)
  if (mcVersion) evidence.push(`jar metadata: minecraft ${mcDep?.versionRange ?? mcVersion}`)

  if (!modId || !mcVersion || loader === 'unknown') {
    const guess = inferFromFileName(file)
    if (guess) {
      if (!modId && guess.modId) {
        modId = guess.modId
        evidence.push(`file name guess: mod id ${guess.modId} (not in jar metadata)`)
      }
      if (!mcVersion && guess.mcVersion) {
        mcVersion = normalizeMcVersion(guess.mcVersion)
        if (mcVersion) evidence.push(`file name guess: minecraft ${mcVersion} (not in jar metadata)`)
      }
      if (!version && guess.version) version = guess.version
    }
  }
  if (modId) evidence.push(`modId=${modId}`)
  if (version) evidence.push(`version=${version}`)
  if (loader !== 'unknown') evidence.push(`loader: ${loader}`)
  if (mod.unreadable) evidence.push('jar metadata could not be read; identity is from the file name')

  const layout: DetectedProject['layout'] =
    loader === 'neoforge' ? 'neoforge' : loader === 'fabric' ? 'fabric' : loader === 'forge' ? 'forge-gradle' : 'unknown'

  const era = mcVersion && loader !== 'unknown' ? resolveEra(loader, mcVersion) : null
  const expectedJava = era && mcVersion ? javaForVersion(loader as Loader, mcVersion, era) : 8

  // Old Forge jars carry mcmod.info instead of mods.toml.
  let legacyFiles: string[] = []
  try {
    const zip = new AdmZip(jarPath)
    if (zip.getEntry('mcmod.info')) legacyFiles = ['mcmod.info']
  } catch {
    /* unreadable zip: readModJar already reported it */
  }

  return {
    dir: jarPath,
    mcVersion,
    loader,
    layout,
    sourceRoot: 'src/main/java',
    modId,
    modName,
    group: null,
    version,
    evidence,
    hasBuildScript: false,
    legacyFiles,
    declaredJava: null,
    expectedJava,
    midUpgrade: false,
    sourceKind: 'jar',
    jarPath,
    jarFile: file,
    jarSize: stat.size
  }
}

/** How many `.class` entries a jar holds, or -1 when it cannot be opened. */
export function countJarClasses(jarPath: string): number {
  try {
    const zip = new AdmZip(jarPath)
    return zip.getEntries().filter((e) => e.entryName.endsWith('.class')).length
  } catch {
    return -1
  }
}

/**
 * Extract the jar's resources (assets, data, lang, mixins, …) into a
 * `src/main/resources` tree. Classes, signatures and loader metadata are
 * skipped: the classes become sources via decompilation, and the metadata is
 * regenerated for the target loader.
 */
export function extractJarResources(jarPath: string, destDir: string): number {
  let zip: AdmZip
  try {
    zip = new AdmZip(jarPath)
  } catch {
    return 0
  }
  let copied = 0
  for (const entry of zip.getEntries()) {
    const name = entry.entryName.replace(/\\/g, '/')
    if (entry.isDirectory) continue
    if (/\.class$/i.test(name)) continue
    // `META-INF/services/*` is a ServiceLoader registration, not metadata: a mod
    // that ships one stops working entirely without it, so it is carried even
    // though everything else under META-INF is regenerated.
    const serviceFile = /^META-INF\/services\/[^/]+$/i.test(name)
    if (/^META-INF\//i.test(name) && !serviceFile) continue
    if (/\.(SF|RSA|DSA)$/i.test(name)) continue
    if (/\.kotlin_module$/i.test(name)) continue
    if (/(^|\/)(fabric\.mod\.json|mods\.toml|neoforge\.mods\.toml|mcmod\.info|pack\.mcmeta)$/i.test(name)) continue
    const isResource =
      serviceFile ||
      name.startsWith('assets/') ||
      name.startsWith('data/') ||
      /\.(json|lang|mcmeta|accesswidener|accessWidener|mixins?\.json|refmap\.json|toml|properties|txt|md|png|ogg|wav|mp3|ttf|bin|nbt|dat)$/i.test(name)
    if (!isResource) continue
    if (entry.header.size > 8 * 1024 * 1024) continue
    const dest = path.join(destDir, name)
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      fs.writeFileSync(dest, entry.getData())
      copied++
    } catch {
      /* one unreadable entry should not lose the rest */
    }
  }
  return copied
}

/**
 * Move the decompiler's stray resource copies out of the source tree.
 *
 * Vineflower writes a jar's non-class entries next to the `.java` files it
 * emits, so a freshly staged project has textures, models and `mcmod.info`
 * sitting inside `src/main/java`. Gradle packs `src/main/resources` and only
 * that, so anything left behind survives the port and then quietly vanishes
 * from the mod the port builds — the asset is "carried across" on every count
 * and still missing from the jar.
 *
 * It moves rather than deletes. A file the extractor deliberately skipped
 * (signatures, legacy metadata) is only removed when the destination already
 * holds it, so this cannot lose a file that nothing else has a copy of.
 * Empty folders the walk leaves behind are pruned, because a source tree full
 * of `assets/` with nothing in it reads like data loss.
 */
export function tidyStagedSources(javaRoot: string, resourcesRoot: string): { moved: number; removed: number } {
  let moved = 0
  let removed = 0
  const walk = (rel: string): void => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(path.join(javaRoot, rel), { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const childRel = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) {
        walk(childRel)
        continue
      }
      if (!e.isFile() || childRel.endsWith('.java')) continue
      const src = path.join(javaRoot, childRel)
      const dst = path.join(resourcesRoot, childRel)
      if (fs.existsSync(dst)) {
        fs.rmSync(src, { force: true })
        removed++
        continue
      }
      try {
        fs.mkdirSync(path.dirname(dst), { recursive: true })
        fs.renameSync(src, dst)
        moved++
      } catch {
        /* an unreadable file stays where it was rather than being lost */
      }
    }
  }
  const prune = (rel: string): void => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(path.join(javaRoot, rel), { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (e.isDirectory()) prune(rel ? `${rel}/${e.name}` : e.name)
    }
    if (!rel) return
    try {
      fs.rmdirSync(path.join(javaRoot, rel))
    } catch {
      /* not empty — it still has sources in it */
    }
  }
  walk('')
  prune('')
  return { moved, removed }
}

/**
 * Deterministic staging folder for one jar build.
 *
 * `mcVersion` is part of the key because it changes what the staging project
 * declares: the same jar answered with a different "which version was this
 * built for" is a different port, and reusing the folder would silently keep
 * the old answer.
 */
export function jarStagingDir(jarPath: string, mcVersion?: string): string {
  const stat = fs.statSync(jarPath)
  const hash = crypto
    .createHash('sha256')
    .update(`${path.resolve(jarPath)}|${stat.size}|${stat.mtimeMs}|${mcVersion ?? ''}`)
    .digest('hex')
    .slice(0, 12)
  const detected = detectJarProject(jarPath)
  const slug = slugify(detected.modId ?? path.basename(jarPath, '.jar'))
  return path.join(stagingRoot(), `${slug}-${hash}`)
}

/**
 * Keep the staging folder from growing without limit.
 *
 * Each decompiled mod is tens of megabytes, and the cache is keyed by jar path,
 * size, mtime and version — so every rebuild of a jar, or a corrected source
 * version, leaves a new folder behind. The newest few are kept (a plan followed
 * by a convert still needs its folder); older ones are decompiled again if
 * someone comes back to them, which is slow but correct.
 */
/** Where decompiled jars are staged. Shared with the tests. */
export function stagingRoot(): string {
  return path.join(userDataDir(), 'jar-ports')
}

export function pruneStaging(keep = 6, except?: string): void {
  const root = stagingRoot()
  let entries: string[]
  try {
    entries = fs.readdirSync(root)
  } catch {
    return
  }
  const dirs: { dir: string; mtime: number }[] = []
  for (const name of entries) {
    const dir = path.join(root, name)
    try {
      const stat = fs.statSync(dir)
      if (!stat.isDirectory()) continue
      if (except && path.resolve(dir) === path.resolve(except)) continue
      dirs.push({ dir, mtime: stat.mtimeMs })
    } catch {
      /* vanished between readdir and stat */
    }
  }
  dirs.sort((a, b) => b.mtime - a.mtime)
  for (const stale of dirs.slice(Math.max(0, keep - (except ? 1 : 0)))) {
    try {
      fs.rmSync(stale.dir, { recursive: true, force: true })
    } catch {
      /* a locked folder is left for next time rather than failing the port */
    }
  }
}

export interface PrepareJarResult {
  ok: boolean
  error?: string
  /** Staging project folder to hand to `planPort` / `convertProject`. */
  dir?: string
  project?: DetectedProject
  javaFiles?: number
  resources?: number
  /** True when a previous decompile of this exact jar was reused. */
  reused?: boolean
}

interface JarPortMarker {
  jarPath: string
  jarFile?: string
  size: number
  mtimeMs: number
  modId: string | null
  javaFiles: number
  resources: number
  /** The Minecraft version the staging project declares. */
  mcVersion: string
}

function readMarker(dir: string): JarPortMarker | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, '.jarport.json'), 'utf8')) as JarPortMarker
  } catch {
    return null
  }
}

/**
 * Is `dir` a staging project built from a jar?
 *
 * `planPort` re-detects the folder it is handed, so once the port runs on the
 * staging project the jar identity would otherwise be lost — the plan would
 * describe an anonymous project and the UI would stop saying the code came from
 * a jar. The marker file is what keeps that true.
 */
export function isStagingProject(dir: string): boolean {
  try {
    return fs.statSync(path.join(dir, '.jarport.json')).isFile()
  } catch {
    return false
  }
}

/** The jar a staging project was built from, or null for a real project. */
export function stagingOrigin(dir: string): { jarPath: string; jarFile: string; jarSize: number } | null {
  const marker = readMarker(dir)
  if (!marker || !marker.jarPath) return null
  return {
    jarPath: marker.jarPath,
    jarFile: marker.jarFile ?? path.basename(marker.jarPath),
    jarSize: marker.size
  }
}

function countJavaFiles(dir: string): number {
  let count = 0
  const walk = (rel: string): void => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const child = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) walk(child)
      else if (e.name.endsWith('.java')) count++
    }
  }
  walk('')
  return count
}

/**
 * Decompile a jar into a staging project the port can work from.
 *
 * Async because decompilation runs Vineflower on a JVM (and may download it
 * the first time). Never throws: failures come back as `{ ok: false, error }`
 * so the Update tab can show them in place.
 */
export async function prepareJarProject(
  jarPath: string,
  opts: {
    javaPath?: string
    decompilerJar?: string
    onLine?: (line: string) => void
    /**
     * The Minecraft version the jar was built for, when the user had to supply
     * it. A jar that declares no version cannot be compared against a target,
     * and the only person who knows is the one holding it.
     */
    mcVersion?: string
  } = {}
): Promise<PrepareJarResult> {
  if (!isJarPath(jarPath)) {
    return { ok: false, error: `That is not a jar file: ${jarPath}` }
  }
  const classes = countJarClasses(jarPath)
  if (classes < 0) {
    return { ok: false, error: 'That file could not be opened as a jar. It may be corrupt or not a zip at all.' }
  }
  if (classes === 0) {
    return { ok: false, error: 'That jar contains no classes, so there is no mod code to update. A resource-only jar cannot be ported this way.' }
  }

  const detected = detectJarProject(jarPath)
  const suppliedMc = opts.mcVersion ? normalizeMcVersion(opts.mcVersion) : null
  if (suppliedMc) {
    detected.mcVersion = suppliedMc
    detected.evidence = [...detected.evidence.filter((e) => !/minecraft/i.test(e)), `minecraft ${suppliedMc} (entered by you)`]
  }
  const stat = fs.statSync(jarPath)
  const staging = jarStagingDir(jarPath, suppliedMc ?? undefined)
  const javaRoot = path.join(staging, 'src', 'main', 'java')
  const resourcesRoot = path.join(staging, 'src', 'main', 'resources')

  // Reuse a previous decompile of this exact jar: planning and converting
  // both prepare, and decompiling twice would waste a minute each time.
  const marker = readMarker(staging)
  if (
    marker &&
    marker.jarPath === path.resolve(jarPath) &&
    marker.size === stat.size &&
    marker.mtimeMs === stat.mtimeMs &&
    marker.mcVersion === (suppliedMc ?? detected.mcVersion ?? '') &&
    countJavaFiles(javaRoot) > 0
  ) {
    // A staging folder from before this tidy existed still has the
    // decompiler's copies in the source tree; run it so reuse is not a
    // way to keep the old layout. It finds nothing on a folder already
    // tidied, so calling it every time costs one walk.
    tidyStagedSources(javaRoot, resourcesRoot)
    return { ok: true, dir: staging, project: detectProject(staging), javaFiles: marker.javaFiles, resources: marker.resources, reused: true }
  }

  fs.rmSync(staging, { recursive: true, force: true })
  fs.mkdirSync(javaRoot, { recursive: true })
  fs.mkdirSync(resourcesRoot, { recursive: true })

  const job = await decompileJar(jarPath, javaRoot, {
    javaPath: opts.javaPath,
    decompilerJar: opts.decompilerJar,
    onLine: opts.onLine
  })
  if (!job.ok) {
    return { ok: false, error: `Could not decompile ${path.basename(jarPath)}: ${job.error ?? 'the decompiler produced nothing'}` }
  }
  const javaFiles = job.javaFiles ?? countJavaFiles(javaRoot)
  if (!javaFiles) {
    return { ok: false, error: `Decompiling ${path.basename(jarPath)} produced no Java files. The jar may be obfuscated or contain no readable classes.` }
  }

  const resources = extractJarResources(jarPath, resourcesRoot)
  // The decompiler's own copies of the jar's resources are still sitting in
  // the source tree at this point; put them where the build reads from.
  tidyStagedSources(javaRoot, resourcesRoot)

  const modId = validModId(detected.modId ?? slugify(path.basename(jarPath, '.jar')))
  const modName = detected.modName ?? modId
  const version = detected.version ?? '1.0.0'
  const mcVersion = detected.mcVersion ?? ''
  const loader = detected.loader === 'unknown' ? 'forge' : detected.loader
  const group = inferGroup(javaRoot) ?? `com.example.${modId.replace(/[^a-z0-9_]/g, '')}`

  // The files detectProject reads, so the staging folder plans exactly like a
  // real project. The build stub names the toolchain the jar was built with;
  // the port replaces it for the target anyway.
  const props = [
    `mod_id=${modId}`,
    `mod_name=${modName}`,
    `mod_group_id=${group}`,
    `mod_version=${version}`,
    mcVersion ? `minecraft_version=${mcVersion}` : '',
    `loader=${loader}`,
    ''
  ]
    .filter(Boolean)
    .join('\n')
  fs.writeFileSync(path.join(staging, 'gradle.properties'), props, 'utf8')

  const plugin =
    loader === 'neoforge'
      ? 'net.neoforged.moddev'
      : loader === 'fabric'
        ? 'fabric-loom'
        : 'net.minecraftforge.gradle'
  fs.writeFileSync(
    path.join(staging, 'build.gradle'),
    `// Staging build file for a jar being updated. The ported project gets its\n// own generated build script; this one only records what the jar was built with.\nplugins { id '${plugin}' }\n`,
    'utf8'
  )

  fs.writeFileSync(
    path.join(staging, 'JAR-PORT.md'),
    [
      `# ${modName} — decompiled from a jar`,
      '',
      `This staging project was created by decompiling **${path.basename(jarPath)}**`,
      `(${detected.loader === 'unknown' ? 'unknown loader' : detected.loader}${mcVersion ? ` ${mcVersion}` : ''}, mod id \`${modId}\`).`,
      '',
      'It is **not** the original source: Vineflower reconstructed it from bytecode, so',
      'names may be renamed, comments are gone, and some code patterns are approximations.',
      'Use it to port the mod to another version or loader. The original jar is untouched.',
      '',
      `${javaFiles} Java files decompiled, ${resources} resources extracted.`,
      ''
    ].join('\n'),
    'utf8'
  )

  fs.writeFileSync(
    path.join(staging, '.jarport.json'),
    JSON.stringify(
      {
        jarPath: path.resolve(jarPath),
        // The file name and size are what the Update tab shows once the source
        // it plans from is this staging folder rather than the jar itself.
        jarFile: path.basename(jarPath),
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        modId,
        javaFiles,
        resources,
        mcVersion
      } satisfies JarPortMarker,
      null,
      2
    ),
    'utf8'
  )

  // Done only on a fresh decompile: a cache hit means the folder is the one in
  // use, and pruning on every plan would throw away the sibling that a convert
  // is about to reuse.
  pruneStaging(6, staging)

  return { ok: true, dir: staging, project: detectProject(staging), javaFiles, resources }
}
