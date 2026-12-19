import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const srcRoot = join(root, 'src')

function sourceFiles(dir) {
  const files = []
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) files.push(...sourceFiles(path))
    else if (/\.(ts|tsx)$/.test(entry)) files.push(path)
  }
  return files
}

const files = sourceFiles(srcRoot).map((path) => ({
  path,
  relativePath: relative(root, path).replaceAll('\\', '/'),
  text: readFileSync(path, 'utf8'),
}))

test('source has no HTML injection sinks, native dialogs, or eval', () => {
  const banned = [
    ['dangerouslySetInnerHTML', /dangerouslySetInnerHTML/],
    ['innerHTML', /\binnerHTML\b/],
    ['outerHTML', /\bouterHTML\b/],
    ['insertAdjacentHTML', /\binsertAdjacentHTML\b/],
    ['document.write', /\bdocument\.write\s*\(/],
    ['eval', /\beval\s*\(/],
    ['new Function', /\bnew Function\s*\(/],
    ['alert()', /\b(?:window\.)?alert\s*\(/],
    ['confirm()', /\b(?:window\.)?confirm\s*\(/],
    ['prompt()', /\b(?:window\.)?prompt\s*\(/],
  ]
  for (const file of files) {
    for (const [label, pattern] of banned) {
      assert.doesNotMatch(file.text, pattern, `${label} found in ${file.relativePath}`)
    }
  }
})

test('OIDC uses public authorization code PKCE without secrets', () => {
  const oidc = files.find((file) => file.relativePath.endsWith('src/auth/oidc.ts'))
  assert.ok(oidc)
  assert.match(oidc.text, /response_type:\s*'code'/)
  assert.match(oidc.text, /disablePKCE:\s*false/)
  for (const file of files) {
    assert.doesNotMatch(
      file.text,
      /client[_-]?secret|VITE_[A-Z0-9_]*SECRET/i,
      `secret reference found in ${file.relativePath}`,
    )
  }
})

test('demo data and demo persistence stay out of the production entry path', () => {
  const main = files.find((file) => file.relativePath.endsWith('src/main.tsx'))
  const app = files.find((file) => file.relativePath.endsWith('src/App.tsx'))
  const config = files.find((file) => file.relativePath.endsWith('src/config.ts'))
  const demo = files.find((file) => file.relativePath.endsWith('src/demo/DemoApp.tsx'))
  assert.ok(main && app && config && demo)

  assert.match(main.text, /import\.meta\.env\.MODE === 'demo'/)
  assert.ok(
    main.text.indexOf("import.meta.env.MODE === 'demo'") <
      main.text.indexOf("import('./demo/DemoApp')"),
  )
  assert.doesNotMatch(app.text, /DemoApp|demo\/|DEMO_STORAGE_KEY|localStorage/)
  assert.doesNotMatch(config.text, /localStorage|DEMO_STORAGE_KEY/)
  assert.match(demo.text, /localStorage/)
  assert.match(demo.text, /DEMO_STORAGE_KEY/)

  const localStorageUsers = files
    .filter((file) => /localStorage/.test(file.text))
    .map((file) => file.relativePath)
  assert.deepEqual(localStorageUsers, ['src/demo/DemoApp.tsx'])
})

test('product domains are configured in one place', () => {
  const domainUsers = files
    .filter((file) => /https:\/\/[a-z.]*kasitek\.co\.za/.test(file.text))
    .map((file) => file.relativePath)
  assert.deepEqual(domainUsers, ['src/lib/config.ts'])
})
