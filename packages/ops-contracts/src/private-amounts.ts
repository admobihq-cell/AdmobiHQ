/** What stands in for a number somebody has hidden. Always the same length, so it says nothing about the size. */
export const HIDDEN = "••••"

const NUMBER = String.raw`[-−]?\d[\d,]*(?:\.\d+)?[kKMB]?`
const AMOUNTS = new RegExp(String.raw`(?:[-−+]|− )?(KES\s?|\$)${NUMBER}(?:\s?[–-]\s?(?:KES\s?|\$)?${NUMBER})?(?![\d\w])`, "g")

/** "KES 1,200 held for 3 campaigns" -> "KES •••• held for 3 campaigns". Only money goes: other numbers stay. */
export const hideAmounts = (text: string) => text.replace(AMOUNTS, (_, unit: string) => `${unit}${HIDDEN}`)

/** "•••• 5678": enough to recognise an account, phone or ID number without showing it to whoever is looking over. */
export const lastFour = (value: string) => (value.trim().length > 4 ? `${HIDDEN} ${value.trim().slice(-4)}` : HIDDEN)
