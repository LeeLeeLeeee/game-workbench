import { importAixelBundle } from './assets/aixelImport'

const [bundle, game, ...extra] = process.argv.slice(2)
if (!bundle || !game || extra.length) {
  console.error('사용법: node app/out/main/aixel-import.js <묶음 폴더> <게임 폴더>')
  process.exitCode = 1
} else {
  try {
    console.log(JSON.stringify(importAixelBundle(bundle, game)))
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
