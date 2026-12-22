import { useEffect, useMemo, useRef, useState } from 'react'
import { api, type DetectedProject, type Loader, type PortPlan } from '../lib/api'

interface Props {
  onToast: (text: string, kind?: 'ok' | 'err') => void
  /** Make the ported project the active one, so the agent can carry on with it. */
  onEditProject: (dir: string) => void
  /** The project the agent is working on right now, offered as an input. */
  activeDir?: string
}

const LOADERS: { id: Loader; label: string }[] = [
  { id: 'neoforge', label: 'NeoForge' },
  { id: 'forge', label: 'Forge' },
  { id: 'fabric', label: 'Fabric' }
]

/** A folder path without assuming which separator the OS uses. */
function joinPath(parent: string, name: string): string {
  const sep = parent.includes('\\') && !parent.includes('/') ? '\\' : '/'
  return parent.replace(/[\\/]+$/, '') + sep + name
}

function loaderLabel(l: string): string {
  return LOADERS.find((x) => x.id === l)?.label ?? l
}

/**
 * Move an existing project — or a built mod jar — to another Minecraft version,
 * another loader, or both.
 *
 * The distinction that matters: nothing here rewrites your code. It reads what
 * the project actually is, generates a correct project for the target, carries
 * the sources and assets across, and writes down precisely which API changes are
 * left. The old folder is never modified — a half-ported mod is the one thing you
 * do not want to be holding the only copy of.
 *
 * A jar is accepted too: it is read from its own metadata, decompiled into a
 * staging project, and then ported exactly like a folder. The jar itself is
 * never modified.
 */
export default function PortPanel({ onToast, onEditProject, activeDir }: Props): JSX.Element {
  const [sourceDir, setSourceDir] = useState('')
  const [project, setProject] = useState<DetectedProject | null>(null)
  const [detectError, setDetectError] = useState('')
  /** The version a jar was built for, when the jar does not declare one itself. */
  const [fromMc, setFromMc] = useState('')

  const [mcVersions, setMcVersions] = useState<{ id: string; loaders: Loader[] }[]>([])
  const [mc, setMc] = useState('1.21.1')
  const [loader, setLoader] = useState<Loader>('neoforge')
  /**
   * On by default: a 1.12 block carried into 1.21.1 with `normal` keys places
   * with no texture and says nothing about it. Unticking it is for the case
   * where the user knows the blockstates are already in the right shape.
   */
  const [blockVariants, setBlockVariants] = useState(true)

  const [plan, setPlan] = useState<PortPlan | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{
    dir: string
    reportPath?: string
    copiedSources: number
    copiedResources: number
    /** Resource files the old project had and this one does not. */
    missingResources?: string[]
    /** What the block-variant pass did. */
    blockVariants?: { scanned: number; changed: number; itemModelsAdded: string[]; summary: string }
    /** What the sources still need; the port copies code, not build files. */
    dependencies?: { package: string; name?: string; kind: string; files: number; declared?: string[] }[]
  } | null>(null)

  /* every project that can be an input: forks of examples, and the active one */
  const [candidates, setCandidates] = useState<{ dir: string; label: string }[]>([])

  useEffect(() => {
    void (async () => {
      const res = await api.versions.catalog({})
      setMcVersions((res.versions ?? []).filter((v) => v.loaders.length))
      const forks = await api.forks.list()
      setCandidates(
        forks.map((f) => ({
          dir: f.dir,
          label: `${f.title} · ${loaderLabel(f.loader)} ${f.mcVersion}`
        }))
      )
    })()
  }, [])

  /* The version list decides which loaders make sense. */
  useEffect(() => {
    const entry = mcVersions.find((v) => v.id === mc)
    if (entry && entry.loaders.length && !entry.loaders.includes(loader)) {
      setLoader(entry.loaders[0])
    }
  }, [mc, mcVersions, loader])

  /**
   * Which detect call is the current one.
   *
   * The field fires a detect per keystroke, and a slow answer for an older
   * folder can land after a fast one for the newer — which is how the panel
   * ended up showing the previous project after a new one was chosen.
   */
  const detectSeq = useRef(0)

  async function detect(dir: string): Promise<void> {
    const seq = ++detectSeq.current
    setSourceDir(dir)
    setPlan(null)
    setResult(null)
    setDetectError('')
    setProject(null)
    setFromMc('')
    if (!dir) return
    const res = await api.port.detect(dir)
    if (seq !== detectSeq.current) return
    if (!res.ok || !res.project) {
      setDetectError(res.error ?? 'That folder or jar could not be read as a mod.')
      return
    }
    setProject(res.project)
  }

  async function pick(): Promise<void> {
    const dir = await api.dialog.pickFolder({ title: 'Pick the mod project to update' })
    if (dir) await detect(dir)
  }

  async function pickJar(): Promise<void> {
    const [jar] = await api.dialog.pickFiles({
      title: 'Pick the mod jar to update',
      // `.zip` as well as `.jar`: a 1.2.5 pack ships most of its mods as zips,
      // and the jar path accepts them already — only the picker said no.
      filters: [{ name: 'Mod jar or zip', extensions: ['jar', 'zip'] }]
    })
    if (jar) await detect(jar)
  }

  /*
   * A plan describes the target it was made for. Changing the target — or the
   * version the jar came from, or what the conversion will do about blockstates
   * — makes it a description of something the user is no longer asking for, so
   * it is dropped rather than left on screen next to the new selection.
   */
  useEffect(() => {
    setPlan(null)
    setResult(null)
  }, [mc, loader, fromMc, blockVariants])

  /** Ask for the one file that answers which loader calls still exist. */
  async function pickLoaderApi(): Promise<void> {
    const ask = plan?.needsLoaderApi
    if (!ask) return
    const [file] = await api.dialog.pickFiles({
      title: `Pick the ${ask.label} jar or zip`,
      filters: [{ name: 'Loader jar or zip', extensions: ['jar', 'zip'] }]
    })
    if (!file) return
    setBusy(true)
    try {
      const res = await api.port.scanLoaderApi({ file, loader: ask.loader, mcVersion: ask.mcVersion })
      if (!res.ok) {
        onToast(res.error ?? 'That file could not be scanned.', 'err')
        return
      }
      const name = file.split(/[\\/]/).pop() ?? file
      onToast(`Indexed ${res.classes} public classes from ${name}`, 'ok')
      await makePlan()
    } finally {
      setBusy(false)
    }
  }

  async function makePlan(): Promise<void> {
    if (!project) return
    setBusy(true)
    try {
      const res = await api.port.plan({ dir: sourceDir, loader, mcVersion: mc, fromMcVersion: fromMc || undefined })
      if (!res.ok || !res.plan) {
        onToast(res.error ?? 'Could not work out a plan', 'err')
        return
      }
      setPlan(res.plan)
    } finally {
      setBusy(false)
    }
  }

  async function convert(): Promise<void> {
    if (!project) return
    const parent = await api.dialog.pickFolder({ title: 'Where should the updated project go?' })
    if (!parent) return
    const name = `${project.modId ?? 'mod'}-${mc}-${loader}`
    setBusy(true)
    try {
      const res = await api.port.convert({
        sourceDir,
        targetDir: joinPath(parent, name),
        loader,
        mcVersion: mc,
        backup: true,
        fromMcVersion: fromMc || undefined,
        blockVariants
      })
      if (!res.ok) {
        onToast(res.error ?? 'The conversion failed', 'err')
        return
      }
      setResult({
        dir: res.dir ?? '',
        reportPath: res.reportPath,
        copiedSources: res.copiedSources ?? 0,
        copiedResources: res.copiedResources ?? 0,
        missingResources: res.missingResources,
        blockVariants: res.blockVariants,
        dependencies: res.dependencies
      })
      setPlan(res.plan ?? plan)
      onToast(`Created ${name}`)
    } finally {
      setBusy(false)
    }
  }

  const summaryLine = useMemo(() => {
    if (!project) return ''
    const bits = [loaderLabel(project.loader), project.mcVersion ?? 'unknown version']
    if (project.modId) bits.push(project.modId)
    return bits.join(' · ')
  }, [project])

  const blockers = plan?.blockers ?? []
  const apiSteps = (plan?.manual ?? []).filter((m) => m.kind === 'api')
  const fromJar = project?.sourceKind === 'jar'
  /** A jar that declares no Minecraft version cannot be planned until one is given. */
  const needsJarVersion = !!fromJar && !project?.mcVersion && !fromMc.trim()
  const jarSizeLabel =
    project?.jarSize != null
      ? project.jarSize >= 1024 * 1024
        ? `${(project.jarSize / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.max(1, Math.round(project.jarSize / 1024))} KB`
      : ''

  return (
    <div className="port">
      <p className="hint">
        Takes a finished mod — an old release, a fork of an example, the project you are working on, or a built mod jar — and
        builds it for a different Minecraft version, a different loader, or both. Your code, assets and gameplay are carried
        across as they are: only the hooks and compatibility points the new version actually requires are changed.
      </p>

      {activeDir && (
        <button className={sourceDir === activeDir ? 'on' : ''} onClick={() => void detect(activeDir)}>
          Use the project you are working on
        </button>
      )}

      <label className="field">
        <span>Project or mod jar to update</span>
        <div className="row">
          <input
            value={sourceDir}
            placeholder="No folder or jar chosen"
            onChange={(e) => void detect(e.target.value)}
            spellCheck={false}
          />
          <button onClick={() => void pick()}>Browse folder…</button>
          <button onClick={() => void pickJar()}>Pick a mod jar…</button>
        </div>
        <span className="hint">
          A jar is read from its own metadata and decompiled into a staging project, then ported like a folder. The jar itself
          is never modified.
        </span>
      </label>

      {candidates.length > 0 && (
        <label className="field">
          <span>…or one of your forks</span>
          <select
            value=""
            onChange={(e) => {
              if (e.target.value) void detect(e.target.value)
            }}
          >
            <option value="">Choose a fork</option>
            {candidates.map((c) => (
              <option key={c.dir} value={c.dir}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      )}

      {detectError && <div className="hint warn">{detectError}</div>}

      {project && (
        <div className="card">
          <h4>Detected</h4>
          <div className="kv">
            <span>Source</span>
            <b>{fromJar ? `Mod jar${jarSizeLabel ? ` (${jarSizeLabel})` : ''}` : 'Project folder'}</b>
            {fromJar && project.jarFile && (
              <>
                <span>Jar file</span>
                <b>
                  <code>{project.jarFile}</code>
                </b>
              </>
            )}
            <span>Loader</span>
            <b>{project.loader === 'unknown' ? 'not recognised' : loaderLabel(project.loader)}</b>
            <span>Minecraft</span>
            <b>{project.mcVersion ?? (fromMc.trim() ? `${fromMc.trim()} (you told it)` : 'not declared')}</b>
            <span>Layout</span>
            <b>{project.layout}</b>
            <span>Sources</span>
            <b>
              <code>{project.sourceRoot}</code>
            </b>
            <span>Mod id</span>
            <b>{project.modId ?? '—'}</b>
          </div>
          {fromJar ? (
            <p className="hint">
              Read from the jar&apos;s own metadata{summaryLine ? ` (${summaryLine})` : ''}. When you show the plan or create the
              updated project, the jar is decompiled with Vineflower into a staging project first — that takes a little while
              the first time. Decompiled code is not the original source, and the jar itself is never touched.
            </p>
          ) : (
            <p className="hint">
              Read from {summaryLine ? 'the build files' : 'the project'}, not from the folder name — old mods are usually
              named after the version they were built for.
            </p>
          )}
          {project.midUpgrade && (
            <div className="hint warn">
              This project is already part way through an upgrade: the sources ask for Java {project.declaredJava} but
              gradle.properties declares {project.mcVersion}, which needs Java {project.expectedJava}. The port starts
              from the declared version and copies the sources as they are, so some of the work may already be done.
            </div>
          )}
          {fromJar && !project.mcVersion && (
            <label className="field">
              <span>Which Minecraft version was this jar built for?</span>
              <input
                value={fromMc}
                placeholder="e.g. 1.20.1"
                onChange={(e) => setFromMc(e.target.value)}
                spellCheck={false}
              />
              <span className="hint">
                The jar does not declare one, so there is nothing to compare against. Without it the port cannot work out
                which API changes apply.
              </span>
            </label>
          )}
          {project.legacyFiles.length > 0 && (
            <p className="hint">
              Left behind on the way out: {project.legacyFiles.join(', ')} — the new loader cannot read them, and the new
              project gets its own metadata.
            </p>
          )}
        </div>
      )}

      <div className="card">
        <h4>Target</h4>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <label className="field">
            <span>Minecraft version</span>
            <select value={mc} onChange={(e) => setMc(e.target.value)}>
              {mcVersions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.id}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Loader</span>
            <select value={loader} onChange={(e) => setLoader(e.target.value as Loader)}>
              {(mcVersions.find((v) => v.id === mc)?.loaders ?? ['neoforge', 'forge', 'fabric']).map((l) => (
                <option key={l} value={l}>
                  {loaderLabel(l)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={blockVariants} onChange={(e) => setBlockVariants(e.target.checked)} />
          <span>
            <b>Include new block variants.</b> Rewrites each <code>blockstates/*.json</code> into the keys {mc} actually
            looks up — <code>normal</code> and <code>inventory</code> become <code>&quot;&quot;</code>, and the item model
            modern versions expect as its own file is written from the old <code>inventory</code> key. Models, textures,
            property keys and block names are left alone. Worth leaving on whenever the two versions are more than a patch
            apart; without it a ported block places with no texture and the game says nothing.
          </span>
        </label>
        <button disabled={!project || busy || needsJarVersion} onClick={() => void makePlan()}>
          {busy
            ? fromJar
              ? 'Decompiling jar…'
              : 'Working…'
            : needsJarVersion
              ? 'Enter the jar’s Minecraft version first'
              : 'Show what this involves'}
        </button>
      </div>

      {plan && (
        <div className="card">
          <h4>{plan.alreadyTarget ? 'Already there' : 'Plan'}</h4>
          <p>{plan.summary}</p>

          {blockers.length > 0 && (
            <div className="hint warn">
              {blockers.map((b) => (
                <div key={b}>{b}</div>
              ))}
            </div>
          )}

          {plan.needsLoaderApi && !plan.alreadyTarget && (
            <div className="card" style={{ marginTop: 10 }}>
              <h4>Loader API needed — {plan.needsLoaderApi.label}</h4>
              <p>{plan.needsLoaderApi.why}</p>
              <button disabled={busy} onClick={() => void pickLoaderApi()}>
                Pick the {plan.needsLoaderApi.label} jar or zip…
              </button>
              <p className="hint">
                Get it from the loader&apos;s own site — Forge, NeoForge and Fabric each publish a single jar — then pick it
                here. It is scanned once for its public classes and remembered, so the next port to this version will not
                ask again. Nothing is downloaded automatically.
              </p>
            </div>
          )}

          {plan.apiChecked && (
            <p className="hint">
              Checked {plan.apiChecked.checked} loader API call{plan.apiChecked.checked === 1 ? '' : 's'} against{' '}
              <code>{plan.apiChecked.source}</code> ({plan.apiChecked.classes} public classes).
            </p>
          )}

          {!plan.alreadyTarget && blockers.length === 0 && (
            <>
              <h4 style={{ marginTop: 12 }}>Done for you</h4>
              <ul>
                {plan.automatic.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>

              {plan.preserve && plan.preserve.length > 0 && (
                <>
                  <h4 style={{ marginTop: 12 }}>What must not change</h4>
                  <ul>
                    {plan.preserve.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </>
              )}

              {plan.manual.length > 0 && (
                <>
                  <h4 style={{ marginTop: 12 }}>Needs real edits</h4>
                  {apiSteps.length > 0 && (
                    <p className="hint">
                      {apiSteps.length} API-level {apiSteps.length === 1 ? 'change' : 'changes'} cannot be done by
                      search-and-replace. The new project will compile-fail until they are worked through; ask the agent
                      to &quot;work through MIGRATION.md&quot; and it will do them in dependency order.
                    </p>
                  )}
                  <ul>
                    {plan.manual.map((m) => (
                      <li key={m.title}>
                        <b>{m.title}</b> <span className="hint">({m.kind})</span>
                        <div className="hint">{m.detail}</div>
                      </li>
                    ))}
                  </ul>
                </>
              )}

              <button disabled={busy} onClick={() => void convert()}>
                {busy ? (fromJar ? 'Decompiling and converting…' : 'Converting…') : 'Create the updated project'}
              </button>
              <p className="hint">
                {fromJar ? (
                  <>
                    The jar is not touched. It is decompiled into a staging project, and the updated project goes in a folder of
                    its own.
                  </>
                ) : (
                  <>
                    The original folder is not touched. A <code>backup-…</code> copy is written inside it first, and the new
                    project goes in a folder of its own.
                  </>
                )}
              </p>
            </>
          )}
        </div>
      )}

      {result && (
        <div className="card">
          <h4>Done</h4>
          <p>
            {result.copiedSources} Java {result.copiedSources === 1 ? 'file' : 'files'} and {result.copiedResources}{' '}
            resource {result.copiedResources === 1 ? 'file' : 'files'} carried across.
          </p>
          {result.blockVariants && (result.blockVariants.changed > 0 || result.blockVariants.itemModelsAdded.length > 0) && (
            <p className="hint">
              {result.blockVariants.summary}
            </p>
          )}
          {result.missingResources && result.missingResources.length > 0 && (
            <div className="hint warn">
              <b>{result.missingResources.length} resource file{result.missingResources.length === 1 ? '' : 's'} did not come across.</b>{' '}
              A port is meant to carry every asset, so these are named in <code>MIGRATION.md</code> — look at them before
              building: {result.missingResources.slice(0, 6).join(', ')}
              {result.missingResources.length > 6 ? `, and ${result.missingResources.length - 6} more` : ''}.
            </div>
          )}
          <p className="hint">
            <code>{result.dir}</code>
          </p>
          {result.reportPath && (
            <p className="hint">
              The list of what is left is in <code>MIGRATION.md</code>.
            </p>
          )}
          {result.dependencies && result.dependencies.length > 0 && (
            <div className="card">
              <b>Dependencies this port did not carry ({result.dependencies.length})</b>
              <p className="muted small" style={{ marginTop: 4 }}>
                The sources import these, but the old build files that declared them are not part of a port — so the
                new project will not compile until they are added back. The Build tab has a Dependencies panel that
                finds and declares them.
              </p>
              <ul className="files">
                {result.dependencies.map((d) => (
                  <li key={d.package}>
                    <b>{d.name ?? d.package}</b>{' '}
                    <span className="muted small">
                      <code>{d.package}</code>
                      {d.files ? ` · ${d.files} file${d.files === 1 ? '' : 's'}` : ''}
                      {d.declared?.length ? ` · was ${d.declared.join(', ')}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="row">
            <button
              onClick={() => {
                onEditProject(result.dir)
                onToast('Switched to the updated project')
              }}
            >
              Work on it
            </button>
            <button onClick={() => void api.shell.openPath(result.dir)}>Open folder</button>
          </div>
        </div>
      )}
    </div>
  )
}
