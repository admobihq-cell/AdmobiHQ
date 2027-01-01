import { PersonView } from "@/components/users/person-view"

export default async function DriverPersonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <PersonView key={id} type="drivers" id={decodeURIComponent(id)} />
}
