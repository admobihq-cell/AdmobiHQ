# Hiding amounts

Every app and website has an eye that hides money, for when someone is looking over your shoulder. One tap turns every
amount into `KES ••••` across the whole app: balances, lists, charts, their tables and their notes. The choice stays on
that device, and nothing is sent to the server.

| Where | The eye |
|---|---|
| Advertiser, driver and ops websites | Top bar, beside the theme button, on every page |
| Advertiser and driver phone apps | Beside the big amount: Home, Wallet, Earnings |
| Ops phone app | Beside the period on Overview (for people who can see finances), and beside the big amount on Money |

**What stays visible.** An amount being typed or approved is never hidden, because nobody should confirm a payment they
can't see: top-ups, refunds, payout runs, recording a payment, invoices and quotes being written or accepted, the
campaign wizard, and the public booking page.

**IDs and account numbers** work separately: National ID, KRA PIN, bank account and M-Pesa numbers show their last four
digits until you press the eye beside them. Files you download always hold the full figures.

## In the code

- `packages/ops-contracts/src/private-amounts.ts`: `hideAmounts(text)` swaps the amounts in a sentence for dots, and
  `lastFour(value)` shortens an account number.
- Websites: `packages/ui/src/components/private-amounts.tsx`. The shared tiles, tables and charts already hide money.
  Wrap any other amount in `<Money>`. Use `useCompactMoney()` as the formatter when a chart writes money without "KES",
  and put "KES" in the column header of a chart's table, which is how the table knows to hide it.
- Phones: `packages/mobile-ui/src/private-amounts.tsx`. `Text` hides any "KES 1,200" by itself. For an amount written
  without "KES", use `hideAll` from `useHideAmounts()`. Put `<ShowAmounts>` (or `showAmounts` on a `Sheet`) round a
  screen where an amount is approved. `SecretRow` shows an account number's last four digits.
