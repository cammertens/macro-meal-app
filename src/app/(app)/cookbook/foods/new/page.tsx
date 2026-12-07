import { redirect } from "next/navigation";
import { getCurrentMember } from "@/lib/supabase/server";
import AddFood from "./AddFood";

// returnTo: set when the recipe editor sends you here to add a missing
// ingredient; after saving you go back to the recipe with the new food.
const RETURN_OK = /^\/cookbook\/(recipes\/(new|import|[0-9a-f-]{36}\/edit)|import)$/i;

export default async function NewFoodPage({ searchParams }: { searchParams: Promise<{ returnTo?: string }> }) {
  const { member } = await getCurrentMember();
  if (!member) redirect("/onboarding");
  const { returnTo } = await searchParams;
  return <AddFood householdId={member.household_id} returnTo={returnTo && RETURN_OK.test(returnTo) ? returnTo : null} />;
}
