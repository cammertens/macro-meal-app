import { createClient, getCurrentMember } from "@/lib/supabase/server";
import { loadMealData } from "../cookbook/meals/loadMeals";
import WeekPlanner from "./WeekPlanner";

export default async function WeekPage() {
  const supabase = await createClient();
  const { member } = await getCurrentMember();
  const [data, slots, household] = await Promise.all([
    loadMealData(),
    supabase.from("meal_slots").select("id, name, position").order("position"),
    supabase.from("households").select("week_start_day").maybeSingle(),
  ]);
  if (slots.error) throw new Error(slots.error.message);
  return (
    <WeekPlanner
      {...data}
      slots={(slots.data ?? []) as { id: string; name: string }[]}
      weekStartDay={Number(household.data?.week_start_day ?? 0)}
      householdId={member?.household_id ?? ""}
    />
  );
}
