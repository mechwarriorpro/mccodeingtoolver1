/**
 * Porting a pack's mods that have no build for the target version.
 *
 * A whole-pack update has three kinds of mod: one with a build for the target
 * (download it), one already correct (leave it), and one that has *no* build at
 * all — a 1.7.10-only mod, a private build, something the author abandoned.
 * The first two are a download; the third used to be the odd one out, listed and
 * left behind, so the pack came out of the update missing exactly the mods that
 * made it the pack.
 *
 * This turns the third kind into the first, using the same machinery the Update
 * tab uses for a single jar:
 *
 *   1. `prepareJarProject` decompiles it into a staging project (cached, so a
 *      retry does not decompile twice).
 *   2. `convertProject` generates the target toolchain and carries the sources
 *      and assets across, with `blockVariants` on — a 1.12 blockstate carried
 *      into 1.21.1 with `normal` keys places with no texture.
 *   3. The project is built, and the jar it produces replaces the old one in
 *      `mods/`, under the old file's name.
 *
 * The original jar stays in place until step 3 succeeds. A port that fails to
 * compile leaves a mod that will not load on the new version — which it was
 * already going to be — rather than a mod that is gone.
 *
 * Ported projects live in `<pack>/.ported/`, which the pack survey skips: they
 * travel with the pack, and no future update rewrites them.
 */

import fs from 'node:fs'
import path from 'node:path'
import { detectJarProject, prepareJarProject } from './jarport'
import { convertProject } from './port'
import { findBuiltJar, runLocalBuild } from '../build/gradle'
import { replaceJar, type LoaderFamily, type ModEntry, type PackUpdatePlan } from './packupdate'
import { CONTAINER_NAME } from './compact'
import type { Loader } from '../versions/catalog'

/** Which loader a port can actually generate a project for. */
export function loaderForFamily(family: LoaderFamily): { loader?: Loader; error?: string } {
  if (family === 'neoforge' || family === 'forge' || family === 'fabric') return { loader: family }
  if (family === 'quilt') {
    return { error: 'Quilt has no build toolchain in this port — point the update at Fabric and these will come along.' }
  }
  return { error: 'The pack\'s loader could not be told from its files, so there is nothing to port towards. Choose a loader on the update form first.' }
}

/** The mods this plan proposes to port rather than download or leave behind. */
export function portingMods(plan: PackUpdatePlan, files?: string[]): ModEntry[] {
  const want = files?.length ? new Set(files) : null
  // A mod inside the compact container has no file of its own to put back, so
  // it is never offered: porting it would have to unpack the pack first, and
  // doing that silently mid-update would undo the compaction behind the user's
  // back. Restore is a separate, explicit action.
  return plan.mods.filter((m) => m.status === 'missing-build' && !m.entry && (!want || want.has(m.file)))
}

/**
 * Where one mod's ported project goes.
 *
 * Inside the pack so it travels with it, under a dot-folder so `surveyPack`
 * never lists it and no later update rewrites it, and named for what it is so
 * two ports of the same mod for different targets do not collide.
 */
export function portProjectDir(
  packRoot: string,
  mod: { modId?: string; file: string },
  target: { mcVersion: string; loader: Loader }
): string {
  const id = (mod.modId || path.basename(mod.file, '.jar'))
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'mod'
  return path.join(packRoot, '.ported', `${id}-${target.mcVersion}-${target.loader}`)
}

export interface PortModResult {
  /** Relative to the pack root, as the plan lists it. */
  file: string
  ok: boolean
  /** How far it got, so a failure says which part to look at. */
  stage: 'decompile' | 'convert' | 'build' | 'install'
  error?: string
  projectDir?: string
  /** The jar left in `mods/`, when it got that far. */
  jarPath?: string
  logPath?: string
}

export async function portModToTarget(opts: {
  packRoot: string
  mod: ModEntry
  target: { mcVersion: string; loader: Loader }
  /** What the pack runs today — what a jar that declares no version was built for. */
  packMcVersion?: string
  javaPath?: string
  decompilerJar?: string
  onLine?: (line: string) => void
  /**
   * Stop after the project is generated, without running Gradle.
   *
   * For callers that only want the sources ready to be worked on — and for
   * anything that must not wait on a dependency download.
   */
  build?: boolean
}): Promise<PortModResult> {
  const { mod, target, packRoot } = opts
  const file = mod.file
  const push = (line: string): void => opts.onLine?.(`[${file}] ${line}`)
  /*
   * A mod inside `000-compact.jar` has no file of its own to replace, and the
   * container must not be decompiled in one mod's place. Restore the pack
   * first — compaction is an end state, not a way to work on individual mods.
   */
  if (mod.entry) {
    return { file, ok: false, stage: 'decompile', error: `${file} is packed inside ${CONTAINER_NAME}. Restore the pack to work on it.` }
  }
  const src = path.isAbsolute(mod.path) ? mod.path : path.join(packRoot, mod.path)
  const projectDir = portProjectDir(packRoot, mod, target)

  if (!fs.existsSync(src)) {
    return { file, ok: false, stage: 'decompile', error: `${path.basename(src)} is no longer on disk` }
  }

  // ---- 1. decompile -------------------------------------------------------
  push(`decompiling ${path.basename(src)} (first time only, this can take a minute)…`)
  /*
   * What the jar was built for. Its own metadata wins: `prepareJarProject`
   * treats a supplied version as an *override*, so handing it the pack's
   * version unconditionally would compare a 1.16.5 jar against 1.20.1 and
   * "port" it across boundaries it never crossed. The pack's version is the
   * fallback for the jars that declare nothing, which is common and otherwise
   * leaves the port with nothing to move from.
   */
  const declaredMc = detectJarProject(src).mcVersion
  const prepared = await prepareJarProject(src, {
    javaPath: opts.javaPath,
    decompilerJar: opts.decompilerJar,
    mcVersion: declaredMc ?? opts.packMcVersion,
    onLine: push
  })
  if (!prepared.ok || !prepared.dir) {
    return { file, ok: false, stage: 'decompile', error: prepared.error ?? 'the jar could not be decompiled' }
  }

  // ---- 2. port ------------------------------------------------------------
  // A previous attempt may have left half a project here; generating on top of
  // it would mix two toolchains in one folder.
  fs.rmSync(projectDir, { recursive: true, force: true })
  push(`porting to ${target.loader} ${target.mcVersion}…`)
  const converted = convertProject({
    sourceDir: prepared.dir,
    targetDir: projectDir,
    target,
    // The pack's own backup already covers the jar; copying decompiled sources
    // again would only duplicate something nobody needs twice.
    backup: false,
    // The one asset file the two eras disagree about — see blockvariants.ts.
    blockVariants: true,
    origin: { kind: 'jar', file: path.basename(src), decompiled: true }
  })
  if (!converted.ok || !converted.dir) {
    return {
      file,
      ok: false,
      stage: 'convert',
      projectDir,
      error: converted.error ?? 'the port could not be generated'
    }
  }
  if (converted.missingResources?.length) {
    push(`${converted.missingResources.length} resource file(s) did not carry across — see MIGRATION.md in the project`)
  }

  if (opts.build === false) {
    return { file, ok: true, stage: 'convert', projectDir }
  }

  // ---- 3. build -----------------------------------------------------------
  push('building — this downloads its dependencies on the first run…')
  const built = await runLocalBuild({
    workspaceDir: projectDir,
    mode: 'local',
    task: 'build',
    onLine: push
  })
  if (!built.ok) {
    const detail = built.errors.slice(0, 3).join('; ')
    return {
      file,
      ok: false,
      stage: 'build',
      projectDir,
      logPath: built.logPath,
      error: detail || `the build failed (log: ${built.logPath})`
    }
  }
  const jar = findBuiltJar(projectDir)
  if (!jar) {
    return { file, ok: false, stage: 'build', projectDir, logPath: built.logPath, error: 'the build reported success but produced no jar' }
  }

  // ---- 4. install ---------------------------------------------------------
  // Replace in place, under the old file's name: two builds of the same mod in
  // `mods/` is a duplicate-mod crash, and a pack script may name the jar.
  push(`installing ${path.basename(jar)} over ${path.basename(file)}`)
  const swap = replaceJar(path.join(packRoot, file), jar)
  if (!swap.ok) {
    return { file, ok: false, stage: 'install', projectDir, jarPath: jar, error: swap.error }
  }
  return { file, ok: true, stage: 'install', projectDir, jarPath: path.join(packRoot, file) }
}

/** One line per result, for the report the UI shows when the run is over. */
export function portSummary(results: PortModResult[]): string {
  const done = results.filter((r) => r.ok)
  const failed = results.filter((r) => !r.ok)
  const bits: string[] = []
  if (done.length) bits.push(`${done.length} mod${done.length === 1 ? '' : 's'} ported to the target and installed`)
  if (failed.length) {
    const byStage = new Map<string, number>()
    for (const f of failed) byStage.set(f.stage, (byStage.get(f.stage) ?? 0) + 1)
    bits.push(
      `${failed.length} did not make it (${[...byStage].map(([s, n]) => `${n} at ${s}`).join(', ')}) — they are still on disk as they were`
    )
  }
  return bits.join('; ') || 'nothing to port'
}
