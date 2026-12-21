import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { withMainScene } from '../../src/main/maker/roomMainScene'

export function useOwnRoomLoader(game: string, features: string[], attached = true): void {
  const project = join(game, 'project.godot')
  writeFileSync(project, withMainScene(readFileSync(project, 'utf8'), 'res://own-room.tscn'))
  writeFileSync(join(game, 'own-room.gd'), 'extends Node2D\n')
  writeFileSync(join(game, 'own-room.tscn'), `[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://own-room.gd" id="1"]
[node name="OwnRoom" type="Node2D"]
${attached ? 'script = ExtResource("1")\n' : ''}`)
  writeFileSync(join(game, 'workbench-map.json'), JSON.stringify({
    version: 1, maps: [2, 3], loader: { script: 'res://own-room.gd', features }
  }))
}
