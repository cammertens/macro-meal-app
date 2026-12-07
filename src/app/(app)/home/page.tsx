import { getCurrentMember } from "@/lib/supabase/server";
import Placeholder from "@/components/Placeholder";

export default async function HomePage() {
  const { member } = await getCurrentMember();
  return (
    <Placeholder title={`Hi, ${member?.display_name ?? ""}`} phase="phase 3: today's macros, net calories, meal cards and quick workout log" />
  );
}
