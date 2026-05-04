import { SearchDashboard } from "@/components/SearchDashboard";

export const dynamic = "force-dynamic";

export default async function SearchDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <SearchDashboard searchId={id} />;
}
