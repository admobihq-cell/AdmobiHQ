import { PersonView } from "@/components/users/person-view"

export default async function CustomerPersonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <PersonView key={id} type="customers" id={decodeURIComponent(id)} />
}
