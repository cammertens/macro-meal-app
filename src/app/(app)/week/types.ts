export interface Entry {
  id: string;
  member_id: string;
  plan_date: string;
  slot_id: string;
  recipe_id: string | null;
  food_id: string | null;
  servings: number | string | null;
  quantity_grams: number | string | null;
  eaten_at: string | null;
  skipped_at: string | null;
  eaten_kcal: number | string | null;
  eaten_protein_g: number | string | null;
  eaten_fat_g: number | string | null;
  eaten_carbs_g: number | string | null;
  saved_meal_id: string | null;
  group_id: string | null;
  part_mode: string | null;
  portion: number | string | null;
  daily_item_id: string | null;
  from_recipe_id: string | null; // set on ingredients of an edited recipe
}

export interface DailyItem {
  id: string;
  member_id: string;
  slot_id: string;
  saved_meal_id: string | null;
  recipe_id: string | null;
  food_id: string | null;
  servings: number | string | null;
  quantity_grams: number | string | null;
}

export interface Slot {
  id: string;
  name: string;
}
