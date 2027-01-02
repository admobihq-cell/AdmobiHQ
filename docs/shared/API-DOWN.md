# When Admobi can't be reached

What the three phone apps do while our API is down, or the phone has no connection. The websites don't do this yet.

| What you see | When |
|---|---|
| A thin dark bar on top, "Admobi is down right now. Reconnecting…" | The API answers with a failure. "Can't reach Admobi" means nothing answered at all |
| Your figures, with "Updated 10 min ago · Reconnecting…" | They were loaded in the last 24 hours. The age shows on Home, Wallet, Earnings, and the ops Overview, Money and SOS list |
| "We can't reach Admobi right now", with Try again | Nothing is saved for that screen. Never the friendly empty state, which would say there is nothing there |
| A greyed button | It sends something, and the API is down. A tap says "Nothing was sent", and what you typed stays. With no connection buttons aren't greyed: they try, and say so if it fails |

**Every tab stays open to tap.** Only the buttons that send something are greyed. The app goes back to normal by itself: it checks after 5 seconds, then less and less often, up to about every 2 minutes. Try again checks at once.

**SOS is never greyed.** A driver's SOS always tries to send, and if it can't, the app says so and offers to call 999.
In the ops app the SOS list says that new reports won't show, and how old the list is.

**The ops app remembers your role**, so its tabs stay as they were. Right after a first install there is no role to
remember: it shows the five main tabs, each with the message above, and changes them to the person's own once the API answers.

## In the code

- `packages/ops-contracts/src/service-status.ts` decides whether the API is up. One failed request isn't "down": it
  triggers a check of `/v1/health`, and only that check decides. It then retries with a growing wait. `/v1/health`
  doesn't read the database, so a database outage alone shows failed cards without the bar.
- Send requests through `watchedFetch`, or a failure goes unnoticed.
- `packages/ops-contracts/src/saved-queries.ts` decides what stays saved on the phone. A failed refresh keeps the last
  figures. A refusal (403, 404), `gcTime: 0` and `meta: { persist: false }` don't keep them.
- `packages/mobile-ui`: `ServiceBanner` wraps each app. `SavedNote` writes the age. `LoadError` turns into the calm
  message during an outage; pass `saved` when older data is still on screen, and `note` for what must still be said,
  such as "Your money is safe." Add `sends` to a `Button` or `IconButton` that needs the API, never to one for SOS.
