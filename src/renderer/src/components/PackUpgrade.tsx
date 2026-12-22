import { useEffect, useState } from 'react'
import { api, type Loader, type PackPlan, type PackPlanMod, type VersionChoice } from '../lib/api'

interface Props {
  /** The pack folder the rest of this panel is working on. */
  dir: string
  onToast: (text: string, kind?: 'ok' | 'err') => void
}

const LOADERS: { id: Loader; label: string }[] = [
  { id: 'neoforge', label: 'NeoForge' },
  { id: 'forge', label: 'Forge' },
  { id: 'fabric', label: 'Fabric' }
]

/**
 * Update a whole pack folder to a Minecraft version, except the game jar.
 *
 * The ask was exact: take the entire Technic pack folder and update everything
 * that has to change, leaving the Minecraft jar alone. The existing flows here
 * update *jars*, one at a time or all at once, and none of them touch `bin/` —
 * so a pack could have every mod on 1.21.1 and still launch 1.20.1 because
 * `bin/version` said so.
 *
 * This is a three-step flow on purpose:
 *
 *   1. **Choose the target.** Minecraft version and loader version, both real
 *      values from the same catalog the project scaffolding uses.
 *   2. **Read the plan.** Every jar with the version it has and the version it
 *      would become, every loader file that changes, and every mod with no build
 *      for the target — named individually, because those are the only ones that
 *      can cost someone their setup.
 *   3. **Apply.** A backup is written first, downloads happen second, and no jar
 *      is replaced until all of them are on disk. If a download fails the pack is
 *      left exactly as it was.
 *
 * Per-mod checkboxes, because "update every needed file" and "change a mod I care
 * about" are not the same decision and the user should not have to accept both.
 */
/** `1536000` → `1.5 MB`. A size that rounds to zero is worse than no size. */
function humanBytes(n: number): string {
  if (n < 1000) return `${n} B`
  if (n < 1_000_000) return `${Math.round(n / 1000)} kB`
  if (n < 1_000_000_000) return `${(n / 1_000_000).toFixed(1)} MB`
  return `${(n / 1_000_000_000).toFixed(1)} GB`
}

export default function PackUpgrade({ dir, onToast }: Props): JSX.Element {
  const [versions, setVersions] = useState<VersionChoice[]>([])
  const [mc, setMc] = useState('')
  const [loader, setLoader] = useState<Loader>('neoforge')
  const [loaderVersion, setLoaderVersion] = useState('')
  const [loaderChoices, setLoaderChoices] = useState<string[]>([])
  const [current, setCurrent] = useState<{ mcVersion?: string; family?: string; loaderVersion?: string }>({})
  /**
   * What the user says the pack is on, which for some packs is the only answer
   * there is: detection reads `bin/version`, then the loader jar, then the
   * jars' own metadata, and a 1.2.5 Technic pack has none of them. Without a
   * source version every port refuses to start, because there is nothing to
   * compare the target against — so it is asked for rather than left missing.
   */
  const [srcMc, setSrcMc] = useState('')
  const [srcLoader, setSrcLoader] = useState<Loader | ''>('')

  const [plan, setPlan] = useState<PackPlan | null>(null)
  /** Which mods the user has ticked. Separate from the plan so re-planning resets it. */
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  /**
   * What to do with each mod that has no build for the target.
   *
   * Defaults to `port` for every one of them: the point of a convert is that
   * the pack comes out whole, and a mod left behind is a mod missing. `remove`
   * is the only choice that deletes anything, and it is never the default.
   */
  const [missingChoice, setMissingChoice] = useState<Map<string, 'port' | 'keep' | 'remove'>>(new Map())
  const [busy, setBusy] = useState(false)
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState('')
  /**
   * Live progress while porting. Each mod decompiles once and then runs Gradle,
   * so a run is measured in minutes per mod — a spinner with no text is how a
   * working update gets cancelled part way through.
   */
  const [progress, setProgress] = useState<string[]>([])
  const [ported, setPorted] = useState<{ summary: string; results: { file: string; ok: boolean; stage: string; error?: string; projectDir?: string }[] } | null>(null)
  const [done, setDone] = useState<{ backup?: string; updated: number; removed: number; failed: { file: string; error?: string }[] } | null>(null)
  /**
   * Compact & Optimise — the one action here that deletes the loose jars.
   * It is independent of the update plan (it works on the pack as it stands)
   * and it takes its own backup first, which is why it lives outside `plan`.
   */
  const [packed, setPacked] = useState<{ compacted: boolean; nested: number; name: string }>({ compacted: false, nested: 0, name: '000-compact.jar' })
  const [compactBusy, setCompactBusy] = useState(false)
  const [compactLog, setCompactLog] = useState<string[]>([])
  const [compactDone, setCompactDone] = useState<Awaited<ReturnType<typeof api.pack.compact>> | null>(null)
  const [restoreDone, setRestoreDone] = useState<Awaited<ReturnType<typeof api.pack.restore>> | null>(null)

  // What the pack says it currently runs, so the target starts somewhere sensible.
  useEffect(() => {
    if (!dir) return
    void api.pack.version(dir).then((v) => {
      setCurrent(v)
      if (v.mcVersion) {
        setMc((m) => m || v.mcVersion || '')
        setSrcMc((s) => s || v.mcVersion || '')
      }
      const family = v.family
      if (family === 'neoforge' || family === 'forge' || family === 'fabric') {
        setLoader(family)
        setSrcLoader((s) => s || family)
      }
    })
  }, [dir])

  useEffect(() => {
    void api.versions.catalog().then((res) => {
      if (res.ok) setVersions(res.versions.filter((v) => v.type === 'release' && v.loaders.length > 0))
    })
  }, [])

  // Loader builds are per Minecraft version; asking for them is what makes the
  // target a real version rather than a guess typed into a box.
  useEffect(() => {
    if (!mc || !loader) return
    void api.versions.loaders({ mcVersion: mc, loader }).then((res) => {
      if (!res.ok) return
      setLoaderChoices(res.versions)
      setLoaderVersion((cur) => (res.versions.includes(cur) ? cur : res.versions[0] ?? ''))
    })
  }, [mc, loader])

  // Whether the pack is already in one file, so the panel offers Restore
  // instead of Compact without the user having to remember which state it is in.
  useEffect(() => {
    if (!dir) return
    void api.pack.compactState(dir).then(setPacked)
  }, [dir])

  // The porting run streams its own progress; without it the convert button
  // would sit on "Updating…" for ten minutes with nothing to look at.
  useEffect(() => {
    const off = api.events.onPackPortLine((p) => {
      setProgress((prev) => [...prev.slice(-80), `${p.file} — ${p.line}`])
    })
    return off
  }, [])

  async function runCompact(): Promise<void> {
    if (!dir) return
    setCompactBusy(true)
    setCompactLog([])
    setCompactDone(null)
    setRestoreDone(null)
    try {
      const res = await api.pack.compact({ dir, mcVersion: srcMc || undefined })
      setCompactLog(res.lines ?? [])
      setCompactDone(res)
      if (res.ok) setPacked({ compacted: true, nested: res.nested ?? 0, name: '000-compact.jar' })
    } finally {
      setCompactBusy(false)
    }
  }

  async function runRestore(): Promise<void> {
    if (!dir) return
    setCompactBusy(true)
    setCompactLog([])
    setCompactDone(null)
    setRestoreDone(null)
    try {
      const res = await api.pack.restore(dir)
      setRestoreDone(res)
      if (res.ok) setPacked({ compacted: false, nested: 0, name: '000-compact.jar' })
    } finally {
      setCompactBusy(false)
    }
  }

  async function buildPlan(): Promise<void> {
    if (!dir) {
      onToast('Pick the pack folder first — the button above does that', 'err')
      return
    }
    if (!mc || !loaderVersion) {
      onToast('Choose a Minecraft version and a loader version first', 'err')
      return
    }
    setBusy(true)
    setError('')
    setPlan(null)
    setDone(null)
    try {
      const res = await api.pack.wholePlan({
        dir,
        mcVersion: mc,
        family: loader,
        loaderVersion,
        // What the pack is on is as much a part of the plan as what it is going
        // to; for a pack that declares nothing it is the only part that lets the
        // port step run at all.
        current: { mcVersion: srcMc || undefined, family: srcLoader || undefined }
      })
      if (!res.ok || !res.plan) {
        setError(res.error ?? 'Could not work out an update plan.')
        return
      }
      setPlan(res.plan)
      setChosen(new Set(res.plan.mods.filter((m: PackPlanMod) => m.selected).map((m: PackPlanMod) => m.file)))
      setMissingChoice(
        new Map(
          res.plan.mods
            .filter((m: PackPlanMod) => m.status === 'missing-build')
            .map((m: PackPlanMod) => [m.file, 'port' as const])
        )
      )
      setProgress([])
      setPorted(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function apply(): Promise<void> {
    if (!plan) return
    setApplying(true)
    setError('')
    setProgress([])
    setPorted(null)
    const removing = [...missingChoice].filter(([, v]) => v === 'remove').map(([f]) => f)
    const toPort = [...missingChoice].filter(([, v]) => v === 'port').map(([f]) => f)
    try {
      const res = await api.pack.applyWhole({ plan, selected: [...chosen], alsoRemove: removing })
      if (!res.ok && res.failed?.length) {
        setError(`${res.failed.length} step(s) did not complete — see below. Your pack was backed up to ${res.backup ?? 'the backup folder'} first.`)
      }
      if (res.updated !== undefined) {
        setDone({ backup: res.backup, updated: res.updated, removed: res.removed ?? 0, failed: res.failed ?? [] })
        onToast(`Updated ${res.updated} mod${res.updated === 1 ? '' : 's'}${res.removed ? `, removed ${res.removed}` : ''}`)
      }
      if (res.error) {
        // The update aborted before it wrote anything. Porting into a pack that
        // was deliberately left alone would be the opposite of what was asked.
        setError(res.error)
        return
      }

      /*
       * The third leg, on the same click: mods with no build for the target are
       * ported to it rather than left behind. It runs *after* the swap, so a
       * pack that failed to update is never also being rebuilt underneath the
       * user, and each failure leaves its own jar exactly where it was.
       */
      if (toPort.length) {
        const res2 = await api.pack.portMissing({ plan, files: toPort })
        setPorted({ summary: res2.summary ?? '', results: res2.results ?? [] })
        if (res2.error) setError(res2.error)
        const okCount = (res2.results ?? []).filter((r) => r.ok).length
        onToast(
          okCount === toPort.length
            ? `Ported ${okCount} mod${okCount === 1 ? '' : 's'} to ${plan.target.mcVersion}`
            : `${okCount} of ${toPort.length} mods ported — the rest are listed below`,
          okCount === toPort.length ? 'ok' : 'err'
        )
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setApplying(false)
    }
  }

  const toggle = (file: string, on: boolean): void => {
    setChosen((prev) => {
      const next = new Set(prev)
      if (on) next.add(file)
      else next.delete(file)
      return next
    })
  }
  const setChoice = (file: string, choice: 'port' | 'keep' | 'remove'): void => {
    setMissingChoice((prev) => {
      const next = new Map(prev)
      next.set(file, choice)
      return next
    })
  }

  const updates = plan?.mods.filter((m) => m.status === 'update') ?? []
  const keeps = plan?.mods.filter((m) => m.status === 'keep') ?? []
  const missing = plan?.mods.filter((m) => m.status === 'missing-build') ?? []
  const unknown = plan?.mods.filter((m) => m.status === 'unidentified') ?? []
  const chosenCount = [...chosen].length
  const portCount = [...missingChoice.values()].filter((v) => v === 'port').length
  const removeCount = [...missingChoice.values()].filter((v) => v === 'remove').length

  return (
    <div className="upgrade">
      <h3 className="upgrade-title">Update the whole pack</h3>
      <div className="upgrade-sub">
        Read the plan, change anything you want to, then convert on a single click: every mod with a build for the version
        you pick is replaced with it, every mod without one is <b>ported</b> to it, and the loader&apos;s own files are
        rewritten. The Minecraft jar and everything in <code>bin/</code> are never touched, your configs are kept, and a
        backup is written before anything changes.
      </div>

      {/*
        What the pack is on today. Detection can be silent — a 1.2.5 pack has
        no `bin/version`, no asset naming a version and no two jars whose file
        names agree — and the port step will not start without an answer, so
        the answer has somewhere to be given rather than being a dead end.
      */}
      <div className="upgrade-source">
        <div className="upgrade-source-head">
          This pack is on
          {current.mcVersion
            ? ` — detected ${current.mcVersion}${
                current.family && current.family !== 'unknown' ? ` ${current.family}` : ''
              }${current.loaderVersion ? ` ${current.loaderVersion}` : ''}`
            : ' — nothing in the pack says'}
        </div>
        <div className="upgrade-row">
          <label>
            <span>Minecraft version</span>
            <select value={srcMc} onChange={(e) => setSrcMc(e.target.value)}>
              <option value="">unknown…</option>
              {srcMc && !versions.some((v) => v.id === srcMc) && <option value={srcMc}>{srcMc}</option>}
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.id}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Mod loader</span>
            <select value={srcLoader} onChange={(e) => setSrcLoader(e.target.value as Loader | '')}>
              <option value="">unknown…</option>
              {LOADERS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
          {!srcMc && (
            <div className="upgrade-source-note">
              Without it the port step stops on every mod — nothing can be compared against {mc || 'the target version'}.
            </div>
          )}
        </div>
      </div>

      <div className="upgrade-row">
        <label>
          <span>Minecraft</span>
          <select value={mc} onChange={(e) => setMc(e.target.value)}>
            <option value="">choose…</option>
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.id}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Loader</span>
          <select value={loader} onChange={(e) => setLoader(e.target.value as Loader)}>
            {LOADERS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{loader === 'fabric' ? 'Fabric loader' : `${loader} build`}</span>
          <select value={loaderVersion} onChange={(e) => setLoaderVersion(e.target.value)}>
            {loaderChoices.length === 0 && <option value="">none published for {mc || 'this version'}</option>}
            {loaderChoices.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <button className="small primary" onClick={() => void buildPlan()} disabled={busy || !dir || !mc || !loaderVersion}>
          {busy ? 'Reading the pack…' : plan ? 'Re-plan' : 'Work out the update'}
        </button>
      </div>

      {error && <div className="upgrade-error">{error}</div>}

      {plan && (
        <div className="upgrade-plan">
          {plan.summary.map((line, i) => (
            <div key={i} className="upgrade-summary">
              {line}
            </div>
          ))}

          {updates.length > 0 && (
            <div className="upgrade-group">
              <div className="upgrade-group-head">
                <strong>{updates.length} mod{updates.length === 1 ? '' : 's'} to replace</strong>
                <button className="small ghost" onClick={() => setChosen(new Set(updates.map((m) => m.file)))}>
                  all
                </button>
                <button className="small ghost" onClick={() => setChosen(new Set())}>
                  none
                </button>
              </div>
              {updates.map((m) => (
                <label key={m.file} className="upgrade-item">
                  <input type="checkbox" checked={chosen.has(m.file)} onChange={(e) => toggle(m.file, e.target.checked)} />
                  <span className="upgrade-name">{m.name ?? m.modId ?? m.file}</span>
                  <span className="upgrade-reason">{m.reason}</span>
                </label>
              ))}
            </div>
          )}

          {missing.length > 0 && (
            <div className="upgrade-group warn">
              <div className="upgrade-group-head">
                <strong>{missing.length} mod{missing.length === 1 ? '' : 's'} with no {plan.target.mcVersion} build</strong>
              </div>
              <div className="upgrade-note">
                Nothing here has a {plan.target.mcVersion} build to download, so each one is your call.{' '}
                <b>Port it</b> — decompiled, ported to {plan.target.mcVersion}, built and put back in place of the old jar
                (slow: each one runs a decompiler and a Gradle build, and it can fail if the code does not survive the
                move). <b>Leave it</b>, where it stays on disk but will not load on {plan.target.mcVersion}.{' '}
                <b>Remove it</b> — the only way this update deletes anything, and the jar is backed up first.
              </div>
              {missing.map((m) => {
                const choice = missingChoice.get(m.file) ?? 'port'
                return (
                  <label key={m.file} className="upgrade-item">
                    <span className="upgrade-name">{m.name ?? m.modId ?? m.file}</span>
                    <span className="upgrade-reason">{m.reason}</span>
                    <select
                      className="upgrade-choice"
                      value={choice}
                      onChange={(e) => setChoice(m.file, e.target.value as 'port' | 'keep' | 'remove')}
                    >
                      <option value="port">Port to {plan.target.mcVersion}</option>
                      <option value="keep">Leave it as it is</option>
                      <option value="remove">Remove it</option>
                    </select>
                  </label>
                )
              })}
            </div>
          )}

          {/*
            The loader jar, first among the loader files — it is the one that
            decides which loader actually starts, and on an old pack it is the
            difference between 1.7.10 and 1.21.1 booting.
          */}
          {plan.loaderJar && (
            <div className={`upgrade-group${plan.loaderJar.download ? ' warn' : ''}`}>
              <div className="upgrade-group-head">
                <strong>Loader jar</strong>
                <span className="upgrade-reason">
                  {plan.loaderJar.present.kind === 'not-a-jar'
                    ? 'unreadable'
                    : plan.loaderJar.present.version
                      ? `currently ${plan.loaderJar.present.version}`
                      : 'version unknown'}
                </span>
              </div>
              <div className="upgrade-item static">
                <code>{plan.loaderJar.rel}</code>
                <span className="upgrade-reason">{plan.loaderJar.present.note}</span>
              </div>
              <div className="upgrade-note">
                {plan.loaderJar.download ? (
                  <>
                    Will be replaced with <code>{plan.loaderJar.download.name}</code> — {plan.loaderJar.why}. The
                    download is verified as a real installer before it goes near <code>bin/</code>, and if it cannot
                    be fetched the whole update stops with the pack untouched.
                  </>
                ) : (
                  plan.loaderJar.why
                )}
              </div>
            </div>
          )}

          {/*
            Old-version game files. Reported and left alone: a 1.7.10 pack keeps
            LWJGL 2 and its own asset index under bin/, which a 1.21.1 launch does
            not use — but deleting folders from a working pack on a guess is not
            this tool's call.
          */}
          {plan.legacyLeftovers && plan.legacyLeftovers.length > 0 && (
            <div className="upgrade-group muted">
              <div className="upgrade-group-head">
                <strong>Left over from {plan.current.mcVersion ?? 'the old version'}</strong>
                <span className="upgrade-reason">
                  {humanBytes(plan.legacyLeftovers.reduce((n, l) => n + l.bytes, 0))}, not used by{' '}
                  {plan.target.mcVersion}
                </span>
              </div>
              {plan.legacyLeftovers.map((l) => (
                <div key={l.rel} className="upgrade-item static">
                  <code>{l.rel}</code>
                  <span className="upgrade-reason">{l.note}</span>
                </div>
              ))}
              <div className="upgrade-note">
                These are not deleted — they are listed so you can remove them yourself once the new version runs.
              </div>
            </div>
          )}

          {plan.loaderFiles.filter((l) => l.changed).length > 0 && (
            <div className="upgrade-group">
              <div className="upgrade-group-head">
                <strong>Launcher files to rewrite</strong>
              </div>
              {plan.loaderFiles.filter((l) => l.changed).map((l) => (
                <div key={l.rel} className="upgrade-item static">
                  <code>{l.rel}</code>
                  <span className="upgrade-reason">{l.note}</span>
                </div>
              ))}
            </div>
          )}

          {keeps.length > 0 && (
            <div className="upgrade-group muted">
              <div className="upgrade-group-head">
                <strong>{keeps.length} already correct</strong>
              </div>
              <div className="upgrade-chips">
                {keeps.map((m) => (
                  <span key={m.file} className="upgrade-chip" title={m.reason}>
                    {m.name ?? m.modId ?? m.file}
                  </span>
                ))}
              </div>
            </div>
          )}

          {unknown.length > 0 && (
            <div className="upgrade-group muted">
              <div className="upgrade-group-head">
                <strong>{unknown.length} could not be identified</strong>
              </div>
              <div className="upgrade-note">These are left exactly as they are. Decompiling one with the tools above will tell you what it is.</div>
              <div className="upgrade-chips">
                {unknown.map((m) => (
                  <span key={m.file} className="upgrade-chip">{m.file}</span>
                ))}
              </div>
            </div>
          )}

          <div className="upgrade-actions">
            <button
              className="small primary"
              disabled={applying || (chosenCount === 0 && portCount === 0 && removeCount === 0)}
              onClick={() => void apply()}
            >
              {applying
                ? 'Converting…'
                : `Convert: update ${chosenCount} mod${chosenCount === 1 ? '' : 's'}${portCount ? `, port ${portCount}` : ''}${removeCount ? `, remove ${removeCount}` : ''}`}
            </button>
            <span className="upgrade-hint">Backup goes to <code>{plan.backup.dir}</code></span>
          </div>
          {(applying || progress.length > 0) && (
            <div className="upgrade-progress">
              {progress.length === 0 ? (
                <div>Backing up, downloading and swapping…</div>
              ) : (
                progress.slice(-10).map((line, i) => <div key={`${i}-${line}`}>{line}</div>)
              )}
            </div>
          )}
        </div>
      )}

      {done && (
        <div className={`upgrade-done ${done.failed.length ? 'bad' : ''}`}>
          <strong>
            {done.updated} mod{done.updated === 1 ? '' : 's'} updated
            {done.removed ? `, ${done.removed} removed` : ''}
          </strong>
          {done.backup && (
            <div>
              Backup: <code>{done.backup}</code> — copy its contents back over the pack to undo.
            </div>
          )}
          {done.failed.length > 0 && (
            <div>
              {done.failed.length} did not complete:
              <ul>
                {done.failed.map((f) => (
                  <li key={f.file}>
                    <code>{f.file}</code> — {f.error}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {ported && (
        <div className={`upgrade-done ${ported.results.some((r) => !r.ok) ? 'bad' : ''}`}>
          <strong>{ported.summary}</strong>
          {ported.results.length > 0 && (
            <ul>
              {ported.results.map((r) => (
                <li key={r.file}>
                  <code>{r.file}</code> — {r.ok ? `ported and installed (${r.stage})` : `failed at ${r.stage}: ${r.error}`}
                  {!r.ok && r.projectDir && (
                    <>
                      {' '}
                      · the generated project is at <code>{r.projectDir}</code>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          {ported.results.some((r) => !r.ok) && (
            <div className="upgrade-hint" style={{ marginTop: 6 }}>
              A mod that failed to port is still in <code>mods/</code> exactly as it was — it will not load on{' '}
              {plan?.target.mcVersion}, but nothing was lost. The generated project can be opened and worked on by hand.
            </div>
          )}
        </div>
      )}

      {/*
        Compact & Optimise. Available whether or not a plan has been read: it
        is not part of the update, it is what you do to a pack you are finished
        with — one file to move, with the loader still finding every mod in it.
      */}
      <div className="upgrade-compact">
        <div className="upgrade-compact-head">
          <strong>Compact &amp; optimise</strong>
          <span>
            {packed.compacted
              ? `${packed.name} holds ${packed.nested} mod${packed.nested === 1 ? '' : 's'}`
              : 'back the pack up, recompress every mod, put them all in one file'}
          </span>
        </div>

        {packed.compacted ? (
          <div className="upgrade-row">
            <button className="small" onClick={() => void runRestore()} disabled={compactBusy}>
              {compactBusy ? 'Working…' : `Restore ${packed.nested} mod${packed.nested === 1 ? '' : 's'}`}
            </button>
            <div className="upgrade-source-note">
              The mods are inside <code>{packed.name}</code>. Restore puts them back as individual files so they can be
              updated or ported.
            </div>
          </div>
        ) : (
          <div className="upgrade-row">
            <button className="small" onClick={() => void runCompact()} disabled={compactBusy || !dir}>
              {compactBusy ? 'Working…' : 'Compact this pack'}
            </button>
            <div className="upgrade-source-note">
              A copy of the whole pack is saved first, and the loose jars are only removed once the new file has been
              read back and verified.
            </div>
          </div>
        )}

        {compactDone?.ok && (
          <div className="upgrade-compact-result">
            <strong>
              {compactDone.filesBefore} file(s) → 1 · {humanBytes(compactDone.bytesBefore ?? 0)} →{' '}
              {humanBytes(compactDone.bytesAfter ?? 0)}
              {compactDone.bytesBefore && compactDone.bytesAfter
                ? ` (${((1 - compactDone.bytesAfter / compactDone.bytesBefore) * 100).toFixed(1)}% smaller)`
                : ''}
            </strong>
            <div>
              {compactDone.nested} mod(s) packed · {compactDone.dropped ?? 0} junk entry/entries dropped
              {compactDone.duplicates?.length ? ` · ${compactDone.duplicates.length} duplicate file(s) removed` : ''}
            </div>
            <div>
              Backup at <code>{compactDone.backupDir}</code>
            </div>
            {compactDone.warning && <div className="upgrade-compact-warn">{compactDone.warning}</div>}
          </div>
        )}
        {compactDone && !compactDone.ok && <div className="upgrade-error">{compactDone.error}</div>}

        {restoreDone?.ok && (
          <div className="upgrade-compact-result">
            <strong>
              Restored {restoreDone.restored} mod(s) · {humanBytes(restoreDone.bytes)}
            </strong>
          </div>
        )}
        {restoreDone && !restoreDone.ok && <div className="upgrade-error">{restoreDone.error}</div>}

        {compactLog.length > 0 && (
          <ul className="upgrade-compact-log">
            {compactLog.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
