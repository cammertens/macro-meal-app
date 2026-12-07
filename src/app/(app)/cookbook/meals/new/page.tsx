import { loadMealData } from "../loadMeals";
import MealEditor from "../MealEditor";

export default async function NewMealPage() {
  const { sources, members } = await loadMealData();
  return <MealEditor meal={null} sources={sources} members={members} />;
}
