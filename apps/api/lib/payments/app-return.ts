/** The advertiser app's own links (`scheme` in apps/customer-mobile/app.json). */
const APP_RETURN = "admobihq-app://payment-return"

/**
 * Where Paystack sends the payer back. The phone app asks for its own page with `?from=app`, because the website's
 * return page would open inside the app's browser, where nobody is signed in. Undefined is the website's page.
 */
export function checkoutCallback(req: Request): string | undefined {
  if (new URL(req.url).searchParams.get("from") !== "app") return undefined
  const origin = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "") || "https://api.admobihq.com"
  return `${origin}/v1/public/payment-return`
}

/** Anything that isn't one of our references is dropped, so the page can't be made to carry someone's text. */
export function appReturnLink(reference: string | null): string {
  return reference && /^[\w-]{1,64}$/.test(reference) ? `${APP_RETURN}?reference=${reference}` : APP_RETURN
}
