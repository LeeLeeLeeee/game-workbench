import { join } from 'node:path'

// Which files of godot/addons/workbench_play each use takes. addon-files.test.ts checks that a list has what its files preload.

/** The add-on's source, next to app/ in the repository. */
export const playAddonDir = (repo: string): string => join(repo, 'godot/addons/workbench_play')

/** A game counts as having the add-on, and a fight check notices a change, by these. */
export const playRuntimeScripts = ['assets.gd', 'baked_effects.gd', 'check.gd', 'combat.gd', 'directions.gd', 'held.gd', 'judgment_draw.gd', 'screen_feel.gd', 'screen_layout.gd', 'sound_box.gd', 'status.gd', 'status_art.gd', 'status_look.gd', 'ui_look.gd', 'workbench_play.gd']

/** Copied beside the arena's own scripts. */
export const arenaScripts = ['combat.gd', 'judgment_draw.gd', 'status.gd', 'status_art.gd']

/** The scripts room_preview.gd can load from its own folder. */
export const previewScripts = ['assets.gd', 'combat.gd', 'judgment_draw.gd', 'screen_feel.gd', 'workbench_play.gd', 'map.gd', 'side_body.gd', 'footpath.gd', 'ground_ink.gd', 'stitch.gd', 'near_miss.gd', 'side_fight.gd', 'pursuit.gd', 'top_fight.gd', 'snake_trail.gd', 'walk_trail.gd', 'side_trail.gd', 'room_links.gd', 'room_objects.gd', 'room_effects.gd', 'drop_spots.gd', 'room_spawns.gd', 'room_talk.gd', 'room_end.gd', 'room_music.gd', 'sound_box.gd', 'player_life.gd', 'directions.gd', 'character_settings.gd', 'character_shadow.gd', 'character_motion.gd', 'stride.gd', 'jump.gd', 'held.gd', 'weapons.gd', 'status.gd', 'status_art.gd', 'status_look.gd', 'baked_effects.gd', 'pixel_screen.gd', 'ui_look.gd', 'screen_layout.gd', 'screen_minimap.gd', 'screen_menu.gd', 'screen_hud.gd', 'live_game.gd', 'room_preview.gd']
