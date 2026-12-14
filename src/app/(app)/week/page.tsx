import { createClient, getCurrentMember } from "@/lib/supabase/server";
import { loadMealData } from "../cookbook/meals/loadMeals";
import WeekPlanner from "./WeekPlanner";

export default async function WeekPage({ searchParams }: { searchParams: Promise<{ add?: string }> }) {
  const { add } = await searchParams;
  const supabase = await createClient();
  const { member } = await getCurrentMember();
  const [data, slots, household] = await Promise.all([
    loadMealData(),
    supabase.from("meal_slots").select("id, name, position").order("position"),
    supabase.from("households").select("week_start_day, kcal_tolerance_pct, macro_tolerance_g").maybeSingle(),
  ]);
  if (slots.error) throw new Error(slots.error.message);
  return (
    <WeekPlanner
      {...data}
      addRecipeId={add ?? null}
      slots={(slots.data ?? []) as { id: string; name: string }[]}
      weekStartDay={Number(household.data?.week_start_day ?? 0)}
      householdId={member?.household_id ?? ""}
      tolerance={{
        kcalPct: Number(household.data?.kcal_tolerance_pct ?? 5),
        macroG: Number(household.data?.macro_tolerance_g ?? 10),
      }}
    />
  );
}
