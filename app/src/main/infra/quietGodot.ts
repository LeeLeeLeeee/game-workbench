import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * W57a2: a Godot with a window always comes to the front on macOS. Godot 4.7.2 `show_window(MAIN_WINDOW_ID)` calls
 * `[GodotApp activateApplication]`, which is `activateIgnoringOtherApps:YES` plus, when the parent is a terminal or
 * another bundle, an unbundled activation hack (platform/macos/godot_application.mm). No argument or project setting
 * skips it. Under QUIET_WINDOW=1 this library goes into DYLD_INSERT_LIBRARIES (Godot's signature allows it) and
 * turns that method into nothing and the Regular activation policy into Accessory (no Dock icon). The window
 * still opens and renders. In any process without the GodotApplication class it does nothing.
 */
const SOURCE = `#include <objc/runtime.h>

static void quiet_noop(id self, SEL cmd) {}
static void (*set_policy)(id, SEL, long);
static signed char quiet_set_policy(id self, SEL cmd, long policy) {
  set_policy(self, cmd, policy == 0 ? 1 : policy); /* Regular -> Accessory */
  return 1;
}

__attribute__((constructor)) static void quiet_godot(void) {
  Class godot = objc_getClass("GodotApplication");
  if (!godot) return;
  Method activate = class_getInstanceMethod(godot, sel_registerName("activateApplication"));
  if (activate) method_setImplementation(activate, (IMP)quiet_noop);
  Method policy = class_getInstanceMethod(objc_getClass("NSApplication"), sel_registerName("setActivationPolicy:"));
  if (policy) set_policy = (void (*)(id, SEL, long))method_setImplementation(policy, (IMP)quiet_set_policy);
}
`

/** Builds the library once per source (clang from the Command Line Tools); null when it cannot be built. */
export function quietGodotLibrary(cacheDir = join(tmpdir(), 'workbench-quiet-godot')): string | null {
  const library = join(cacheDir, `quiet-godot-${createHash('sha256').update(SOURCE).digest('hex').slice(0, 12)}.dylib`)
  if (existsSync(library)) return library
  // Parallel test workers may build at once: each builds its own file and renames it into place.
  const work = join(cacheDir, `build-${process.pid}-${Date.now()}`)
  try {
    mkdirSync(work, { recursive: true })
    writeFileSync(join(work, 'quiet-godot.c'), SOURCE)
    execFileSync('clang', ['-dynamiclib', '-arch', 'arm64', '-arch', 'x86_64', '-lobjc', '-o', join(work, 'quiet-godot.dylib'), join(work, 'quiet-godot.c')], { stdio: 'ignore', timeout: 60_000 })
    renameSync(join(work, 'quiet-godot.dylib'), library)
    return library
  } catch {
    return existsSync(library) ? library : null
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

/**
 * The variables to add so every Godot started from here (and from its children) stays behind: only under
 * QUIET_WINDOW=1 on macOS, and only when the library could be built (else Godot comes to the front as before).
 * macOS drops DYLD_* when a protected program runs (`#!/usr/bin/env`, /bin/sh), so a wrapper script that then
 * starts Godot puts QUIET_GODOT_LIBRARY back into DYLD_INSERT_LIBRARIES.
 */
export function quietGodotEnv(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform, library: () => string | null = quietGodotLibrary): NodeJS.ProcessEnv {
  if (env.QUIET_WINDOW !== '1' || platform !== 'darwin') return {}
  const path = library()
  if (!path) return {}
  const inserted = env.DYLD_INSERT_LIBRARIES?.split(':').filter(Boolean) ?? []
  if (inserted.includes(path)) return env.QUIET_GODOT_LIBRARY === path ? {} : { QUIET_GODOT_LIBRARY: path }
  return { DYLD_INSERT_LIBRARIES: [...inserted, path].join(':'), QUIET_GODOT_LIBRARY: path }
}
