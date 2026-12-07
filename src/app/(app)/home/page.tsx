import { createClient, getCurrentMember } from "@/lib/supabase/server";
import { loadMealData } from "../cookbook/meals/loadMeals";
import Dashboard from "./Dashboard";

export default async function HomePage() {
  const supabase = await createClient();
  const { member } = await getCurrentMember();
  const [data, slots, household] = await Promise.all([
    loadMealData(),
    supabase.from("meal_slots").select("id, name, position").order("position"),
    supabase.from("households").select("week_start_day").maybeSingle(),
  ]);
  if (slots.error) throw new Error(slots.error.message);
  return (
    <Dashboard
      meals={data.meals}
      sources={data.sources}
      members={data.members}
      slots={(slots.data ?? []) as { id: string; name: string }[]}
      weekStartDay={Number(household.data?.week_start_day ?? 0)}
      meId={member?.id ?? ""}
      unitSystem={data.unitSystem}
      householdId={member?.household_id ?? ""}
    />
  );
}
