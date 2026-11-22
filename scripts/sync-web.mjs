import { gzipSync } from 'node:zlib'
import { cp, mkdir, rm, readdir, readFile, writeFile } from 'node:fs/promises'
const root = new URL('../', import.meta.url)
const target = new URL('backend/internal/webui/dist/', root)
await mkdir(new URL('.build/', root), { recursive: true })
await rm(target, { recursive: true, force: true })
await cp(new URL('web/dist/', root), target, { recursive: true })

for (const name of await readdir(new URL('assets/', target))) {
  if (/\.(js|css)$/.test(name)) {
    const file = new URL('assets/' + name, target)
    await writeFile(
      new URL('assets/' + name + '.gz', target),
      gzipSync(await readFile(file), { level: 9 }),
    )
  }
}
