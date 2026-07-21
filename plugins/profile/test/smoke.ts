import * as plugin from '../src/index'
import assert from 'node:assert/strict'
import { test } from 'vitest'

test('plugin module loads', () => assert.equal(typeof plugin, 'object'))
