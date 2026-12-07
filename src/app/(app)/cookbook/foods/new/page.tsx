import { redirect } from "next/navigation";
import { getCurrentMember } from "@/lib/supabase/server";
import AddFood from "./AddFood";

export default async function NewFoodPage() {
  const { member } = await getCurrentMember();
  if (!member) redirect("/onboarding");
  return <AddFood householdId={member.household_id} />;
}
