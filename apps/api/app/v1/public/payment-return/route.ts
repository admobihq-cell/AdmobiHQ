import { appReturnLink } from "@/lib/payments/app-return"

/**
 * Paystack sends phone payers here, since it only accepts a web address, and this opens the app. It says nothing about
 * the payment: the app checks that itself. The button matters: Chrome
 * only opens an app by itself within a few seconds of a tap, and an M-Pesa payment takes longer.
 */
export async function GET(req: Request) {
  const link = appReturnLink(new URL(req.url).searchParams.get("reference"))
  return new Response(
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Back to Admobi</title>
<style>
body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;padding:24px;box-sizing:border-box;text-align:center;font:16px/1.5 system-ui,sans-serif;background:#FAF9F7;color:#1C1A17}
p{margin:0}
a{display:block;padding:16px 28px;border-radius:12px;background:#1C1A17;color:#FAF9F7;font-weight:600;text-decoration:none}
</style>
</head>
<body>
<p>Go back to the Admobi app to see your payment.</p>
<a href="${link}">Back to Admobi</a>
<script>location.replace(${JSON.stringify(link)})</script>
</body>
</html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  )
}
