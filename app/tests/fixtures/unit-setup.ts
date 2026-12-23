import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { afterAll } from 'vitest'
import { startFixtureCache } from './fixture-tree'

// Flushing to the disk guards against power loss, which no unit test can show, and took most of the registration tests' time.
fs.fsyncSync = () => undefined
syncBuiltinESMExports()

afterAll(startFixtureCache())
