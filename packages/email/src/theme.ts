export const emailColors = {
  canvas: "#F4F0EB",
  surface: "#FDFBF8",
  ink: "#2C2824",
  muted: "#5E5852",
  // Darkened from #8A837C (about 3.6:1 on the surface) so small text passes AA.
  faint: "#6F6860",
  border: "#DDD6CE",
  primary: "#A85432",
  primaryText: "#FDFBF8",
  heroInk: "#2C2824",
  success: "#1F5A2E",
  successBg: "#E3F0E5",
  warning: "#6E4204",
  warningBg: "#FBEBD0",
  danger: "#8C2A1C",
  dangerBg: "#F8E0DC",
  info: "#1F4A6B",
  infoBg: "#E1ECF5",
} as const

export type StatusTone = "success" | "warning" | "danger" | "info"

/** Georgia stays: web fonts are not available in most inboxes. */
export const emailFonts = {
  serif: 'Georgia, "Times New Roman", Times, serif',
  ui: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
} as const

type TypeStyle = { fontSize: string; lineHeight: string }

/** Nothing below 12px: labels and meta are the floor. */
export const emailType = {
  headline: { fontSize: "28px", lineHeight: "32px" },
  body: { fontSize: "16px", lineHeight: "26px" },
  secondary: { fontSize: "14px", lineHeight: "22px" },
  label: { fontSize: "12px", lineHeight: "16px" },
  meta: { fontSize: "12px", lineHeight: "18px" },
} as const satisfies Record<string, TypeStyle>

/** Long names and unbroken addresses must wrap inside the 560px card. */
const wrap = { overflowWrap: "anywhere" as const, wordBreak: "break-word" as const }

export const emailStyles = {
  main: {
    backgroundColor: emailColors.canvas,
    margin: 0,
    padding: "32px 16px",
    fontFamily: emailFonts.ui,
  },
  container: {
    margin: "0 auto",
    width: "100%",
    maxWidth: "560px",
  },
  header: {
    marginBottom: "20px",
    paddingBottom: "4px",
  },
  brand: {
    color: emailColors.primary,
    fontFamily: emailFonts.ui,
    fontSize: "13px",
    fontWeight: 600,
    letterSpacing: "0.14em",
    lineHeight: "16px",
    margin: 0,
    textTransform: "uppercase" as const,
  },
  content: {
    backgroundColor: emailColors.surface,
    border: `1px solid ${emailColors.border}`,
    borderRadius: "12px",
    padding: "0",
    overflow: "hidden" as const,
  },
  body: {
    padding: "24px 24px 8px",
  },
  cta: {
    padding: "0 24px 24px",
  },
  heading: {
    color: emailColors.ink,
    fontFamily: emailFonts.serif,
    fontSize: emailType.headline.fontSize,
    fontWeight: 400,
    letterSpacing: "-0.02em",
    lineHeight: emailType.headline.lineHeight,
    margin: "12px 0 14px",
    ...wrap,
  },
  paragraph: {
    color: emailColors.muted,
    fontFamily: emailFonts.ui,
    fontSize: emailType.body.fontSize,
    lineHeight: emailType.body.lineHeight,
    margin: "0 0 16px",
    ...wrap,
  },
  label: {
    color: emailColors.faint,
    fontFamily: emailFonts.ui,
    fontSize: emailType.label.fontSize,
    fontWeight: 600,
    lineHeight: emailType.label.lineHeight,
    margin: "0 0 6px",
  },
  value: {
    color: emailColors.ink,
    fontFamily: emailFonts.ui,
    fontSize: emailType.secondary.fontSize,
    lineHeight: emailType.secondary.lineHeight,
    margin: "0 0 18px",
    ...wrap,
  },
  list: {
    margin: "0 0 20px",
    padding: 0,
  },
  listItem: {
    color: emailColors.muted,
    fontFamily: emailFonts.ui,
    fontSize: emailType.secondary.fontSize,
    lineHeight: emailType.secondary.lineHeight,
    margin: "0 0 8px",
    paddingLeft: "14px",
    ...wrap,
  },
  buttonWrap: {
    margin: "8px 0 24px",
  },
  button: {
    backgroundColor: emailColors.primary,
    borderRadius: "8px",
    color: emailColors.primaryText,
    display: "block" as const,
    fontFamily: emailFonts.ui,
    fontSize: "15px",
    fontWeight: 600,
    lineHeight: "20px",
    padding: "13px 20px",
    textAlign: "center" as const,
    textDecoration: "none",
  },
  divider: {
    borderColor: emailColors.border,
    margin: "24px 0",
  },
  footer: {
    marginTop: "20px",
    paddingTop: "4px",
    textAlign: "center" as const,
  },
  footerText: {
    color: emailColors.faint,
    fontFamily: emailFonts.ui,
    fontSize: emailType.meta.fontSize,
    lineHeight: emailType.meta.lineHeight,
    margin: "0 0 6px",
  },
  link: {
    color: emailColors.primary,
    textDecoration: "underline",
  },
  meta: {
    color: emailColors.faint,
    fontFamily: emailFonts.ui,
    fontSize: emailType.meta.fontSize,
    lineHeight: emailType.meta.lineHeight,
    margin: 0,
  },
} as const

/** Public folder the hero images are served from (apps/web/public/email). */
export const EMAIL_IMAGE_BASE = "https://admobihq.com/email"
