import Link from "next/link";
import { notFound } from "next/navigation";
import { loadMealData } from "../loadMeals";
import MealView from "./MealView";

export default async function MealPage({ params }: { params: Promise<{ mealId: string }> }) {
  const { mealId } = await params;
  const { meals, sources, members, unitSystem } = await loadMealData();
  const meal = meals.find((m) => m.id === mealId);
  if (!meal) notFound();
  return (
    <section className="space-y-4">
      <Link href="/cookbook?tab=meals" className="text-sm text-brand">‹ Meals</Link>
      <MealView meal={meal} sources={sources} members={members} unitSystem={unitSystem} />
    </section>
  );
}
