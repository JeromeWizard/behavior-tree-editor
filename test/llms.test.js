import { expect, test } from 'vitest'
import guide from '../llms.txt?raw'
import { builtins, parseBehaviorFile } from '../src/index.ts'

const nodes = guide.slice(guide.indexOf('## Built-in nodes'), guide.indexOf('## Add a node type'))

test('the behavior file of the guide is valid', () => {
  const json = /```json\n([\s\S]+?)```/.exec(guide)[1]
  expect(Object.keys(parseBehaviorFile(JSON.parse(json)).trees)).toEqual(['guard'])
})

test('the guide lists each built-in node with its parameters and defaults', () => {
  const defs = Object.entries({ ...builtins.composites, ...builtins.tasks, ...builtins.decorators, ...builtins.services })
  const missing = defs.flatMap(([type, def]) => {
    const at = nodes.search(new RegExp(`\`${type}\`(:|,| \\()`))
    if (at < 0) return [type]
    const text = nodes.slice(at, at + 200)
    return Object.entries(def.fields)
      .filter(([name, field]) => !text.includes(`\`${name}\`${field.kind !== 'choice' && 'default' in field ? ` ${JSON.stringify(field.default)}` : ''}`))
      .map(([name]) => `${type}.${name}`)
  })
  expect(missing).toEqual([])
})
