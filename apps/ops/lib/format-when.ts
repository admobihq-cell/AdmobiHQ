/** "30 Dec 2026, 14:05" in Nairobi time, wherever the reader is. */
export const formatWhen = (at: Date) =>
  at.toLocaleString("en-KE", { timeZone: "Africa/Nairobi", dateStyle: "medium", timeStyle: "short" })
