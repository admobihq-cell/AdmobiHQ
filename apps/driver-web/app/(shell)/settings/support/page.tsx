import { SupportClient } from "./support-client"

export const metadata = { title: "Help & contact" }

export default async function SupportSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; subject?: string }>
}) {
  const { category, subject } = await searchParams
  return <SupportClient initialCategory={category} initialSubject={subject} />
}
