import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const hash = data => createHash('sha256').update(data).digest('hex')
const [previousPath, outputPath, manifestPath, changesPath] = process.argv.slice(2)
const previous = readFileSync(previousPath)
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
const changes = readFileSync(changesPath)
if (hash(previous) !== 'c91e477f83e04bdd1cf6eb3167baf9a2fcbb0d50de03af67cec52e2fc60db221' ||
    hash(previous) !== manifest.base) throw new Error('Previous APK digest mismatch')
if (manifest.bytes !== 167696124 ||
    manifest.target !== 'c6f24136354adbfda70d828c5906ce4bca37599573ee93da5b71a05a7fd00a6f') {
  throw new Error('Unexpected signed target')
}
const result = Buffer.alloc(manifest.bytes)
let changedOffset = 0
let cursor = 0
for (const [targetOffset, sourceOffset, size] of manifest.copies) {
  if (targetOffset < cursor || targetOffset + size > result.length ||
      sourceOffset < 0 || sourceOffset + size > previous.length) throw new Error('Invalid patch range')
  const gap = targetOffset - cursor
  changes.copy(result, cursor, changedOffset, changedOffset + gap)
  previous.copy(result, targetOffset, sourceOffset, sourceOffset + size)
  changedOffset += gap
  cursor = targetOffset + size
}
if (changedOffset + result.length - cursor !== changes.length) throw new Error('Unexpected change data length')
changes.copy(result, cursor, changedOffset)
if (hash(result) !== manifest.target) throw new Error('Restored APK differs from the signed build')
writeFileSync(outputPath, result)
console.log('Restored', result.length, 'bytes, SHA-256', hash(result))
