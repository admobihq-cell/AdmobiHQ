/**
 * Renders every email fixture to `.email-previews/<name>.html` plus an
 * `index.html` that shows each one at phone (375px) and laptop (640px) width.
 *
 *   npm run email:preview -w api
 */
import { mkdir, rm, writeFile } from "node:fs/promises"
import path from "node:path"

import { emailFixtures } from "@/lib/email/fixtures"
import { renderTemplate } from "@/lib/email/render-template"

const outDir = path.join(process.cwd(), ".email-previews")

function indexPage(names: string[]): string {
  const frames = names
    .map(
      (name) => `
  <section>
    <h2>${name}</h2>
    <div class="row">
      <iframe title="${name} at 375px" src="${name}.html" width="375" height="760"></iframe>
      <iframe title="${name} at 640px" src="${name}.html" width="640" height="760"></iframe>
    </div>
  </section>`,
    )
    .join("\n")
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Email previews</title>
<style>
  body{font-family:system-ui,sans-serif;margin:24px;background:#eee;color:#222}
  h2{font-size:16px;margin:28px 0 8px}
  .row{display:flex;gap:20px;align-items:flex-start;overflow-x:auto}
  iframe{border:1px solid #bbb;background:#fff;flex:none}
</style></head><body><h1>Email previews</h1>${frames}</body></html>`
}

async function main() {
  await rm(outDir, { recursive: true, force: true })
  await mkdir(outDir, { recursive: true })
  const names = Object.keys(emailFixtures)
  for (const name of names) {
    const { component, props } = emailFixtures[name]!
    await writeFile(path.join(outDir, `${name}.html`), await renderTemplate(component, props))
  }
  await writeFile(path.join(outDir, "index.html"), indexPage(names))
  console.log(`Wrote ${names.length} previews to ${outDir}`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
