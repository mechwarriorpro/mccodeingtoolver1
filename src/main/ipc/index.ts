import { BrowserWindow, app, dialog, ipcMain, shell } from 'electron'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { AgentSession } from '../agent/engine'
import {
  attachDiagSink,
  clearDiagHistory,
  diagHistory,
  diagLogPath,
  getDiagLevel,
  levelName,
  log,
  parseLevel,
  safeJson,
  setDiagLevel,
  setDiagLogPath,
  type DiagLevel
} from '../diag'
import { LICENCE_TERMS, dismissReminder, licenceSummary, looksLikeCommercialKey, mayInterrupt, recordLaunch, reminderText } from '../licence'
import { activeProjectDir, effectiveApiKey, effectiveBaseUrl, loadConfig, redactConfig, saveConfig, screenshotsDir, attachmentsDir } from '../config'
import type {
  AppConfig,
  ChatMessage,
  Conversation,
  EnvReport,
  GameInstance,
  GameStatus,
  GithubStatus,
  PermissionPrompt,
  ReferenceModUi
} from '../../shared/types'
import {
  authFilePath,
  authToken,
  awaitDeviceApproval,
  beginDeviceFlow,
  beginWebFlow,
  fetchUser,
  loginWithToken,
  logout as githubLogout,
  openVerificationPage,
  readAuth,
  redactAuth
} from '../github/oauth'
import {
  addFromFile,
  addFromGithub,
  ensureReferenceIgnored,
  getReference,
  linkToProject,
  listReferences,
  listReleases,
  parseRepoRef,
  pickModJar,
  readReferenceFile,
  referenceTree,
  removeReference,
  searchReference
} from '../github/references'
import { deleteConversation, listConversations, loadConversation, newConversationId, saveConversation } from '../store'
import { validateModId, validatePackage, templateRoot } from '../mod/scaffold'
import { generateProject } from '../mod/generate'
import {
  type Loader,
  cachedCatalog,
  getCatalog,
  loadersFor,
  loaderVersionsFor,
  MIN_MC_VERSION,
  selectableVersions
} from '../versions/catalog'
import { resolveEra } from '../versions/eras'
import { resolveVisionModel } from '../game/vision'
import {
  BUNDLES,
  CONTEXT_CHOICES,
  LOCAL_MODELS,
  LOCAL_ROLES,
  bundleById,
  cancelPull,
  contextForVram,
  detectGpus,
  detectSystem,
  modelById,
  suitability,
  verdictFor,
  defaultModelsDir,
  findOllama,
  freeSpaceGb,
  hasBundledInstaller,
  installInProgress,
  installOllama,
  primaryGpu,
  probeOllama,
  pullModel,
  roleFit,
  startOllamaServe,
  type BundleId
} from '../local'
import { KNOWN_MODELS, PROVIDERS, DEFAULT_MODELS, discoverModels, requiresKey, type ProviderId } from '../providers'
import { clearLessons, confirmLesson, listLessons, recall, retireLesson } from '../learn'
import {
  MAX_CLIP_MS,
  analyseClip,
  attachAnalysis,
  clipDigest,
  deleteClip,
  getClip,
  isRecording,
  listClips,
  startClip,
  stopClip
} from '../game/clip'
import { captureFrameBuffer } from '../game/capture'
import {
  countForkSources,
  createFork,
  getFork,
  listForks,
  loadForks,
  removeFork,
  suggestedTarget,
  touchFork
} from '../mod/fork'
import { convertProject, detectProject, migrationReport, planPort } from '../mod/port'
import { indexLoaderFile, loaderApiStatus } from '../mod/loaderapi'
import { detectJarProject, isJarPath, prepareJarProject } from '../mod/jarport'
import { detectLoader, detectMcVersion } from '../agent/engine'
import { readProps } from '../mod/props'
import { assetLayout, blockstateJson } from '../mod/assets'
import { QUADRUPED_BONES, animationJson, blockModelJson, entityModelJson, modelPaths, quadrupedWalk, writeModels } from '../mod/models'
import { textureFile, textureRef } from '../mod/texture-ref'
import { PATTERNS, PALETTES, texturePathFor, texturePng } from '../mod/textures'
import { rendererSupport, realismVerdict } from '../mod/renderer'
import { USE_CASES, catalogueFor, compatibilityNotes, fullCatalogue, recommend, type UseCase } from '../mod/shader-stack'
import { bestAvailable, describeRunTarget } from '../agent/autoswitch'
import { loadResearch, researchDir, saveResearch, runMode } from '../agent/modes'
import { knowledgeOn } from '../learn'
import { bestGeneration, evolveMany, ensureBaseline, loadStore, saveStore } from '../evolve/loop'
import { DEFAULT_RULES, rulesToInstructions } from '../evolve/metrics'
import { activeGeneration, promote } from '../evolve/genome'
import {
  checkForUpdates,
  clearUpdaterCache,
  currentUpdateState,
  initUpdater,
  downloadUpdate,
  installUpdate,
  setAutoUpdate,
  updatesSupported,
  versionLabel
} from '../update'
import { isGradleProject, runLocalBuild, buildLogPath, findBuiltJar, gitSummary } from '../build/gradle'
import { ghPreflight, initGithubRepo, runActionsBuild } from '../build/actions'
import { repoState, suggestRepoName } from '../build/repo'
import { scanDependencies } from '../mod/deps'
import { declareJarDependency, findCandidates, findVersionFile, identifyFiles, libsDir, newestVersionFor, projectInfo, sha1Of, sha1OfMod } from '../mod/dep-resolve'
import type { PackMod } from '../mod/modpack'
import {
  backUp,
  currentPackVersion,
  inspectLoaderJar,
  planPackUpdate,
  replaceJar,
  surveyPack,
  verifyLoaderInstaller,
  writeLoaderFile,
  type LoaderFamily
} from '../mod/packupdate'
import { loaderForFamily, portModToTarget, portSummary, portingMods, type PortModResult } from '../mod/packport'
import { CONTAINER_NAME, compactPack, isCompacted, jarJarSupported, restoreCompact } from '../mod/compact'
import { planPackTransfer, versionFromInstallerName } from '../mod/transfer'
import { folderName, looksLikeProject, mergeProjects, projectKey, projectSearchRoots, scanForProjects } from '../mod/projects'
import { adoptJar, describeScan, displayNames, inferFromFileName, packVersions, verifyInferredId, planModUpdate, planUpdate, previewAdoption, readModJar, removeJar, resolveModsDir, scanModsFolder } from '../mod/modpack'
import { readJarInfo, installJar } from '../mod/jar'
import { detectTechnicInstances, buildTechnicPackZip, launchTechnic } from '../game/technic'
import { gameStatus, launchDevClient, onGameLog, onGameStatus, readGameLog, stopGame } from '../game/launcher'
import { captureGameWindow, listScreenshots } from '../game/capture'
import { clearJavaCache, isBrokenJavaHome, probeJava, resolveJava, resolveToolJava, run, sanitisedEnv } from '../util/exec'
import { installNeoForge, isNeoForgeInstalled } from '../game/neoforge'
import { launchNeoForge, runningGame, stopNeoForge } from '../game/client'
import { send } from './windows'

let session: AgentSession | null = null
let currentConversation: Conversation | null = null
let instanceOverride = ''

function conversation(): Conversation {
  if (!currentConversation) {
    currentConversation = {
      id: newConversationId(),
      title: 'New conversation',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: []
    }
  }
  return currentConversation
}

function persist(): void {
  if (!currentConversation) return
  currentConversation.updatedAt = Date.now()
  if (currentConversation.title === 'New conversation') {
    const firstUser = currentConversation.messages.find((m) => m.role === 'user')
    if (firstUser) currentConversation.title = firstUser.text.slice(0, 60) || 'New conversation'
  }
  saveConversation(currentConversation)
}

function ensureSession(): AgentSession {
  if (session) return session
  const cfg = loadConfig()
  session = new AgentSession(
    {
      onAssistantText: (text) => send('agent:text', { text }),
      onThinking: (text) => {
        // Kept out of the transcript unless the user asked to see it, but stored
        // so the diagnostic panel and a saved conversation can show it later.
        const conv = conversation()
        const last = [...conv.messages].reverse().find((m) => m.role === 'assistant')
        if (last) {
          last.thinking = (last.thinking ?? '') + text
          if (last.thinking.length > 20000) last.thinking = last.thinking.slice(-20000)
        }
        send('agent:thinking', { text })
      },
      onAssistantBlock: (text) => {
        // Complete block: write it onto the assistant message so a cancelled stream
        // or a missed delta never loses the answer.
        const conv = conversation()
        const last = [...conv.messages].reverse().find((m) => m.role === 'assistant')
        if (last) {
          last.text = last.text ? `${last.text}

${text}` : text
          send('agent:block', { text })
          persist()
        }
      },
      onToolStart: (trace) => {
        const conv = conversation()
        const last = [...conv.messages].reverse().find((m) => m.role === 'assistant')
        if (last) {
          last.tools = last.tools ?? []
          last.tools.push(trace)
        }
        send('agent:tool-start', trace)
      },
      onToolEnd: (id, status, detail) => {
        const conv = conversation()
        for (const m of conv.messages) {
          const tool = m.tools?.find((t) => t.id === id)
          if (tool) {
            tool.status = status
            tool.detail = detail
            tool.endedAt = Date.now()
          }
        }
        send('agent:tool-end', { id, status, detail })
      },
      onPermissionRequest: (req: PermissionPrompt) => send('agent:permission', req),
      onPermissionResolved: (id) => send('agent:permission-resolved', { id }),
      onStatus: (status, detail) => {
        send('agent:status', { status, detail })
        // The turn is over, so a reset that was deferred to protect it can run
        // now. Ordering matters: the engine clears `busy` before announcing
        // idle, so the deferred reset is not mistaken for another mid-turn one.
        if (status === 'idle' && resetWhenIdle) {
          resetWhenIdle = false
          session = null
        }
      },
      onResult: (payload) => {
        const conv = conversation()
        const last = [...conv.messages].reverse().find((m) => m.role === 'assistant')
        if (last) {
          if (!last.text && payload.text) last.text = payload.text
          last.costUsd = payload.costUsd
          // A run that wrote nothing still gets a sentence, so the conversation
          // does not reopen as an empty bubble.
          if (payload.empty && !last.text) last.text = payload.text
          // Prefer the classified sentence over the raw SDK text: the chat
          // should say what to do, not print a stack trace.
          if (payload.isError) last.error = payload.errorText || payload.text || 'The run failed.'
        }
        conv.sessionId = payload.sessionId ?? conv.sessionId
        persist()
        send('agent:result', payload)
      },
      // System remarks (retries, warnings) belong in the chat, but not as the
      // model's own words.
      onModelSwitch: (info) => {
        // Kept on the conversation: a turn that finished on a different model
        // than the user chose is something they need to be able to see later.
        const conv = conversation()
        conv.switches = [
          ...(conv.switches ?? []),
          {
            at: Date.now(),
            from: { provider: info.from.split('/')[0], model: info.from.split('/').slice(1).join('/') },
            to: { provider: info.provider, model: info.to.split('/').slice(1).join('/') },
            reason: info.reason,
            kind: info.kind
          }
        ].slice(-20)
        persist()
        send('agent:model-switch', info)
      },
      onNotice: (text) => send('agent:notice', { text }),
      onOutput: (line, source) => {
        // Build and game output is the first thing anyone asks about after "it
        // did nothing", so level 2 writes it down with the rest.
        log(source === 'build' ? 'build' : 'game', 'debug', line.trim(), undefined, 2)
        send('agent:output', { line, source })
      },
      onGameStatus: (status) => send('game:status', status)
    },
    cfg.autonomy,
    conversation().sessionId,
    () => instanceOverride || loadConfig().game.activeInstanceId
  )
  return session
}

/**
 * A reset was asked for while a turn was running, so it waits.
 *
 * `resetSession` is called from a dozen places — switching project, changing
 * instance, linking reference sources — and any of them can happen mid-build.
 * Dropping the session then would answer "not busy" for a turn that is still
 * going: the window reloaded or refocused would draw an idle pill over live
 * work, and a second send would start a *second* engine alongside the first.
 */
let resetWhenIdle = false

function resetSession(): void {
  if (session?.active) {
    resetWhenIdle = true
    return
  }
  session = null
  resetWhenIdle = false
}

export function registerIpc(): void {
  /* --------------------------------------------------------- diagnostics */

  // One rolling log per install, next to the config. Everything at level 1 and
  // above lands here, so a report of "it said 0" can be backed by evidence after
  // the window has closed.
  const diagLog = path.join(app.getPath('userData'), 'logs', 'agent.log')
  setDiagLogPath(diagLog)
  setDiagLevel(parseLevel(loadConfig().diagLevel))
  attachDiagSink({ onEntry: (entry) => send('diag:entry', entry), logPath: () => diagLog })

  ipcMain.handle('diag:level', () => ({ level: getDiagLevel(), name: levelName(getDiagLevel()), logPath: diagLog }))

  ipcMain.handle('diag:setLevel', (_e, value: unknown) => {
    const level = parseLevel(value)
    setDiagLevel(level)
    saveConfig({ diagLevel: level })
    return { level, name: levelName(level), logPath: diagLog }
  })

  ipcMain.handle('diag:history', () => diagHistory())

  ipcMain.handle('diag:clear', () => {
    clearDiagHistory()
    return true
  })

  /** Everything currently buffered, as one text blob, for copying into a report. */
  ipcMain.handle('diag:exportText', () => {
    const header = [
      `MC Forge Agent diagnostics — ${new Date().toISOString()}`,
      `level ${getDiagLevel()} (${levelName(getDiagLevel())})`,
      `app ${app.getVersion()} · electron ${process.versions.electron} · node ${process.versions.node} · ${process.platform} ${process.arch}`,
      `log file: ${diagLog}`
    ].join('\n')
    const body = diagHistory()
      .map((e) => {
        const head = `[${new Date(e.at).toISOString()}] ${e.source.padEnd(8)} ${e.label}${e.note ? ` (${e.note})` : ''}`
        return e.detail === undefined ? head : `${head}\n    ${safeJson(e.detail, 2000)}`
      })
      .join('\n')
    return `${header}\n\n${body}\n`
  })

  ipcMain.handle('diag:logPath', () => diagLog)

  ipcMain.handle('diag:openLog', async () => {
    try {
      fs.mkdirSync(path.dirname(diagLog), { recursive: true })
      if (!fs.existsSync(diagLog)) fs.writeFileSync(diagLog, '', 'utf8')
      return { ok: true, error: await shell.openPath(diagLog) }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  log('app', 'info', 'diagnostics ready', { logPath: diagLog, level: getDiagLevel() }, 2)

  ipcMain.handle('config:get', () => {
    const cfg = loadConfig()
    return { ...redactConfig(cfg), apiKeySet: !!effectiveApiKey() }
  })

  ipcMain.handle('config:set', (_e, patch: Partial<AppConfig>) => {
    // A masked key coming back from the UI must not overwrite the real one.
    if (patch.apiKey && patch.apiKey.startsWith('••')) delete patch.apiKey
    if (patch.visionProviderKey && patch.visionProviderKey.startsWith('••')) delete patch.visionProviderKey
    const next = saveConfig(patch)
    if (patch.autonomy) session?.setAutonomy(next.autonomy)
    // Turn the setting on the moment it is changed: waiting for a restart is how
    // a diagnostic setting ends up never being used.
    if (patch.diagLevel !== undefined) setDiagLevel(parseLevel(next.diagLevel))
    return { ...redactConfig(next), apiKeySet: !!effectiveApiKey() }
  })

  /**
   * Which java the app will actually use, and for what. Settings shows this so a
   * Java 8 on PATH is visible before it produces a JVM stack trace in a log.
   */
  ipcMain.handle('java:status', () => {
    const cfg = loadConfig()
    const game = resolveJava(cfg.javaPath)
    const tool = resolveToolJava(cfg.javaPath)
    return {
      game: { path: game.path, version: game.version, error: game.error },
      tools: { path: tool.path, version: tool.version, error: tool.error },
      /** True when the two disagree, which usually means a stale JAVA_HOME. */
      split: !!game.path && !!tool.path && game.path !== tool.path,
      /**
       * The JAVA_HOME this app would hand to gradle, and whether the one it
       * inherited was usable. `set` is what a build actually exports; `broken`
       * is the raw inherited value, shown so a `JAVA_HOME=.` is visible in
       * Settings rather than only in a failed build log.
       */
      javaHome: {
        set: sanitisedEnv().JAVA_HOME ?? null,
        broken: isBrokenJavaHome() ? (process.env.JAVA_HOME ?? '') : null
      }
    }
  })

  ipcMain.handle('java:check', (_e, javaPath: string) => {
    clearJavaCache()
    if (!javaPath) return { ok: true, cleared: true }
    const probe = probeJava(javaPath)
    if (!probe) return { ok: false, error: `${javaPath} did not respond to -version. Is it a real java.exe?` }
    const suitsGame = probe.major === 21
    const suitsTools = probe.major >= 17
    return {
      ok: suitsGame,
      version: probe.version,
      major: probe.major,
      suitsGame,
      suitsTools,
      error: suitsGame ? undefined : `That is Java ${probe.major}. Minecraft 1.21.1 needs Java 21${suitsTools ? ' (it can still run the decompiler)' : ' and the decompiler needs at least 17'}.`
    }
  })

  ipcMain.handle('java:clearCache', () => {
    clearJavaCache()
    return { ok: true }
  })

  ipcMain.handle('app:version', () => ({ version: app.getVersion(), electron: process.versions.electron, node: process.versions.node }))

  /**
   * Count this launch and say whether to remind.
   *
   * Called once from the renderer after the window is up, so the reminder never
   * slows startup and never appears before the app is usable. Nothing is gated:
   * the answer only decides whether a sentence is shown.
   */
  ipcMain.handle('licence:launch', (_e, opts: { activity?: { agentRunning?: boolean; buildRunning?: boolean; downloadRunning?: boolean }; sessionAlreadyNagged?: boolean } = {}) => {
    const cfg = loadConfig()
    const state = cfg.licence ?? { launchCount: 0, key: '', lastNagAt: 0 }
    const res = recordLaunch(state, { sessionAlreadyNagged: opts.sessionAlreadyNagged })
    saveConfig({ licence: res.state })
    const summary = licenceSummary(res.state)
    // The reminder is only *offered* here; the renderer decides when it can be
    // shown, because only it knows whether the user is mid-build.
    const canShow = res.showReminder && mayInterrupt(opts.activity ?? {}) && !summary.licensed
    return { showReminder: canShow, text: canShow ? reminderText(res.state) : null, summary }
  })

  /** Dismiss the reminder: the counter resets, so the next one is 15 launches away. */
  ipcMain.handle('licence:dismiss', () => {
    const cfg = loadConfig()
    const next = dismissReminder(cfg.licence ?? { launchCount: 0, key: '', lastNagAt: 0 })
    saveConfig({ licence: next })
    return { ok: true, summary: licenceSummary(next) }
  })

  /** What the licence panel says, and the terms themselves so the UI cannot drift. */
  ipcMain.handle('licence:status', () => {
    const cfg = loadConfig()
    const state = cfg.licence ?? { launchCount: 0, key: '', lastNagAt: 0 }
    return { summary: licenceSummary(state), launches: state.launchCount, terms: LICENCE_TERMS }
  })

  /**
   * Record a commercial licence key.
   *
   * Shape-checked only, on purpose: there is no licence server and no phone-home,
   * so a solo developer on a plane is never locked out. The key is a record for
   * the user's own paperwork; the terms are enforced by the licence itself.
   */
  ipcMain.handle('licence:setKey', (_e, key: string) => {
    const cfg = loadConfig()
    const clean = (key ?? '').trim()
    const next = { ...(cfg.licence ?? { launchCount: 0, key: '', lastNagAt: 0 }), key: clean }
    saveConfig({ licence: next })
    return { ok: looksLikeCommercialKey(clean) || clean === '', summary: licenceSummary(next) }
  })

  ipcMain.handle('env:report', async (): Promise<EnvReport> => {
    const cfg = loadConfig()
    const javaPick = resolveJava(cfg.javaPath)
    const java = javaPick.path
    const version = javaPick.version ?? null
    const gh = await ghPreflight(cfg.github, cfg.workspaceDir).catch(() => ({ ghFound: false, authed: false, repoOk: false, identity: undefined, messages: ['gh check failed'] }))
    const instance = cfg.game.instances.find((i) => i.id === cfg.game.activeInstanceId)
    const items: EnvReport['items'] = [
      (() => {
        const provider = (cfg.provider || 'anthropic') as ProviderId
        const def = PROVIDERS.find((p) => p.id === provider)
        const label = def?.label ?? 'AI provider'
        const keyed = !!effectiveApiKey()
        const needed = requiresKey(provider)
        return {
          id: 'key',
          label: provider === 'anthropic' ? 'Anthropic API key' : `API key (${label})`,
          ok: keyed || !needed,
          detail: keyed ? 'Configured' : needed ? 'Missing' : `${label} needs no key`,
          fix: needed
            ? `Paste your ${label} key in Settings, or switch to a free provider (it is stored only on this machine).`
            : ''
        }
      })(),
      {
        id: 'java',
        label: 'Java 21',
        ok: !!java && !!version?.startsWith('21'),
        detail: java ? `Java ${version} at ${java}` : 'Not found',
        fix: javaPick.error ?? 'Install Temurin/Microsoft OpenJDK 21, or set the java.exe path in Settings.'
      },
      {
        id: 'gh',
        label: 'GitHub account',
        ok: gh.authed,
        detail: gh.authed ? `Signed in${gh.identity ? ` as ${gh.identity.login}` : ''}` : gh.ghFound ? 'Not signed in' : 'Not signed in',
        fix: 'Sign in from Settings > GitHub. No GitHub CLI needed.'
      },
      {
        id: 'repo',
        label: 'GitHub repo',
        ok: gh.repoOk,
        detail: gh.repoOk ? `${cfg.github.owner}/${cfg.github.repo}` : 'Not reachable',
        fix: 'Create or select a repo in Settings > GitHub.'
      },
      {
        id: 'project',
        label: 'Mod project',
        ok: !!cfg.workspaceDir && isGradleProject(cfg.workspaceDir),
        detail: cfg.workspaceDir || 'No folder selected',
        fix: 'Create a new mod or open an existing folder.'
      },
      {
        id: 'instance',
        label: 'Test instance',
        ok: !!instance && fs.existsSync(instance.path),
        detail: instance ? `${instance.name} (${instance.kind})` : 'Not configured',
        fix: 'Scan for a Technic pack or pick a folder in Settings.'
      }
    ]
    return { ok: items.every((i) => i.ok), items }
  })

  // ---------------- GitHub sign-in ----------------
  /**
   * One place that answers "am I signed in, and can I actually push?".
   * Called by Settings on open, by the pre-build check and by env_report.
   */
  ipcMain.handle('github:status', async (): Promise<GithubStatus> => {
    const cfg = loadConfig()
    const auth = readAuth()
    const cliVer = await run('gh', ['--version'], { timeoutMs: 15000 }).catch(() => null)
    const ghCliFound = !!cliVer && cliVer.code === 0
    if (!auth) {
      return { connected: false, login: '', scopes: [], method: 'pat', savedAt: 0, ghCliFound, repoOk: false, repoMessage: 'Not signed in to GitHub.' }
    }
    try {
      const user = await fetchUser(auth.token)
      // The name can change; keep the stored copy in step with the account.
      const pre = await ghPreflight(cfg.github, cfg.workspaceDir).catch(() => null)
      return {
        connected: true,
        login: user.login,
        name: user.name,
        avatarUrl: user.avatarUrl,
        scopes: user.scopes.length ? user.scopes : auth.scopes,
        method: auth.method,
        savedAt: auth.savedAt,
        ghCliFound,
        repoOk: !!pre?.repoOk,
        repoMessage: pre?.messages.join(' · ')
      }
    } catch (e) {
      return {
        connected: false,
        login: auth.login,
        scopes: auth.scopes,
        method: auth.method,
        savedAt: auth.savedAt,
        ghCliFound,
        repoOk: false,
        repoMessage: 'The stored GitHub token is no longer valid.',
        error: (e as Error).message
      }
    }
  })

  /**
   * Device flow: returns a code for the UI, then resolves once the user approves.
   * The renderer shows the code and the "open github.com" button; this handler
   * stays pending so one round trip covers the whole sign-in.
   */
  ipcMain.handle('github:loginDevice', async (_e, opts: { openBrowser?: boolean } = {}) => {
    let grant
    try {
      grant = await beginDeviceFlow()
    } catch (e) {
      // Device flow refused (client id revoked / blocked). Fall back to the
      // loopback web flow, which needs no code entry.
      const err = e as Error
      if ((err as { code?: string }).code === 'device_unavailable') {
        try {
          const auth = await beginWebFlow()
          resetSession()
          return { ok: true, auth: redactAuth(auth) }
        } catch (inner) {
          return { ok: false, error: (inner as Error).message }
        }
      }
      return { ok: false, error: err.message }
    }
    send('github:device-code', {
      userCode: grant.userCode,
      verificationUri: grant.verificationUri,
      verificationUriComplete: grant.verificationUriComplete,
      expiresInSec: grant.expiresInSec
    })
    if (opts.openBrowser !== false) await openVerificationPage(grant)
    try {
      const auth = await awaitDeviceApproval(grant, undefined, (secondsLeft) => send('github:device-tick', { secondsLeft }))
      resetSession()
      return { ok: true, auth: redactAuth(auth) }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle('github:loginToken', async (_e, token: string) => {
    try {
      const auth = await loginWithToken(token)
      resetSession()
      return { ok: true, auth: redactAuth(auth) }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle('github:logout', () => {
    githubLogout()
    return { ok: true }
  })

  ipcMain.handle('github:authPath', () => authFilePath())

  ipcMain.handle('github:openDevicePage', () => shell.openExternal('https://github.com/login/device'))

  // ---------------- reference mods (decompiled) ----------------
  ipcMain.handle('ref:list', (): ReferenceModUi[] => listReferences().map(toRefUi))

  ipcMain.handle('ref:resolve', async (_e, input: string) => {
    const parsed = parseRepoRef(input)
    if (!parsed) return { ok: false, error: 'Enter a GitHub repo like owner/name or a github.com URL.' }
    if (!authToken()) return { ok: false, error: 'Sign in to GitHub first — release listings use the API.', needsAuth: true }
    try {
      const releases = await listReleases(parsed.owner, parsed.repo)
      return {
        ok: true,
        repo: `${parsed.owner}/${parsed.repo}`,
        releases: releases.map((r) => ({
          tag: r.tag,
          name: r.name,
          publishedAt: r.publishedAt,
          prerelease: r.prerelease,
          jars: r.assets.filter((a) => /\.jar$/i.test(a.name)).map((a) => ({ name: a.name, size: a.size, downloads: a.downloads })),
          recommended: pickModJar(r.assets)?.name
        }))
      }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle('ref:addGithub', async (_e, opts: { repo: string; tag?: string; assetName?: string }) => {
    const parsed = parseRepoRef(opts.repo)
    if (!parsed) return { ok: false, error: 'Enter a GitHub repo like owner/name.' }
    const cfg = loadConfig()
    try {
      const res = await addFromGithub({
        owner: parsed.owner,
        repo: parsed.repo,
        releaseTag: opts.tag,
        assetName: opts.assetName,
        javaPath: cfg.javaPath,
        customJar: cfg.decompilerJar || undefined,
        onLine: (line) => send('ref:line', { line })
      })
      if (res.mod && cfg.workspaceDir) {
        ensureReferenceIgnored(cfg.workspaceDir)
        send('ref:list-changed')
      }
      return res.ok ? { ok: true, mod: toRefUi(res.mod!) } : { ok: false, error: res.error }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle('ref:addFiles', async (_e, opts: { title?: string } = {}) => {
    const cfg = loadConfig()
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const picked = await dialog.showOpenDialog(win, {
      title: 'Pick a mod jar to decompile',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Mod jars or zips', extensions: ['jar', 'zip'] }]
    })
    if (picked.canceled || !picked.filePaths.length) return { ok: false, error: 'cancelled' }
    const added: ReferenceModUi[] = []
    const errors: string[] = []
    for (const file of picked.filePaths) {
      const res = await addFromFile({
        jarPath: file,
        title: opts.title,
        javaPath: cfg.javaPath,
        customJar: cfg.decompilerJar || undefined,
        onLine: (line) => send('ref:line', { line })
      })
      if (res.ok && res.mod) added.push(toRefUi(res.mod))
      else errors.push(`${path.basename(file)}: ${res.error ?? 'failed'}`)
    }
    if (added.length && cfg.workspaceDir) ensureReferenceIgnored(cfg.workspaceDir)
    return { ok: added.length > 0, mods: added, error: errors.join(' · ') || undefined }
  })

  ipcMain.handle('ref:remove', (_e, id: string) => {
    const mods = removeReference(id)
    return { ok: true, mods: mods.map(toRefUi) }
  })

  /** Copy decompiled sources into <project>/reference/<slug> so the agent can read them. */
  ipcMain.handle('ref:link', (_e, id: string) => {
    const cfg = loadConfig()
    if (!cfg.workspaceDir) return { ok: false, error: 'Open a mod project first.' }
    ensureReferenceIgnored(cfg.workspaceDir)
    const res = linkToProject(id, cfg.workspaceDir)
    if (res.ok) resetSession()
    return res
  })

  /* -------------------------------------------------------- past mistakes */

  ipcMain.handle('learn:list', () => listLessons())

  ipcMain.handle('learn:recall', (_e, opts: { error: string; loader?: Loader; mcVersion?: string }) =>
    recall(opts.error, { loader: opts.loader, mcVersion: opts.mcVersion })
  )

  ipcMain.handle('learn:update', (_e, opts: { id: string; rule?: string; fix?: string; avoid?: string }) =>
    confirmLesson(opts.id, { rule: opts.rule, fix: opts.fix, avoid: opts.avoid })
  )

  ipcMain.handle('learn:remove', (_e, id: string) => retireLesson(id))
  ipcMain.handle('learn:clear', () => {
    clearLessons()
    return []
  })

  /* -------------------------------------------------- gameplay clips / vision */

  ipcMain.handle('clip:start', async (_e, opts: { durationMs?: number; fps?: number; note?: string } = {}) => {
    if (isRecording()) return { ok: false, error: 'A clip is already being recorded.' }
    send('clip:started', { maxMs: MAX_CLIP_MS })
    // The recorder resolves only when the clip ends, so this handler is awaited
    // by the renderer for the whole capture. Progress arrives on clip:frame.
    const clip = await startClip({
      durationMs: opts.durationMs,
      fps: opts.fps,
      note: opts.note,
      grab: captureFrameBuffer,
      onFrame: (frame, index, total) => send('clip:frame', { t: frame.t, index, total, path: frame.path }),
      onDone: (done) => send('clip:done', { clip: done })
    })
    return { ok: true, clip }
  })

  ipcMain.handle('clip:stop', () => stopClip())
  ipcMain.handle('clip:list', () => listClips())
  ipcMain.handle('clip:get', (_e, id: string) => getClip(id))
  ipcMain.handle('clip:remove', (_e, id: string) => deleteClip(id))

  /** Send the clip's frames to a vision model and store the write-up. */
  ipcMain.handle('clip:analyse', async (_e, opts: { id: string; goal?: string; model?: string; mode?: 'bug' | 'look' }) => {
    const clip = getClip(opts.id)
    if (!clip) return { ok: false, error: 'Unknown clip.' }
    if (!clip.frames.length) return { ok: false, error: 'That clip has no frames.' }
    send('clip:analysing', { id: clip.id })
    // One rule shared with the agent's clip tool, so a clip analyses the same
    // way however it was triggered.
    const v = resolveVisionModel(opts.model)
    const res = await analyseClip({
      clip,
      goal: opts.goal,
      mode: opts.mode,
      model: v.model,
      apiKey: v.apiKey,
      baseUrl: v.baseUrl,
      auth: v.auth,
      providerLabel: v.providerLabel
    })
    if (res.ok && res.text) {
      attachAnalysis(clip.id, { model: res.model ?? 'vision', text: res.text, frames: res.frames ?? 0, mode: opts.mode })
    }
    return res
  })

  /** Text digest, injected into the agent conversation on request. */
  ipcMain.handle('clip:digest', (_e, id: string) => {
    const clip = getClip(id)
    return clip ? { ok: true, text: clipDigest(clip) } : { ok: false, error: 'Unknown clip.' }
  })

  /* ----------------------------------------------------------- evolution */

  const evolveLogPath = (): string => path.join(app.getPath('userData'), 'logs', 'evolution.log')

  /**
   * A classpath for compiling the evaluation task: the Minecraft and NeoForge
   * jars the user's own dev workspace already downloaded.
   *
   * Without them, `javac` cannot resolve `@Mod` or `DeferredRegister`, every
   * candidate would score zero on quality, and the loop would be measuring
   * nothing. Returning undefined is honest: evaluation then reports that it could
   * not verify, instead of silently rewarding compile failure.
   */
  const neoClasspath = (workspace: string): string | undefined => {
    const roots = [
      path.join(workspace, '.gradle', 'loom-cache'),
      path.join(workspace, 'build', 'moddev'),
      path.join(workspace, '.gradle', 'caches', 'modules-2', 'files-2.1')
    ]
    const jars: string[] = []
    const walk = (dir: string, depth: number): void => {
      if (depth > 6) return
      let entries: fs.Dirent[]
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true })
      } catch {
        return
      }
      for (const e of entries) {
        const full = path.join(dir, e.name)
        if (e.isDirectory()) walk(full, depth + 1)
        else if (e.name.endsWith('.jar') && /neoforge|minecraft|client-extra|mcp/i.test(e.name)) jars.push(full)
      }
    }
    for (const r of roots) walk(r, 0)
    if (!jars.length) return undefined
    return jars.slice(0, 40).join(path.delimiter)
  }
  /* ----------------------------------------------------------- evolution */

  /** The app's own sources, which is what a generation forks from. */
  const appSourcesDir = app.isPackaged ? path.join(process.resourcesPath, 'app-src') : app.getAppPath()

  let evolving = false
  let evolveAbort = new AbortController()

  ipcMain.handle('evolve:status', () => {
    try {
      ensureBaseline(appSourcesDir)
    } catch {
      /* a read-only install still gets to see the store it already has */
    }
    const store = loadStore()
    const active = activeGeneration(store)
    const cfg = loadConfig()
    return {
      ok: true,
      running: evolving,
      paused: store.paused,
      active: active ? { id: active.id, thesis: active.identity.thesis, score: active.score, status: active.status } : null,
      best: (() => {
        const b = bestGeneration(store)
        return b ? { id: b.id, score: b.score } : null
      })(),
      generations: store.generations.map((g) => ({
        id: g.id,
        createdAt: g.createdAt,
        thesis: g.identity.thesis,
        score: g.score,
        parts: g.parts,
        status: g.status,
        outcome: g.outcome,
        parent: g.parent,
        builds: g.metrics?.builds,
        classBytes: g.metrics?.classBytes,
        sourceBytes: g.metrics?.sourceBytes,
        buildMs: g.metrics?.buildMs,
        minHeapMb: g.metrics?.minHeapMb,
        note: g.metrics?.note
      })),
      rules: store.rules ?? DEFAULT_RULES,
      config: {
        evolving: cfg.evolving,
        evolveCount: cfg.evolveCount,
        evolveMaxGenerations: cfg.evolveMaxGenerations,
        evolveMaxHeapMb: cfg.evolveMaxHeapMb
      },
      /** What the current weights mean in words, so the numbers are not opaque. */
      instructions: rulesToInstructions(store.rules ?? DEFAULT_RULES, { maxHeapMb: cfg.evolveMaxHeapMb }),
      /** Which model would do the mutating — the same one the chat uses. */
      mutator: describeRunTarget(cfg),
      sourcesDir: appSourcesDir
    }
  })

  ipcMain.handle('evolve:rules', (_e, rules: { quality: number; speed: number; size: number; ram: number }) => {
    const store = loadStore()
    const clean = {
      quality: Math.max(0, Math.min(100, Math.round(rules.quality))),
      speed: Math.max(0, Math.min(100, Math.round(rules.speed))),
      size: Math.max(0, Math.min(100, Math.round(rules.size))),
      ram: Math.max(0, Math.min(100, Math.round(rules.ram)))
    }
    store.rules = clean
    saveStore(store)
    saveConfig({ evolveRules: clean })
    return { ok: true, rules: clean, instructions: rulesToInstructions(clean, { maxHeapMb: loadConfig().evolveMaxHeapMb }) }
  })

  ipcMain.handle('evolve:pause', (_e, paused: boolean) => {
    const store = loadStore()
    store.paused = !!paused
    saveStore(store)
    if (paused) evolveAbort.abort()
    return { ok: true, paused: store.paused }
  })

  ipcMain.handle('evolve:promote', (_e, id: number) => {
    const store = loadStore()
    const gen = store.generations.find((g) => g.id === id)
    if (!gen) return { ok: false, error: 'no such generation' }
    promote(store, id)
    // Promoting is only bookkeeping until the app restarts: the running process
    // still has the old prompt loaded. Saying so is better than pretending the
    // change is live.
    return { ok: true, needsRestart: id !== store.active || true }
  })

  /**
   * Run the loop.
   *
   * The mutator is a one-shot agent run with the *current* app prompt (so its own
   * behaviour is not affected by the mutation it is writing), and the candidate is
   * evaluated by compiling its prompt and asking it to solve a fixed task.
   */
  ipcMain.handle('evolve:run', async (_e, count?: number) => {
    if (evolving) return { ok: false, error: 'the loop is already running' }
    const cfg = loadConfig()
    const store = loadStore()
    if (!cfg.evolving) return { ok: false, error: 'evolution is off — enable it first' }

    evolving = true
    evolveAbort = new AbortController()
    // javac for the probe and the compile check. 17 rather than 21 because the
    // evaluation task only needs to compile against NeoForge's own level.
    const java = resolveToolJava(cfg.javaPath).path ?? undefined
    const classpath = neoClasspath(cfg.workspaceDir)
    try {
      const results = await evolveMany(count ?? cfg.evolveCount ?? 3, {
        appDir: appSourcesDir,
        askMutator: async (prompt) => {
          const s = ensureSession()
          return s.askOnce(prompt)
        },
        askCandidate: async (genomeDir, prompt) => {
          // A fresh session per candidate so one cannot reuse the other's state.
          const s = ensureSession()
          return s.askOnce(prompt, { genomeDir })
        },
        classpath,
        javaPath: java,
        signal: evolveAbort.signal,
        onStep: (step) => send('evolve:step', step)
      })
      const promoted = results.filter((r) => r.promoted).length
      send('evolve:done', { results: results.length, promoted })
      return {
        ok: true,
        results: results.map((r) => ({ ok: r.ok, verdict: r.verdict, error: r.error, id: r.generation?.id, promoted: r.promoted })),
        promoted,
        logPath: evolveLogPath()
      }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    } finally {
      evolving = false
    }
  })

  ipcMain.handle('evolve:log', () => {
    try {
      return { ok: true, text: fs.readFileSync(evolveLogPath(), 'utf8').slice(-40_000) }
    } catch {
      return { ok: true, text: '(no log yet — run one generation first)' }
    }
  })

  /** Hand the active generation's genome text to the diff view. */
  ipcMain.handle('evolve:genome', (_e, id: number) => {
    const store = loadStore()
    const gen = store.generations.find((g) => g.id === id)
    if (!gen) return { ok: false, error: 'no such generation' }
    const files: { path: string; text: string }[] = []
    for (const rel of ['src/main/agent/prompt.ts', 'src/main/agent/orchestrator.ts', 'src/main/agent/tools.ts']) {
      try {
        files.push({ path: rel, text: fs.readFileSync(path.join(gen.dir, rel), 'utf8') })
      } catch {
        /* missing in that generation */
      }
    }
    return { ok: true, files }
  })

  /* --------------------------------------------- modes and model switching */

  /**
   * What each mode would do right now, before the user commits to it.
   *
   * Deep research in particular needs to say *which* model it will spend on —
   * "the best available" is only honest if the user can see what that means on
   * their own keys, and that it will cost money.
   */
  /**
   * The 3D model panel's data. The paths are computed from the project's
   * Minecraft version rather than hardcoded, because a 1.12 project has no
   * geo/ folder and showing one would send the user looking for files that
   * nothing reads.
   */
  ipcMain.handle('models:info', () => {
    const cfg = loadConfig()
    const dir = cfg.workspaceDir
    const props = readProps(path.join(dir, 'gradle.properties'))
    const mcVersion = detectMcVersion(props)
    const modId = props.mod_id ?? props.modid ?? 'modid'
    const layout = assetLayout({ mcVersion, modId })
    return {
      ok: true,
      modId,
      mcVersion,
      legacy: layout.legacy,
      note: layout.note,
      folders: {
        blockModels: layout.blockModels,
        itemModels: layout.itemModels,
        blockstates: layout.blockstates,
        geo: layout.geo,
        animations: layout.animations
      }
    }
  })

  /**
   * Write a starting model immediately, without a model call.
   *
   * This exists because "generate a model" is deterministic: there is nothing
   * for an LLM to decide, and routing it through chat costs a turn and can add
   * the exact kind of invented coordinate that makes a model invisible. The
   * agent still gets the tool for cases that need judgement (a mob that matches
   * a described creature); this is the button for the common case.
   */
  /**
   * What this project can render, and the honest verdict on realism. Shown next
   * to the texture and shader controls so the user is not told to write a
   * coreShaders file for a version that has never loaded one.
   */
  ipcMain.handle('renderer:capabilities', () => {
    const cfg = loadConfig()
    const props = readProps(path.join(cfg.workspaceDir, 'gradle.properties'))
    const mcVersion = detectMcVersion(props)
    return {
      ok: true,
      mcVersion,
      loader: detectLoader(props),
      support: rendererSupport(mcVersion),
      verdict: realismVerdict(mcVersion)
    }
  })

  /**
   * The shader catalogue for this project, plus a recommendation per use case.
   *
   * `available` is what actually applies to this version and loader; `all` is
   * everything, so the UI can show what exists and grey out what does not —
   * "Photon, not for your version" is more useful than Photon silently vanishing.
   */
  ipcMain.handle('shaders:catalogue', () => {
    const cfg = loadConfig()
    const props = readProps(path.join(cfg.workspaceDir, 'gradle.properties'))
    const mcVersion = detectMcVersion(props)
    const loader = detectLoader(props)
    const available = catalogueFor(mcVersion, loader)
    const all = fullCatalogue()
    const recommendations = Object.fromEntries(
      (Object.keys(USE_CASES) as UseCase[]).map((useCase) => [useCase, recommend({ useCase, mcVersion, loader })])
    )
    return { ok: true, mcVersion, loader, useCases: USE_CASES, available, all, recommendations }
  })

  /** Conflict check for a set the user has assembled. */
  ipcMain.handle('shaders:check', (_e, ids: string[]) => {
    const cfg = loadConfig()
    const mcVersion = detectMcVersion(readProps(path.join(cfg.workspaceDir, 'gradle.properties')))
    return { ok: true, notes: compatibilityNotes(ids ?? [], mcVersion) }
  })

  /** Ask the agent about a specific use case, from the panel. */
  ipcMain.handle('shaders:explain', (_e, useCase: UseCase) => {
    const cfg = loadConfig()
    const props = readProps(path.join(cfg.workspaceDir, 'gradle.properties'))
    const mcVersion = detectMcVersion(props)
    const loader = detectLoader(props)
    const rec = recommend({ useCase, mcVersion, loader })
    return { ok: true, recommendation: rec }
  })

  /** Write one generated texture as a real PNG in the folder the game reads. */
  ipcMain.handle(
    'textures:create',
    (
      _e,
      req: { name: string; kind?: 'block' | 'item'; pattern?: keyof typeof PATTERNS; palette?: keyof typeof PALETTES; size?: number; silhouette?: boolean }
    ) => {
      const cfg = loadConfig()
      const props = readProps(path.join(cfg.workspaceDir, 'gradle.properties'))
      const modId = (props.mod_id ?? props.modid ?? 'modid').trim()
      const name = (req.name ?? '').trim().toLowerCase()
      if (!/^[a-z0-9_]{2,48}$/.test(name)) {
        return { ok: false, error: 'Use 2-48 lowercase letters, digits or underscores — this becomes the file name and the texture id.' }
      }
      if (!/^[a-z0-9_]{2,48}$/.test(modId)) {
        return { ok: false, error: `The project's mod id (${modId}) is not set in gradle.properties.` }
      }
      const kind = req.kind ?? 'block'
      const rel = `src/main/resources/assets/${modId}/textures/${texturePathFor(kind, name)}.png`
      try {
        const png = texturePng({
          name,
          pattern: req.pattern ?? 'noise',
          palette: req.palette ?? 'stone',
          size: req.size ?? 16,
          transparentBackground: Boolean(req.silhouette) && kind === 'item'
        })
        const full = path.join(cfg.workspaceDir, rel)
        fs.mkdirSync(path.dirname(full), { recursive: true })
        fs.writeFileSync(full, png)
        return { ok: true, path: rel, bytes: png.length, ref: `${modId}:${texturePathFor(kind, name)}` }
      } catch (e) {
        return { ok: false, error: (e as Error).message }
      }
    }
  )

  ipcMain.handle(
    'models:create',
    (
      _e,
      req: { name: string; kind: 'block' | 'item' | 'entity' | 'animation'; texture?: string; skeleton?: 'none' | 'quadruped'; size?: [number, number, number] }
    ) => {
      const cfg = loadConfig()
      const dir = cfg.workspaceDir
      const props = readProps(path.join(dir, 'gradle.properties'))
      const mcVersion = detectMcVersion(props)
      const modId = (props.mod_id ?? props.modid ?? 'modid').trim()
      const name = (req.name ?? '').trim()
      if (!/^[a-z0-9_]{2,48}$/.test(name)) {
        return { ok: false, error: 'Use 2-48 lowercase letters, digits or underscores for the name (it becomes a file name and a registry id).' }
      }
      if (!/^[a-z0-9_]{2,48}$/.test(modId)) {
        return { ok: false, error: `The project's mod id (${modId}) is not set in gradle.properties, so asset paths cannot be built.` }
      }
      const layout = assetLayout({ mcVersion, modId })
      if (layout.legacy && (req.kind === 'entity' || req.kind === 'animation')) {
        return {
          ok: false,
          error: `Minecraft ${mcVersion} has no JSON entity models or animations. A 1.12 mob is a Java ModelBase class — ask the agent for one.`
        }
      }

      const writes: { path: string; text: string; kind: 'block' | 'item' | 'entity' | 'animation' | 'blockstate' }[] = []
      try {
        if (req.kind === 'block') {
          const tex = textureRef(modId, req.texture, `block/${name}`)
          const size = req.size ?? [16, 16, 16]
          const full = size[0] === 16 && size[1] === 16 && size[2] === 16
          writes.push({
            path: modelPaths({ modId, name, kind: 'block', mcVersion }),
            kind: 'block',
            text: blockModelJson(
              full
                ? { parent: 'minecraft:block/cube_all', all: tex }
                : { textures: { all: tex }, elements: [{ origin: [8 - size[0] / 2, 0, 8 - size[2] / 2], size, uv: [0, 0] }] }
            )
          })
          writes.push({ path: `${layout.blockstates}/${name}.json`, kind: 'blockstate', text: blockstateJson({ mcVersion, modelId: `${modId}:block/${name}` }) })
        } else if (req.kind === 'item') {
          writes.push({
            path: modelPaths({ modId, name, kind: 'item', mcVersion }),
            kind: 'item',
            text: blockModelJson({ parent: 'minecraft:item/generated', all: textureRef(modId, req.texture, `item/${name}`) })
          })
        } else {
          const bones = req.skeleton === 'quadruped' ? QUADRUPED_BONES(8, 6) : [{ name: 'root', pivot: [0, 8, 0] as [number, number, number], boxes: [{ origin: [-4, 0, -4] as [number, number, number], size: [8, 16, 8] as [number, number, number], uv: [0, 0] as [number, number] }] }]
          writes.push({
            path: modelPaths({ modId, name, kind: 'entity', mcVersion }),
            kind: 'entity',
            text: entityModelJson({ identifier: `geometry.${modId}.${name}`, bones })
          })
          if (req.kind === 'animation') {
            if (req.skeleton !== 'quadruped') {
              return { ok: false, error: 'A walk cycle needs the quadruped skeleton, because it animates named bones — pick "quadruped" to generate both.' }
            }
            writes.push({
              path: modelPaths({ modId, name: `${name}.walk`, kind: 'animation', mcVersion }),
              kind: 'animation',
              text: animationJson(quadrupedWalk(`animation.${modId}.${name}.walk`))
            })
          }
        }
      } catch (e) {
        return { ok: false, error: (e as Error).message }
      }

      const res = writeModels(dir, writes)
      if (!res.ok) {
        return {
          ok: false,
          error: res.issues.filter((i) => i.severity === 'error').map((i) => i.message).join('\n'),
          issues: res.issues,
          written: res.written
        }
      }
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send('project:changed', {})
      const texture = req.kind === 'block' || req.kind === 'item' ? textureRef(modId, req.texture, `${req.kind === 'block' ? 'block' : 'item'}/${name}`) : null
      return { ok: true, written: res.written, issues: res.issues, texture, textureFile: texture ? textureFile(modId, texture) : null }
    }
  )

  ipcMain.handle('modes:status', () => {
    const cfg = loadConfig()
    const best = bestAvailable(cfg)
    return {
      mode: runMode(cfg),
      learningMode: cfg.learningMode,
      deepResearch: cfg.deepResearch,
      autoSwitch: cfg.autoSwitch,
      autoSwitchLimit: cfg.autoSwitchLimit,
      autoSwitchIncludeLocal: cfg.autoSwitchIncludeLocal,
      researchTopic: cfg.researchTopic,
      runningOn: describeRunTarget(cfg),
      best: best
        ? { provider: best.provider, model: best.model, label: best.label, free: best.free, why: best.why }
        : null,
      lessons: listLessons().length,
      research: loadResearch()
    }
  })

  ipcMain.handle('modes:set', (_e, patch: { learningMode?: boolean; deepResearch?: boolean; researchTopic?: string }) => {
    const next = saveConfig(patch)
    log('app', 'info', 'mode changed', { mode: runMode(next), patch }, 2)
    // Turning deep research on without a topic would make the next run research
    // nothing in particular, which wastes the most expensive model available.
    return {
      ok: true,
      mode: runMode(next),
      needsTopic: next.deepResearch && !next.researchTopic.trim(),
      researchTopic: next.researchTopic
    }
  })

  /** Lessons written by study or research, so the panel can show the payoff. */
  ipcMain.handle('modes:knowledge', (_e, topic?: string) => {
    if (topic?.trim()) return knowledgeOn(topic)
    return listLessons().filter((l) => l.kind === 'topic' || l.kind === 'research')
  })

  ipcMain.handle('modes:startResearch', (_e, topic: string) => {
    const clean = topic.trim()
    if (!clean) return { ok: false, error: 'Give the research run a topic first.' }
    const cfg = loadConfig()
    const next = saveConfig({ deepResearch: true, researchTopic: clean })
    const dir = researchDir(cfg.workspaceDir)
    saveResearch({ topic: clean, startedAt: Date.now(), notes: [], model: describeRunTarget(next) })
    send('modes:changed', { mode: runMode(next) })
    return { ok: true, topic: clean, dir }
  })

  ipcMain.handle('modes:stopResearch', () => {
    const next = saveConfig({ deepResearch: false })
    saveResearch(null)
    send('modes:changed', { mode: runMode(next) })
    return { ok: true }
  })

  ipcMain.handle('modes:researchDir', () => researchDir(loadConfig().workspaceDir))

  /* ------------------------------------------------------- editable forks */

  ipcMain.handle('fork:list', () =>
    listForks().map((f) => ({ ...f, files: countForkSources(f.dir) }))
  )

  ipcMain.handle('fork:suggest', (_e, referenceId: string) => {
    const mod = listReferences().find((m) => m.id === referenceId)
    if (!mod) return { ok: false, error: 'Unknown reference mod.' }
    return { ok: true, ...suggestedTarget(mod), title: mod.title, license: mod.license, repo: mod.repo }
  })

  ipcMain.handle('fork:create', (_e, opts: { referenceId: string; loader?: Loader; mcVersion?: string; loaderVersion?: string; parentDir?: string }) => {
    const res = createFork(opts)
    if (res.ok) send('fork:list-changed')
    return res
  })

  ipcMain.handle('fork:remove', (_e, id: string) => {
    const rest = removeFork(id)
    send('fork:list-changed')
    return rest
  })

  /**
   * Open a fork as the project everything else acts on.
   *
   * It used to return the path and nothing else, so the agent, the build and the
   * project summary all kept pointing at whatever `workspaceDir` was — which is
   * how "Build on GitHub" could be pressed for a fork and act on a different
   * folder, then report that the folder was not a git repository.
   */
  ipcMain.handle('fork:open', (_e, id: string) => {
    const fork = getFork(id)
    if (!fork) return { ok: false, error: 'Unknown fork.' }
    if (!fs.existsSync(fork.dir)) return { ok: false, error: `The fork folder is gone: ${fork.dir}` }
    saveConfig({ activeDir: fork.dir })
    rememberProject(fork.dir)
    resetSession()
    return { ok: true, dir: fork.dir }
  })

  /**
   * Remember a project, so the dropdown can offer it later.
   *
   * Called from every path that opens one — scaffold, switch, fork, port — rather
   * than from the dropdown alone, or a project created and never switched to
   * would not be remembered.
   */
  function rememberProject(dir: string): void {
    const key = projectKey(dir)
    if (!key) return
    const cfg = loadConfig()
    const rest = cfg.knownProjects.filter((p) => projectKey(p.dir) !== key).slice(0, 24)
    saveConfig({ knownProjects: [{ dir, lastOpenedAt: Date.now() }, ...rest] })
  }

  /**
   * Every project the app can name, from both sources.
   *
   * Tracked projects are authoritative — a fork lives under userData and no
   * amount of looking around would find it. Scanned projects are what makes a
   * projects folder full of existing work usable without opening each one by
   * hand. A folder that has been deleted is still listed, marked, because a
   * project vanishing from the list with no explanation looks like data loss.
   */
  ipcMain.handle('project:list', () => {
    const cfg = loadConfig()
    const active = activeProjectDir(cfg)
    const tracked = [
      ...cfg.knownProjects,
      // The scaffolded project and the open one are known whether or not they
      // were ever added to the tracked list (an older install has no list at all).
      ...(cfg.workspaceDir ? [{ dir: cfg.workspaceDir, lastOpenedAt: 0 }] : []),
      ...(cfg.activeDir ? [{ dir: cfg.activeDir, lastOpenedAt: 0 }] : [])
    ]

    const scanned: string[] = []
    const readdir = (d: string): string[] => fs.readdirSync(d)
    const roots = projectSearchRoots(
      [...tracked.map((t) => t.dir), ...listForks().map((f) => f.dir)],
      cfg.projectsRoot
    )
    for (const root of roots) {
      for (const found of scanForProjects(root, readdir, (a, b) => path.join(a, b))) {
        scanned.push(found)
      }
    }

    const projects = mergeProjects(tracked, scanned, {
      activeDir: active,
      exists: (d) => {
        try {
          return fs.statSync(d).isDirectory()
        } catch {
          return false
        }
      },
      describe: (d) => {
        try {
          const props = readProps(path.join(d, 'gradle.properties'))
          return {
            name: props.mod_name || undefined,
            modId: props.mod_id || undefined,
            mcVersion: props.minecraft_version || undefined,
            loader: props.neoforge_version ? 'neoforge' : props.forge_version ? 'forge' : props.fabric_loader_version ? 'fabric' : undefined
          }
        } catch {
          return null
        }
      }
    })
    // Scanning can surface a folder whose gradle.properties is unreadable; it is
    // still a project on disk, so it is offered under its folder name.
    return { ok: true, projects, activeDir: active, projectsRoot: cfg.projectsRoot }
  })

  /** Go back to the project the mod was scaffolded into. */
  ipcMain.handle('project:activate', (_e, dir: string) => {
    const target = (dir ?? '').trim()
    if (target && !fs.existsSync(target)) return { ok: false, error: `No such folder: ${target}` }
    saveConfig({ activeDir: target })
    if (target) rememberProject(target)
    resetSession()
    return { ok: true, dir: target || loadConfig().workspaceDir }
  })

  /** Read/write inside a fork, used by the reference panel's editor. */
  ipcMain.handle('fork:readFile', (_e, opts: { id: string; path: string }) => {
    const fork = getFork(opts.id)
    if (!fork) return { ok: false, error: 'Unknown fork.' }
    const full = safeJoin(fork.dir, opts.path)
    if (!full) return { ok: false, error: 'That path is outside the fork.' }
    try {
      return { ok: true, text: fs.readFileSync(full, 'utf8') }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle('fork:writeFile', (_e, opts: { id: string; path: string; text: string }) => {
    const fork = getFork(opts.id)
    if (!fork) return { ok: false, error: 'Unknown fork.' }
    const full = safeJoin(fork.dir, opts.path)
    if (!full) return { ok: false, error: 'That path is outside the fork.' }
    try {
      fs.mkdirSync(path.dirname(full), { recursive: true })
      fs.writeFileSync(full, opts.text, 'utf8')
      touchFork(fork.dir)
      return { ok: true }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle('fork:tree', (_e, id: string) => {
    const fork = getFork(id)
    if (!fork) return []
    return listTree(fork.dir, 800)
  })

  /* ------------------------------------------------ updating / converting */

  /**
   * What is this project, really? Read from the files, not the folder name —
   * an old 1.12.2 Forge mod is usually called something like "my-mod-1.12.2"
   * and gets renamed the moment someone changes the target.
   */
  ipcMain.handle('port:detect', (_e, dir: string) => {
    try {
      // A jar is read from its own metadata, not from a project folder.
      if (isJarPath(dir)) return { ok: true, project: detectJarProject(dir) }
      // A jar path that is not a jar is a typo, not a project: saying so beats
      // "no build files found", which reads as if the folder were the problem.
      if (/\.(jar|zip)$/i.test(dir) && !fs.existsSync(dir)) {
        return { ok: false, error: `There is no jar at ${dir}.` }
      }
      return { ok: true, project: detectProject(dir) }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  /**
   * Turn a jar path into the staging project the port works from.
   * Returns the folder to plan/convert, or an error when the jar cannot be
   * decompiled. Project folders pass straight through.
   */
  async function portSourceDir(source: string, fromMcVersion?: string): Promise<{ ok: boolean; dir?: string; error?: string }> {
    if (!isJarPath(source)) return { ok: true, dir: source }
    const cfg = loadConfig()
    const prepared = await prepareJarProject(source, {
      javaPath: cfg.javaPath,
      decompilerJar: cfg.decompilerJar || undefined,
      mcVersion: fromMcVersion
    })
    if (!prepared.ok || !prepared.dir) return { ok: false, error: prepared.error ?? 'Could not prepare that jar for updating.' }
    return { ok: true, dir: prepared.dir }
  }

  ipcMain.handle('port:plan', async (_e, opts: { dir: string; loader: Loader; mcVersion: string; fromMcVersion?: string }) => {
    try {
      const source = await portSourceDir(opts.dir, opts.fromMcVersion)
      if (!source.ok || !source.dir) return { ok: false, error: source.error }
      const plan = planPort(source.dir, { loader: opts.loader, mcVersion: opts.mcVersion })
      return { ok: true, plan }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle('port:report', async (_e, opts: { dir: string; loader: Loader; mcVersion: string; fromMcVersion?: string }) => {
    try {
      const source = await portSourceDir(opts.dir, opts.fromMcVersion)
      if (!source.ok || !source.dir) return { ok: false, error: source.error }
      const origin = isJarPath(opts.dir) ? { kind: 'jar' as const, file: path.basename(opts.dir), decompiled: true } : undefined
      return {
        ok: true,
        text: migrationReport(planPort(source.dir, { loader: opts.loader, mcVersion: opts.mcVersion }), new Date(), undefined, origin)
      }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  /**
   * Scan a loader file the user picked into an API index for one version.
   *
   * The Update tab asks for this file when a plan needs the target loader's
   * API and there is no index for it. Nothing is fetched here: the download is
   * the user's, from the loader's own site, and this only reads what they chose.
   */
  ipcMain.handle('port:scanLoaderApi', (_e, opts: { file: string; loader: Loader; mcVersion: string }) => {
    try {
      if (!opts?.file || !opts.loader || !opts.mcVersion) return { ok: false, error: 'A loader file, loader and version are all needed.' }
      const res = indexLoaderFile({ file: opts.file, loader: opts.loader, mcVersion: opts.mcVersion })
      if (!res.ok) return { ok: false, error: res.error }
      return { ok: true, classes: res.classes, path: res.path, status: loaderApiStatus(opts.loader, opts.mcVersion) }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle(
    'port:convert',
    async (
      _e,
      opts: {
        sourceDir: string
        targetDir: string
        loader: Loader
        mcVersion: string
        modVersion?: string
        author?: string
        license?: string
        backup?: boolean
        fromMcVersion?: string
        blockVariants?: boolean
      }
    ) => {
      const source = await portSourceDir(opts.sourceDir, opts.fromMcVersion)
      if (!source.ok || !source.dir) return { ok: false, error: source.error }
      const fromJar = isJarPath(opts.sourceDir)
      const res = convertProject({
        sourceDir: source.dir,
        targetDir: opts.targetDir,
        target: { loader: opts.loader, mcVersion: opts.mcVersion },
        modVersion: opts.modVersion,
        author: opts.author,
        license: opts.license,
        // A jar is never modified, and its staging folder is disposable, so
        // backing it up would only copy decompiled code nobody needs twice.
        backup: fromJar ? false : opts.backup,
        blockVariants: opts.blockVariants,
        origin: fromJar ? { kind: 'jar', file: path.basename(opts.sourceDir), decompiled: true } : undefined
      })
      if (res.ok) send('fork:list-changed')
      return res
    }
  )

  /**
   * What this project needs beyond Minecraft, and where to get it.
   *
   * The failure it answers: a port carries sources but not the build files that
   * declared their dependencies, so the new project fails with
   * "package com.simibubi.create does not exist" — a missing download, reported
   * as if it were broken code.
   *
   * `buildErrors` is what makes this useful rather than noisy: given a failed
   * build's output it can tell a missing dependency apart from a build file that
   * cannot resolve Minecraft at all, which need completely different fixes.
   */
  ipcMain.handle('deps:scan', (_e, opts: { dir?: string; buildErrors?: string[] } = {}) => {
    const cfg = loadConfig()
    const dir = opts.dir || activeProjectDir(cfg)
    if (!dir) return { ok: false, error: 'No project open.', dependencies: [], gameClassErrors: [], filesScanned: 0 }
    const props = parseProps(path.join(dir, 'gradle.properties'))
    const scan = scanDependencies({ dir, buildErrors: opts.buildErrors })
    return {
      ok: true,
      dir,
      mcVersion: detectMcVersion(props),
      loader: detectLoader(props),
      filesScanned: scan.filesScanned,
      gameClassErrors: scan.gameClassErrors,
      dependencies: scan.dependencies.filter((d) => d.kind !== 'game')
    }
  })

  /** Candidate downloads for one dependency, from Modrinth. */
  ipcMain.handle('deps:find', async (_e, opts: { package: string; name?: string; dir?: string }) => {
    const cfg = loadConfig()
    const dir = opts.dir || activeProjectDir(cfg)
    const props = dir ? parseProps(path.join(dir, 'gradle.properties')) : {}
    const mcVersion = detectMcVersion(props)
    const loader = detectLoader(props)
    const res = await findCandidates({ package: opts.package, name: opts.name }, { mcVersion, loader })
    if (!res.ok) return { ok: false, candidates: [], error: res.error, mcVersion, loader }
    // One version lookup per candidate is cheap and turns a list of guesses into
    // a list the user can act on; a candidate with no build for this version is
    // shown but marked, not hidden.
    const withFiles = await Promise.all(
      res.candidates.slice(0, 4).map(async (c) => {
        if (!c.projectId) return { ...c }
        const v = await findVersionFile(c.projectId, { mcVersion, loader })
        return { ...c, file: v.ok ? v.file : undefined, missing: v.ok ? undefined : v.error, versionId: v.versionId }
      })
    )
    return { ok: true, mcVersion, loader, candidates: withFiles }
  })

  /** Download one dependency jar and declare it so gradle actually compiles against it. */
  ipcMain.handle('deps:install', async (_e, opts: { dir?: string; url: string; name: string }) => {
    const cfg = loadConfig()
    const dir = opts.dir || activeProjectDir(cfg)
    if (!dir) return { ok: false, error: 'No project open.' }
    if (!/^https:\/\//i.test(opts.url)) return { ok: false, error: 'Only https downloads are allowed.' }
    if (!/\.(jar|zip)$/i.test(opts.name)) return { ok: false, error: 'That is not a jar file.' }
    try {
      const target = path.join(libsDir(dir), path.basename(opts.name))
      fs.mkdirSync(path.dirname(target), { recursive: true })
      const res = await fetch(opts.url, { headers: { 'User-Agent': 'MC-Forge-Agent' } })
      if (!res.ok) return { ok: false, error: `Download failed: HTTP ${res.status}` }
      fs.writeFileSync(target, Buffer.from(await res.arrayBuffer()))
      const declared = declareJarDependency(dir, target)
      if (!declared.ok) {
        return { ok: false, error: `Downloaded to ${target} but could not add it to the build file: ${declared.error}` }
      }
      return { ok: true, path: target, added: declared.added }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  /**
   * Read one jar's metadata, tolerating a file that is not a mod at all.
   * Used at the IPC boundary where a bad file must produce an empty answer, not
   * a rejected promise in the renderer.
   */
  const readModJarSafe = (jarPath: string): PackMod => {
    try {
      return readModJar(jarPath)
    } catch {
      return { path: jarPath, file: path.basename(jarPath), loader: 'unknown', depends: [], unreadable: true }
    }
  }

  /**
   * Read a modpack's `mods` folder — or a pack root that contains one.
   *
   * This is the first and usually only step of a pack update: a working folder
   * already holds the libraries its mods need, so the scan answers "is anything
   * actually missing" before any download is considered.
   */
  ipcMain.handle('pack:scan', (_e, chosen: string) => {
    if (!chosen) return { ok: false, error: 'No folder chosen.' }
    const resolved = resolveModsDir(chosen)
    if (!fs.existsSync(resolved.dir)) {
      return { ok: false, error: `No mods folder at ${resolved.dir}.`, adjusted: resolved.adjusted }
    }
    const scan = scanModsFolder(chosen)
    return { ok: true, adjusted: resolved.adjusted, versions: packVersions(scan), verdict: describeScan(scan), scan }
  })

  /** Name the jars in a pack, by SHA-1, so the list says "Create" not "create.jar". */
  ipcMain.handle('pack:identify', async (_e, chosen: string) => {
    const scan = scanModsFolder(chosen)
    const hashed = await Promise.all(scan.mods.map(async (m) => ({ path: m.file, hash: await sha1OfMod(m.path, m.entry) })))
    const usable = hashed.filter((h): h is { path: string; hash: string } => !!h.hash)
    const res = await identifyFiles(usable)
    if (!res.ok) return { ok: false, error: res.error, identified: [] }
    const info = await projectInfo(res.found.map((f) => f.projectId ?? ''))
    const identified = res.found.map((f) => ({
      ...f,
      projectName: f.projectId ? info[f.projectId]?.title : undefined,
      projectSlug: f.projectId ? info[f.projectId]?.slug : undefined
    }))
    // A jar Modrinth has never seen is normal — a dev build, a private mod, a
    // fork. It stays in the report as unidentified rather than disappearing.
    const known = new Set(identified.map((i) => i.path))
    const unidentified = scan.mods.filter((m) => !known.has(m.file)).map((m) => ({ path: m.path, file: m.file, modId: m.modId }))
    return { ok: true, identified, unidentified, versions: packVersions(scan) }
  })

  /**
   * Which of a pack's mods have a newer build for the pack's own game version.
   *
   * Read-only: it returns proposals and downloads nothing. The dependency half of
   * the answer comes from `pack:plan`, against the folder as it stands.
   */
  ipcMain.handle('pack:updates', async (_e, opts: { dir: string; only?: string[] }) => {
    const scan = scanModsFolder(opts.dir)
    const { mcVersion, loader } = packVersions(scan)
    if (!mcVersion || !loader) {
      return { ok: false, error: 'Could not tell which Minecraft version this pack is for.', updates: [], mcVersion, loader }
    }
    const hashed = await Promise.all(scan.mods.map(async (m) => ({ path: m.file, hash: await sha1OfMod(m.path, m.entry) })))
    const res = await identifyFiles(hashed.filter((h): h is { path: string; hash: string } => !!h.hash))
    if (!res.ok) return { ok: false, error: res.error, updates: [], mcVersion, loader }

    const only = opts.only?.length ? new Set(opts.only) : null
    const candidates = res.found.filter((f) => f.projectId && (!only || only.has(f.projectId) || only.has(f.path)))
    const info = await projectInfo(candidates.map((f) => f.projectId ?? ''))

    const updates = await Promise.all(
      candidates.map(async (f) => {
        const mod = scan.mods.find((m) => m.file === f.path)
        const newest = await newestVersionFor(f.projectId ?? '', { mcVersion, loader })
        const current = f.versionId
        // Same version id means the file is already the newest; a different one
        // is a real update, not a guess from version numbers.
        const isNewer = !!newest && newest.id !== current
        return {
          path: f.path,
          file: mod?.file ?? path.basename(f.path),
          modId: mod?.modId,
          projectId: f.projectId,
          projectName: f.projectId ? info[f.projectId]?.title : undefined,
          haveVersion: f.versionNumber ?? mod?.version,
          newestVersion: newest?.versionNumber,
          newestFile: newest ? { name: newest.file.name, url: newest.file.url, versionId: newest.id, size: newest.file.size } : undefined,
          updateAvailable: isNewer
        }
      })
    )
    return {
      ok: true,
      mcVersion,
      loader,
      updates: updates.filter((u) => u.updateAvailable),
      scanned: scan.mods.length,
      unidentified: scan.mods.length - res.found.length
    }
  })

  /**
   * What an update would need from the folder, before anything is downloaded.
   *
   * `incomingJar` is optional: when a newer build has been fetched, its own
   * metadata is read first so a requirement the new version *added* is caught.
   * Without it the plan answers from the dependencies the installed copy declares.
   */
  ipcMain.handle('pack:plan', (_e, opts: { dir: string; modId?: string; incomingJar?: string }) => {
    const scan = scanModsFolder(opts.dir)
    const incoming = opts.incomingJar && fs.existsSync(opts.incomingJar) ? readModJarSafe(opts.incomingJar) : undefined
    const plan = planUpdate(scan, {
      modId: opts.modId ?? incoming?.modId,
      incoming: incoming?.depends
    })
    return { ok: true, plan, versions: packVersions(scan) }
  })

  /**
   * Fetch one jar and put it in the pack's `mods` folder, replacing the old copy
   * of the same mod rather than adding a second one.
   */
  ipcMain.handle('pack:download', async (_e, opts: { dir: string; url: string; name: string; replacePath?: string }) => {
    if (!/^https:\/\//i.test(opts.url)) return { ok: false, error: 'Only https downloads are allowed.' }
    // `.zip` as well: a 1.2.5 pack ships its mods as `.zip`, and the file that
    // replaces one has to be accepted by the same rule that accepts the old one.
    if (!/\.(jar|zip)$/i.test(opts.name)) return { ok: false, error: 'That is not a jar file.' }
    const { dir } = resolveModsDir(opts.dir)
    try {
      fs.mkdirSync(dir, { recursive: true })
      const res = await fetch(opts.url, { headers: { 'User-Agent': 'MC-Forge-Agent' } })
      if (!res.ok) return { ok: false, error: `Download failed: HTTP ${res.status}` }
      const data = Buffer.from(await res.arrayBuffer())
      const target = path.join(dir, path.basename(opts.name))
      fs.writeFileSync(target, data)
      // Removing the replaced file only after the new one is on disk: a failed
      // download must never leave the pack without the mod it had.
      let removed: string | undefined
      if (opts.replacePath && path.resolve(opts.replacePath) !== path.resolve(target) && fs.existsSync(opts.replacePath)) {
        const del = removeJar(opts.replacePath)
        if (del.ok) removed = opts.replacePath
      }
      const mod = readModJarSafe(target)
      return { ok: true, path: target, removed, mod: { modId: mod.modId, version: mod.version, loader: mod.loader } }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  /**
   * What a jar would do to this folder, before it is copied in.
   *
   * Checking a file already on disk is the cheapest possible answer to "does
   * this update need downloads" — the incoming jar names its own dependencies,
   * and the folder is asked whether it covers them. Nothing is written.
   */
  ipcMain.handle('pack:preview', (_e, opts: { dir: string; jar: string }) => {
    const scan = scanModsFolder(opts.dir)
    const res = previewAdoption(scan, opts.jar)
    if (!res.ok) return { ok: false, error: res.error }
    return { ok: true, replaces: res.replaces, plan: res.plan, versions: packVersions(scan) }
  })

  /**
   * The real update flow: one mod chosen, its dependencies found in the folder.
   *
   * Given the jar the user wants to update to, this reads the dependencies *that
   * build* declares, finds each one in the pack, and works out what has to come
   * with it. A dependency already in the folder at an acceptable version is
   * listed as ready — it only needs decompiling if the user wants to read it. One
   * that is present but too old, or absent, gets a target build to download.
   */
  ipcMain.handle(
    'pack:updatePlan',
    async (_e, opts: { dir: string; incomingJar: string; decompile?: boolean }) => {
      const scan = scanModsFolder(opts.dir)
      const res = planModUpdate(scan, opts.incomingJar)
      if (!res.ok || !res.preview) return { ok: false, error: res.error, dependencies: [] }
      const { mcVersion, loader } = packVersions(scan)
      const names = displayNames(scan)

      // Identify the jars already in the folder by hash, so a dependency that is
      // only known by mod id can still be matched to a Modrinth project. The file
      // name is never trusted for this.
      const present = res.preview.dependencies.filter((d) => d.path)
      const hashes = await Promise.all(present.map(async (d) => ({ path: d.path ?? '', hash: (await sha1Of(d.path ?? '')) ?? '' })))
      const identified = await identifyFiles(hashes.filter((h) => h.hash))
      const projectOf = new Map<string, string>()
      if (identified.ok) for (const f of identified.found) if (f.path && f.projectId) projectOf.set(f.path, f.projectId)

      const dependencies = await Promise.all(
        res.preview.dependencies.map(async (d) => {
          const display = names[d.modId] ?? d.modId
          // A missing dependency has no jar to hash; search for it by name.
          if (!d.path) {
            const found = mcVersion && loader ? await findCandidates({ package: d.modId, name: display }, { mcVersion, loader }) : { ok: false, candidates: [] }
            const best = found.ok ? found.candidates[0] : undefined
            const file = best?.projectId ? await findVersionFile(best.projectId, { mcVersion: mcVersion ?? '', loader: loader ?? '' }) : { ok: false }
            return {
              ...d,
              displayName: display,
              action: 'download' as const,
              reason: d.problem ?? 'not in this folder',
              target: file.ok && file.file ? { name: file.file.name, url: file.file.url, version: file.file.versionNumber, projectId: best?.projectId } : undefined
            }
          }
          if (!d.needsNewer) {
            return { ...d, displayName: display, action: 'keep' as const, reason: `already here and compatible (${d.version ?? 'version unknown'})` }
          }
          // Present but too old: upgrade *this* jar rather than adding a second copy.
          const projectId = projectOf.get(d.path)
          const newest = projectId && mcVersion && loader ? await newestVersionFor(projectId, { mcVersion, loader }) : null
          return {
            ...d,
            displayName: display,
            action: 'download' as const,
            reason: d.problem ?? 'too old for the updated mod',
            target: newest ? { name: newest.file.name, url: newest.file.url, version: newest.versionNumber, projectId } : undefined
          }
        })
      )

      return {
        ok: true,
        preview: res.preview,
        dependencies,
        download: dependencies.filter((d) => d.action === 'download'),
        keep: dependencies.filter((d) => d.action === 'keep'),
        versions: { mcVersion, loader }
      }
    }
  )

  /**
   * Apply that plan: fetch the newer dependency jars, replace the old copies, and
   * decompile the results so the agent can read the code the updated mod calls.
   *
   * Downloads happen here and nowhere earlier. A jar is only replaced after the
   * new file is on disk, and a decompile failure never undoes a successful
   * update — it is reported per mod.
   */
  ipcMain.handle(
    'pack:updateApply',
    async (
      _e,
      opts: {
        dir: string
        items: { modId: string; url: string; name: string; replacePath?: string }[]
        decompile?: boolean
        /** The updated mod's own jar, decompiled alongside its dependencies. */
        modJar?: string
        sourcesDir?: string
      }
    ) => {
      const { dir } = resolveModsDir(opts.dir)
      const results: { modId: string; ok: boolean; error?: string; path?: string; replaced?: string; sources?: string; sourcesError?: string }[] = []
      const outRoot = opts.sourcesDir || path.join(path.dirname(dir), 'reference-deps')
      for (const item of opts.items ?? []) {
        if (!/^https:\/\//i.test(item.url)) {
          results.push({ modId: item.modId, ok: false, error: 'Only https downloads are allowed.' })
          continue
        }
        try {
          const res = await fetch(item.url, { headers: { 'User-Agent': 'MC-Forge-Agent' } })
          if (!res.ok) {
            results.push({ modId: item.modId, ok: false, error: `Download failed: HTTP ${res.status}` })
            continue
          }
          const data = Buffer.from(await res.arrayBuffer())
          const target = path.join(dir, path.basename(item.name))
          fs.writeFileSync(target, data)
          let replaced: string | undefined
          if (item.replacePath && path.resolve(item.replacePath) !== path.resolve(target) && fs.existsSync(item.replacePath)) {
            // Only after the new jar is safely written.
            if (removeJar(item.replacePath).ok) replaced = path.basename(item.replacePath)
          }
          const entry: (typeof results)[number] = { modId: item.modId, ok: true, path: target, replaced }
          if (opts.decompile) {
            try {
              const { decompileJar } = await import('../github/references')
              const dest = path.join(outRoot, path.basename(target, '.jar'))
              const job = await decompileJar(target, dest, { javaPath: loadConfig().javaPath })
              if (job.ok) entry.sources = job.sourcesDir ?? dest
              else entry.sourcesError = job.error ?? 'the decompiler produced nothing'
            } catch (e) {
              entry.sourcesError = (e as Error).message
            }
          }
          results.push(entry)
        } catch (e) {
          results.push({ modId: item.modId, ok: false, error: (e as Error).message })
        }
      }
      // The updated mod itself, if it was given: decompiled for the agent, but
      // not copied into mods/ — that is `pack:adopt`'s job, so a half-finished
      // dependency update cannot leave the pack launching an unread mod.
      if (opts.decompile && opts.modJar && fs.existsSync(opts.modJar)) {
        try {
          const { decompileJar } = await import('../github/references')
          const dest = path.join(outRoot, path.basename(opts.modJar, '.jar'))
          const job = await decompileJar(opts.modJar, dest, { javaPath: loadConfig().javaPath })
          results.push({ modId: 'self', ok: job.ok, path: opts.modJar, sources: job.sourcesDir, sourcesError: job.ok ? undefined : job.error })
        } catch (e) {
          results.push({ modId: 'self', ok: false, path: opts.modJar, error: (e as Error).message })
        }
      }
      return {
        ok: results.every((r) => r.ok),
        results,
        sourcesDir: opts.decompile ? outRoot : undefined
      }
    }
  )

  /**
   * Decompile a pack's unreadable jars and put them into the project as reference.
   *
   * The point is the *check* as much as the sources. A jar whose metadata cannot
   * be parsed is only known by its file name, and a name is a guess; almost every
   * Forge-family mod carries `@Mod("id")` in the code, so decompiling either
   * confirms the guess or disproves it. Only confirmed or unknown-but-given
   * matches are linked, and a contradiction is reported instead of being linked
   * under the wrong name.
   */
  ipcMain.handle(
    'pack:reference',
    async (_e, opts: { dir: string; modIds?: string[]; link?: boolean }) => {
      const scan = scanModsFolder(opts.dir)
      const cfg = loadConfig()
      const projectDir = cfg.workspaceDir ?? activeProjectDir(cfg)
      const wanted = opts.modIds?.length ? new Set(opts.modIds) : null
      const targets = scan.mods.filter((m) => m.inferred && (!wanted || wanted.has(m.modId ?? '')))
      const { addFromFile, linkToProject } = await import('../github/references')

      const results: {
        file: string
        modId?: string
        ok: boolean
        verified?: 'confirmed' | 'contradicted' | 'unknown'
        found?: string
        referenceId?: string
        linked?: boolean
        sourcesDir?: string
        error?: string
      }[] = []

      for (const mod of targets) {
        const guess = inferFromFileName(mod.file)
        const added = await addFromFile({
          jarPath: mod.path,
          // The guessed name is what the user will search for in a list, and it is
          // marked as a guess in the id so a confirmed one can supersede it.
          title: mod.name ?? guess?.name ?? mod.file,
          javaPath: cfg.javaPath,
          customJar: cfg.decompilerJar || undefined
        })
        if (!added.ok || !added.mod) {
          results.push({ file: mod.file, modId: mod.modId, ok: false, error: added.error })
          continue
        }
        // `sourcesDir` is where the decompiler actually wrote, which is the only
        // place the @Mod annotation can be found.
        const sources = added.mod.sourcesDir
        const check = sources && fs.existsSync(sources)
          ? verifyInferredId(sources, mod.modId ?? '')
          : { verdict: 'unknown' as const, checked: 0 }
        let linked = false
        if (opts.link !== false && check.verdict !== 'contradicted' && projectDir) {
          linked = linkToProject(added.mod.id, projectDir).ok
        }
        results.push({
          file: mod.file,
          modId: mod.modId,
          ok: true,
          verified: check.verdict,
          found: check.found,
          referenceId: added.mod.id,
          linked,
          sourcesDir: sources,
          error: check.verdict === 'contradicted' ? `the code says this is ${check.found}, not ${mod.modId}` : undefined
        })
      }

      return {
        ok: results.every((r) => r.ok || r.verified === 'contradicted'),
        results,
        projectDir: projectDir ?? undefined,
        checked: targets.length
      }
    }
  )

  /**
   * Decompile jars that are already in the pack, without touching them.
   *
   * This is what makes "update one mod and bring its dependencies" work inside a
   * folder that already has every library: nothing is downloaded, the jars are
   * just made readable under `reference-deps/` next to the pack.
   */
  ipcMain.handle('pack:decompile', async (_e, opts: { dir: string; jars: string[]; sourcesDir?: string }) => {
    const { dir } = resolveModsDir(opts.dir)
    const outRoot = opts.sourcesDir || path.join(path.dirname(dir), 'reference-deps')
    const { decompileJar } = await import('../github/references')
    const javaPath = loadConfig().javaPath
    let done = 0
    const failed: { jar: string; error?: string }[] = []
    for (const jar of (opts.jars ?? []).filter(Boolean)) {
      if (!fs.existsSync(jar)) {
        failed.push({ jar, error: 'no longer there' })
        continue
      }
      const job = await decompileJar(jar, path.join(outRoot, path.basename(jar, '.jar')), { javaPath })
      if (job.ok) done++
      else failed.push({ jar, error: job.error ?? 'the decompiler produced nothing' })
    }
    return { ok: failed.length === 0, done, failed, sourcesDir: outRoot }
  })

  /**
   * Take a jar the user already has — in Downloads, in the pack root, in a
   * sibling `mods-1.21.1` — instead of downloading the same thing again.
   */
  ipcMain.handle('pack:adopt', (_e, opts: { dir: string; from: string; replace?: boolean }) => {
    const { dir } = resolveModsDir(opts.dir)
    const res = adoptJar(opts.from, dir, opts.replace)
    if (!res.ok) return { ok: false, error: res.error }
    const mod = res.path ? readModJarSafe(res.path) : undefined
    return { ok: true, path: res.path, mod: mod ? { modId: mod.modId, version: mod.version, loader: mod.loader } : undefined }
  })

  ipcMain.handle('pack:remove', (_e, file: string) => removeJar(file))

  /**
   * Plan a whole-pack update to a Minecraft version.
   *
   * Everything the update would do, worked out before a byte is downloaded:
   * every jar resolved against the target version, the loader files that need
   * rewriting, and — importantly — the mods that have *no* build for it. Those
   * are the only way this can lose someone their setup, so they are named
   * individually rather than summarised into a count.
   *
   * The plan is read-only. `pack:applyWhole` is what changes anything.
   */
  ipcMain.handle(
    'pack:wholePlan',
    async (_e, opts: {
      dir: string
      mcVersion: string
      family?: LoaderFamily
      loaderVersion?: string
      /**
       * What the user says the pack is on today, for packs that say nothing
       * about themselves. It wins over `bin/version` and over every guess read
       * off a jar's file name, because without it the port step of a pack like
       * the 1.2.5 Technic Pack cannot start at all.
       */
      current?: { mcVersion?: string; family?: LoaderFamily }
    }) => {
      const root = opts.dir
      if (!fs.existsSync(root)) return { ok: false, error: `No such folder: ${root}` }
      const current = currentPackVersion(root, opts.current)
      let family: LoaderFamily = opts.family ?? current.family
      if (!opts.mcVersion) return { ok: false, error: 'Pick the Minecraft version to update to.' }
      if (!opts.loaderVersion) return { ok: false, error: `Pick the ${family === 'unknown' ? 'loader' : family} version to update to.` }

      const survey = surveyPack(root)
      const modsDir = fs.existsSync(path.join(root, 'mods')) ? path.join(root, 'mods') : root
      const scan = scanModsFolder(modsDir)

      /*
       * What the pack runs, read from the jars, when the launcher's own file is
       * gone. A legacy Technic pack has no `bin/version` — 1.2.5, 1.6.4 and
       * 1.7.10 packs in the wild all lacked one — so `currentPackVersion` came
       * back with no version at all. That empty version is what `pack:portMissing`
       * hands back as `packMcVersion`, and without it 5 of 6 port attempts on
       * real packs failed with "this jar does not declare which Minecraft
       * version it was built for".
       */
      const fromJars = packVersions(scan)
      if (!current.mcVersion && fromJars.mcVersion) current.mcVersion = fromJars.mcVersion
      if (family === 'unknown' && fromJars.loader) family = fromJars.loader

      /*
       * A jar whose own metadata cannot be read still belongs in the plan.
       *
       * `scanModsFolder` keeps those under `inferred`, identified by file name
       * alone. They used to stop there: on real legacy packs that was 6 of 6
       * jars (1.2.5), 16 of 29 (1.6.4) and 7 of 17 (1.7.10) — neither updated,
       * ported, removed nor listed, while the summary told the user the pack had
       * no mod jars at all. A guess is labelled as a guess everywhere else in
       * this app; here it only has to put the file in front of the user with an
       * id to try, and the strict slug match below stops a wrong guess being
       * treated as the right mod.
       */
      const seen = new Set(scan.mods.map((m) => m.path))
      const scanned: { path: string; file: string; modId?: string; version?: string; name?: string; entry?: string }[] = [
        ...scan.mods.map((m) => ({ path: m.path, file: m.file, modId: m.modId, version: m.version, name: m.name, entry: m.entry })),
        ...scan.inferred
          .filter((g) => !seen.has(g.path))
          .map((g) => ({ path: g.path, file: g.file, modId: g.modId, version: g.version, name: g.name }))
      ]
      /*
       * And one more: a jar with no metadata *and* nothing version-like in its
       * name (`slick-util.jar`) produces no guess either, so it sat in neither
       * list and disappeared from the plan completely. It is named
       * `unidentified` by `planPackUpdate`, which is the truth about it.
       */
      const covered = new Set(scanned.map((m) => m.file))
      const modsRoot = resolveModsDir(modsDir).dir
      for (const rel of scan.unreadableJars) {
        if (covered.has(rel)) continue
        scanned.push({ path: path.join(modsRoot, rel), file: rel })
      }

      // Identify by hash where possible: a mod id guessed from a file name cannot
      // be trusted to answer "is there a build for 1.21.1", and getting that wrong
      // replaces a working mod with the wrong mod.
      const hashed = await Promise.all(scanned.map(async (m) => ({ path: m.file, hash: await sha1OfMod(m.path, m.entry) })))
      const identified = await identifyFiles(hashed.filter((h): h is { path: string; hash: string } => !!h.hash))
      const byPath = new Map<string, { projectId?: string; versionNumber?: string }>()
      if (identified.ok) for (const f of identified.found) byPath.set(f.path, { projectId: f.projectId, versionNumber: f.versionNumber })

      const loaderForModrinth = family === 'neoforge' ? 'neoforge' : family === 'forge' ? 'forge' : family === 'fabric' ? 'fabric' : family === 'quilt' ? 'quilt' : ''

      const resolved = await Promise.all(
        scanned.map(async (m) => {
          const known = byPath.get(m.file)
          const projectId = known?.projectId
          if (!projectId) {
            // No hash match: search by mod id and take a project only when the
            // result actually is that mod, not merely the closest name to it.
            const found = loaderForModrinth ? await findCandidates({ package: m.modId ?? '', name: m.name ?? m.modId ?? '' }, { mcVersion: opts.mcVersion, loader: loaderForModrinth }) : { ok: false, candidates: [] }
            const exact = found.ok ? found.candidates.find((c) => (c.slug ?? '').toLowerCase() === (m.modId ?? '').toLowerCase()) : undefined
            if (!exact?.projectId) return { file: m.file, path: m.path, modId: m.modId, version: m.version, name: m.name, resolution: { found: false } }
            const newest = await newestVersionFor(exact.projectId, { mcVersion: opts.mcVersion, loader: loaderForModrinth })
            return {
              file: m.file,
              path: m.path,
              modId: m.modId,
              version: m.version,
              name: m.name,
              resolution: newest
                ? { found: true, target: { version: newest.versionNumber, url: newest.file.url, name: newest.file.name } }
                : { found: false, incompatible: true }
            }
          }
          const newest = await newestVersionFor(projectId, { mcVersion: opts.mcVersion, loader: loaderForModrinth })
          return {
            file: m.file,
            path: m.path,
            modId: m.modId,
            version: m.version,
            name: m.name,
            resolution: newest
              ? { found: true, target: { version: newest.versionNumber, url: newest.file.url, name: newest.file.name } }
              : { found: false, incompatible: true }
          }
        })
      )

      const plan = planPackUpdate({
        root,
        current,
        target: { mcVersion: opts.mcVersion, family, loaderVersion: opts.loaderVersion },
        files: survey.files,
        mods: resolved
      })
      return { ok: true, plan, skipped: survey.skipped, counts: { files: survey.files.length, mods: scanned.length } }
    }
  )

  /**
   * Carry out the plan the user has seen and edited.
   *
   * Order matters and is deliberate: **backup, then downloads, then the swaps,
   * then the loader files.** A download failure leaves the pack exactly as it
   * was, because the jars are only replaced once every one of them is on disk
   * and readable. The loader files go last so a pack that cannot fetch a mod
   * still points at the version it currently runs.
   */
  ipcMain.handle(
    'pack:applyWhole',
    async (_e, opts: { plan: ReturnType<typeof planPackUpdate>; selected: string[]; alsoRemove?: string[] }) => {
      const plan = opts.plan
      const root = plan.root
      const chosen = new Set(opts.selected ?? [])
      const remove = new Set(opts.alsoRemove ?? [])

      /*
       * Nothing is written to the pack until every download is on disk and every
       * one that can be checked has been. Staging happens in a temp folder, so a
       * failed fetch leaves no backup folder, no half-swapped jars, and no need
       * for the user to work out what state their pack is in: it is the state it
       * was in.
       */
      const work = fs.mkdtempSync(path.join(app.getPath('temp'), 'packupdate-'))
      const results: { file: string; ok: boolean; error?: string; replaced?: string; removed?: boolean }[] = []
      try {
        // 1. Download everything first.
        const fetched: { mod: (typeof plan.mods)[number]; file: string }[] = []
        for (const mod of plan.mods) {
          if (!chosen.has(mod.file)) continue
          if (!mod.target?.url) {
            results.push({ file: mod.file, ok: false, error: 'no download was planned for this mod' })
            continue
          }
          if (!/^https:\/\//i.test(mod.target.url)) {
            results.push({ file: mod.file, ok: false, error: 'refusing a non-https download' })
            continue
          }
          try {
            const res = await fetch(mod.target.url, { headers: { 'User-Agent': 'MC-Forge-Agent' } })
            if (!res.ok) {
              results.push({ file: mod.file, ok: false, error: `download failed with HTTP ${res.status}` })
              continue
            }
            const buf = Buffer.from(await res.arrayBuffer())
            const local = path.join(work, `${mod.file}.jar`)
            fs.writeFileSync(local, buf)
            fetched.push({ mod, file: local })
          } catch (e) {
            results.push({ file: mod.file, ok: false, error: (e as Error).message })
          }
        }

        /*
         * The loader jar, staged here rather than after the mods were swapped.
         *
         * It is fetched and verified before anything in the pack is touched,
         * because it is the file that decides which loader actually starts: mods
         * moved to 1.21.1 with a 1.20.1 `modpack.jar` left behind is a pack that
         * does not launch, and discovering that after the mods were replaced is
         * how a "successful" update destroys an evening.
         */
        let stagedLoader: { rel: string; file: string; version?: string } | null = null
        let loaderError: string | undefined
        if (plan.loaderJar?.download) {
          const lj = plan.loaderJar
          try {
            const res = await fetch(lj.download!.url, { headers: { 'User-Agent': 'MC-Forge-Agent' } })
            if (!res.ok) {
              loaderError = `HTTP ${res.status} from ${lj.download!.url}`
            } else {
              const bytes = Buffer.from(await res.arrayBuffer())
              const verdict = verifyLoaderInstaller(bytes, { family: plan.target.family as LoaderFamily, loaderVersion: lj.download!.version })
              if (!verdict.ok) {
                loaderError = verdict.error
              } else {
                const staged = path.join(work, lj.download!.name)
                fs.writeFileSync(staged, bytes)
                stagedLoader = { rel: lj.rel, file: staged, version: verdict.version }
              }
            }
          } catch (e) {
            loaderError = (e as Error).message
          }
        }

        /*
         * A loader that was planned but could not be obtained stops the update
         * here, with the pack untouched. Updating the mods and leaving the loader
         * behind would be worse than doing nothing.
         */
        if (plan.loaderJar?.download && !stagedLoader) {
          return {
            ok: false,
            aborted: true,
            error: `The ${plan.target.family} ${plan.target.loaderVersion} loader could not be downloaded${loaderError ? ` (${loaderError})` : ''}, so nothing was changed. The pack is exactly as it was.`,
            failed: [{ file: plan.loaderJar.rel, error: loaderError ?? 'loader download failed' }]
          }
        }

        // 2. Now that every download that can succeed has, back up what is about
        //    to change. Nothing before this point has written to the pack.
        const backup = backUp({
          ...plan,
          mods: plan.mods.map((m) => ({ ...m, selected: chosen.has(m.file) || remove.has(m.file) }))
        })
        if (!backup.ok) {
          return { ok: false, aborted: true, error: `Could not make the backup, so nothing was changed: ${backup.error}` }
        }

        // 3. Swap the mods in.
        for (const { mod, file } of fetched) {
          /*
           * Overwrite the jar that is already there, keeping its name.
           *
           * Renaming to the new download's name would leave the old file in place
           * (two builds of the same mod is a duplicate-mod crash) and would break
           * any pack script that refers to the jar by name. The new version is
           * recorded in the backup manifest instead.
           */
          /*
           * Resolve from the plan's own root, never from the absolute path the
           * planning step saw. `mod.file` is relative to the pack and keeps its
           * subfolder, so a jar under `mods/1.21.1/` is replaced where it is
           * rather than duplicated at the top of `mods/`.
           */
          const target = mod.file ? path.join(root, mod.file) : mod.path
          const res = replaceJar(target, file)
          results.push({ file: mod.file, ok: res.ok, error: res.error, replaced: mod.target?.version })
        }

        // 4. Remove the ones the user explicitly ticked for removal.
        for (const mod of plan.mods) {
          if (!remove.has(mod.file)) continue
          try {
            fs.rmSync(path.join(root, mod.file), { force: true })
            // A mod left with no build for the target would crash the pack on
            // launch; removing it is only done when asked, and it is recorded.
            results.push({ file: mod.file, ok: true, removed: true })
          } catch (e) {
            results.push({ file: mod.file, ok: false, error: (e as Error).message })
          }
        }

        // 5. The loader jar, from the staged and verified download.
        let loaderJar: { rel: string; ok: boolean; error?: string; version?: string } | null = null
        if (plan.loaderJar) {
          if (stagedLoader) {
            const swap = replaceJar(path.join(root, stagedLoader.rel), stagedLoader.file)
            loaderJar = { rel: stagedLoader.rel, ok: swap.ok, error: swap.error, version: stagedLoader.version }
          } else {
            loaderJar = { rel: plan.loaderJar.rel, ok: true, version: plan.loaderJar.present.version }
          }
        }

        // 6. The loader files, last.
        const loaderResults: { rel: string; ok: boolean; error?: string; changed: boolean }[] = []
        for (const lf of plan.loaderFiles) {
          if (!lf.changed) continue
          const res = writeLoaderFile(root, lf.rel, lf.content)
          loaderResults.push({ rel: lf.rel, ok: res.ok, error: res.error, changed: true })
        }

        const failed = [
          ...results.filter((r) => !r.ok),
          ...loaderResults.filter((r) => !r.ok),
          ...(loaderJar && !loaderJar.ok ? [{ file: loaderJar.rel, error: loaderJar.error }] : [])
        ]
        return {
          ok: failed.length === 0,
          backup: backup.dir,
          copied: backup.copied,
          results,
          loaderFiles: loaderResults,
          loaderJar,
          updated: results.filter((r) => r.ok && !r.removed).length,
          removed: results.filter((r) => r.removed).length,
          failed
        }
      } finally {
        fs.rmSync(work, { recursive: true, force: true })
      }
    }
  )

  /**
   * Port the mods that have no build for the target, and put the jars back.
   *
   * This is the third option in the "no build for the target" list: rather than
   * leaving a mod behind or deleting it, it is decompiled, ported to the target
   * version and loader, built, and installed over the original file. The plan
   * decides *which* mods; this only carries out what the user ticked.
   *
   * Slow by nature — each mod decompiles once, then Gradle resolves its
   * dependencies — so progress is streamed on `pack:port:line` rather than
   * leaving the button spinning with no explanation. A failure is per-mod and
   * non-fatal: the jar that was already there stays where it is.
   */
  ipcMain.handle(
    'pack:portMissing',
    async (_e, opts: { plan: ReturnType<typeof planPackUpdate>; files: string[]; build?: boolean }) => {
      const plan = opts.plan
      const picked = loaderForFamily(plan.target.family)
      if (!picked.loader) return { ok: false, error: picked.error, results: [], summary: picked.error }

      const jobs = portingMods(plan, opts.files)
      if (!jobs.length) {
        return { ok: true, results: [], summary: 'Nothing to port — every mod already has a build for the target.' }
      }

      const cfg = loadConfig()
      const results: PortModResult[] = []
      for (const mod of jobs) {
        send('pack:port:line', { file: mod.file, line: `starting ${mod.file}` })
        const res = await portModToTarget({
          packRoot: plan.root,
          mod,
          target: { mcVersion: plan.target.mcVersion, loader: picked.loader },
          // What the pack runs today is what a jar that declares no version was
          // built for — without it the port has nothing to compare against.
          packMcVersion: plan.current.mcVersion,
          javaPath: cfg.javaPath || undefined,
          decompilerJar: cfg.decompilerJar || undefined,
          build: opts.build,
          onLine: (line) => send('pack:port:line', { file: mod.file, line })
        })
        results.push(res)
        send('pack:port:done', { file: mod.file, ok: res.ok, stage: res.stage, error: res.error })
      }
      return { ok: results.every((r) => r.ok), results, summary: portSummary(results) }
    }
  )

  /** What the pack currently says it runs, so the UI can offer a sensible target. */
  ipcMain.handle('pack:version', (_e, dir: string) => currentPackVersion(dir))

  /**
   * Compact & Optimise: back up the pack, then put every mod in one file.
   *
   * The whole operation is one synchronous call on purpose — the swap at the
   * end has to happen only after the container has been verified, and letting
   * anything interleave between "verify" and "delete the originals" is how a
   * pack ends up with neither the loose jars nor a working container.
   */
  ipcMain.handle('pack:compact', (_e, opts: { dir: string; mcVersion?: string }) => {
    if (!opts?.dir) return { ok: false, error: 'Pick the pack folder first.' }
    if (!fs.existsSync(opts.dir)) return { ok: false, error: `No such folder: ${opts.dir}` }
    const mcVersion = opts.mcVersion || currentPackVersion(opts.dir).mcVersion
    const lines: string[] = []
    const res = compactPack({ packRoot: opts.dir, mcVersion, onLine: (l) => lines.push(l) })
    return { ...res, lines, supported: jarJarSupported(mcVersion) }
  })

  /** Put a compacted pack's mods back as individual files. */
  ipcMain.handle('pack:restore', (_e, dir: string) => {
    if (!dir) return { ok: false, error: 'Pick the pack folder first.' }
    if (!fs.existsSync(dir)) return { ok: false, error: `No such folder: ${dir}` }
    return restoreCompact({ packRoot: dir })
  })

  /** Whether this pack is currently compacted, and how much it holds. */
  ipcMain.handle('pack:compactState', (_e, dir: string) => {
    if (!dir || !fs.existsSync(dir)) return { compacted: false, nested: 0, name: CONTAINER_NAME }
    return { ...isCompacted(dir), name: CONTAINER_NAME }
  })

  /**
   * Read a pack's own loader jar — `bin/modpack.jar`, the file Technic launches.
   *
   * The version is taken from the jar's own contents first, then from its file
   * name, so a pack whose installer has been renamed still reports a version. An
   * unreadable answer is `unknown`, never a guess.
   */
  function describeLoaderJar(packDir: string): { rel: string; present: string; version?: string } {
    const rel = ['bin/modpack.jar', 'bin/forge.jar', 'bin/neoforge.jar', 'bin/fabric.jar'].find((r) => fs.existsSync(path.join(packDir, r)))
    if (!rel) return { rel: '', present: 'no loader jar', version: undefined }
    const info = inspectLoaderJar(path.join(packDir, rel))
    const version = info.version ?? versionFromInstallerName(path.basename(rel))
    return { rel, present: info.note, version }
  }

  /**
   * Compare two packs and plan moving the source's mods into the target.
   *
   * Read-only: nothing is written here. The source pack's mods are resolved
   * against the **target's** Minecraft and loader version, because the target is
   * where they will have to run — a jar that is correct for the source and wrong
   * for the target is exactly the mistake this is meant to prevent.
   */
  ipcMain.handle(
    'pack:compare',
    async (_e, opts: { from: string; to: string }) => {
      try {
        const fromDir = resolveModsDir(opts.from).dir.replace(/[\\/]mods$/i, '')
        const toDir = resolveModsDir(opts.to).dir.replace(/[\\/]mods$/i, '')
        if (!fs.existsSync(fromDir)) return { ok: false, error: `The source pack folder is not there: ${fromDir}` }
        if (!fs.existsSync(toDir)) return { ok: false, error: `The target pack folder is not there: ${toDir}` }
        if (path.resolve(fromDir) === path.resolve(toDir)) {
          return { ok: false, error: 'Those are the same folder — pick two different packs.' }
        }

        const sourceScan = scanModsFolder(fromDir)
        const targetScan = scanModsFolder(toDir)

        // The target's version is the one that matters for every decision.
        const toVersion = currentPackVersion(toDir)
        const family: LoaderFamily = toVersion.family === 'unknown' ? 'neoforge' : toVersion.family
        const loaderForModrinth = family === 'neoforge' ? 'neoforge' : family === 'forge' ? 'forge' : family === 'fabric' ? 'fabric' : family === 'quilt' ? 'quilt' : ''

        // Identify the source mods by hash before trusting anything read from a
        // file name: "is there a build for 1.21.1" answered for the wrong mod
        // replaces a working jar with an unrelated one.
        const hashed = await Promise.all(sourceScan.mods.map(async (m) => ({ path: m.file, hash: await sha1OfMod(m.path, m.entry) })))
        const identified = await identifyFiles(hashed.filter((h): h is { path: string; hash: string } => !!h.hash))
        const byPath = new Map<string, { projectId?: string; versionNumber?: string }>()
        if (identified.ok) for (const f of identified.found) byPath.set(f.path, { projectId: f.projectId, versionNumber: f.versionNumber })

        const resolveOne = async (m: (typeof sourceScan.mods)[number]) => {
          const known = byPath.get(m.file)
          let projectId = known?.projectId
          if (!projectId) {
            const found = loaderForModrinth
              ? await findCandidates({ package: m.modId ?? '', name: m.name ?? m.modId ?? '' }, { mcVersion: toVersion.mcVersion ?? '', loader: loaderForModrinth })
              : { ok: false as const, candidates: [] }
            const exact = found.ok ? found.candidates.find((c) => (c.slug ?? '').toLowerCase() === (m.modId ?? '').toLowerCase()) : undefined
            projectId = exact?.projectId
            if (!projectId) return { file: m.file, path: m.path, modId: m.modId, version: m.version, name: m.name, resolution: { found: false } }
          }
          if (!toVersion.mcVersion) {
            return { file: m.file, path: m.path, modId: m.modId, version: m.version, name: m.name, resolution: { found: false } }
          }
          const newest = await newestVersionFor(projectId, { mcVersion: toVersion.mcVersion, loader: loaderForModrinth })
          return {
            file: m.file,
            path: m.path,
            modId: m.modId,
            version: m.version,
            name: m.name,
            resolution: newest
              ? { found: true, target: { version: newest.versionNumber, url: newest.file.url, name: newest.file.name } }
              : { found: false, incompatible: true }
          }
        }

        /*
         * Hash-identify in batches: a pack of 200 mods fired at once gets rate
         * limited, and every 429 becomes a mod wrongly reported as having no
         * build. Ten at a time keeps the report truthful.
         */
        const sourceMods: Awaited<ReturnType<typeof resolveOne>>[] = []
        for (let i = 0; i < sourceScan.mods.length; i += 10) {
          sourceMods.push(...(await Promise.all(sourceScan.mods.slice(i, i + 10).map(resolveOne))))
        }

        const plan = planPackTransfer({
          from: { dir: fromDir, label: path.basename(fromDir), mcVersion: currentPackVersion(fromDir).mcVersion, family: currentPackVersion(fromDir).family, loaderVersion: currentPackVersion(fromDir).loaderVersion },
          to: { dir: toDir, label: path.basename(toDir), mcVersion: toVersion.mcVersion, family: toVersion.family, loaderVersion: toVersion.loaderVersion },
          sourceMods,
          targetMods: targetScan.mods.map((m) => ({ file: m.file, path: m.path, modId: m.modId, name: m.name, version: m.version })),
          loader: { from: describeLoaderJar(fromDir), to: describeLoaderJar(toDir) }
        })
        return { ok: true, plan }
      } catch (e) {
        return { ok: false, error: (e as Error).message }
      }
    }
  )

  /**
   * Carry out a transfer: copy the chosen jars from the source pack into the
   * target.
   *
   * Only the target is written to. Every jar is copied to a staging file beside
   * its destination and renamed into place, so an interrupted copy cannot leave a
   * half-written mod. A jar that cannot be read as a zip is refused, because an
   * HTML error page dropped into `mods/` is a crash at launch with no useful
   * message.
   */
  ipcMain.handle(
    'pack:transfer',
    async (_e, opts: { plan: ReturnType<typeof planPackTransfer>; selected: string[] }) => {
      const plan = opts.plan
      const chosen = new Set(opts.selected ?? [])
      const toDir = plan.to.dir
      const work = fs.mkdtempSync(path.join(app.getPath('temp'), 'packtransfer-'))
      const results: { file: string; ok: boolean; error?: string; to?: string; replaced?: string }[] = []
      try {
        for (const entry of plan.entries) {
          if (!chosen.has(entry.file)) continue
          const dest = path.join(toDir, 'mods', path.basename(entry.replaces ?? entry.file))
          const staged = path.join(work, path.basename(dest))
          try {
            fs.copyFileSync(entry.path, staged)
            // Same check the downloader makes: a jar is a zip. A truncated copy
            // from a failing disk looks identical to a bad download from here.
            const head = Buffer.alloc(2)
            const fd = fs.openSync(staged, 'r')
            fs.readSync(fd, head, 0, 2, 0)
            fs.closeSync(fd)
            if (!(head[0] === 0x50 && head[1] === 0x4b)) {
              results.push({ file: entry.file, ok: false, error: 'the source file is not a jar (no zip header) — it was not copied' })
              continue
            }
            fs.mkdirSync(path.dirname(dest), { recursive: true })
            fs.copyFileSync(staged, `${dest}.incoming`)
            fs.renameSync(`${dest}.incoming`, dest)
            results.push({ file: entry.file, ok: true, to: path.relative(toDir, dest), replaced: entry.replaces })
          } catch (e) {
            results.push({ file: entry.file, ok: false, error: (e as Error).message })
          }
        }
        return {
          ok: results.every((r) => r.ok),
          results,
          copied: results.filter((r) => r.ok).length,
          failed: results.filter((r) => !r.ok)
        }
      } finally {
        fs.rmSync(work, { recursive: true, force: true })
      }
    }
  )

  ipcMain.handle('ref:search', (_e, opts: { query: string; id?: string; regex?: boolean }) => {
    if (!opts.query?.trim()) return { hits: [] }
    try {
      return { hits: searchReference(opts.query, { id: opts.id, regex: opts.regex }) }
    } catch (e) {
      return { hits: [], error: (e as Error).message }
    }
  })

  ipcMain.handle('ref:tree', (_e, id: string) => referenceTree(id))

  ipcMain.handle('ref:readFile', (_e, opts: { id: string; path: string }) => readReferenceFile(opts.id, opts.path))

  ipcMain.handle('ref:decompile', async (_e, id: string) => {
    const cfg = loadConfig()
    const mod = getReference(id)
    if (!mod) return { ok: false, error: 'Unknown reference mod.' }
    try {
      const { decompileJar } = await import('../github/references')
      if (!mod.jarPath || !fs.existsSync(mod.jarPath)) return { ok: false, error: 'The cached jar is missing; add the mod again.' }
      const dest = path.join(path.dirname(mod.jarPath), 'sources')
      const job = await decompileJar(mod.jarPath, dest, { javaPath: cfg.javaPath, decompilerJar: cfg.decompilerJar || undefined, onLine: (line) => send('ref:line', { line }) })
      // Re-register through the public adders so the index stays consistent.
      if (mod.source === 'github-release' && mod.repo) {
        const [owner, repo] = mod.repo.split('/')
        await addFromGithub({ owner, repo, releaseTag: mod.version, assetName: mod.jarName, javaPath: cfg.javaPath, customJar: cfg.decompilerJar || undefined, onLine: (line) => send('ref:line', { line }) })
      } else {
        await addFromFile({ jarPath: mod.jarPath, title: mod.title, licence: mod.license, javaPath: cfg.javaPath, customJar: cfg.decompilerJar || undefined, onLine: (line) => send('ref:line', { line }) })
      }
      const updated = getReference(id)
      return job.ok ? { ok: true, mod: updated ? toRefUi(updated) : undefined } : { ok: false, error: job.error, mod: updated ? toRefUi(updated) : undefined }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle('ref:openFolder', async (_e, id: string) => {
    const mod = getReference(id)
    if (mod?.sourcesDir) await shell.openPath(mod.sourcesDir)
  })

  ipcMain.handle('ref:openHomepage', async (_e, url: string) => {
    if (/^https?:\/\//i.test(url)) await shell.openExternal(url)
  })

  // ---------------- project ----------------
  ipcMain.handle('project:scaffold', async (_e, opts: {
    parentDir: string
    modId: string
    modName: string
    group: string
    modVersion: string
    author?: string
    license?: string
    loader: Loader
    mcVersion: string
    loaderVersion: string
  }) => {
    const dir = path.join(opts.parentDir, opts.modId)
    const res = generateProject({
      targetDir: dir,
      modId: opts.modId,
      modName: opts.modName,
      group: opts.group,
      modVersion: opts.modVersion || '1.0.0',
      author: opts.author,
      license: opts.license,
      loader: opts.loader,
      mcVersion: opts.mcVersion,
      loaderVersion: opts.loaderVersion,
      templateRoot: templateRoot()
    })
    if (!res.ok) return res
    saveConfig({ workspaceDir: dir })
    rememberProject(dir)
    resetSession()
    return { ...res, dir }
  })

  /* --------------------------------------------------------------- local models */

  /** Catalog, bundles and role definitions, plus what is actually installed. */
  ipcMain.handle('local:info', async () => {
    const cfg = loadConfig()
    const exe = findOllama()
    const modelsDir = cfg.local?.modelsDir || defaultModelsDir()
    const probe = exe ? await probeOllama() : { running: false, anthropic: false }
    let installed: { id: string; sizeGb: number }[] = []
    // Read the manifest off disk as well as asking the daemon: the daemon may
    // not be running yet and Settings still needs to show what is downloaded.
    const manifests = path.join(modelsDir, 'manifests', 'registry.ollama.ai', 'library')
    try {
      for (const name of fs.readdirSync(manifests)) {
        for (const tag of fs.readdirSync(path.join(manifests, name))) {
          installed.push({ id: tag === 'latest' ? name : `${name}:${tag}`, sizeGb: 0 })
        }
      }
    } catch {
      installed = []
    }
    // Sizes come from the blobs the manifest points at; the daemon's own list is
    // the authoritative one when it is up.
    if (probe.running) {
      try {
        const text = await (await fetch('http://localhost:11434/api/tags', { signal: AbortSignal.timeout(4000) })).text()
        const parsed = (JSON.parse(text) as { models?: { name?: string; size?: number }[] }).models ?? []
        const byName = new Map(parsed.filter((m) => m.name).map((m) => [m.name as string, (m.size ?? 0) / 1e9]))
        installed = [...byName.entries()].map(([id, gb]) => ({ id, sizeGb: Math.round(gb * 10) / 10 }))
      } catch {
        // Fall back to the manifest scan above.
      }
    }
    return {
      installed: !!exe,
      bundledInstaller: hasBundledInstaller(),
      exe,
      running: probe.running,
      anthropicCompatible: probe.anthropic,
      version: 'version' in probe ? probe.version : undefined,
      modelsDir,
      defaultModelsDir: defaultModelsDir(),
      freeGb: freeSpaceGb(modelsDir || defaultModelsDir()),
      installedModels: installed,
      roles: cfg.local?.roles ?? { agent: [], vision: [], quick: [] },
      models: LOCAL_MODELS,
      bundles: BUNDLES,
      roleDefs: LOCAL_ROLES,
      // Hardware drives three decisions: which bundle to suggest, how much
      // context the daemon asks for, and whether a model can run at all. All
      // three are reported so the UI can explain itself rather than guess.
      hardware: (() => {
        const system = detectSystem()
        const fit = suitability(system, cfg.local?.contextLength || undefined)
        return {
          gpus: system.gpus,
          primary: system.primary,
          recommendedBundle: recommendBundle(system.primary?.vramGb, fit),
          suggestedContext: contextForVram(system.primary?.vramGb),
          system,
          verdicts: fit.verdicts,
          bestModel: fit.best,
          noneRun: fit.none
        }
      })(),
      contextLength: cfg.local?.contextLength || 0
    }
  })

  /** Re-detect after the user installs Ollama outside the app. */
  ipcMain.handle('local:probe', async () => {
    const exe = findOllama()
    return { exe, ...(exe ? await probeOllama() : { running: false, anthropic: false as const }) }
  })

  /**
   * Download and run the official Ollama installer, streaming progress. The
   * download is ~1 GB, so every step reports back rather than freezing the UI.
   */
  ipcMain.handle('local:install', async (_e, opts: { installDir?: string; modelsDir?: string }) => {
    if (installInProgress()) return { ok: false, error: 'An install is already running.' }
    const cfg = loadConfig()
    if (opts.modelsDir !== undefined) saveConfig({ ...cfg, local: { ...cfg.local, modelsDir: opts.modelsDir } })
    const res = await installOllama({
      installDir: opts.installDir || cfg.local?.installDir || undefined,
      onEvent: (ev) => send('local:install-progress', ev)
    })
    if (res.ok) {
      // Point the daemon at the chosen weight location before it starts.
      const dir = loadConfig().local?.modelsDir
      if (dir) {
        const exe = res.path ?? findOllama()
        if (exe && !(await probeOllama()).running) {
          startOllamaServe(exe, dir, loadConfig().local?.contextLength || contextForVram(primaryGpu(detectGpus())?.vramGb))
          await delay(1500)
        }
      }
    }
    return res
  })

  /** Save the weights location. Restarts a daemon the app manages so the change applies. */
  ipcMain.handle('local:setModelsDir', async (_e, dir: string) => {
    const cfg = loadConfig()
    if (dir) {
      try {
        fs.mkdirSync(dir, { recursive: true })
      } catch (e) {
        return { ok: false, error: `Cannot create ${dir}: ${(e as Error).message}` }
      }
      const free = freeSpaceGb(dir)
      // Not a hard stop: the user may be about to free space, or may only want a
      // 6 GB vision model. Say the number and let them decide.
      if (free !== undefined && free < 6) {
        return {
          ok: false,
          error: `That drive has only ${Math.round(free)} GB free — not enough for any model here (the smallest is 6 GB). Pick another folder.`
        }
      }
    }
    saveConfig({ ...cfg, local: { ...cfg.local, modelsDir: dir } })
    const exe = findOllama()
    if (exe && cfg.local?.managed) {
      const running = await probeOllama()
      if (running.running) {
        // A process reads its environment at launch, so a live daemon has to be
        // restarted for OLLAMA_MODELS to take effect. The app only does this for
        // a daemon it started itself.
        try {
          execFileSync('taskkill', ['/F', '/IM', 'ollama.exe'], { stdio: 'ignore' })
        } catch {
          // Not running under that name; the serve call below handles it.
        }
        await delay(800)
        startOllamaServe(exe, dir || defaultModelsDir(), loadConfig().local?.contextLength || undefined)
      }
    }
    return { ok: true, modelsDir: dir || defaultModelsDir(), restartNeeded: !!exe && !cfg.local?.managed }
  })

  /** Choose how large a context the daemon asks for. Restarts a managed daemon. */
  ipcMain.handle('local:setContext', async (_e, tokens: number) => {
    const allowed = CONTEXT_CHOICES.map((c) => c.tokens) as number[]
    if (!allowed.includes(tokens)) return { ok: false, error: 'That context size is not offered.' }
    const cfg = loadConfig()
    saveConfig({ ...cfg, local: { ...cfg.local, contextLength: tokens } })
    const exe = findOllama()
    if (exe && cfg.local?.managed) {
      try {
        execFileSync('taskkill', ['/F', '/IM', 'ollama.exe'], { stdio: 'ignore' })
      } catch {
        // Nothing running to stop.
      }
      await delay(600)
      startOllamaServe(exe, cfg.local?.modelsDir || defaultModelsDir(), tokens)
    }
    return { ok: true, contextLength: tokens, restartNeeded: !!exe && !cfg.local?.managed }
  })

  /** Start the daemon ourselves so OLLAMA_MODELS is honoured. */
  ipcMain.handle('local:startDaemon', async () => {
    const cfg = loadConfig()
    const exe = findOllama()
    if (!exe) return { ok: false, error: 'Ollama is not installed.' }
    const probe = await probeOllama()
    if (probe.running) return { ok: true, alreadyRunning: true }
    const ctx = cfg.local?.contextLength || contextForVram(primaryGpu(detectGpus())?.vramGb)
    startOllamaServe(exe, cfg.local?.modelsDir || defaultModelsDir(), ctx)
    saveConfig({ ...cfg, local: { ...cfg.local, managed: true } })
    // The daemon takes a moment to bind the port; a single retry is enough and
    // avoids a spinner that never resolves.
    await delay(2000)
    const after = await probeOllama()
    return after.running ? { ok: true } : { ok: false, error: after.error ?? 'Ollama did not start.' }
  })

  /** Pull one model, streaming Ollama's progress lines to the renderer. */
  ipcMain.handle('local:pull', async (_e, modelId: string) => {
    if (!LOCAL_MODELS.some((m) => m.id === modelId)) return { ok: false, error: 'That model is not in the catalogue.' }
    // Downloading 8 GB that cannot load is the worst outcome, so it is refused
    // here with the reason. 'slow' and 'tight' still download: they work.
    const cfgNow = loadConfig()
    const system = detectSystem()
    const fit = verdictFor(modelId, system, cfgNow.local?.contextLength || undefined)
    if (fit.verdict === 'impossible') {
      return { ok: false, error: `${fit.reason} ${fit.fix ?? ''}`.trim(), hardware: fit }
    }
    const probe = await probeOllama()
    if (!probe.running) return { ok: false, error: 'Ollama is not running. Install or start it first.' }
    if (!probe.anthropic) {
      return { ok: false, error: 'This Ollama version has no Anthropic-compatible endpoint. Update to 0.14 or newer.' }
    }
    return pullModel(modelId, (p) => send('local:pull-progress', p))
  })

  ipcMain.handle('local:cancelPull', () => cancelPull())

  /** Download every model the current role mapping needs, de-duplicated. */
  ipcMain.handle('local:pullBundle', async (_e, opts: { bundle?: BundleId; models?: string[] }) => {
    const probe = await probeOllama()
    if (!probe.running) return { ok: false, error: 'Ollama is not running. Install or start it first.' }
    const wanted = opts.models ?? bundleById(opts.bundle ?? 'recommended')?.models ?? []
    const targets = [...new Set(wanted)].filter((id) => LOCAL_MODELS.some((m) => m.id === id))
    if (!targets.length) return { ok: false, error: 'Nothing to download.' }
    const failures: string[] = []
    const skipped: string[] = []
    const system = detectSystem()
    for (const [i, id] of targets.entries()) {
      const fit = verdictFor(id, system, loadConfig().local?.contextLength || undefined)
      if (fit.verdict === 'impossible') {
        // Do not download something that cannot load; keep going with the rest
        // so a bundle still gets the user a working setup.
        skipped.push(`${modelById(id)?.label ?? id} (${fit.needGb} GB needed, ${Math.round(fit.haveGb)} GB available)`)
        send('local:bundle-progress', { index: i, of: targets.length, model: id, state: 'skipped', error: fit.reason })
        continue
      }
      send('local:bundle-progress', { index: i, of: targets.length, model: id, state: 'start' })
      const res = await pullModel(id, (p) => send('local:pull-progress', p))
      send('local:bundle-progress', { index: i, of: targets.length, model: id, state: res.ok ? 'done' : 'error', error: res.error })
      if (!res.ok) {
        // A cancelled run must not carry on downloading the rest.
        if (/cancel/i.test(res.error ?? '')) return { ok: false, error: 'Download cancelled.', done: targets.slice(0, i) }
        failures.push(`${id}: ${res.error}`)
      }
    }
    if (failures.length) return { ok: false, error: failures.join('; '), done: targets, skipped }
    if (skipped.length) {
      // Partial success, and it must not read as a failure: everything that fits
      // was installed.
      return {
        ok: true,
        done: targets.filter((id) => !skipped.some((s) => s.startsWith(modelById(id)?.label ?? id))),
        skipped,
        error: `Skipped because this machine cannot run them: ${skipped.join(', ')}.`
      }
    }
    return { ok: true, done: targets }
  })

  /** Store which model ids fill each role. */
  ipcMain.handle('local:setRoles', async (_e, roles: { agent?: string[]; vision?: string[]; quick?: string[] }) => {
    const cfg = loadConfig()
    const clean: Record<string, string[]> = {}
    const problems: string[] = []
    for (const role of LOCAL_ROLES) {
      const list = [...new Set((roles[role.id] ?? []).filter((id) => LOCAL_MODELS.some((m) => m.id === id)))]
      for (const id of list) {
        const fit = roleFit(id, role.id)
        if (!fit.ok) problems.push(`${role.label}: ${fit.reason}`)
      }
      clean[role.id] = list
    }
    if (problems.length) return { ok: false, error: problems.join(' ') }
    saveConfig({ ...cfg, local: { ...cfg.local, roles: clean as AppConfig['local']['roles'] } })
    // The agent's model follows the agent role when on Ollama, so the single
    // `model` field stays truthful for the Settings picker.
    if ((cfg.provider || 'anthropic') === 'ollama' && clean.agent[0]) saveConfig({ ...loadConfig(), model: clean.agent[0] })
    return { ok: true, roles: clean }
  })

  /* ----------------------------------------------------------------- providers */

  /** The provider list and their bundled models, so Settings works offline. */
  ipcMain.handle('providers:list', () => ({
    providers: PROVIDERS,
    models: KNOWN_MODELS,
    defaults: DEFAULT_MODELS
  }))

  /** Open a provider's key page in the browser, so Settings can say "get a key". */
  ipcMain.handle('providers:openSignup', async (_e, url: string) => {
    if (!/^https:\/\//.test(url)) return { ok: false }
    await shell.openExternal(url)
    return { ok: true }
  })

  /** Live model list for one provider (OpenRouter's free roster, Ollama's local models). */
  ipcMain.handle('providers:models', async (_e, opts: { provider: ProviderId; apiKey?: string }) => {
    const cfg = loadConfig()
    const key = opts.apiKey && !opts.apiKey.startsWith('••') ? opts.apiKey : cfg.apiKey
    return discoverModels(opts.provider, key)
  })

  /**
   * A real round trip through the Anthropic protocol, so the user finds out a
   * key is wrong (or a free model is rate limited) in Settings rather than
   * halfway through a code change.
   */
  ipcMain.handle('providers:test', async (_e, opts: { provider: ProviderId; model: string; apiKey?: string }) => {
    const cfg = loadConfig()
    const key = opts.apiKey && !opts.apiKey.startsWith('••') ? opts.apiKey : cfg.apiKey
    if (requiresKey(opts.provider) && !key) return { ok: false, error: 'Paste an API key first.' }
    // Honour a base-URL override: testing the default endpoint when the user
    // pointed the agent at a proxy would report a false pass.
    const base =
      (opts.provider === (cfg.provider || 'anthropic') ? effectiveBaseUrl() : '') ||
      PROVIDERS.find((p) => p.id === opts.provider)?.baseUrl ||
      'https://api.anthropic.com'
    const url = `${base.replace(/\/+$/, '')}/v1/messages`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 45_000)
    const started = Date.now()
    try {
      const res = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'content-type': 'application/json',
          'anthropic-version': '2023-06-01',
          ...(opts.provider === 'anthropic'
            ? { 'x-api-key': key }
            : { authorization: `Bearer ${key || opts.provider}` })
        },
        body: JSON.stringify({
          model: opts.model,
          max_tokens: 24,
          messages: [{ role: 'user', content: 'Reply with the single word: ready' }]
        })
      })
      const text = await res.text()
      if (!res.ok) return { ok: false, error: explainProviderError(res.status, text) }
      const json = JSON.parse(text) as { content?: { type: string; text?: string }[] }
      const reply = (json.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join(' ').trim()
      return { ok: true, reply: reply.slice(0, 120), ms: Date.now() - started }
    } catch (e) {
      const msg = (e as Error).message
      return {
        ok: false,
        error: /abort/i.test(msg)
          ? 'Timed out after 45 s. A free model may be busy; try again.'
          : /fetch failed|ENOTFOUND|ECONN/i.test(msg)
            ? 'Could not reach the provider. Check your connection' + (opts.provider === 'ollama' ? ' and that Ollama is running.' : '.')
            : msg
      }
    } finally {
      clearTimeout(timer)
    }
  })

  /* ------------------------------------------------------------------- update */

  initUpdater()
  ipcMain.handle('update:state', () => ({ ...currentUpdateState(), versionLabel: versionLabel() }))
  ipcMain.handle('update:check', async () => checkForUpdates())
  ipcMain.handle('update:download', () => downloadUpdate())
  ipcMain.handle('update:install', () => installUpdate())
  ipcMain.handle('update:setAuto', (_e, enabled: boolean) => setAutoUpdate(enabled))
  ipcMain.handle('update:clearCache', () => clearUpdaterCache())
  ipcMain.handle('update:supported', () => ({ supported: updatesSupported() }))

  /* ------------------------------------------------------------------ versions */

  /** The live catalog. `force` bypasses the 24 h cache (the Refresh button). */
  ipcMain.handle('versions:catalog', async (_e, opts: { force?: boolean; snapshots?: boolean } = {}) => {
    const catalog = await getCatalog({ force: opts.force })
    return {
      ok: true,
      fetchedAt: catalog.fetchedAt,
      errors: catalog.errors,
      minVersion: MIN_MC_VERSION,
      versions: selectableVersions(catalog, { snapshots: opts.snapshots }).map((v) => ({
        id: v.id,
        type: v.type,
        releasedAt: v.releasedAt,
        loaders: loadersFor(catalog, v.id)
      }))
    }
  })

  /** Loader builds that support one Minecraft version, newest first. */
  ipcMain.handle('versions:loaders', async (_e, opts: { mcVersion: string; loader: Loader }) => {
    const catalog = await getCatalog()
    return {
      ok: true,
      versions: loaderVersionsFor(catalog, opts.loader, opts.mcVersion).map((l) => l.version),
      loaders: loadersFor(catalog, opts.mcVersion)
    }
  })

  /** Everything the Setup dialog needs for one pick: era label, java, buildable. */
  ipcMain.handle('versions:era', (_e, opts: { loader: Loader; mcVersion: string }) => {
    const era = resolveEra(opts.loader, opts.mcVersion)
    if (!era) return { ok: false, error: 'No build toolchain for that combination.' }
    return { ok: true, era: { id: era.id, label: era.label, buildable: era.buildable, java: era.java, notes: era.notes } }
  })

  ipcMain.handle('project:validate', (_e, opts: { modId: string; group: string }) => ({
    modId: validateModId(opts.modId),
    group: validatePackage(opts.group)
  }))

  ipcMain.handle('dialog:pickFolder', async (_e, opts: { title?: string; defaultPath?: string } = {}) => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const res = await dialog.showOpenDialog(win, {
      title: opts.title ?? 'Select folder',
      defaultPath: opts.defaultPath,
      properties: ['openDirectory', 'createDirectory']
    })
    return res.canceled ? null : res.filePaths[0]
  })

  ipcMain.handle('dialog:pickFiles', async (_e, opts: { title?: string; filters?: { name: string; extensions: string[] }[]; multi?: boolean } = {}) => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const res = await dialog.showOpenDialog(win, {
      title: opts.title ?? 'Select files',
      properties: opts.multi ? ['openFile', 'multiSelections'] : ['openFile'],
      filters: opts.filters
    })
    return res.canceled ? [] : res.filePaths
  })

  ipcMain.handle('project:summary', async () => {
    const cfg = loadConfig()
    const ws = activeProjectDir(cfg)
    if (!ws || !fs.existsSync(ws)) return { open: false }
    const props = parseProps(path.join(ws, 'gradle.properties'))
    const git = await gitSummary(ws).catch(() => ({ dirty: [], branch: null, remote: null }))
    const files = listTree(ws, 400)
    const jar = findBuiltJar(ws)
    return {
      open: true,
      dir: ws,
      props,
      git,
      files,
      latestJar: jar ? readJarInfo(jar) : null,
      isGradle: isGradleProject(ws),
      template: templateRoot()
    }
  })

  ipcMain.handle('project:readFile', (_e, rel: string) => {
    const ws = loadConfig().workspaceDir
    const full = path.resolve(ws, rel)
    if (!full.startsWith(path.resolve(ws))) return { ok: false, error: 'outside project' }
    try {
      const stat = fs.statSync(full)
      if (stat.size > 512_000) return { ok: false, error: 'file too large' }
      return { ok: true, text: fs.readFileSync(full, 'utf8') }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })

  ipcMain.handle('project:writeFile', (_e, rel: string, content: string) => {
    const ws = loadConfig().workspaceDir
    const full = path.resolve(ws, rel)
    if (!full.startsWith(path.resolve(ws))) return { ok: false, error: 'outside project' }
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, content, 'utf8')
    return { ok: true }
  })

  // ---------------- build ----------------
  ipcMain.handle('build:local', async (_e, opts: { task?: 'build' | 'compileJava' } = {}) => {
    const cfg = loadConfig()
    const dir = activeProjectDir(cfg)
    if (!dir) return { ok: false, error: 'No project open.' }
    const res = await runLocalBuild({
      workspaceDir: dir,
      mode: 'local',
      javaPath: cfg.javaPath,
      preferWrapper: cfg.preferWrapper,
      task: opts.task ?? 'build',
      onLine: (line) => send('build:line', { line })
    })
    send('build:done', res)
    return res
  })

  ipcMain.handle('build:actions', async () => {
    const cfg = loadConfig()
    const dir = activeProjectDir(cfg)
    if (!dir) return { ok: false, error: 'No project open.' }
    const res = await runActionsBuild(cfg.github, dir, parseProps(path.join(dir, 'gradle.properties')).mod_id ?? 'mod', (line) =>
      send('build:line', { line })
    )
    send('build:done', res)
    return res
  })

  ipcMain.handle('build:preflight', async () => {
    const cfg = loadConfig()
    return ghPreflight(cfg.github, activeProjectDir(cfg))
  })
  ipcMain.handle('build:logPath', () => buildLogPath())
  ipcMain.handle('build:openLog', async (_e, p: string) => {
    await shell.openPath(p)
  })
  /**
   * Whether the open project could be pushed, and what is missing if not.
   *
   * The Build tab asks this before offering "Build on GitHub", so the answer to a
   * project that has no repository is a button that makes one — not a failure
   * from four steps into a push.
   */
  ipcMain.handle('build:repoState', async () => {
    const cfg = loadConfig()
    const dir = activeProjectDir(cfg)
    if (!dir) return { ok: false, state: 'no-repo' as const, message: 'No project open.', dir: '' }
    const remotes = await run('git', ['remote'], { cwd: dir, timeoutMs: 20000 }).catch(() => null)
    const check = repoState(dir, remotes && remotes.code === 0 ? remotes.stdout.split(/\s+/).filter(Boolean) : null)
    const modId = parseProps(path.join(dir, 'gradle.properties')).mod_id ?? ''
    return {
      ok: true,
      ...check,
      // A repo name only matters when there is no remote yet; show what would be
      // created rather than making the user guess.
      suggestion: check.state === 'ready' ? undefined : suggestRepoName(cfg.github.repo || modId || 'minecraft-mod')
    }
  })

  ipcMain.handle('build:initRepo', async (_e, isPrivate: boolean) => {
    const cfg = loadConfig()
    const dir = activeProjectDir(cfg)
    if (!dir) return { ok: false, error: 'No project open.' }
    const res = await initGithubRepo(cfg.github, dir, isPrivate, (line) => send('build:line', { line }))
    return res
  })

  // ---------------- instances / game ----------------
  ipcMain.handle('instance:detect', () => detectTechnicInstances(loadConfig().game.technicLauncherPath))

  ipcMain.handle('instance:list', () => {
    const cfg = loadConfig()
    return { instances: cfg.game.instances, activeId: cfg.game.activeInstanceId }
  })

  ipcMain.handle('instance:setActive', (_e, id: string) => {
    const cfg = saveConfig({ game: { ...loadConfig().game, activeInstanceId: id } })
    instanceOverride = ''
    resetSession()
    return cfg.game
  })

  ipcMain.handle('instance:add', (_e, instance: GameInstance) => {
    const cfg = loadConfig()
    const normalized: GameInstance = {
      ...instance,
      // Technic packs keep loader files inside <pack>/.minecraft
      minecraftDir: instance.minecraftDir || (instance.kind === 'technic' ? path.join(instance.path, '.minecraft') : instance.path)
    }
    const game = { ...cfg.game, instances: [...cfg.game.instances.filter((i) => i.id !== normalized.id), normalized], activeInstanceId: normalized.id }
    saveConfig({ game })
    return game
  })

  ipcMain.handle('instance:remove', (_e, id: string) => {
    const cfg = loadConfig()
    const instances = cfg.game.instances.filter((i) => i.id !== id)
    const activeInstanceId = cfg.game.activeInstanceId === id ? (instances[0]?.id ?? '') : cfg.game.activeInstanceId
    saveConfig({ game: { ...cfg.game, instances, activeInstanceId } })
    repairInstance(instances, activeInstanceId)
    return loadConfig().game
  })

  function repairInstance(_i: GameInstance[], _a: string): void {
    /* placeholder for future instance repair */
  }

  ipcMain.handle('game:status', () => gameStatus())
  ipcMain.handle('game:stop', () => stopGame())
  ipcMain.handle('game:log', (_e, lines = 400) => readGameLog(lines))
  ipcMain.handle('game:launch', async () => {
    const cfg = loadConfig()
    const instance = cfg.game.instances.find((i) => i.id === cfg.game.activeInstanceId)
    if (instance?.kind === 'technic') {
      const res = await launchTechnic(cfg.game.technicLauncherPath)
      return res
    }
    return launchDevClient({
      workspaceDir: cfg.workspaceDir,
      instanceId: cfg.game.activeInstanceId,
      javaPath: cfg.javaPath,
      jvmArgs: cfg.game.clientJvmArgs,
      programArgs: cfg.game.clientProgramArgs,
      windowWidth: cfg.game.windowWidth,
      windowHeight: cfg.game.windowHeight
    })
  })

  ipcMain.handle('game:screenshot', async (_e, label?: string) => {
    const res = await captureGameWindow(label)
    send('screenshot:new', { path: res.path, label })
    return res
  })

  ipcMain.handle('game:screenshots', () => listScreenshots())
  ipcMain.handle('game:openFolder', async () => {
    const cfg = loadConfig()
    const instance = cfg.game.instances.find((i) => i.id === cfg.game.activeInstanceId)
    await shell.openPath(instance?.path ?? screenshotsDir())
  })

  ipcMain.handle('game:installJar', async (_e, jarPath?: string) => {
    const cfg = loadConfig()
    const instance = cfg.game.instances.find((i) => i.id === cfg.game.activeInstanceId)
    if (!instance) return { ok: false, error: 'No instance selected.' }
    const jar = jarPath ?? findBuiltJar(cfg.workspaceDir)
    if (!jar || !fs.existsSync(jar)) return { ok: false, error: 'No built jar found.' }
    const res = installJar(jar, instance.path)
    return { ok: true, ...res, jar: readJarInfo(jar) }
  })

  ipcMain.handle('game:exportTechnic', async () => {
    const cfg = loadConfig()
    const instance = cfg.game.instances.find((i) => i.id === cfg.game.activeInstanceId)
    if (!instance) return { ok: false, error: 'No instance selected.' }
    const props = parseProps(path.join(cfg.workspaceDir, 'gradle.properties'))
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
    const save = await dialog.showSaveDialog(win, {
      title: 'Export Technic pack zip',
      defaultPath: path.join(cfg.workspaceDir, `${props.mod_id ?? 'mod'}-technic-pack.zip`),
      filters: [{ name: 'Zip', extensions: ['zip'] }]
    })
    if (save.canceled || !save.filePath) return { ok: false, error: 'cancelled' }
    return buildTechnicPackZip(instance.path, save.filePath, {
      name: props.mod_name ?? 'Mod',
      version: props.mod_version ?? '1.0.0',
      loaderVersion: props.neo_version ?? '21.1.265'
    })
  })

  // ---------------- NeoForge loader (Technic-compatible instance) ----------------
  ipcMain.handle('neoforge:status', () => {
    const cfg = loadConfig()
    const instance = cfg.game.instances.find((i) => i.id === cfg.game.activeInstanceId)
    const props = parseProps(path.join(cfg.workspaceDir, 'gradle.properties'))
    const neoVersion = props.neo_version ?? '21.1.265'
    const mcDirPath = instance?.minecraftDir || instance?.path || ''
    return {
      instance: instance?.name ?? null,
      minecraftDir: mcDirPath,
      neoVersion,
      installed: !!mcDirPath && isNeoForgeInstalled(mcDirPath, neoVersion),
      javaFound: !!resolveJava(cfg.javaPath).path
    }
  })

  ipcMain.handle('neoforge:install', async () => {
    const cfg = loadConfig()
    const instance = cfg.game.instances.find((i) => i.id === cfg.game.activeInstanceId)
    if (!instance) return { ok: false, error: 'No test instance selected.' }
    const props = parseProps(path.join(cfg.workspaceDir, 'gradle.properties'))
    const neoVersion = props.neo_version ?? '21.1.265'
    const mcDirPath = instance.minecraftDir || (instance.kind === 'technic' ? path.join(instance.path, '.minecraft') : instance.path)
    const res = await installNeoForge({ neoVersion, minecraftDir: mcDirPath, javaPath: cfg.javaPath, onLine: (line) => send('build:line', { line }) })
    return res
  })

  // ---------------- direct client launch (no third-party launcher needed) ----------------
  ipcMain.handle('game:launchDirect', async () => {
    const cfg = loadConfig()
    const instance = cfg.game.instances.find((i) => i.id === cfg.game.activeInstanceId)
    if (!instance) return { ok: false, error: 'No test instance selected.' }
    const props = parseProps(path.join(cfg.workspaceDir, 'gradle.properties'))
    const mcDirPath = instance.minecraftDir || (instance.kind === 'technic' ? path.join(instance.path, '.minecraft') : instance.path)
    const jar = findBuiltJar(cfg.workspaceDir)
    if (jar && fs.existsSync(jar)) installJar(jar, instance.path)
    return launchNeoForge({
      minecraftDir: mcDirPath,
      neoVersion: props.neo_version ?? '21.1.265',
      gameDir: instance.path,
      javaPath: cfg.javaPath,
      width: cfg.game.windowWidth,
      height: cfg.game.windowHeight,
      extraJvmArgs: cfg.game.clientJvmArgs ? cfg.game.clientJvmArgs.split(/\s+/) : [],
      onLine: (line) => send('game:line', { line })
    })
  })

  ipcMain.handle('game:directStatus', () => {
    const direct = runningGame()
    return direct
      ? { running: direct.exitCode === null, pid: direct.child.pid, titleScreen: direct.titleScreen, logPath: direct.logPath, exitCode: direct.exitCode }
      : { running: false }
  })

  ipcMain.handle('game:stopAny', async () => {
    stopNeoForge()
    return stopGame()
  })

  // ---------------- chat ----------------
  ipcMain.handle('chat:list', () => listConversations())
  ipcMain.handle('chat:load', (_e, id: string) => {
    const conv = loadConversation(id)
    if (conv) {
      currentConversation = conv
      resetSession()
    }
    return conv
  })
  ipcMain.handle('chat:new', () => {
    currentConversation = { id: newConversationId(), title: 'New conversation', createdAt: Date.now(), updatedAt: Date.now(), messages: [] }
    persist()
    resetSession()
    return currentConversation
  })
  ipcMain.handle('chat:delete', (_e, id: string) => {
    deleteConversation(id)
    if (currentConversation?.id === id) currentConversation = null
    return listConversations()
  })

  ipcMain.handle('chat:send', async (_e, payload: { text: string; attachments?: { path: string; name: string; kind: string; mediaType?: string }[] }) => {
    const cfg = loadConfig()
    // Only providers that actually need a key are gated. Local Ollama runs
    // keyless, and blocking it here would make the free path unreachable.
    const provider = (cfg.provider || 'anthropic') as ProviderId
    if (requiresKey(provider) && !effectiveApiKey()) {
      return {
        ok: false,
        error:
          provider === 'anthropic'
            ? 'Set your Anthropic API key in Settings first, or pick a free provider.'
            : `Set a ${PROVIDERS.find((p) => p.id === provider)?.label ?? provider} API key in Settings first.`
      }
    }
    if (!cfg.workspaceDir || !fs.existsSync(cfg.workspaceDir)) return { ok: false, error: 'Create or open a mod project first.' }

    const conv = conversation()
    const msg: ChatMessage = {
      id: `msg-${Date.now()}`,
      role: 'user',
      text: payload.text,
      createdAt: Date.now(),
      attachments: payload.attachments?.map((a) => ({ path: a.path, name: a.name, kind: a.kind }))
    }
    conv.messages.push(msg)
    const assistant: ChatMessage = { id: `msg-${Date.now()}-a`, role: 'assistant', text: '', createdAt: Date.now(), tools: [] }
    conv.messages.push(assistant)
    persist()
    send('chat:user-message', msg)
    send('chat:assistant-start', assistant)

    const s = ensureSession()
    s.setAutonomy(cfg.autonomy)
    const images = (payload.attachments ?? [])
      .filter((a) => a.kind === 'image')
      .map((a) => ({ path: a.path, mediaType: a.mediaType ?? 'image/png' }))
    try {
      await s.send(payload.text, images)
      return { ok: true }
    } catch (err) {
      assistant.error = (err as Error).message
      persist()
      return { ok: false, error: (err as Error).message }
    }
  })

  /**
   * Whether a turn is running right now, asked rather than inferred.
   *
   * The renderer kept its own `busy` flag built from events, so a window that
   * reloaded mid-turn — or one that missed an event — showed "idle" over live
   * work and hid the Stop button. Main owns the turn, so main answers.
   */
  ipcMain.handle('chat:state', () => session?.state ?? { busy: false, startedAt: null })

  ipcMain.handle('chat:interrupt', async () => {
    await session?.interrupt()
    persist()
    return { ok: true }
  })

  ipcMain.handle('chat:permission', (_e, payload: { id: string; allow: boolean; remember: boolean }) => {
    session?.respondPermission(payload.id, payload.allow, payload.remember)
    return { ok: true }
  })

  ipcMain.handle('chat:autonomy', (_e, mode: 'auto' | 'review' | 'ask') => {
    saveConfig({ autonomy: mode })
    session?.setAutonomy(mode)
    return { ok: true }
  })

  ipcMain.handle('chat:attachImage', (_e, args: { base64: string; name: string }) => {
    const dir = attachmentsDir()
    const file = path.join(dir, `${Date.now()}-${args.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`)
    fs.writeFileSync(file, Buffer.from(args.base64, 'base64'))
    return { path: file, name: path.basename(file), kind: 'image', size: fs.statSync(file).size }
  })

  ipcMain.handle('chat:attachFile', (_e, filePath: string) => {
    const dir = attachmentsDir()
    const target = path.join(dir, `${Date.now()}-${path.basename(filePath).replace(/[^a-zA-Z0-9._-]/g, '_')}`)
    fs.copyFileSync(filePath, target)
    return { path: target, name: path.basename(filePath), kind: 'file', size: fs.statSync(target).size }
  })

  // forward game log lines to the renderer console
  onGameLog((line) => send('game:line', { line }))
  onGameStatus((status: GameStatus) => send('game:status', status))
}

function parseProps(file: string): Record<string, string> {
  const out: Record<string, string> = {}
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z0-9_.-]+)\s*=\s*(.*?)\s*$/)
      if (m && !line.trim().startsWith('#')) out[m[1]] = m[2]
    }
  } catch {
    /* none */
  }
  return out
}

/** Join inside a folder without allowing `..` to escape it. */
function safeJoin(root: string, rel: string): string | null {
  const full = path.resolve(root, rel)
  const base = path.resolve(root)
  if (full !== base && !full.startsWith(base + path.sep)) return null
  return full
}

function listTree(root: string, limit: number): { path: string; dir: boolean }[] {
  const out: { path: string; dir: boolean }[] = []
  const walk = (dir: string, depth: number): void => {
    if (out.length >= limit || depth > 6) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))) {
      if (['.git', 'build', '.gradle', 'run', 'node_modules', '.agent', 'logs'].includes(e.name)) continue
      const full = path.join(dir, e.name)
      const rel = path.relative(root, full).split(path.sep).join('/')
      out.push({ path: rel, dir: e.isDirectory() })
      if (e.isDirectory()) walk(full, depth + 1)
      if (out.length >= limit) return
    }
  }
  walk(root, 0)
  return out
}

/** Trim the stored record down to what the renderer needs. */
function toRefUi(mod: import('../github/references').ReferenceMod | ReferenceModUi): ReferenceModUi {
  const m = mod as import('../github/references').ReferenceMod
  return {
    id: m.id,
    slug: m.slug,
    title: m.title,
    version: m.version,
    source: m.source,
    repo: m.repo,
    homepage: m.homepage,
    license: m.license,
    jarName: m.jarName,
    jarSize: m.jarSize,
    modId: m.modId,
    loader: m.loader,
    mcVersion: m.mcVersion,
    decompiled: m.decompiled,
    decompiler: m.decompiler,
    sourcesDir: m.sourcesDir,
    linked: m.linked,
    createdAt: m.createdAt,
    error: m.error
  }
}

/**
 * Provider errors speak in status codes and JSON envelopes. Translate the ones a
 * user can act on; leave the rest readable but intact.
 */
function explainProviderError(status: number, body: string): string {
  const snippet = body.replace(/\s+/g, ' ').slice(0, 240)
  if (status === 401) return 'That API key was rejected. Check it was copied whole and belongs to this provider.'
  if (status === 402) return 'This account has no credit. Pick a free model, or add credit on the provider dashboard.'
  if (status === 403) return 'The key is valid but not allowed to use that model.'
  if (status === 404) return 'That model does not exist on this provider (or the base URL is wrong). Use Refresh to load the current list.'
  if (status === 429) return 'Rate limited by the provider. Free tiers are strict; wait a minute or pick another model.'
  if (status >= 500) return 'The provider had a server error. Try again in a moment.'
  return `Provider returned HTTP ${status}: ${snippet}`
}

/** Small sleep used between daemon restarts. */
function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

/**
 * Which bundle to put first for a given amount of video memory.
 *
 * This is a suggestion, not a restriction: the panel still lists every bundle.
 * The thresholds come from the weights themselves — a 12B model at Q4 is about
 * 8 GB before any context, so an 8 GB card is the boundary case.
 */
function recommendBundle(
  vramGb: number | undefined,
  fit?: { verdicts: Record<string, { verdict: string }>; best?: string }
): BundleId {
  // When the machine is known, trust the per-model verdicts: the largest model
  // that actually fits might be the compact bundle or something better.
  if (fit?.best) {
    if (fit.best === 'gemma4:12b') return 'compact'
    if (fit.best === 'qwen3-coder:30b') return 'recommended'
    if (fit.best === 'qwen3-coder:7b' || fit.best === 'gpt-oss:20b') return 'essential'
    // Only the small models fit, so the honest suggestion is the bundle built
    // from them rather than a 7B the machine cannot hold.
    if (['llama3.2:3b', 'qwen3:4b', 'gemma3:4b'].includes(fit.best)) return 'lowend'
  }
  if (vramGb === undefined) return 'essential'
  if (vramGb <= 8) return 'compact'
  if (vramGb <= 12) return 'essential'
  if (vramGb <= 20) return 'recommended'
  return 'max'
}
