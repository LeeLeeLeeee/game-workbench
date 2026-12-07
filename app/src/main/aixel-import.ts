import { importAixelBundle } from './assets/aixelImport'

const [bundle, game, ...extra] = process.argv.slice(2)
if (!bundle || !game || extra.length) {
  console.error('사용법: node app/out/main/aixel-import.js <묶음 폴더> <게임 폴더>')
  process.exitCode = 1
} else {
  try {
    const result = importAixelBundle(bundle, game)
    console.log(JSON.stringify(result))
    if (result.status === 'updated') console.error(`새 판으로 바꿔 넣었습니다(판 ${result.from} → ${result.to}): ${result.dir}`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
