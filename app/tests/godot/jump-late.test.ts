import { spawn } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { latePath } from '../../src/renderer/assets/character/jumpValues'
import { projectFiles } from '../fixtures/project-files'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const TILE = 32, SPEED = 160
const LATES = [50, 100, 200], RATES = [60, 144, 1000]

// Runs off a ledge that ends at x 128 and presses once, a frame later in each run, from just in time to too late. The runs
// start a little apart, so the ledge is left at every part of a frame. Answers how far past the end the last jump began.
const SCRIPT = `extends SceneTree
const MapLoader = preload("res://map.gd")
const SideBody = preload("res://side_body.gd")
func _initialize() -> void:
	var result := []
	for late in ${JSON.stringify(LATES)}:
		result.append(${JSON.stringify(RATES)}.map(_farthest.bind(late)))
	print("LATE " + JSON.stringify(result))
	quit()
func _farthest(fps: int, late: int) -> float:
	var far := 0.0
	for part in 8:
		for after in range(int(late * fps / 1000.0) - 1, int(late * fps / 1000.0) + 3):
			far = maxf(far, _press(fps, late, 100.0 + part / 8.0 * ${SPEED}.0 / fps, after))
	return far
func _press(fps: int, late: int, x: float, after: int) -> float:
	var room := MapLoader.new()
	room.size = Vector2i(12, 12)
	room.tile_size = ${TILE}
	room.view = "side"
	room._pass = range(12).map(func(y: int) -> String: return "====........" if y == 3 else "............")
	var mover := Node2D.new()
	mover.position = Vector2(x, 96)
	var body := SideBody.new()
	body.player_input = false
	body.speed = ${SPEED}.0
	body.set_jump({"lateMs": late})
	body.setup(room, mover)
	var air := 0
	var at := 0.0
	while air < after:
		if not body._grounded(mover.position):
			air += 1
		at = mover.position.x
		body.step(1.0 / fps, 1, air == after)
	var jumped: bool = body.jumped
	mover.free()
	room.free()
	body.free()
	return at - 128.0 if jumped else 0.0
`

it('게임에서 마지막으로 뛰어지는 자리가 「뛰어 보기」의 푸른 길 끝이다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-jump-late-'))
  try {
    cpSync(join(__dirname, '../../../godot/addons/workbench_play'), root, { recursive: true })
    const files = projectFiles(root)
    files.write('project.godot', '[application]\nconfig/name="Late jump test"\n')
    files.write('test.gd', SCRIPT)
    const output = await new Promise<string>((done) => {
      const run = spawn(godot, ['--headless', '--path', root, '--script', 'res://test.gd'], { timeout: 60_000 })
      let text = ''
      for (const stream of [run.stdout, run.stderr]) stream.on('data', (data) => { text += data })
      run.on('close', () => done(text))
    })
    expect(output).not.toContain('SCRIPT ERROR')
    const answers = JSON.parse(/^LATE (.*)$/m.exec(output)?.[1] ?? 'null') as number[][]
    LATES.forEach((lateMs, i) => RATES.forEach((fps, j) => {
      // The body is half a cell wide, so its feet still stand a quarter of a cell past the end.
      const end = TILE / 4 + latePath({ lateMs }, TILE, SPEED).at(-1)![0]
      expect(Math.abs(answers[i][j] - end), `${lateMs}ms · ${fps}fps`).toBeLessThanOrEqual(SPEED / fps + 0.01)
    }))
  } finally { rmSync(root, { recursive: true, force: true }) }
})
