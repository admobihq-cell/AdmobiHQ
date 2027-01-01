/** An address on the advertiser site. */
export const appUrl = (path: string) => `${(process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://app.admobihq.com").replace(/\/$/, "")}${path}`
