import { notFound } from "next/navigation";
import { loadMealData } from "../../loadMeals";
import MealEditor from "../../MealEditor";

export default async function EditMealPage({ params }: { params: Promise<{ mealId: string }> }) {
  const { mealId } = await params;
  const { meals, sources, members } = await loadMealData();
  const meal = meals.find((m) => m.id === mealId);
  if (!meal) notFound();
  return <MealEditor meal={meal} sources={sources} members={members} />;
}
