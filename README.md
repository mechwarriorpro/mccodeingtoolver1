# MC Forge Agent

A desktop AI coding tool for **Fabric, Forge and NeoForge** mods, for **Minecraft 1.2.5 through
the latest release**. It is an external app (not a mod) that can:

- **see the game** — captures the Minecraft window and feeds the screenshot to a vision model
- **record and analyse gameplay** — a clip of up to 30 seconds, then a vision model explains what happened on screen
- **write and edit mod code** — a Claude agent with file tools, scoped to your mod project
- **build the jar locally** — `./gradlew build` with the JDK your version needs
- **build the jar on GitHub** — commits, pushes, runs Actions, downloads the artifact
- **install into an instance** — Technic pack, Prism/MultiMC folder, or any game dir
- **relaunch and test** — dev client or a real client, log watching, crash reports, screenshots
- **learn from its mistakes** — every build error is fingerprinted, and repeats come back with the fix that worked

Built on the **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`), so it uses your Claude Code
setup and API key.

---

## What it actually does

| Capability | How |
|---|---|
| New mod project | Pick **Fabric / Forge / NeoForge** and any Minecraft version from **1.2.5 up**. Uses the vendored official NeoForge 1.21.1 MDK when it matches; otherwise generates the build files for that version's toolchain (Loom, ModDevGradle, ForgeGradle 6/5/3/2) with the right Java level, metadata file and starter source |
| Version catalog | Live from Mojang, Fabric, NeoForge and Forge, cached for 24 h. New Minecraft versions appear without an app update. Refresh from the New Project dialog |
| Auto-update | The installed app checks this repo's GitHub releases, downloads in the background and installs on restart. Settings → Updates |
| Edit a reference mod | Turn a decompiled reference into a real buildable Gradle project ("Make editable copy"), edit it in-app, and let the agent build/run it. Forks live outside your project and never compile into your jar |
| Gameplay clips | Record up to 30 s of gameplay as frames, then a vision model reports what happened, what looks broken (pink textures, missing lang keys, bad models, crashes) and which resource/code to fix. The agent can record and analyse clips itself |
| Lessons | Build errors and crashes are fingerprinted (file names, line numbers and paths are stripped, so the same mistake in another class matches). Repeats are recalled before the agent guesses, and the best are injected into its prompt. Editable and deletable in the Lessons tab |
| Code changes | Claude Code file tools (`Read/Write/Edit/Grep/Glob`) with a ModForge-specific system prompt |
| Multi-agent | Coordinator delegates to `package-dev`, `build-smith`, and `qa-pilot` subagents |
| Vision | `screenshot` tool grabs the Minecraft window (PowerShell/`user32` on Windows) and returns a PNG to the model |
| Local build | `gradlew build --console=plain`; javac errors are parsed out and fed back |
| GitHub sign-in | In-app OAuth device flow (`ABCD-1234` at github.com/login/device); no GitHub CLI required. A personal access token works too |
| GitHub build | Token-authenticated REST: commit → push → dispatch `build.yml` → poll the run → download the artifact |
| Modpack updates | Point the **Pack** tab at a `mods` folder; dependencies are read from each jar and satisfied **from the folder** before any download is considered. Only genuinely missing or out-of-range ones are offered, and a replaced jar is removed, not duplicated |
| Technic install | Writes into `.technic/modpacks/<pack>/mods`; can export a Technic-spec pack zip |
| Loader install | Official NeoForge installer, headless: `--install-client <dir>` |
| Launch + test | `runClient` (dev) or direct Java launch of `neoforge-<ver>.json` (real instance) |
| Reference mods | Download any mod's release jar, decompile it with Vineflower, and let the agent read/grep it under `reference/`. Not compiled into your mod |
| Autonomy | **Review** (edits auto, shell asks), **Ask** (everything asks, agent asks you when unsure), **Auto** (unattended) |

---

## Licence

**Free for solo developers and free projects. A commercial licence is required for anything that earns money.**

| How you use it | Cost |
|---|---|
| Building your own mods, however many hours you put in | **Free** |
| Mods, packs or servers that make no money at all | **Free** |
| Non-profit, school or charity work | **Free** |
| Selling what you build with it, or paid work for a client | **AUD $50 / year** |
| Inside a company, studio or team of any size | **AUD $50 / year** |

The commercial licence is **AUD $50, once, for 12 months**, and one licence covers
**either one solo developer or one server**:

| | |
|---|---|
| **One solo developer** | A single individual doing paid work — unlimited projects, no royalty |
| **One server** | A single Minecraft server, network or hosting operation, however many people work on it internally |

A business with two or more paid developers, or someone running two or more
servers, needs one licence per person or per server.

**Buying several together is discounted:**

| Licences | Discount | Per licence |
|---|---|---|
| 1–24 | none | $50.00 |
| 25–49 | 5% | $47.50 |
| 50–74 | 10% | $45.00 |
| 75–99 | 25% | $37.50 |
| 100+ | **34%** | $33.00 |

The absolute ceiling on any discount is 50%, which no combination rate exceeds.
At a quantity break the total can fall below a smaller order (75 licences cost
less than 74) — that is ordinary volume pricing, and you are free to order the
larger quantity.

Open an issue on this repo or message ShadowClanGaming to get one. Renewal after
12 months is at the then-current rate.

The full terms are in [LICENSE](LICENSE). The short version: read it, change it, use it
for free; the right to use it commercially is reserved, and using it commercially
without a licence is a licence violation.

**If you use it commercially without a licence**, §5 sets the retroactive fee:
**15% of the revenue from that work, or double the licence fee for the period —
whichever is greater** (at $50, a year unlicensed is $100) — payable within 30 days of a written demand, plus
recovery costs. The 15% is a royalty for traceable income; the doubled fee is what
applies when revenue is not disclosed, so the amount never depends on the user
volunteering a number. Paying it does not make the use lawful — it charges for the
period already used.

After fifteen launches the app shows this once — including what unlicensed
commercial use costs — and offers a field for a commercial key. **No feature is locked behind it** — the point is that you know who made it and
what it costs, not that the tool argues with you. There is no account, no phone-home
and no attempt to work out whether your machine belongs to a company: a company
using an unlicensed build is a licence question, and the answer is legal, not
technical.

Releases before v0.5.0 were MIT and remain available under MIT. That grant cannot
be withdrawn.

## Requirements (on the Windows machine)

1. **A JDK** — Temurin or Microsoft OpenJDK. **21** for Minecraft 1.20.5+, **17** for 1.18–1.20.4, **8** for older
   versions. The app probes the version and picks the right one; the decompiler needs 17+.
2. **Git** — <https://git-scm.com>. The app pushes with a stored token; Git itself must be installed.
3. An **Anthropic API key** (`sk-ant-…`)
4. **Node.js 20+** — only if you build from source; the installer bundles the runtime.

The **GitHub CLI is optional**. Sign in from inside the app instead: Settings → GitHub →
**Sign in with GitHub**, then type the shown code at <https://github.com/login/device>. The token is
kept in the app's user-data folder (not in the project, not in `.git/config`) and can be revoked from
Settings or from GitHub's settings at any time.

## Get the .exe

### Easiest: download the built installer

**[Latest release →](https://github.com/mechwarriorpro/mccodeingtoolver1/releases/latest)** — grab
`MC.Forge.Agent-Setup-<version>.exe` (~102 MB, unsigned).

> **Use v0.5.0 or newer.** v0.1.1 fixed a crash where 0.1.0 could not start
> (`ERR_REQUIRE_ESM`: the main process was CommonJS while the Claude Agent SDK is ESM-only).
> v0.2.0 added in-app GitHub sign-in and the reference-mod decompiler; v0.2.1 fixed the
> decompiler picking a Java it could not run.
> **v0.3.0** adds Fabric/Forge/NeoForge and Minecraft 1.2.5→latest, self-update, editable
> reference forks, 30-second gameplay clips with vision analysis, and lessons from past errors.
> **v0.4.0** adds free models (Z.ai, OpenRouter, local Ollama — no card) and makes the chat live.
> **v0.4.1** installs local models from inside the app: silent Ollama install, downloadable model
> bundles, and a model chosen per job (one model can cover several).
> **v0.4.2** sizes those models to your actual GPU — it reads your card, suggests a bundle for its
> VRAM, and picks a context window that fits, with explicit support for AMD cards on Vulkan.
> **v0.4.3** judges every model against your machine before downloading it: it runs if there is any
> way to run it, and says plainly when there is not.
> **v0.4.4** retries transient provider failures instead of losing the turn, and turns SDK stack traces
> into sentences that say what to do.
> **v0.4.5** fixes builds failing in project paths containing spaces (including this app's own
> `MC Forge Agent` folder), and picks the JDK from the project's Minecraft version instead of
> always demanding Java 21.
> **v0.4.6** adds the **Update** tab: point it at an existing mod or example project and it converts
> it to another Minecraft version, another loader, or both — regenerating the build, carrying the
> sources and assets across, keeping the mod id, and writing `MIGRATION.md` with the API work that
> is genuinely left. The original is never touched.
> **v0.4.7** adds three levels of diagnostic output (and a rolling `logs/agent.log`), lets you watch
> how the agent thinks and codes, and fixes replies rendering as a bare `0`.
> **v0.4.9** adds the **Evolve** tab: the agent rewrites its own prompt and tool descriptions under four
> weighted rules (quality, speed, size, RAM), proves each generation by compiling real NeoForge code, and
> promotes only what wins. The lineage is kept and every step is reversible.
> **v0.5.15** makes the whole-pack update work on packs from before 1.8 — a 1.7.10 or 1.6.4 pack can be brought
> to 1.21.1. Those packs spell everything differently and every one of them was invisible: `bin/version` reads
> `1.7.10-Forge10.13.2.1230` (capital F, no separator, sometimes the game version appended) and the old parser
> reported **unknown** for all of them; `bin/modpack.jar` is the Forge **universal** jar, not an installer, so it
> read as "not a recognised loader installer" with no version. Both now parse, with the version falling back to
> the pack's own `bin/assets` index or `bin/version.json` when there is no `bin/version` at all. A jump of three
> or more loader generations is reported as a **port, not an update** — different mods, incompatible configs, and
> a 1.7.10 world that will not open — rather than as a routine version bump. Old packs also carry the game itself
> in `bin/libraries`, `bin/assets` and `bin/natives`; those are listed with their size and left alone.
> **v0.5.14** fixes a mistake in v0.5.13 and adds the feature it was blocking. **`bin/modpack.jar` is the
> loader** — in every Technic pack it is the NeoForge installer — and v0.5.13 protected all of `bin/`, so a pack
> could have every mod on 1.21.1 and still launch 1.20.1. The whole-pack update now fetches and verifies the
> installer for the target build and replaces `modpack.jar` with it; the Minecraft jar, `version.json` and the
> launcher's other files are still never touched. The installer is fetched and checked **before** anything else
> is written, so a failed download aborts with the pack untouched rather than leaving new mods with an old loader.
> **Bring mods across from another pack** compares two packs — reading each one's own `modpack.jar`, so it can
> say 1.20.1/NeoForge 20.4.1 vs 1.21.1/NeoForge 21.1.80 — and works out every mod as new, replacing an older
> copy, already there at the same or a newer version, or unable to run on the target. It resolves against the
> **target's** version, never the source's, and only the target is written to.
> **v0.5.13** adds two things the modpack tools were missing. **Update the whole pack** now works on the pack
> folder rather than just its jars: pick a Minecraft and loader version and it resolves every mod against it,
> rewrites `bin/version` (and `runData`) so Technic actually launches the new build, and leaves `bin/`,
> the Minecraft jar, your configs and your worlds alone. Per-mod checkboxes, and mods with no build for the
> target are named and left on disk rather than silently dropped. A backup is written first, every download
> happens before any jar is swapped, and an HTML error page served as a jar is refused instead of installed.
> **Projects** is now a dropdown of everything the app knows — projects you have opened or created, plus ones
> found beside them — with filter, "missing" markers for folders that have gone, and **+ New project** in the
> same menu. Switching used to be a folder picker, so a fork under the app's data folder could not be found again.
> **v0.5.12** fixes **v0.5.11 making it worse**: after a stop, the engine refused every later message with
> "The agent is already running" — forever, and the only thing you saw was that nothing happened. That
> guard was mine and it was wrong: it waited on the run's handle, which only clears when the run unwinds,
> so a run that never unwound locked the agent out permanently. The gate is the turn's own flag again. A
> stop now abandons its run, each turn gets its own queue, and a per-turn token stops an abandoned turn
> from clearing the flag *under* the turn that replaced it (which re-created "idle while it is working").
> **v0.5.11** fixes the pill **still** saying idle while the agent works. v0.5.9 stopped main announcing
> idle in the middle of a turn, which was real, and it was not the whole story. Three things were left:
> the window cleared "busy" on every *run* result, and a turn can be several runs (automode resuming
> toward a finished jar, a continuation after a cut-short run, a retry after a busy provider) — so the
> pill read "idle" through each of those gaps and the Stop button disappeared with it. A status of
> `thinking` from main could not put it back, only take it away. And a window reloaded mid-turn had no
> events to replay and no way to ask, so it drew "idle" over a live build. Main now answers
> `chat:state`, the window asks on startup and whenever it regains focus, and only the turn's own end
> may clear the flag. Also fixed: a follow-up message typed in the instant after Stop was accepted into
> a queue nothing would read again, and silently never ran.
> **v0.5.10** fixes **"Technic Launcher not found"** for people who have it open. The search checked three
> hard-coded Windows paths, and the launcher is a single exe people run from Downloads — so it was usually
> nowhere near them. That error also said *"point Settings > Instance at the pack folder"*, which could not
> work: that control adds a pack, and no launcher-path setting existed at all. There is one now
> (Settings → Game → **Technic Launcher**, with Browse), the search covers both Program Files, `%APPDATA%\.technic`,
> Downloads, Desktop and the home folder, and the message quotes the path it tried and offers the option that
> needs no launcher: add the pack as a **custom** instance and Minecraft starts directly.
> **v0.5.9** fixes the status pill saying **idle while the agent was still working**. Two causes: the
> result handler announced idle at the end of every *run*, and a turn is made of several — a continuation, an
> automode retry, a provider retry — so the pill read "idle" between two halves of the same job; and the
> renderer cleared its busy flag on that idle and nothing re-set it, which also hid the Stop button. Idle is
> now announced in exactly one place, the turn's own exit, and only when the turn is genuinely over. Resumes
> and retries carry a reason in the pill instead of a bare "working", and a ticking elapsed clock beside it
> proves the window is alive rather than frozen.
> **v0.5.8** is a simulation pass: every agent tool driven through its real handler against a generated
> NeoForge mod, with the output read the way the model reads it. It found three defects worth having.
> `check_update_jar` could pass a jar built for the **old** version — it read the target from
> `gradle.properties`, which is exactly the value an unfinished update has not changed yet — so the intended
> target is now authoritative and shared with `plan_update`. `launch_game` reported *"Dev client starting"* for
> a wrapper that had **already died**: there was no `error` listener, and it returned before a fast failure
> could be observed. It now quotes the process's own explanation (`JAVA_HOME is not set…`) instead of a guess.
> The same fix applies to launching a real instance. See `TOOL-SIMULATION.md`.
> **v0.5.7** makes updating an old mod change **only what has to change**. Two new tools: `plan_update`
> reports which version boundaries the jump crosses and — separately — which symbols in *your* code those
> boundaries actually removed, with file and line. Most of the time the answer is none, and the agent is
> told to believe that: change `gradle.properties` and the build file, build, stop. Code that still compiles
> is code with no reason to be touched, which is what keeps features intact. `check_update_jar` decides when
> the job is genuinely finished — classes present, right loader metadata, target Minecraft version declared,
> mod id unchanged, mixin configs parse — because a green build is not the same as a working jar. **In
> automode the agent no longer stops when it runs out of things to say**: it keeps working until that check
> passes or you stop it, with the failed check named in the notice. A chat turn is never trapped by this — the
> gate only engages once a build has actually run.
> **v0.5.6** teaches the agent which class is which. It now knows that `World` became `Level`, that
> `net.minecraft.block.Block` moved to `net.minecraft.world.level.block.Block`, that `getOrCreateTag()` no
> longer exists on 1.20.5+, that `RegistryEvent` went away in 1.19.3 — and it has three new tools so it can
> check instead of recall: `api_reference` (a table of the real base class for **your** Minecraft version and
> loader), `list_api_concepts`, and `decompile_api`, which puts the actual Minecraft and loader sources on
> disk to be read and searched — it finds the sources jar the toolchain already produced rather than assuming
> a task name, because `genSources` is a **Fabric** task and NeoForge's ModDevGradle does not have one (it
> writes `build/moddev/artifacts/…-sources.jar`). The prompt now tells it to look the name up **before**
> writing an import it is not sure of, and to say when it does not know rather than inventing a signature
> that looks right.
> **v0.5.5** stops the agent giving up when a run ends without finishing. Reaching the turn limit used to
> print **"Run failed."** and go idle in the middle of a build — nothing had failed, the run had simply used its
> 120 turns. A cut-short run is now recognised for what it is and **continues where it left off**, up to three
> times, announcing each resume so it is never silent. The per-run ceiling also moves from 120 to 400 turns, which
> is roughly a long refactor. A real failure — a rejected key, no credit, an unreachable provider — still stops
> immediately with the sentence that explains it, because retrying cannot fix those.
> **v0.5.0** changes the licence and adds one reminder. The app is now **source-available under a
> non-commercial licence**: free for solo developers and for any project that does not make money, with a
> **commercial licence required for anything that does** — selling what you build with it, paid client work, or use
> inside a company or studio. After fifteen launches the app says so once, in the words it means, and offers a place
> to record a commercial key. **Nothing is gated**: every feature, every model and every build works whether the
> reminder is dismissed or never seen. There is no phone-home and no company detection — the licence is the
> enforcement, not the binary. Releases published before this version were MIT and stay MIT.
> **v0.4.19** stops the Pack tab ignoring jars it cannot parse. Those jars are now identified **by their file
> name** — `flywheel-1.21.1-1.0.4.jar` gives id `flywheel`, Minecraft `1.21.1`, version `1.0.4` — and matched
> against the dependencies the updated mod asks for. A name is a guess, so the jar is **decompiled** and the guess
> checked against the `@Mod("id")` annotation in the code: a match confirms it and the sources are added to the
> project as read-only **reference**; a mismatch is reported by the id it really is and nothing is linked. Guesses
> are always labelled as guesses, are never counted as read mods, and are never used to silently download over a
> jar you already have.
> **v0.4.18** makes the Pack tab do the thing it was actually for: **update one mod and bring its dependencies
> with it**. Pick the mod jar you are updating to; the dependencies *that build* declares are looked for in the
> pack's `mods` folder, and the ones already there come along — decompiled, so the agent can read the API it is
> compiling against — **without being downloaded again**. Only a dependency that is absent, or present in a
> version the new build will not accept, is fetched. Also fixes the scan that reported **"0 mods, every
> dependency present"**: a folder whose jars could not be parsed now says so, and names the jars; the scan reads
> subfolders (`mods/1.21.1/`); and pre-1.13 packs are read from `mcmod.info`, which is where old Forge jars keep
> their metadata instead of `mods.toml`.
> **v0.4.17** adds the **Pack** tab: update the mods in a whole modpack without breaking it. Point it at a pack's
> `mods` folder — or the pack folder that holds one — and it reads every jar's declared dependencies from its own
> metadata and checks them **against the folder first**. A pack that runs already contains its libraries, so the
> answer is usually "every dependency present" and nothing is downloaded. Only a dependency that is genuinely
> absent, or present in a version the mod will not accept, is ever offered as a download. Updating a mod replaces
> the old jar of that mod instead of leaving two copies, and a new build can be checked against the folder before
> it is copied in — so a tightened version range is caught while it is still a sentence on screen rather than a
> crashed launch afterwards. Jars Modrinth has never seen are left alone and reported, not guessed at.
> **v0.4.16** fixes the two reasons a ported mod failed to compile, which look the same in a gradle log and are
> not. `error: package net.minecraft.world.level does not exist` meant the port wrote an **empty loader version**
> into `gradle.properties`, so gradle never put the game on the classpath — it now resolves a real NeoForge,
> Forge or Fabric build for the target version. `error: package com.simibubi.create… does not exist` meant a
> **dependency the port did not carry**: a port copies sources but not the build files that declared them. The
> Build tab now has a **Dependencies** panel that scans both the imports and the old build files, says which of
> the two problems you have, and finds a build for the right Minecraft version and loader on Modrinth, drops the
> jar in `libs/` and declares it — a jar alone was never enough. The port report lists them too, in
> `MIGRATION.md` and on screen.
> **v0.4.15** makes **Build on GitHub** work on a project that has never been pushed — which is every project
> made by decompiling a mod. It said "Not a git repository. Create one first (Settings > GitHub)", which was
> wrong twice: the app can create the repository itself, and Settings is where you sign in. It now creates the
> repo and a first commit (writing `.gitignore` rules first, so the decompiled tree, the jars and the gradle
> cache stay out of it), infers owner and repo from your account and folder name when those are blank, and
> offers the whole thing as a button in the Build tab. Opening a fork now actually makes it the active project,
> so the build and the agent act on the folder you are looking at instead of the old one.
> **v0.4.14** fixes builds dying with `ERROR: JAVA_HOME is set to an invalid directory: .` — when the only
> Java it could find was `java` on PATH, it exported `dirname(dirname('java'))`, which is `.`. It now resolves
> the real executable, exports the folder above `bin`, and if it cannot, leaves your `JAVA_HOME` alone instead
> of inventing one. An inherited `JAVA_HOME` of `.` or a folder that does not exist is dropped rather than
> passed to Gradle, and Settings shows it. The build log now names the Java it verified instead of just `java`.
> **v0.4.13** fixes the catalogue reading a 1.12.2 project as NeoForge — `gradle.properties` has no
> `loader` line there, and the default made the app offer Veil, Iris and Sodium on a version that predates
> all three. Below 1.13 (and below 1.20.2) the loader is now Forge, so an old project is offered OptiFine and
> the truth. It also fixes the update check.
> **v0.4.12** adds the **Shaders** tab: the popular shader *packs* (Complementary, BSL, Photon, Bliss,
> Rethinking Voxels, SEUS, MakeUp…) and the *rendering engines* (Iris, Oculus, Sodium, Embeddium, Flywheel,
> Veil, OptiFine) are two separate, selectable lists — because they are routinely mixed up, and Sodium has no
> shader API at all. Every entry carries the versions and loaders it actually runs on and what it costs; picking
> several checks them for conflicts; and the agent recommends from a use case (looks, realism, performance,
> low-end, custom rendering, PBR) through the same catalogue rather than from memory. **Clips** can now analyse
> footage as a *look reference* instead of a bug report: it names the light, water and colour it can see, says
> which part your mod can own and which part the player installs as a pack. It also fixes the **auto-updater**:
> "check for updates" read a stale field instead of the result, so a new release was not reported; the cache
> it clears is now the folder electron-updater really uses (`%LOCALAPPDATA%` + `<app>-updater` on Windows); and the
> ~108 MB installer is no longer downloaded until you ask for it.
> **v0.4.11** fixes a layout regression introduced in v0.4.10 (a missing grid track pushed the whole right-hand
> rail off its own box — a black band, no tabs, a half-width chat), adds **texture generation** (real 16×16 PNGs,
> written by hand — no image library), and adds per-version **renderer and shader capability** guidance so the
> agent cannot promise a 1.21 shader on 1.12, or call something photorealistic when it needs a shader pack.
> **v0.4.10** fixes the tab strip running off the window — the tabs were a single non-wrapping row, so the
> last ones were unreachable and a window cannot be resized past the monitor. They are now grouped by task
> (Make / Know / See / Grow), wrap, scroll if the window is short, and both panes have draggable dividers
> whose widths persist. It also adds the **Models** tab: 3D block, item, entity and animation JSON
> generated to the folder *your* Minecraft version reads, validated before writing, with the exact texture
> path you still need to draw.
> **v0.4.8** adds three modes: **AutoSwitch** (a chat that dies from running out of credit, a rate
> limit or a retired model carries on with another free model), **learning mode** (study instead of
> coding, with the findings saved as lessons), and **deep research** (the strongest model available
> writes detailed notes a weaker model can follow).
>
> From 0.3.0 on, the app updates itself: once you have it installed, new versions arrive
> through GitHub releases without downloading the installer again.

The `Build Windows installer` workflow compiles it on a `windows-latest` runner, because
`electron-builder` must download the Electron binary (~115 MB) — from Electron's GitHub
release CDN, which some networks block. Every push also attaches a
`MC-Forge-Agent-windows` artifact to the Actions run.

### Build it yourself

```powershell
git clone https://github.com/mechwarriorpro/mccodeingtoolver1.git
cd mccodeingtoolver1
npm install
npm run dist:win          # compiles the app, then packages the NSIS installer
```

Output: `release/MC Forge Agent-Setup-<version>.exe`

`npm run dev` runs it without packaging. `npm run pack:win` is the same as `dist:win`.

If packaging fails with `Application entry file out\main\index.js is missing`, the app was not
compiled first — run `npm run build` (both scripts above already do).

### Cutting a new release

```powershell
git tag v0.1.1
git push origin v0.1.1
```

Bump `version` in `package.json` to match the tag first — the tag build stamps `package.json`
from the tag name too, and the final step fails the run if the published `.exe` name does not
contain the tag's version. The workflow builds on the tag, attaches the `.exe` to the GitHub
release, and verifies the asset exists before finishing.

## First run

1. **Settings → Model** — choose a provider and paste its key. It stays in the main process; the
   renderer only ever sees a masked value. **You do not need to pay to try this** — see
   [Free models](#free-models-no-card-needed) below.
2. **New project** — pick a loader (Fabric, Forge or NeoForge), a Minecraft version (1.2.5 → latest;
   the list is refreshed from Mojang, Fabric and Forge), then a folder, name, mod id (e.g. `rubytools`)
   and package (e.g. `com.you.rubytools`). That generates a real, buildable project for that version.
3. **Settings → Game** — `Scan Technic` finds your packs under `%APPDATA%\.technic\modpacks`, or
   `Add folder` for Prism/MultiMC/vanilla.
4. **Settings → GitHub** — **Sign in with GitHub** (a code appears; type it at
   github.com/login/device), then owner/repo/branch and `Create repo & push`.
5. Ask for a feature.

### Free models (no card needed)

The agent is a client for the **Anthropic Messages API**, not for Anthropic's servers. Anywhere that
speaks that protocol works, so Settings → Model can point the same agent at free models. The tools,
the build loop and the screenshots all behave identically; only the model behind them changes.

| Provider | Model to start with | Cost | Needs a card? |
| --- | --- | --- | --- |
| **Z.ai** | `glm-4.7-flash` | free tier | no |
| **OpenRouter** | `qwen/qwen3-coder:free` (coding) or `nvidia/nemotron-3.5-super-vl:free` (vision) | free tier | no |
| **Ollama** | see [Local models](#local-models-install-download-and-pick-a-model-per-job) | free forever, local | no — no account at all |
| **Arena API** | `arena-auto` (Arena Router) | paid — charged to your workspace balance | no card to start, but no standing free tier |
| Anthropic | Claude Sonnet 4.5 | paid | yes |

- **Arena API** is a gateway in front of many models and speaks the same Anthropic protocol, so it
  slots into the same picker. Its default, **Arena Router** (`arena-auto`), picks a model per request
  and is tuned for coding tools; direct models are listed too when your key can call them. Two things
  to know: every request is charged to your workspace balance, and the router does not say which model
  answered, so a reply can come from a different model than the one before it. It also does not fail
  over — a 429 means wait and retry, not switch models. Keys come from
  `platform.arena.ai/dashboard/keys`.
- **Refresh models** asks the selected provider for its current roster — OpenRouter for its `:free`
  list (which rotates), Arena for everything the key can call.
  **Test connection** does a real round trip, so a bad key fails in Settings rather than mid-edit.
- Each model is labelled with what it can do. A model **without tool calling cannot edit files** — the
  app says so instead of letting a run fail halfway. **Vision** is only needed for clips and screenshots.
- Vision has its own picker: keep a free vision model for clip analysis while the agent writes code
  with something else.
- Free tiers are rate limited. OpenRouter is roughly **20 requests/minute and 50/day**, which a long
  build-fix loop can exhaust; the app reports 429s plainly. Z.ai's Flash models are free but throttled.
  Ollama has no limits at all, but quality depends on your hardware and the model you pull.
- The Anthropic key path is untouched. Switching back to Anthropic restores the original behaviour, and
  a key belonging to one provider is never sent to another (the agent clears `ANTHROPIC_API_KEY` for
  third parties and uses a bearer token instead).

### Local models: install, download, and pick a model per job

Settings → **Local models** sets up Ollama from inside the app. It reads top to
bottom, because each step depends on the one above:

1. **Install Ollama.** Silently, with no installer window. The app downloads the
   official `OllamaSetup.exe` (~1 GB) from GitHub, or uses a copy bundled in the
   exe if one was added at build time ([vendor/README.md](vendor/README.md)) —
   which is the only way this works on a machine with no internet.
2. **Choose where the weights go.** A small coder is 5 GB and a good one is
   19 GB, so this is asked *before* anything downloads. The app reports the free
   space on the chosen drive and refuses a location with no room. The app starts
   the daemon itself with `OLLAMA_MODELS` set, rather than needing a manual
   system-wide environment variable.
3. **Download a bundle** — the set of models covering every use case at a chosen
   quality, so you do not have to decide model by model:

   | Bundle | Models | Size | For |
   | --- | --- | --- | --- |
   | Low-end / CPU only | Llama 3.2 3B + Gemma 3 4B | ~5 GB | 8 GB RAM, no GPU |
   | **8 GB GPU (one model)** | Gemma 4 12B | ~8 GB | **Suggested for 8 GB cards** |
   | Essential | Qwen3 Coder 7B + Qwen3-VL 8B | ~11 GB | 8–12 GB, two specialised models |
   | Recommended | Qwen3 Coder 30B + Qwen3-VL 8B | ~25 GB | 16–24 GB |
   | Vision only | Qwen3-VL 8B | ~6 GB | Keep coding in the cloud |
   | Everything | all six catalogue models | ~59 GB | Compare them all |

   The panel reads your GPU and puts the right one first, but every bundle stays
   available. On an 8 GB card the answer is usually **one** model rather than
   two: Gemma 4 12B is a unified multimodal model, so it codes *and* reads
   screenshots in a single ~8 GB download.

   Already-installed models are skipped, and nothing is downloaded twice.
4. **Or download one model at a time**, with live progress and a cancel button.
5. **Say which model does which job.** There are three jobs, and they are the
   app's real model call sites, not invented categories:

   - **Coding agent** — writes the mod and runs builds. Needs tool calling.
   - **Screenshots & clips** — looks at the game window and recorded clips. Needs
     a model that accepts images.
   - **Background / quick tasks** — short turns and the SDK's cheap alias.

   **Context length** is set next to the model folder, because it is the other
   half of the memory budget: 32K on a 12B model is roughly 4.5 GB of cache on
   top of the weights, which is most of an 8 GB card. The panel suggests a value
   from your VRAM (12K at 8 GB, 32K at 16 GB, 64K at 24 GB) and lets you change
   it. Too large and the model spills into system RAM and gets several times
   slower — which is the usual reason "local models are unusably slow".

   **The same model can fill several jobs.** A large coder is usually good at
   both coding and reading screenshots, so picking it twice is allowed — and it
   is still downloaded once. The panel shows how many unique models your choices
   need and their total size, with a single button to fetch whatever is missing.

#### What happens if your hardware cannot run a model

Every model is judged against your actual machine before you download anything.
Each one gets a verdict, and the reason and the numbers are shown:

| Verdict | Meaning | What the app does |
| --- | --- | --- |
| **Runs well** | Fits with room to spare | Offers it |
| **Tight fit** | Fits, but little left for the system | Offers it, with a warning |
| **Slow here** | Only fits by spilling into system RAM | Offers it, says it will be slow |
| **Will not run** | More memory than the machine has | Refuses the download, says why |

The only hard refusal is the last one, because a model that cannot load will
never load — downloading 20 GB to watch it fail is worse than being told. Nothing
else is blocked: **a graphics card is not required** (Ollama falls back to the
CPU, and a small model on a CPU is slow but genuinely usable), and a "tight fit"
still works. A CPU-only machine gets a warning and a suggested small model
rather than a refusal.

If **nothing** in the catalogue fits — under about 4 GB of RAM — the panel says so
plainly instead of hedging, and points at the free cloud models in Settings →
Model, which need no card and work identically. You are never left with a broken
agent and no explanation.

Choosing Ollama as the provider on such a machine also warns you in Settings →
Model, before you send a message.

#### AMD graphics cards

Ollama runs AMD cards through **Vulkan**, and enables it automatically when the
driver provides it. That matters most for **RDNA 1** cards — the RX 5500, 5600
and 5700 series (`gfx1010`) — because AMD dropped ROCm support for them and
Ollama closed the request as *not planned*. There is no working
`HSA_OVERRIDE_GFX_VERSION` value for these cards; Vulkan is the path, and it
works with no extra setup. The app sets `OLLAMA_VULKAN=1` when it starts the
daemon so a stray `OLLAMA_VULKAN=0` cannot silently fall back to the CPU, and
labels the card in Settings.

If generation is slow on an AMD card, check which backend was chosen:

    ollama ps                     # is the model on the GPU or the CPU?
    %LOCALAPPDATA%\Programs\Ollama\ollama.exe serve   # watch the startup log

The catalogue marks each model `tools` / `vision`, and the pickers only offer
models that can actually do the job: a vision-only model is not offered for
coding, and the app says why rather than letting a run fail. Ollama 0.14 or newer
is required for the Anthropic-compatible endpoint; the app checks `/v1/messages`
and tells you if the installed version is too old.

### Reference mods (read how other mods do it)

The **References** tab in the right rail turns another mod into reading material for the agent:

- **Add from GitHub releases** — paste `owner/repo`, pick a release and jar, press *Add & decompile*.
  The mod jar is chosen automatically (sources/javadoc/installer jars are skipped).
- **Add a jar from disk…** — for a mod you already downloaded.
- **Use as reference** copies the decompiled tree to `<project>/reference/<slug>/`, which is
  git-ignored and **not** compiled into your mod. The agent then gets `search_reference`,
  `list_reference_mods` and `reference_status`, and can search it like any other source.
- The **Search decompiled sources** box finds a symbol across every reference and opens the file.

Vineflower is downloaded once (~1.6 MB) into the app's data folder and verified against a pinned
SHA-256; Maven Central is used if GitHub's release CDN is blocked. Point Settings → Model → *Decompiler
jar* at CFR or another decompiler to use that instead.

Decompiled code belongs to whoever wrote it — check the licence shown next to each reference before
copying more than an API shape.

### Updating an old mod without losing features

An update has two opposite failure modes: doing too much (rewriting working code and quietly dropping a
feature) and doing too little (bumping a version property and calling it ported). Both come from treating
every crossed version boundary as if it changed everything. It does not.

`plan_update` separates the two questions. **Which boundaries does this jump cross?** — that is the possible
scope. **What in these files actually uses something those boundaries removed?** — that is the real work, and
it is empty most of the time:

```
Moving forge 1.20.1 → neoforge 1.21.1. 1 symbols break across 1 of 2 files;
the other 1 need no edit and should not be opened.

BREAKING:
 - ItemStack#getOrCreateTag() -> com/x/Feature.java:4
```

The boundaries it knows about are the ones that actually break compiles: the 1.13 flattening, MCP → Mojang
names at 1.17, the 1.18 worldgen rewrite, `RegistryEvent` at 1.19.3, data components at 1.20.5, and the
Forge/NeoForge/Fabric splits. A boundary is only reported when the jump spans it — and a symbol is only
reported when the boundary that removed it is one of those, so `getOrCreateTag()` is left alone on 1.20.4
and flagged on 1.20.5.

What must not change is stated explicitly: every feature, the mod id, the package root, public signatures,
config keys, and formatting outside the edited lines. A downgrade is never called "build only", because APIs
added later do not exist coming back.

### When is it finished?

`check_update_jar` reads the jar rather than your confidence. Each check is something that has genuinely gone
wrong in a port:

| Check | Why it is there |
|---|---|
| a jar was produced | an empty `build/libs` after "BUILD SUCCESSFUL" |
| compiled classes present | a jar of resources and nothing else |
| metadata matches the loader | `neoforge.mods.toml` on a Forge project — installs, never loads |
| declares the target Minecraft version | the loader rejects the jar outright |
| mod id unchanged | a rename orphans every existing world and config |
| mixin configs parse | a crash at load, not a build failure |

In **automode**, that check is the stopping condition. The agent keeps going until the build is green and the
jar passes — up to six resumes, then it stops and names the check that failed rather than pretending. This
only engages once a build has actually run, so a question in automode still gets an answer.

### Base classes: the names changed, and the agent now knows it

Minecraft renames its own classes between eras, and a wrong import is a failed build:

| Old | 1.17+ |
|---|---|
| `net.minecraft.world.World` | `net.minecraft.world.level.Level` |
| `net.minecraft.block.Block` | `net.minecraft.world.level.block.Block` |
| `EntityPlayer` → `PlayerEntity` | `net.minecraft.world.entity.player.Player` |
| `TileEntity` | `BlockEntity` |
| `ItemStack.getOrCreateTag()` (gone 1.20.5+) | `DataComponents.CUSTOM_DATA` |
| `RegistryEvent` (removed 1.19.3) | `RegisterEvent` / `DeferredRegister` |

`api_reference` answers for the project's actual version and loader — the class, the package, and the
loader's entry point, metadata file and registration call — and it says plainly when a concept **does not
exist yet** in that era (there is no `DeferredRegister` on 1.12.2). It is a table of names, not a promise about
signatures: if a signature has to be exactly right, `decompile_api` unpacks the real sources into
`reference/minecraft-<version>/` — git-ignored, not compiled — and tells you the file the class is in.

---

## The Permission model — three modes

| Mode | File edits | Shell / build | When to use |
|---|---|---|---|
| **Review** (default) | auto | auto for read-only, asks for the rest | watch the diffs, approve risky commands |
| **Ask** | auto | **always asks** | you want to approve every step, and the agent stops to ask you when a design decision is unclear |
| **Auto** | auto | auto | long unattended runs (budget cap applies) |

`Ask` is the mode you asked for: the agent proceeds on things it is sure about and raises a question
only when it is genuinely unsure. In `Review`/`Ask` the app shows an approval dialog with the exact tool
input before anything runs.

Budget: `Settings → Model → Per-run budget` stops a runaway run (default $5).

---

## Technic: how 1.21.1 actually works

Technic's classic `bin/modpack.jar` slot only loads **Forge up to 1.12.2**. For 1.21.1 NeoForge packs,
Technic installs the loader from the platform pack settings, and the pack folder is a normal game dir.

So the app does this instead:

1. `Install NeoForge` writes the loader into `<instance>/.minecraft` using the official installer.
2. `Install jar` puts your built jar in `<instance>/mods`.
3. `Launch instance` starts `neoforge-<ver>` directly with Java — no launcher needed — so the agent
   can actually run and screenshot the pack.
4. `Export Technic pack` produces a zip with `mods/`, `config/` and a `README-plan.txt` describing the
   loader version, ready to upload as a platform pack build.

---

## Project layout

```
src/main/
  agent/
    engine.ts        Claude Agent SDK session, permissions, streaming
    orchestrator.ts  coordinator + package-dev / build-smith / qa-pilot subagents
    prompt.ts        system prompt, with per-loader/per-version rules and the learned lessons
    tools.ts         in-process MCP tools: project_info, build, install, launch, screenshot, clip, lessons, ...
  build/
    gradle.ts        local gradlew build, javac error extraction
    actions.ts       GitHub commit/push/workflow/artifact pipeline
  game/
    neoforge.ts      official installer (--install-client), loader status
    client.ts        direct NeoForge launch (version json, assets, libraries)
    mojang.ts        vanilla metadata, asset and library downloads
    launcher.ts      gradle runClient, log watching, title-screen detection
    capture.ts       window screenshots (PowerShell/user32, screencapture, ImageMagick)
    clip.ts          30 s gameplay frame recorder + vision analysis
    technic.ts       Technic instance discovery and pack export
  mod/
    generate.ts      project generator for any loader/version (delegates per era)
    scaffold.ts      vendored-template helpers, mod id/package validation
    fork.ts          turns a decompiled reference mod into an editable project
    port.ts          detects a project's real version/loader, plans and runs a conversion
    modpack.ts       a modpack's mods folder: jar metadata, dependency ranges, folder-first update plans
    props.ts         gradle.properties reader shared by the build, the converter and the models
    assets.ts        per-version asset layout: where a model has to live, and what does not exist yet
    models.ts        block, item, entity and animation JSON, generated and validated
    texture-ref.ts   normalises a pasted texture path into a namespaced id
    png.ts           PNG encoder and decoder, with no image dependency
    textures.ts      generated 16x16 texture patterns and palettes
    renderer.ts      per-version rendering API, shader paths and honest ceilings
    autoswitch.ts    which model to try next when one dies, and why
    modes.ts         learning and deep-research prompts, research state
  evolve/
    metrics.ts       the four rules, measured from disk and from javac
    genome.ts        which files may evolve, and the generation store
    evaluate.ts      the fixed task, the compiler as judge, scoring
    candidate.ts     compiles and imports a candidate's prompt
    loop.ts          fork, mutate, typecheck, evaluate, promote
    jar.ts           jar metadata (neoforge.mods.toml) and mods-folder install
  versions/
    catalog.ts       live Minecraft/loader version catalog (24 h cache, offline fallbacks)
    eras.ts          per-era build files, metadata, Java level and starter source
  diag.ts            three-level diagnostic log, ring buffer and rolling file
  update.ts          electron-updater wiring for GitHub releases
  learn.ts           mistake fingerprints, lessons and the error index
template/neoforge-1.21.1/   vendored official MDK
tests/                      offline tests for scaffold, build parsing, jar install, porting, modpack scanning,
                            diagnostics, layout reachability and model generation
```

## Tests

```bash
npm test          # version catalog, project generation, clips, lessons, scaffold, build parsing (no JDK needed)
npm run typecheck # main + renderer
```

New projects for 1.21.1 NeoForge use the unmodified official MDK build script. Every other
combination gets a generated build file for its era, which the tests check for the right plugin,
Java level, loader version property and metadata file.

## Live chat

The conversation updates as it happens: your message appears the moment you press send, the reply
streams token by token, tool calls and their results appear inline, and the last few build or game
log lines are shown under the reply while a build runs. Nothing needs a refresh, and nothing is lost
if a stream is interrupted — the app writes each completed block to the stored message, so the final
transcript is complete even when the live text was cut short.

## Updating a mod to another version or loader

The **Update** tab does the mechanical half of a migration for you. Point it at a
finished project — an old release, one of your forks, or an example mod — pick a
target Minecraft version and loader, and it tells you what is involved *before*
it changes anything.

**It accepts a built jar too.** Press **Pick a mod jar…** instead of **Browse
folder…** and choose any `.jar` you have: a release download, a jar from a pack's
`mods` folder, something a friend sent you. The jar is identified from its own
metadata (`neoforge.mods.toml`, `mods.toml`, `fabric.mod.json` or `mcmod.info`),
then decompiled with Vineflower into a staging project and ported exactly like a
folder — same plan, same `MIGRATION.md`, same target project. The first plan or
convert decompiles once and caches the result for that exact jar, so pressing
Convert after planning does not pay the cost twice. The jar itself is never
modified.

Two things to be honest about: decompiled code is not the original source
(Vineflower reconstructs it from bytecode, so names can be renamed and comments
are gone), and a jar that declares no Minecraft version or mod id is identified
from its file name, which the detection panel labels as a guess rather than
presenting it as fact.

It reads what the project actually is from `gradle.properties`, the build script,
`mods.toml` and `fabric.mod.json` — not from the folder name, because an old mod is
usually called something like `icbm-classic-1.12.2-6.4.1` and stops being true the
moment you start.

**What it does for you**

- Generates a correct project for the target (build script, Gradle wrapper, the
  JDK that version needs — 1.21.1 → 21, 1.20.1 → 17, 1.12.2 → 8).
- Copies the Java sources from wherever they really live — `src/main/java`,
  `src/main/kotlin`, or an Architectury-style `common/src/main/java`.
- Copies resources, assets, lang files and textures, and drops what the new
  loader cannot read: `mcmod.info`, `META-INF/mods.toml`, `pack.mcmeta`.
- Keeps your `mod_id`, so existing worlds and configs keep working.
- Writes `MIGRATION.md` into the new project listing every remaining change, and
  `.agent/port.json` so the agent knows where the project came from.

**What must not change is written down, not assumed.** Every plan carries a
preservation contract: gameplay, GUI, assets, the mod id, public signatures,
formatting. You read it in the plan, it is written into `MIGRATION.md`, and it is
repeated in `.agent/port.json` — so the agent working through the port is held to
the same list you were. The allowed scope of change is stated in one line: *the
hooks and compatibility points a crossed boundary genuinely removed* — event
handlers, registration calls, loader integration, the build file. Code that still
compiles is code with no reason to be opened.

**Include new block variants** is on by default, and it is the one asset file the
two eras genuinely disagree about. A blockstate written for 1.12 uses `normal` and
`inventory` keys; 1.13+ looks up `""`, and the item form of a block has to be its
own file under `models/item/`. Carried across untouched, such a block places with
**no texture** and the game says nothing about it. With the option on, each
`blockstates/*.json` is rewritten into the keys the target reads and the item
model is written from the old `inventory` key — while models, textures, property
keys (`facing=north`) and block names are left exactly as they were. Untick it if
you already know your blockstates are in the right shape.

**Resources that did not come across are named.** After the copy, the source's
resource list is compared against the new project's, and anything missing is
listed in `MIGRATION.md` and shown in the result. Files the port deliberately
leaves out (`mcmod.info`, `mods.toml`) are not on that list — only genuine losses
are, which is what makes it worth reading.

**What it will not pretend to do**

A version jump is not a rename. Going from 1.12.2 to 1.21.1 crosses five distinct
API eras, and the report names each one that applies: registration and
`DeferredRegister`, recipes becoming data-pack JSON, `World` → `Level` and the
MCP → Mojang mappings at 1.17, and item components replacing NBT at 1.20.5. Those
need real edits; the app says so and then hands the work to the agent, which can
work through `MIGRATION.md` in dependency order.

Two combinations are called out rather than quietly attempted:

- **Forge → Fabric** is a rewrite of every integration point — different
  registry, different events, different networking. Estimate it as a new mod that
  reuses the assets.
- **Architectury** (multi-loader) projects are refused: only one loader can be
  generated, so porting one would silently drop the other.

**It knows when a project is already half migrated.** Sources and
`gradle.properties` move at different times: in ICBM Classic the code was rewritten for 1.21.1
(`records`, Java 21) while the properties still declared 1.12.2. The port detects that mismatch — the
build script asking for a newer Java than the declared Minecraft version needs — flags it in the
detection panel and in `MIGRATION.md`, and copies the sources exactly as they are, so the report
never pretends a one-ended project is a clean two-ended port.

**It checks your calls against the loader's own API — and asks for the loader
when it does not have it.** The era notes above are a table written by hand.
What the plan can also do is read the loader classes your sources actually use
and measure them against the target build. When this machine has no index for
that build yet, the plan comes back with **Loader API needed — neoforge 1.21.1**
and a button: fetch that loader's jar from its own site, pick it here, and it is
scanned once for its public classes and remembered, so the next port to the same
version does not ask again. Nothing is downloaded automatically. What comes back
is concrete — *"1 loader API call neoforge 1.21.1 does not have:
net.minecraftforge.event.entity.player.PlayerEvent — no such class"* — rather
than "APIs changed, good luck". A project that calls no loader API at all is
never asked for one.

**`.jar` and `.zip` are the same thing here.** The jar picker in the Update
tab accepts both, as do the Pack tab and reference mods: a 1.2.5 pack ships most
of its mods as `.zip`, and they are the same archive.

**Nothing is destroyed.** The original folder is never written to. A `backup-…`
copy is made inside it first, and the new project goes in a folder of its own —
a half-migrated mod is the last thing you want to be holding the only copy of.
That holds for a jar as well: it is only ever read. Backing up a staging folder of
decompiled code would be pointless, so that step is skipped for jar sources.

## Updating the mods in a modpack

The **Pack** tab updates mods inside a pack that already runs.

**Updating one mod brings its dependencies with it.** Pick the pack's `mods` folder
(or the pack folder itself), then press **Update a mod…** and choose the jar you
are moving to. The dependencies *that build* declares are read from its own
metadata and looked for in the folder. Each one is reported with what will happen
to it:

- **in folder** — a compatible copy is already there. Nothing is downloaded; it is
  decompiled so the agent can read the code the updated mod calls.
- **download** — absent, or too old for the new build. This is the only case that
  reaches the network, and the newer jar replaces the old copy.

Older packs are not left out: pre-1.13 Forge jars keep their metadata in
`mcmod.info` rather than `mods.toml`, and that is read too.

**Jars that cannot be parsed at all** are read by their **file name** instead, and
the guess is checked rather than trusted. `flywheel-1.21.1-1.0.4.jar` gives
`flywheel`, Minecraft `1.21.1`, version `1.0.4`; the jar is then decompiled and the
`@Mod("id")` annotation in the code either confirms that or disproves it. Confirmed
sources are added to the project as reference so the agent can read the API
alongside the mod being updated. A contradiction is reported by the real id and
left unlinked — a wrong name is worse than no name. Every jar is read the way the loader reads it —
`META-INF/neoforge.mods.toml`, `META-INF/mods.toml` or `fabric.mod.json` — and the
dependencies each one *declares* are collected, with their version ranges.

**The folder is checked first, and that is the whole point.** A pack that runs
already contains every library its mods need; that is what a running pack is. So
before anything is fetched, each declared dependency is looked for among the jars
that are already there:

| The folder | The answer |
|---|---|
| has it, in a version the mod accepts | **covered** — never offered as a download |
| has it, in a version the mod will not accept | **wrong version** — update *that* mod, don't add a copy |
| does not have it at all | **missing** — the only case a download helps |
| cannot be read | reported as unreadable, never guessed at |

So a normal pack reports *"N mods, every dependency present"* and offers nothing.
Downloading is the fallback, not the method.

**Updating a mod replaces it.** When a newer build is downloaded, the old jar of
that same mod is removed after the new one is on disk — one file per mod, not two
versions fighting over the classpath. The mod being updated is identified by its
**SHA-1** against Modrinth, so the file name is never trusted.

**You can check a jar before it lands.** "Add a jar you already have" reads the
jar you pick — one in Downloads, a newer build, a sibling `mods-1.21.1` folder —
and shows what it declares against the folder as it is, so a build that tightens a
dependency's range past what you have is caught while it is still a sentence on
screen. Then it either replaces the old copy of that mod or is added as new.

Only `required` dependencies count. A pack that lists JEI as optional works
without it, and `minecraft`, `neoforge`, `forge` and `fabricloader` are never
offered as downloads — the loader is not a mod you fetch.

### Update the whole pack

**Update the whole pack** takes the pack folder — not just its `mods/` — and
moves every file that has to change to the version you pick, except the game
itself. It reads what the pack runs today from `bin/version`, falling back to the
loader jar and, on an old pack, its own `bin/assets` index, then resolves every
mod against the target.

**The plan comes first; the convert is one click.** Choose the Minecraft version,
the loader and its build, press **Work out the update**, and read what it found:
every jar with the version it has and the version it would become, every launcher
file that changes, the loader jar, and the mods that have no build for the target.
Untick anything you disagree with, then press **Convert** once. It backs up,
downloads every jar before any of them is swapped, replaces the loader jar with a
verified installer, and rewrites `bin/version` last — so a pack that cannot fetch
a mod is never left pointing at a version it does not run.

**Mods with no build for the target are ported, not dropped.** That used to be
the one gap: a 1.7.10-only mod was listed and left behind, so the pack came out
of the update missing exactly the mods that made it the pack. Each one now has
three choices, and the default is to port it:

| Choice | What happens |
|---|---|
| **Port it to the target version** (default) | Decompiled with Vineflower, ported to the target version and loader, built, and installed over the original file under its own name. |
| **Leave it as it is** | Stays on disk untouched. It will not load on the new version, but nothing is lost. |
| **Remove it** | Deleted — the only way this update removes anything, and only after the backup. |

Porting runs after the swap on that same click, and streams its progress
(decompile → port → build → install), because each mod is a decompiler run plus a
Gradle build and the run is measured in minutes. A mod that fails to compile
stays in `mods/` exactly as it was, is named in the result with the stage it
failed at, and keeps the project it generated under `<pack>/.ported/` so you can
open it and finish by hand. That folder is invisible to the pack survey, so no
later update rewrites it.

**What is never touched.** The Minecraft jar, `bin/version.json`, the launcher's
own metadata, your configs and your worlds. `bin/libraries`, `bin/assets` and
`bin/natives` left behind by an old in-place pack are listed with their size and
left alone — which of them is load-bearing differs between launchers, and
deleting a folder from someone's working pack on a guess is not this tool's call.

### Compact and optimise

**Compact and optimise** is for a pack running hundreds of mods, where the cost
is measured in copy time and in how many files a backup is. It does three
things, in this order:

1. **Backs the whole pack up first**, into a `.backup-<timestamp>` folder
   beside it, with a `BACKUP.json` recording what was copied. Nothing is
   touched until that copy exists.
2. **Optimises every jar on the way in** — junk entries dropped (`.DS_Store`,
   `__MACOSX`, signature files, `META-INF/maven`), entries stored uncompressed
   deflated, and byte-identical duplicates kept once. An entry the author
   already deflated is kept exactly as they wrote it, so a jar never grows.
3. **Puts all of them into one file**: `mods/000-compact.jar`, a jar-in-jar
   container holding every mod, verified by reading it back before the loose
   files are removed.

**Restore puts it back byte for byte** — out of the backup, so the jars come
back as they were, not as a re-zipped version of them. If the backup folder has
been deleted, the copies inside the container are written back instead: same
entries, same contents, optimised bytes.

While a pack is compacted its mods are listed as `000-compact.jar!modb.jar`.
The plan says so once at the top, and replacing or porting an individual mod is
refused with *"Restore it before replacing individual mods"* rather than
writing to a path with a `!` in it.

**One honest limitation.** Jar-in-jar arrived with Forge 1.18.2. Compacting a
1.2.5 or 1.7.10 pack still works and still saves the space, but the plan warns
that its current launcher will no longer read the mods — the warning is there
before the pack changes, not after it will not start.

### The toolchain rules behind it

A fork of a 1.12.2 project is a **1.12.2 Gradle project**, even though the goal is
1.21.1. That distinction matters for the toolchain, and the app handles it:

- **Java comes from the project, not the app.** The launcher targets 1.21.1 and
  wants Java 21, but a 1.12.2 build needs Java 8 — asking for 21 made every
  build of an old fork fail before Gradle started. 1.12.2 → 8, 1.20.1 → 17,
  1.21.1 → 21, read from `gradle.properties`.
- **A half-finished upgrade is detected.** Once the agent rewrites the sources
  for 1.21.1 but `gradle.properties` still says 1.12.2, the build uses the newer
  Java the *code* needs and logs:

  > sources are already Java 21 but gradle.properties still says 1.12.2 — finish the upgrade

  Building 1.21.1 sources with Java 8 would fail on the first `record` or `var`.
- **CI follows the same rule.** The generated workflow used to hard-code JDK 21,
  so an old project could build locally and fail in GitHub Actions. It now picks
  the same version the local build does.
- **Finish the upgrade properly**: update `minecraft_version`, the `loader`
  entry and the Gradle wrapper together, then delete `build/` — a stale
  `build.gradle` referencing ForgeGradle will fail even with the right JDK.

## Three modes: AutoSwitch, learning, deep research

The **Modes** tab holds all three. They are one feature, not three: AutoSwitch keeps a turn alive,
Learning turns study into lessons, Deep Research spends the strongest model to write lessons a weak
model can follow.

### AutoSwitch — finish the job on another free model

When a chat dies because a free tier ran out, a model was retired, or the provider is overloaded, the
turn continues on the next free model instead of ending. It is **on by default**.

- **Switches for:** out of credit (`402`), rate limits (`429`), overload (`529`), a retired model
  (`404`). These are cases where another model genuinely can succeed.
- **Does not switch for:** a rejected key (`401`), a context overflow, or a symlink warning. Every
  provider would fail on the same key — rotating would hide a settings problem behind a slow crawl —
  and a smaller free model holds *less* context, not more. Those fail immediately with a sentence
  that says what to do.
- **Order:** other free models on the current provider first (the key already works), then free tiers
  on other providers you have a key for, then local models if you enabled them, then paid models last
  and labelled as costing money.
- **Bounded:** up to 3 switches per turn (configurable), never the same model twice, and it says so
  when the chain runs out instead of spinning.

A switch is announced in the chat, recorded on the conversation, and logged. The new model sticks for
the rest of that conversation, so a dead free tier is not rediscovered every turn.

### Learning mode — study instead of coding

The agent reads decompiled reference mods and documentation, writes what it found into **Lessons**,
and does not touch your project. The restriction is the point: an agent asked to "learn about item
registration" will otherwise start implementing it halfway through, leaving a half-finished mod and
thin notes.

Lessons are stored as facts, separate from build failures, and reached every later run through the
prompt — so what one run studies, the next run starts knowing.

### Deep research — the strongest model, writing notes for a weak one

Uses the best model your keys can reach, whatever it costs, to research one topic properly. The
audience is deliberately **not you** — it is a smaller, cheaper model that will write the code without
doing the research:

- **The exact code**, with imports and signatures, not "use the registry API".
- **Step by step**, in the order it must be done, naming which step breaks the build if skipped.
- **Traps**, written as wrong approach → the error it produces → the right approach.
- **Version notes** on anything that differs by Minecraft version, and **"unconfirmed"** where the
  model could not verify a claim.

It writes the full notes to `docs/research/<slug>.md` in the project, and distils them into lessons.
That is how a free model punches above its weight: the expensive model did the reading.

The panel always names the model it will spend on, and says plainly when that model is paid.

## 3D models and animations

The **Models** tab writes model JSON directly — no model call, because a cube is
arithmetic, not a judgement call. Pick block, item, mob or mob-plus-walk-cycle, give it a name, and press
the button.

**Everything is validated before it is written.** This matters more for models than for code, because
the failures are silent: a block model whose texture is not namespaced, a bone whose parent does not
exist, an animation identifier without its `animation.` prefix and a file in the wrong folder all produce
*an invisible model and nothing in the log*. So each file is parsed and checked, and the reason is
returned instead of the file being written.

**The paths depend on your Minecraft version**, and the tab reads it from `gradle.properties` rather
than assuming:

| | 1.13 and newer | 1.12 and older |
|---|---|---|
| Block model | `assets/<modid>/models/block/<n>.json` | same |
| Item model | `assets/<modid>/models/item/<n>.json` | same |
| Blockstate | `{"variants": {"": {"model": …}}}` | `{"variants": {"normal": …, "inventory": …}}` |
| Entity geometry | `assets/<modid>/geo/<n>.geo.json` | **does not exist** — a mob is a Java `ModelBase` class |
| Animation | `assets/<modid>/animations/<n>.animation.json` | **does not exist** — animate `ModelRenderer` rotations |

On a 1.12 project the tab hides the mob options and says why instead of writing files the game never
reads. That is not a limitation being worked around; those formats were added in 1.13.

**It tells you the texture to draw.** A model that references a texture that does not exist renders as
the black-and-pink checkerboard — the model is still correct. The panel prints the exact path, e.g.
`assets/ruby/textures/block/ruby_block.png`.

**Now the honest part.** This generates structure, not art. A quadruped rig is a body, a head and four
legs with the feet on the floor and the head at the front — it is *correct*, and it will not look like a
particular creature. Entity geometry is the format Blockbench exports, so the intended workflow is:
generate the rig, open the `.geo.json` in Blockbench, sculpt it. When you want something with a
silhouette, the panel has a button that hands the job to the agent, which can write multi-bone geometry
and a walk cycle with `make_model` and check it with `check_model`.

## Textures, and what a renderer can actually do

### Textures are generated, not owed

Minecraft's art is 16×16 PNGs. The **Models** tab writes them: pick a pattern (stone, ore, brick, planks, grain for log
ends, metal, machine frame) and a colour family, and it writes a real PNG into `assets/<modid>/textures/{block,item}/`.
Item textures can have a cut-out silhouette instead of being a square.

There is **no image library in the dependency tree** — the encoder is about 120 lines and `zlib`, which Node already has.
It writes 8-bit RGBA with correct CRCs, and the decoder (written for the tests) undoes real per-scanline filters, so a
file from an external editor can be read back too.

Honest limit: this is **serviceable, not art**. It produces a deliberate-looking surface with a coherent palette. It does
not draw a face, a logo, or a convincing ruby. The file is a normal PNG, so anything it generates is a starting point you
can paint over in any editor.

### Renderers and shaders, per version

The rendering API has been replaced **twice**, and this is where an AI assistant most often lies. The app now answers
from data instead of enthusiasm:

| Minecraft | API | Shaders load from | Realistic ceiling |
|---|---|---|---|
| 1.12 and older | OpenGL 1.1/2.0, LWJGL 2 | Nothing in vanilla — ARB extensions or OptiFine | Custom geometry. Not photorealism. |
| 1.13 – 1.16 | OpenGL 3.3, LWJGL 3 | Still nothing in vanilla | Hand-written GLSL and framebuffers |
| 1.17 – 1.21.1 | Blaze3D (`ShaderInstance`, `RenderType`) | `assets/<modid>/shaders/core/` | PostChain effects; PBR via an Iris pack |
| 1.21.2 and newer | Blaze3D after the rewrite (`CompiledShaderProgram`) | `assets/<modid>/shaders/<name>.vsh` — **not** `core/` | Same ceiling, different API, no backport |

Two things this gets right that are easy to get wrong. **1.17 raised the requirement to OpenGL 3.2 Core**, so a machine
that ran 1.16 on a GL 2.1 driver cannot run it at all. And **1.21.2 deleted the 1.21.1 shader API** — `ShaderInstance` is
now `CompiledShaderProgram`, `RenderPipeline` moved, `PostChain` is built by `load`, and the shader path lost its `core/`
prefix. A 1.21.1 shader there does not load; the game reports "Failed to load required shader programs" and shows a black
screen.

### On "photorealistic"

Worth being straight about, because it is the request that most often ends in disappointment:

- **Real-time ray tracing: no.** Minecraft is rasterised. No mod changes that. Path-traced screenshots come from
  external tools rendering the world offline.
- **Deferred-style rendering, PBR materials, normal and specular maps, shadow maps, screen-space reflections: yes** —
  through **Iris** (a shader pack), on versions where Iris exists. That is a different deliverable from mod code:
  a pack, not a Java feature.
- **From mod code alone:** custom `RenderType`s, your own GLSL, and `PostChain` post-processing. Genuinely powerful, and
  it will not look like a modern game engine — the vanilla light map is not a PBR pipeline.

The `renderer_capabilities` tool gives the agent this per version, and the prompt tells it to call it **before** promising
an effect. `realismVerdict` returns a sentence rather than a boolean.

## The evolving agent — and what it actually evolves

The **Evolve** tab lets the agent rewrite its own prompt and tool descriptions, then prove the result by
writing real code that has to compile. Four weighted rules steer it:

| Rule | Measured as |
| --- | --- |
| **Quality of code** | does the candidate's code compile against the real NeoForge jars |
| **Speed** | how long the evaluation took, including the model's own generation time |
| **Size** | bytes of `.class` files plus source, from disk |
| **RAM usage** | the smallest JVM heap that still compiles it, found by halving until it fails |

Set the weights, press run, and for each generation it: forks the active generation's sources → asks
the mutator to change the genome → **typechecks the result** → makes the candidate solve a fixed task
(register two items and a creative tab, NeoForge 1.21.1) → compiles the answer → scores it against
the parent → promotes it only if it compiles *and* wins.

**What can evolve is deliberately narrow:** `agent/prompt.ts`, `agent/orchestrator.ts`,
`agent/tools.ts`. Nothing else is accepted, and the code that builds, measures and promotes is on a
protected list — checked *before* the allowlist, so a mutation cannot rewrite its own judge. A
generation that fails to typecheck is never evaluated; one that fails to compile the task scores
**zero outright**, whatever the weights say, because otherwise a size-weighted run would happily
evolve towards code that does not build. (It did, in testing: 0.4 for a broken mutation. That is now
impossible.)

### Now the honest part

**It cannot evolve into a new *model*.** A prompt is not weights. What improves here is the
instructions and the tool descriptions — which genuinely matters, and is where a lot of a small
model's weakness comes from. But a 3B model will not become a 70B model by iterating its prompt.

**"Same quality on less RAM" is true with a caveat.** The RAM rule is *compile-time heap*, measured
honestly, so generations can and do find lighter ways to write the same thing. In-game RAM needs a
launched game and is not claimed by any number here. Quality is a compile floor, not proof the mod
works.

**Speed is dominated by the model.** On a local model the evaluation time is mostly the model
thinking, so the speed rule will favour a model that answers quickly over code that runs quickly.
That is why it is weighted lowest by default.

**And the wall.** The loop needs a clear improvement each generation, with errors compounding at
roughly 30–40% per step across a dozen dimensions. Improvements taper off fast, and a local 8B model
will find a handful of real ones and then plateau. It is a genuine optimizer — not a road to
recursive self-improvement. When it plateaus, the answer is a better mutator, not a thousand more
generations.

Everything is reversible: generation 0 is a snapshot of the shipped prompt, the lineage is kept, and
any generation can be made active with one click. Switching takes effect on restart.

## Diagnostics: three levels, and seeing how the agent works

The **Diagnostics** tab records what the agent actually does. The levels are cumulative, and the
point of having three is that the question changes as you get closer to a bug:

| Level | What it records | When |
| --- | --- | --- |
| **Off** | nothing | the default |
| **Errors** | only failures, plus each run's outcome | "it broke, tell me where" |
| **Every step** | every tool call with its arguments and result, status changes, build and game output | "what did it do to my project" |
| **Everything** | the above plus raw SDK traffic and streaming deltas | "it said `0` and I need to know why" |

Everything from **Errors** up is also appended to `logs/agent.log` in the app's data folder, so
evidence survives closing the window. **Copy for a bug report** puts the current buffer on the
clipboard with app, Electron and Node versions at the top.

### Seeing how it thinks

Settings → Model → **Show how the agent thinks** lets the model reason before it acts, and shows
that reasoning where it is useful: as a *why?* button on the tool call it produced, and as *show
reasoning* on the reply itself. This is the difference between "it edited `ICBM.java`" and knowing
that it did so because the registry event moved.

Two honest limits:

- It needs a token budget (Settings sets one, e.g. 4096). With a budget of 0 the model does not
  think at all, and the panel says so rather than showing an empty box.
- Only Anthropic-shaped endpoints accept the thinking parameter. On Ollama, Z.ai or OpenRouter the
  setting is not sent — the app tells you so in Settings and logs a warning, instead of risking a
  `400` that would end every turn. On those providers, the **Every step** level is how you see the
  agent's work: every call, its arguments and its result.

### The `0` bug this fixed

Sometimes an assistant reply rendered as a lone `0`. The cause was a JSX guard of the form
`{(text || m.tools?.length) && …}`: with no text and an empty tools array it evaluated to the number
`0`, and React renders numbers. It now compares (`(m.tools?.length ?? 0) > 0`), and a test walks
every `.tsx` file to make sure that shape cannot come back. A run that genuinely produces no prose
now says so in words, and that case is logged at **Errors** level.

## Troubleshooting

### `'C:\Users\…\MC' is not recognized as an internal or external command`

Fixed in 0.4.5. `shell: true` does not make Node quote the command, so a project
in a path with spaces — including this app's own `MC Forge Agent` data folder —
was split at the space and cmd.exe tried to run the first fragment as a command.
Builds now hand cmd.exe a properly quoted command line.

### `EPERM: operation not permitted, symlink …`

Harmless, and it is not what stopped the run. Windows only allows symbolic links
when **Developer Mode** is on: Windows Settings → Privacy & security → For
developers → Developer Mode. The agent SDK creates one per subagent and falls
back to a normal file when it cannot, so the run continues either way.

To stop the warnings, turn Developer Mode on. This app never creates symlinks
itself.

### `529 overloaded_error` / `The service may be temporarily overloaded`

The provider is busy — an Anthropic-side condition, not a problem with your
setup or your key. The app now retries up to three times with a short backoff and
shows "the provider is busy, retrying" in the chat, so a brief spike no longer
ends the turn. If it still fails, wait a minute and send again.

### Other failures

Errors are translated rather than dumped. A rejected key, an empty balance, a
rate limit, an unreachable host and an over-long conversation each get their own
sentence saying what to do. Anything unrecognised is shown as-is, because
replacing it with a vague message would hide the only clue available.

## Notes & limits

- **Local models are a separate download.** Ollama itself is ~1 GB and the model
  weights are 5–19 GB each; none of that ships inside the 108 MB installer unless
  you deliberately add `vendor/OllamaSetup.exe`.
- **8 GB of VRAM is the tight case.** Weights, KV cache and overhead all share
  the card. A 12B model at Q4 is ~8 GB before any context, so on an 8 GB card use
  one model (Gemma 4 12B) and a 12K context; a 30B model wants ~22 GB and is only
  comfortable at 32 GB or more.
- **No GPU is fine, but it is slow.** Models then run on the CPU. A 3B model is
  usable; a 7B takes minutes per reply. The app says which verdict applies
  rather than silently crawling.
- **Under ~4 GB of RAM, local models are not viable at all.** The app will say so
  and point you at the free cloud models instead.
- **RDNA 1 AMD cards are Vulkan-only.** ROCm dropped `gfx1010` (RX 5000 series);
  do not follow guides telling you to set `HSA_OVERRIDE_GFX_VERSION`.
- The app needs the Electron binary to run; if `npm install` cannot download it (offline / blocked
  CDN), building the installer fails even though the code is fine.
- **Direct client launch is 1.21.1 NeoForge only.** Other versions build and install fine (the jar
  works in a normal launcher), but the built-in launcher and loader installer still target 1.21.1.
  Use `runClient` from the Build tab, or your own launcher, for other versions.
- **1.7 and older have no Gradle build.** The New Project dialog still generates the project (with
  the right `mcmod.info`/FML layout) so you can write and read code, but it is marked *reference
  only* and the app will not promise a build for it.
- A generated project is only as good as the era table: a brand-new Minecraft version that changes
  the build toolchain again will be generated with the closest known era until the app updates.
  Both the version list and the app itself update without a reinstall.
- Direct client launch expects a legitimate Minecraft 1.21.1 install (it downloads the official
  client jar and assets on first run, ~400 MB).
- Screenshots on Windows use `PrintWindow` via PowerShell; if Minecraft is fullscreen-exclusive,
  switch to windowed/borderless in the app settings.
- GitHub builds need a Git install; the GitHub CLI is optional (the app signs in itself).

## Troubleshooting

### `UnsupportedClassVersionError … class file version 61.0 … up to 52.0`

A Java 8 is being used for the decompiler. Vineflower needs **Java 17+**, and a
Java 8 left in `JAVA_HOME` or on `PATH` (Technic's launcher ships one) fails before
it can decompile anything.

The app now version-checks every candidate by running `java -version` and skips
anything too old, so in most cases this fixes itself. Settings → Model shows
exactly which java is used for the game and which for the decompiler. If both say
"not found", install Temurin 21 (<https://adoptium.net>) and press **Check**.
`javaw.exe` is never used, because it prints nothing.
