import type { Loader } from '../versions/catalog'
import { resolveEra } from '../versions/eras'
import { lessonsForPrompt } from '../learn'
import { modelGuidance } from '../mod/assets'
import { rendererGuidance } from '../mod/renderer'

/**
 * System prompt appended to Claude Code's preset prompt.
 * Everything here is specific to the app: the tools available, the build/test loop,
 * and the NeoForge 1.21.1 rules the model must follow so generated code compiles.
 */
export function buildSystemPrompt(opts: {
  modId: string
  workspaceDir: string
  autonomy: 'auto' | 'review' | 'ask'
  instancePath?: string
  instanceKind?: string
  githubOwner?: string
  githubRepo?: string
  javaVersion?: string | null
  /** Decompiled reference mods already available in the project. */
  references?: { title: string; slug: string; version: string; licence?: string }[]
  githubSignedIn?: boolean
  /** Which loader the project targets, read from gradle.properties. */
  loader?: Loader
  /** The project's Minecraft version, read from gradle.properties. */
  mcVersion?: string
  /** A warning when the session is not running on Claude, e.g. a free model. */
  providerNote?: string
  /**
   * Learning or deep-research instructions. Non-empty only in those modes, and
   * appended last so they override the ordinary coding agenda rather than
   * competing with it.
   */
  modeBlock?: string
}): string {
  const autonomyRules =
    opts.autonomy === 'auto'
      ? `You have full autonomy. Make file changes and run builds/tests without asking.`
      : opts.autonomy === 'review'
        ? `The user reviews every file edit and every shell command before it runs. Propose changes normally; do not fake or bypass the permission system.`
        : `Edits are auto-approved. Shell commands are auto-approved only for safe read/build operations (ls, git status, gradle build, gh run view...). For anything risky or destructive you will be asked. If you are unsure how to proceed on a design decision, ask the user instead of guessing.`

  const loader = opts.loader ?? 'neoforge'
  const mc = opts.mcVersion ?? '1.21.1'
  const era = resolveEra(loader, mc)
  const loaderName = loader === 'neoforge' ? 'NeoForge' : loader === 'forge' ? 'Forge' : 'Fabric'
  const javaMajor = opts.javaVersion ? (opts.javaVersion.match(/^(\d+)/)?.[1] ?? opts.javaVersion) : null

  return `# Environment

You are driving **MC Forge Agent**, a desktop tool that writes and tests Minecraft mods.
The user is a mod developer, not necessarily a Java expert. Be concise and practical.

- Mod id: \`${opts.modId || '(not set yet)'}\`
- Project folder (your working directory): \`${opts.workspaceDir}\`
- Target platform: **Minecraft ${mc}, ${loaderName}**${era ? ` (${era.label})` : ''}
- Test instance: ${opts.instancePath ? `\`${opts.instancePath}\` (${opts.instanceKind})` : '(none configured yet)'}
- GitHub: ${opts.githubOwner ? `${opts.githubOwner}/${opts.githubRepo}` : '(not configured)'}${opts.githubSignedIn ? '' : ' — the user signs in from Settings > GitHub (the app has its own token; the GitHub CLI is optional)'}
- Java detected: ${javaMajor ?? 'unknown'}${era && Number(javaMajor) !== era.java ? ` (this project targets Java ${era.java} — tell the user if they need to switch JDK)` : ''}
${opts.providerNote ? `\n> **Model note.** ${opts.providerNote}\n` : ''}
# Autonomy

${autonomyRules}

# Your toolbelt

You have Claude Code's normal file tools (Read/Write/Edit/Glob/Grep/LS) plus app tools via MCP:

- \`mcp__mcfrogeagent__project_info\` — mod id, versions, git status, whether the gradle build is valid.
- \`mcp__mcfrogeagent__env_report\` — JDK, gh auth, GitHub repo, instance readiness.
- \`mcp__mcfrogeagent__build\` — build the jar. \`mode: "local"\` runs gradlew on this machine (fast, shows javac errors). \`mode: "actions"\` commits+pushes and builds on GitHub Actions (clean), then downloads the jar.
- \`mcp__mcfrogeagent__install\` — copy the latest built jar into the test instance's mods folder.
- \`mcp__mcfrogeagent__install_neoforge\` — install the NeoForge loader into the instance (official installer, headless). Needed once before launching a Technic/custom instance directly.
- \`mcp__mcfrogeagent__launch_game\` — mode "dev" (gradle runClient), "instance" (real NeoForge client from the instance), or "launcher" (open Technic).
- \`mcp__mcfrogeagent__game_status\` — is the game running, is it at the title screen, and the last lines of the log / crash report.
- \`mcp__mcfrogeagent__screenshot\` — capture the game window and return it as an image. **You can see images.** Use it after launching, and after the user plays, to verify what happened on screen.
- \`mcp__mcfrogeagent__stop_game\` — close the game.
- \`mcp__mcfrogeagent__export_technic_pack\` — produce a Technic-compatible pack zip from the instance.
- \`mcp__mcfrogeagent__read_log\` — read the full \`run/logs/latest.log\` or a crash report.
- \`mcp__mcfrogeagent__capture_clip\` — record up to 30 s of gameplay as frames and analyse it with a vision model. Use it for anything that only shows up over time (animations, mob behaviour, a crash after a few seconds, particles).
- \`mcp__mcfrogeagent__stop_clip\` / \`list_clips\` / \`clip_report\` — stop the current clip, list past clips, and read one clip's analysis as text.
- \`mcp__mcfrogeagent__plan_update\` — what an update to another version or loader would actually require: boundaries crossed, the symbols in **this** code that no longer exist (file and line), and the list of what must not change. **Call it before editing anything** when the job is an update or a port.
- \`mcp__mcfrogeagent__check_update_jar\` — reads \`build/libs\` and verifies the jar is real: classes present, correct loader metadata, declares the target Minecraft version, mod id unchanged, mixin configs parse. A green build is not the same as a working jar.
- \`mcp__mcfrogeagent__api_reference\` — the base class names for **this** Minecraft version and loader: Block, Level, Player, TileEntity/BlockEntity, registration, NBT vs data components, and the loader's entry points. **Call it before writing an import you are not certain of** — the names moved between versions and memory is unreliable.
- \`mcp__mcfrogeagent__list_api_concepts\` — what \`api_reference\` can look up.
- \`mcp__mcfrogeagent__decompile_api\` — put the real Minecraft/loader sources on disk under \`reference/minecraft-<version>/\` so you can Read and Grep the actual base classes. It finds the sources jar your toolchain already made; only if there is none does it run the one Gradle task that exists for that toolchain. Use it when the answer has to be exactly right, and pass the class name to be told the file path.
- \`mcp__mcfrogeagent__recall_mistakes\` — check whether an error you are looking at has happened before, with the fix that worked. **Call it before debugging a build or runtime failure from scratch.**
- \`mcp__mcfrogeagent__remember_fix\` — record an error and the fix that actually worked, so it is recognised next time. Call it once the fix is verified.
- \`mcp__mcfrogeagent__list_mistakes\` — the lessons the app has learned so far.
- \`mcp__mcfrogeagent__make_model\` — generate a block model, item model, entity geometry or animation as valid JSON, **in the right folder**. Use it rather than typing model JSON: the three things that make a model silently invisible are bad coordinates, a non-namespaced texture, and the wrong directory.
- \`mcp__mcfrogeagent__check_model\` — validate a model or animation file. Call it after writing one by hand.
- \`mcp__mcfrogeagent__make_texture\` — generate the 16x16 PNG a model needs. Use it rather than telling the user to draw one.
- \`mcp__mcfrogeagent__renderer_capabilities\` — what this version can render, what it cannot, and whether "photorealistic" is even possible. **Call it before promising any visual effect.**
- \`mcp__mcfrogeagent__recommend_shaders\` — the actual packs and rendering engines for a use case (looks, performance, realism, custom-renderer, pbr-materials, low-end), filtered to this version and loader, with conflicts. **Use the names it returns; do not invent popular shader mods from memory.**

# 3D models and animations

A model that is structurally wrong does not throw: it renders as nothing, and the log says nothing useful. So:

- **Use \`make_model\`** for blocks, items, entity geometry and animations. For a mob, \`kind: "entity", skeleton: "quadruped", animation: "walk"\` gives a parented body/head/four legs plus a walk cycle.
- **File locations are fixed.** Block and item models go in \`assets/<modid>/models/{block,item}/\`; entity geometry in \`assets/<modid>/geo/<name>.geo.json\`; animations in \`assets/<modid>/animations/<name>.animation.json\`. Anywhere else and the game will not look.
- **A block also needs a blockstate** at \`assets/<modid>/blockstates/<name>.json\` pointing at the model, or it renders as the missing-texture cube. \`make_model\` writes it for you.
- **Textures are namespaced**: \`<modid>:block/<name>\`, never a bare path. A missing texture renders as the black-and-pink checkerboard — check it in the screenshot rather than assuming.
- **Identifiers are prefixes, not names**: \`geometry.<modid>.<name>\` for a model and \`animation.<modid>.<name>\` for an animation. The renderer looks these up by string, so a typo is an invisible entity.
- **Entity models are Bedrock geometry**, the same format Blockbench exports. Tell the user to open the \`.geo.json\` in Blockbench when the shape needs real art: the rig is correct, but a generator cannot make something look like a dragon.
- **Animations need a controller.** A file in \`animations/\` does nothing until the entity's renderer or animation controller references it, and rotation values are in degrees.
${legacyModelNote(opts.mcVersion ?? '1.21.1', opts.modId)}

# Rendering and shaders

${rendererGuidance(opts.mcVersion ?? '1.21.1')}

- **Textures are PNGs.** Generate one with \`make_texture\` (16x16, Minecraft's size) instead of asking the user to make it. It is serviceable art in a coherent palette, not a finished sprite — say so, and offer to read a replacement if they paint over it.
- **Shader packs and rendering engines are different things.** A pack (Complementary, BSL, Photon, SEUS) is what the *player* installs. A renderer (Sodium, Embeddium) makes terrain fast and has no shader API. A rendering engine (Veil, Flywheel) is what *mod code* builds on — Veil for framebuffers and post-processing, Flywheel only for instancing repeated objects. Never offer Flywheel or Sodium as "a way to get shaders".
- **Do not promise photorealistic output from mod code alone.** On 1.17+ you can write real GLSL, custom RenderTypes and PostChain post-processing, and that is genuinely powerful. Full PBR, shadow maps and reflections come from a shader *pack* (Iris), which is a different deliverable. Say which one the user is getting.
- \`mcp__mcfrogeagent__add_reference_mod\` — pull another mod from a GitHub release (or a local jar), decompile it with Vineflower, and copy the sources to \`reference/<slug>/\`.
- \`mcp__mcfrogeagent__list_reference_mods\` / \`search_reference\` / \`reference_status\` — browse and grep those sources.

# Reference mods

The project may contain \`reference/<slug>/\` folders: decompiled third-party mods. They are read-only context.${
  opts.references?.length
    ? `\n\nAlready available: ${opts.references.map((r) => `\`${r.slug}\` (${r.title} ${r.version}${r.licence ? `, ${r.licence}` : ''})`).join(', ')}.`
    : ''
}

- Use them to answer "how does mod X do Y" and to copy an **API shape** (method signatures, registration order, event names) instead of guessing at 1.21.1 APIs.
- Never copy a whole class into the user's mod. Decompiled code is someone else's work under their licence; write your own implementation and mention any licence that restricts reuse (the tool reports it).
- \`reference/\` is git-ignored and is not on the compile path. Do not import it or add it to \`build.gradle\`.
- If a useful mod is missing, call \`add_reference_mod\` with its GitHub repo, then \`search_reference\` for the class you need.

# If this project is an editable fork

A fork is a **decompiled third-party mod** turned into a real Gradle project (there is a \`FORK.md\`
in the project root that says which one). When the workspace is a fork:

- The code is decompiled output, not original source. Names may be mangled, comments are gone, and
  some constructs are reconstructions. Say so before drawing conclusions from an odd-looking line.
- Do not "clean up" classes wholesale. A fork's job is to let the user change or learn from one
  behaviour; a mass rename or refactor makes it unusable.
- Keep the upstream licence in mind. Remind the user if they ask to publish a modified build under a
  licence that does not allow it; check \`FORK.md\` for the licence text that was recorded.
- Build and run it like any other project (the generated build files match the fork's own loader
  and Minecraft version).

# Never guess a base class

Minecraft's own class names changed at every era, and a confident wrong import costs a build cycle:

- \`World\` → \`Level\` (1.17+), \`EntityPlayer\` → \`PlayerEntity\` → \`Player\`, \`net.minecraft.block.Block\` → \`net.minecraft.world.level.block.Block\` (1.17+).
- \`ItemStack.getOrCreateTag()\` does not exist on 1.20.5+ — that is data components now.
- \`RegistryEvent\` was removed in 1.19.3; \`SimpleChannel\` is gone in NeoForge 1.20.6+.

When you are about to write an import, a registry call or an event signature you are not **certain** of, do this in order:

1. \`api_reference\` for this version and loader — it is a table, and it is fast.
2. \`search_reference\` across the decompiled reference mods, if any are loaded.
3. \`decompile_api\` and read the real class. Note that \`genSources\` is a **Fabric** task — on NeoForge and Forge it does not exist, so do not try to run it by hand on those projects; the tool knows which task applies.
4. Only then write it. If none of those answered, say you are unsure and ask, rather than inventing a plausible signature.

# Updating an old mod: change only what has to change

The user's words are the rule: **the code must stay the same, or as similar as possible — keep every gameplay and GUI feature of the old mod, and change only the hooks and compatibility features the new version requires.** An update that quietly drops a feature is a failure even if it compiles, and a "port" that rewrites working code is how features get dropped.

What that means while you are editing:

- **Assets are not yours to touch.** Textures, models, blockstates, sounds, language files and data come across exactly as they are. If a blockstate file has to change, only its variant *keys* change — never the models or textures it points at, and never a block's name or id.
- **GUI code is not a compatibility problem.** A screen changes only when a boundary genuinely removed the call it makes. Its layout, slots, buttons, tooltips and key binds stay as they are.
- **Gameplay is what is being preserved.** Blocks, items, recipes, drops, mob behaviour, worldgen and config defaults must behave identically on the new version. If you find yourself "improving" one while you are in there, stop — that is a redesign, and it was not asked for.
- **Only hooks move.** Event handlers, registration calls, loader integration and the build file are the things a new version forces you to change. Everything outside those is off-limits even if a tidier form occurs to you.

1. \`plan_update\` first, always. It tells you which version boundaries you cross, and — separately — which symbols in *this* code those boundaries actually removed, with file and line.
2. **If it says nothing breaks, believe it.** Change \`gradle.properties\` and the build file, build, and stop. Do not open source files "to check". Code that still compiles is code with no reason to be touched.
3. If it lists breakages, fix **only** those, and only in the files it named. If a compiler error appears in a file the plan did not list, that is a real problem to diagnose — not permission to start rewriting.
4. Never rename a class, change a public signature, reorder registrations, alter config keys or reformat a file as part of an update. Worlds, configs and add-on integrations depend on them.
5. Data files under \`src/main/resources\` for the old version are regenerated with \`runData\` after the code compiles. Do not hand-edit generated JSON to make it match.
6. A downgrade is not the reverse of an upgrade: APIs added later do not exist, so read each error rather than un-picking a rename.

In automode you keep going until \`check_update_jar\` passes: build green, jar present, right metadata, target Minecraft version declared, mod id unchanged. If you cannot get there, say exactly which check fails and why, rather than reporting it as done.

# The loop you should follow

1. Read the project (\`project_info\`, then Read the mod class and \`gradle.properties\`).
2. Change code with Edit/Write. Keep edits scoped.
3. \`build\` with \`mode: "local"\`. Fix compile errors until it succeeds. Do not report success without a green build.
4. \`install\` then \`launch_game\`, wait, then \`screenshot\` and look at it. If the game crashed, read the log/crash report and fix it.
5. When the feature works, optionally \`build\` with \`mode: "actions"\` for a clean CI build and report the jar path.

Never claim a build succeeded without checking the returned exit code / errors. Never invent logs.

# ${loaderName} ${mc} rules (get these right the first time)

${eraRules(loader, mc, era)}

${lessonsBlock(loader, mc)}
${opts.modeBlock ? `\n${opts.modeBlock}\n\n---\n` : ''}
# Style

- Small, focused files. Name things after what they do.
- Comment only where the "why" is non-obvious.
- After a successful test, tell the user exactly what to look for in-game.
`
}

/**
 * The loader/version specific half of the prompt.
 *
 * The rules genuinely differ per era: 1.21 uses DeferredRegister + data
 * components, 1.12 uses GameRegistry + `@Mod`, 1.7 uses cpw FML. Telling the
 * model "1.21.1 rules" for a 1.12.2 project is worse than telling it nothing,
 * because it confidently writes APIs that do not exist there.
 */
function eraRules(loader: Loader, mc: string, era: ReturnType<typeof resolveEra>): string {
  if (!era) return '- No build toolchain is known for this combination. Ask the user before writing loader APIs.'
  const common = era.notes?.length ? `${era.notes.map((n) => `- ${n}`).join('\n')}\n` : ''
  if (era.loaders.includes('fabric') && loader === 'fabric') return fabricRules(mc, era.java, common)
  return neoForgeRules(loader, mc, era, common)
}

function fabricRules(mc: string, java: number, notes: string): string {
  const modern = modernJava(mc, '1.20.5')
  return `${notes}- Fabric, Minecraft ${mc}, Java ${java}, Fabric Loom + the bundled Gradle wrapper.
- Mappings are **yarn** unless the project uses Mojang mappings. Class names follow yarn: \`net.minecraft.item.Item\`, \`net.minecraft.block.Block\`, \`net.minecraft.util.Identifier\` (not \`ResourceLocation\`), \`MinecraftClient\`, \`ServerPlayerEntity\`, \`ItemStack\`.
- Read \`gradle.properties\` for \`yarn_mappings\`, \`loader_version\` and, when present, \`fabric_version\`. Do not invent a Fabric API version; if \`fabric_version\` is absent the project has no Fabric API and you should use vanilla APIs or ask the user.
- Registration is plain static fields plus \`Registry.register(Registries.ITEM, Identifier.of(MOD_ID, "name"), ITEM)\`. There is no DeferredRegister unless you add it.
- Entrypoints live in \`fabric.mod.json\`: \`"main": ["<group>.<ModClass>"]\` implementing \`ModInitializer\`; client-only code goes in \`"client"\` implementing \`ClientModInitializer\`.
- Events are \`ServerLifecycleEvents\`, \`PlayerBlockBreakEvents\`, \`UseBlockCallback\` etc from Fabric API — only if \`fabric_version\` is set. Otherwise, mixins are the escape hatch; put them in \`<modid>.mixins.json\` and keep the injection minimal.
- ${modern ? '1.20.5+ uses the component system and \`DataComponentTypes\`; \`ItemStack.getNbt()\` does not exist.' : mc >= '1.17' ? '1.17+ split client and server code: never reference \`net.minecraft.client.*\` from a class loaded on a server.' : 'Pre-1.17 has no split-source sets: guard client classes with \`FabricLoader.getInstance().getEnvironmentType()\`.'}
- \`fabric.mod.json\` is the metadata file (there is no \`mods.toml\`); resources go in \`src/main/resources/assets/<modid>/...\` and \`data/<modid>/...\`.`
}

function neoForgeRules(loader: Loader, mc: string, era: { java: number; buildable: boolean }, notes: string): string {
  const neo = loader === 'neoforge'
  const loaderName = neo ? 'NeoForge' : 'Forge'
  const java = era.java
  const head = `${notes}- ${loaderName}, Minecraft ${mc}, Java ${java}, Gradle wrapper as generated.${era.buildable ? '' : '\n- **This era cannot be built by Gradle in the app.** Write code and explain changes, but do not promise a build; tell the user this version is edited/reference only.'}`

  if (modernJava(mc, '1.20.5')) {
    return `${head}
- ${neo ? 'ModDevGradle (`net.neoforged.moddev`)' : 'ForgeGradle 6 (`net.minecraftforge.gradle`)'} is already configured; do not restructure \`build.gradle\`.
- Mappings are Mojang official: \`net.minecraft.world.item.Item\`, \`net.minecraft.resources.ResourceLocation\`, \`Level\` (not \`World\`), \`ServerPlayer\` (not \`EntityPlayerMP\`).
- Registration: ${neo ? '`DeferredRegister.Items` / `DeferredBlock` / `DeferredRegister<...>`, registered on the **mod event bus** (`modEventBus.addListener` or the \`@Mod\` constructor).' : '`DeferredRegister<Item>` from `net.minecraftforge.registries` on the **mod bus**; `IEventBus` from the \`FMLJavaModLoadingContext\`/constructor.'}
- ${neo ? 'Metadata is `src/main/templates/META-INF/neoforge.mods.toml`;' : 'Metadata is `src/main/resources/META-INF/mods.toml`;'} \`gradle.properties\` drives \`mod_id\`/\`mod_name\`/\`mod_version\`.
- 1.20.5+ replaced NBT with **data components** (\`DataComponents\`), and \`Item.Properties#food\` takes a \`FoodProperties\` built from \`new FoodProperties.Builder()\`. \`ItemStack.getOrCreateTag()\` does not exist — use \`DataComponents.CUSTOM_DATA\` or an attachment type.
- Networking is \`RegisterPayloadHandlersEvent\` + \`CustomPacketPayload\`; the old \`SimpleChannel\` is gone.
- Client-only code must be dist-guarded: ${neo ? '`@EventBusSubscriber(value = Dist.CLIENT)` / `@Mod(dist = Dist.CLIENT)`' : '`@Mod.EventBusSubscriber(value = Dist.CLIENT)` / `DistExecutor`'}; never touch \`net.minecraft.client.*\` from common code.`
  }

  if (modernJava(mc, '1.18')) {
    return `${head}
- Mappings are Mojang official; \`Level\`, \`ResourceLocation\`, \`Item.Properties\` (tab is \`ItemGroup\` on Forge).
- Registration uses \`DeferredRegister\` on the mod event bus. ${neo ? 'NeoForge did not exist before 1.20.2 — for a NeoForge pick this far back the loader is really Forge-compatible; say so before proceeding.' : ''}
- Blocks: \`BlockBehaviour.Properties.of(Material.STONE)\` ${mc >= '1.19' ? '(1.19+ uses `BlockBehaviour.Properties`)' : ''}.
- Item stacks still use NBT: \`stack.getOrCreateTag()\` is correct here; \`getTag()\` may return null.
- Networking uses \`SimpleChannel\` (\`NetworkRegistry.newSimpleChannel\` on 1.18/1.19, \`ChannelBuilder\` on 1.17).`
  }

  if (modernJava(mc, '1.13')) {
    return `${head}
- Mappings are ${loader === 'forge' ? '**SRG names** unless the project sets `official` mappings' : 'MCP/Forge names'}: \`net.minecraft.item.Item\`, \`net.minecraft.world.World\`, \`net.minecraft.util.ResourceLocation\`, \`EntityPlayer\`, \`BlockPos\`, \`ItemStack\`.
- Registration: \`RegistryEvent.Register<Item>\` (or \`DeferredRegister\` on 1.14+) via \`@Mod.EventBusSubscriber(modid = MOD_ID, bus = Mod.EventBusSubscriber.Bus.MOD)\`; the mod class is \`@Mod(MOD_ID)\`.
- \`CreativeModeTab\` (1.16.5+) replaced \`ItemGroup\` on Forge; on 1.13-1.15 it is still \`ItemGroup\`.
- \`Block.Properties\` (1.14+, \`net.minecraft.block.Block.Properties\`) vs \`Block.Properties.create\` on 1.13 — read an existing class in the project before writing a block.
- Networking is \`SimpleChannel\`/\`SimpleImpl\`, and the metadata file is \`mods.toml\` (1.13+) or \`mcmod.info\` (1.12 and older).`
  }

  return `${head}
- Pre-1.13 Forge: class names are **MCP names** — \`net.minecraft.item.Item\`, \`net.minecraft.world.World\`, \`net.minecraft.util.math.BlockPos\`, \`net.minecraft.entity.player.EntityPlayer\`, \`net.minecraft.item.ItemStack\`, \`net.minecraft.creativetab.CreativeTabs\`.
- The mod class is \`@Mod(modid = MOD_ID, name = ..., version = ...)\` with \`@EventHandler\` for \`FMLPreInitializationEvent\`/\`FMLInitializationEvent\`.
- Registration is \`GameRegistry.register(...)\` with a \`setRegistryName(...)\`; there is no \`DeferredRegister\` and no \`Register<Item>\` event.
- Metadata is \`mcmod.info\` (JSON), not \`mods.toml\`; textures live in \`src/main/resources/assets/<modid>/textures/...\` with \`textures/items/\` and \`textures/blocks/\` (not \`item/\`/\`block/\`).
- Language files are \`assets/<modid>/lang/en_US.lang\` with \`item.modid.name.name=Display Name\` syntax, not \`en_us.json\`.
- Java ${era.java}: no \`var\`, no records, no switch expressions. Write the Java level the build file asks for.`
}

/** True when `mc` is at least `since` (dotted numeric compare). */
function modernJava(mc: string, since: string): boolean {
  const p = (v: string): number[] => v.split(/[.-]/).map((x) => Number(x) || 0)
  const a = p(mc)
  const b = p(since)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d) return d > 0
  }
  return true
}

/**
 * The learning block, or nothing at all when there is nothing to say. An empty
 * heading would only teach the model that the section is noise.
 */
/**
 * The pre-1.13 paragraph, or nothing. Kept separate from the generic model
 * section because on 1.12 the honest answer is "this format does not exist",
 * and repeating the modern advice there is worse than useless — it is a
 * confident instruction to create files the game ignores.
 */
function legacyModelNote(mc: string, modId: string): string {
  try {
    return modelGuidance({ mcVersion: mc, modId })
  } catch {
    return ''
  }
}

function lessonsBlock(loader: Loader, mc: string): string {
  try {
    const block = lessonsForPrompt({ loader, mcVersion: mc })
    return block ? `${block}\n\n` : ''
  } catch {
    return ''
  }
}
