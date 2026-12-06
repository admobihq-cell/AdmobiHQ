/**
 * Sends every standard email fixture (not the worst-case ones) to one inbox so
 * you can see each design in a real mail client. Subjects start with
 * "[Preview]" and the content is fixture data, never real customer data.
 *
 *   npm run email:send-previews -w api -- you@example.com
 *
 * Needs `resend_api_key` in apps/api/.env.local.
 */
import { emailFixtures } from "@/lib/email/fixtures"
import { renderTemplate } from "@/lib/email/render-template"
import { sendEmail } from "@/lib/email/send-email"

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function main() {
  const to = process.argv[2]?.trim()
  if (!to || !to.includes("@")) {
    console.error("Usage: npm run email:send-previews -w api -- you@example.com")
    process.exit(1)
  }

  const names = Object.keys(emailFixtures).filter((name) => !name.endsWith(".worst-case"))
  let sent = 0
  for (const name of names) {
    const { component, props } = emailFixtures[name]!
    const html = await renderTemplate(component, props)
    await sendEmail(to, `[Preview] ${name}`, html)
    sent += 1
    await sleep(700) // Resend allows 2 requests a second.
  }
  console.log(`Sent ${sent} previews to ${to}`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
