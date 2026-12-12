import { afterAll } from 'vitest'
import { startFixtureCache } from './fixture-tree'

afterAll(startFixtureCache())
