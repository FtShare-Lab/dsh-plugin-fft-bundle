/**
 * Published plugins have independent release lines and are consumed by a
 * registry lower bound (`>=x.y.z`): an exact pin would freeze every component
 * upgrade into a bundle release, a caret would drop the tested-together floor,
 * and a git spec would install a tree without its built `lib/`.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { LOWER_BOUND, REGISTRY_PINS, readRegistryPins } from '../scripts/registry-pins.mjs'

const pins = readRegistryPins()

describe('published packages', () => {
  it('are consumed by a registry lower bound', () => {
    assert.equal(pins.length, REGISTRY_PINS.length, 'every published pin must be declared in its manifest')
    for (const pin of pins) {
      assert.match(
        pin.spec,
        LOWER_BOUND,
        `${pin.manifestPath}: ${pin.name} must be a lower bound (>=x.y.z), found: ${pin.spec || '(not declared)'}`,
      )
    }
  })

  it('never travel as a git spec', () => {
    for (const pin of pins) {
      assert.ok(!pin.spec.startsWith('git'), `${pin.manifestPath}: ${pin.name} must come from the registry, not a git edge`)
      assert.ok(!pin.spec.includes('&path:'), `${pin.manifestPath}: ${pin.name} must not select a workspace package`)
    }
  })
})
