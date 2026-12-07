// One-time import of the household's "Saved meals" sheet (2025 Meal and
// Workout Plans, tab 2). Transcribed by hand: batch lists where the sheet
// has them, otherwise one recipe per person's plate ("(Cam)" / "(Karla)").
//
// NO nutrition numbers live here. Each ingredient points at a food key; the
// import screen matches each key to a USDA food the user picks (or one of
// their own foods). `check` marks amounts the sheet didn't state clearly.
// Delete this file and /cookbook/import once the import is done.

export type SeedUnit = "g" | "oz" | "lb" | "cup" | "tbsp" | "tsp" | "ml" | "each";

export interface SeedIngredient {
  f: string;            // key into SEED_FOODS
  amt: number | null;   // null = sheet gave no usable amount; user fills in
  unit: SeedUnit;
  each?: string;        // for unit "each": regex for the food's serving ("large", "slice")
  text: string;         // what the sheet said
  check?: string;       // why to double-check this line
}

export interface SeedRecipe {
  title: string;
  servings: number;
  servingLabel?: string;
  url?: string;
  cuisine?: string;
  tags: string[];
  steps?: string[];
  ings: SeedIngredient[];
}

export interface SeedFood {
  name: string;       // how the import list shows it
  q: string;          // USDA search words
  branded?: boolean;  // search store brands instead of basic foods
}

export const SEED_FOODS: Record<string, SeedFood> = {
  // ---- proteins ----
  chicken: { name: "Chicken breast, raw", q: "chicken breast meat only raw" },
  "ground-chicken": { name: "Ground chicken (98% lean), raw", q: "ground chicken breast", branded: true },
  "ground-beef": { name: "Ground beef (88–90% lean), raw", q: "beef ground 90% lean raw" },
  "ground-turkey": { name: "Ground turkey (93% lean), raw", q: "turkey ground 93% lean raw" },
  "top-round": { name: "Beef top round (London broil), raw", q: "beef top round raw" },
  "skirt-steak": { name: "Skirt steak, raw", q: "beef skirt steak raw" },
  "eye-round": { name: "Beef eye of round (jerky), raw", q: "beef eye of round raw" },
  "pork-shoulder": { name: "Pork shoulder, raw", q: "pork shoulder raw" },
  shrimp: { name: "Shrimp, raw", q: "shrimp raw" },
  "ahi-tuna": { name: "Ahi tuna (poke), raw", q: "tuna yellowfin raw" },
  "canned-tuna": { name: "Tuna, canned in water", q: "tuna light canned in water" },
  tilapia: { name: "Tilapia / white fish, raw", q: "tilapia raw" },
  mahi: { name: "Mahi mahi, raw", q: "mahimahi raw" },
  "imitation-crab": { name: "Imitation crab", q: "surimi" },
  crab: { name: "Crab meat", q: "crab blue canned" },
  egg: { name: "Egg", q: "egg whole raw" },
  "egg-white": { name: "Egg white", q: "egg white raw" },
  "chicken-katsu": { name: "Costco chicken katsu", q: "chicken katsu", branded: true },
  "tikka-masala": { name: "Costco chicken tikka masala", q: "chicken tikka masala", branded: true },

  // ---- grains, breads, noodles ----
  rice: { name: "White rice, dry", q: "rice white long grain raw" },
  "brown-rice-cooked": { name: "Brown rice, cooked", q: "rice brown cooked" },
  pasta: { name: "Pasta (penne/linguine), dry", q: "pasta dry enriched" },
  "egg-noodles": { name: "Egg noodles, dry", q: "noodles egg dry" },
  "rice-noodles": { name: "Rice noodles, dry", q: "rice noodles dry" },
  "low-carb-noodles": { name: "Low-carb noodles (pack)", q: "shirataki noodles", branded: true },
  tortellini: { name: "Cheese tortellini", q: "cheese tortellini", branded: true },
  "flour-tortilla": { name: "Flour tortilla", q: "tortillas flour" },
  "corn-tortilla": { name: "Corn tortilla", q: "tortillas corn" },
  "taco-shells": { name: "Taco shells", q: "taco shells baked" },
  tostadas: { name: "Tostadas", q: "tostadas", branded: true },
  bun: { name: "Hamburger bun", q: "rolls hamburger" },
  bolillo: { name: "Bolillo roll", q: "rolls french" },
  bread: { name: "Bread (sandwich slice)", q: "bread whole wheat" },
  pita: { name: "Pita bread", q: "pita white" },
  naan: { name: "Naan bread", q: "naan", branded: true },
  "naan-dippers": { name: "Naan dippers", q: "naan dippers", branded: true },
  "bread-crumbs": { name: "Bread crumbs", q: "bread crumbs dry plain" },
  panko: { name: "Panko", q: "panko bread crumbs", branded: true },
  "corn-flakes": { name: "Corn flakes", q: "corn flakes cereal" },
  "rice-cakes": { name: "Cheddar rice cakes", q: "cheddar rice cakes", branded: true },
  flour: { name: "All-purpose flour", q: "wheat flour white all-purpose" },
  cornstarch: { name: "Cornstarch", q: "cornstarch" },
  "sun-chips": { name: "Sun Chips", q: "sunchips original", branded: true },
  "frozen-fries": { name: "Frozen fries", q: "potatoes french fried frozen" },
  potatoes: { name: "Potatoes", q: "potatoes raw skin" },

  // ---- dairy ----
  "cheddar-lf": { name: "Reduced-fat cheddar", q: "cheese cheddar reduced fat" },
  mozzarella: { name: "Mozzarella, part-skim", q: "cheese mozzarella part skim" },
  "fresh-mozz": { name: "Fresh mozzarella", q: "cheese mozzarella whole milk" },
  "string-cheese": { name: "String cheese", q: "mozzarella string cheese light", branded: true },
  parmesan: { name: "Parmesan", q: "cheese parmesan grated" },
  provolone: { name: "Provolone", q: "cheese provolone" },
  "ff-cheese": { name: "Fat-free shredded cheese", q: "fat free shredded cheese", branded: true },
  "cream-cheese-light": { name: "Light cream cheese", q: "cream cheese low fat" },
  "heavy-cream": { name: "Heavy cream", q: "cream heavy whipping" },
  milk: { name: "Whole milk", q: "milk whole 3.25%" },
  butter: { name: "Butter", q: "butter salted" },
  "light-butter": { name: "Light butter", q: "butter light stick with salt" },
  "greek-yogurt": { name: "Greek yogurt, nonfat plain", q: "yogurt greek plain nonfat" },
  "sour-cream-light": { name: "Light sour cream", q: "sour cream light" },

  // ---- sauces, condiments, oils ----
  mayo: { name: "Mayonnaise", q: "mayonnaise" },
  ketchup: { name: "Ketchup", q: "ketchup" },
  "soy-sauce": { name: "Soy sauce", q: "soy sauce" },
  mirin: { name: "Mirin", q: "mirin", branded: true },
  "fish-sauce": { name: "Fish sauce", q: "fish sauce" },
  hoisin: { name: "Hoisin sauce", q: "hoisin sauce" },
  "oyster-sauce": { name: "Oyster sauce", q: "oyster sauce" },
  gochujang: { name: "Gochujang", q: "gochujang", branded: true },
  sriracha: { name: "Sriracha", q: "sriracha", branded: true },
  "eel-sauce": { name: "Eel sauce", q: "eel sauce", branded: true },
  ponzu: { name: "Ponzu", q: "ponzu", branded: true },
  worcestershire: { name: "Worcestershire sauce", q: "worcestershire sauce" },
  "sweet-chili": { name: "Sweet chili sauce", q: "sweet chili sauce", branded: true },
  "chili-garlic": { name: "Chili garlic sauce", q: "chili garlic sauce", branded: true },
  "chipotle-adobo": { name: "Chipotle peppers in adobo", q: "chipotle peppers in adobo sauce", branded: true },
  "chipotle-salsa": { name: "Chipotle salsa / paste", q: "chipotle salsa", branded: true },
  "chipotle-sauce": { name: "Chipotle sauce (dressing)", q: "chipotle sauce", branded: true },
  ranch: { name: "Light ranch dressing", q: "salad dressing ranch reduced fat" },
  "ranch-seasoning": { name: "Ranch seasoning mix", q: "ranch seasoning mix", branded: true },
  "chicken-sandwich-sauce": { name: "Chicken sandwich sauce", q: "chicken sauce", branded: true },
  "huli-huli": { name: "Huli huli sauce", q: "huli huli sauce", branded: true },
  marinara: { name: "Arrabbiata / marinara sauce", q: "arrabbiata sauce", branded: true },
  "green-salsa": { name: "Green salsa (salsa verde)", q: "salsa verde", branded: true },
  "tomato-paste": { name: "Tomato paste", q: "tomato paste canned" },
  "peanut-butter": { name: "Peanut butter", q: "peanut butter smooth" },
  "ginger-dressing": { name: "Ginger dressing", q: "ginger dressing", branded: true },
  furikake: { name: "Furikake", q: "furikake", branded: true },
  "honey-mustard": { name: "Honey mustard", q: "honey mustard", branded: true },
  "sesame-oil": { name: "Sesame oil", q: "oil sesame" },
  "olive-oil": { name: "Olive oil", q: "oil olive" },
  "veg-oil": { name: "Vegetable oil", q: "oil vegetable canola" },
  "rice-vinegar": { name: "Rice vinegar", q: "rice vinegar", branded: true },
  "white-vinegar": { name: "White vinegar", q: "vinegar distilled" },
  "red-wine-vinegar": { name: "Red wine vinegar", q: "vinegar red wine" },
  "brown-sugar": { name: "Brown sugar", q: "sugars brown" },
  sugar: { name: "Sugar", q: "sugars granulated" },
  honey: { name: "Honey", q: "honey" },
  "red-wine": { name: "Red wine", q: "wine table red" },
  "chicken-broth": { name: "Chicken broth", q: "soup chicken broth" },
  "pho-broth": { name: "Pho broth", q: "pho broth", branded: true },
  clamato: { name: "Clamato", q: "clamato", branded: true },

  // ---- produce ----
  garlic: { name: "Garlic", q: "garlic raw" },
  ginger: { name: "Fresh ginger", q: "ginger root raw" },
  onion: { name: "Onion", q: "onions raw" },
  "red-onion": { name: "Red onion", q: "onions red raw" },
  "green-onion": { name: "Green onion", q: "onions spring or scallions raw" },
  carrot: { name: "Carrots", q: "carrots raw" },
  celery: { name: "Celery", q: "celery raw" },
  cucumber: { name: "Cucumber", q: "cucumber with peel raw" },
  lettuce: { name: "Lettuce", q: "lettuce romaine raw" },
  tomato: { name: "Tomato", q: "tomatoes red ripe raw" },
  spinach: { name: "Spinach", q: "spinach raw" },
  basil: { name: "Fresh basil", q: "basil fresh" },
  parsley: { name: "Fresh parsley", q: "parsley fresh" },
  cilantro: { name: "Cilantro", q: "coriander leaves raw" },
  broccoli: { name: "Broccoli", q: "broccoli raw" },
  peas: { name: "Green peas, frozen", q: "peas green frozen" },
  corn: { name: "Sweet corn, frozen", q: "corn sweet yellow frozen" },
  edamame: { name: "Edamame", q: "edamame frozen" },
  "green-beans": { name: "Green beans", q: "beans snap green raw" },
  "bell-pepper": { name: "Red bell pepper", q: "peppers sweet red raw" },
  habanero: { name: "Habanero pepper", q: "peppers hot chili red raw" },
  fresno: { name: "Fresno chili", q: "peppers hot chili red raw" },
  daikon: { name: "Daikon", q: "radishes oriental raw" },
  "water-chestnuts": { name: "Water chestnuts, canned", q: "water chestnuts chinese canned" },
  "sun-dried-tomatoes": { name: "Sun-dried tomatoes", q: "tomatoes sun-dried packed in oil" },
  "asian-pear": { name: "Asian pear", q: "pears asian raw" },
  apple: { name: "Apple", q: "apples raw with skin" },
  pineapple: { name: "Pineapple", q: "pineapple raw" },
  "pineapple-juice": { name: "Pineapple juice", q: "pineapple juice canned" },
  "orange-juice": { name: "Orange juice", q: "orange juice raw" },
  lime: { name: "Lime", q: "limes raw" },
  "lime-juice": { name: "Lime juice", q: "lime juice raw" },
  lemon: { name: "Lemon", q: "lemons raw without peel" },
  "lemon-juice": { name: "Lemon juice", q: "lemon juice raw" },
  peanuts: { name: "Peanuts", q: "peanuts dry roasted" },
  cashews: { name: "Cashews", q: "nuts cashew raw" },

  // ---- spices ----
  salt: { name: "Salt", q: "salt table" },
  "black-pepper": { name: "Black pepper", q: "spices pepper black" },
  cumin: { name: "Cumin", q: "spices cumin seed" },
  paprika: { name: "Paprika", q: "spices paprika" },
  "garlic-powder": { name: "Garlic powder", q: "spices garlic powder" },
  "onion-powder": { name: "Onion powder", q: "spices onion powder" },
  oregano: { name: "Oregano, dried", q: "spices oregano dried" },
  "chili-flakes": { name: "Red pepper flakes", q: "spices pepper red or cayenne" },
  turmeric: { name: "Turmeric", q: "spices turmeric ground" },
  "five-spice": { name: "Chinese five spice", q: "chinese five spice", branded: true },
  coriander: { name: "Ground coriander", q: "spices coriander seed" },
  "italian-seasoning": { name: "Italian seasoning", q: "italian seasoning", branded: true },
  "garam-masala": { name: "Garam masala", q: "garam masala", branded: true },
  "curry-powder": { name: "Curry powder", q: "spices curry powder" },
  "basil-dried": { name: "Basil, dried", q: "spices basil dried" },
  "ginger-ground": { name: "Ground ginger", q: "spices ginger ground" },
  "sesame-seeds": { name: "Sesame seeds", q: "seeds sesame seeds whole dried" },
  "seasoning-salt": { name: "Johnny's seasoning salt", q: "johnny's seasoning salt", branded: true },
};

// ---------------------------------------------------------------------
// helpers to keep the list short
// ---------------------------------------------------------------------
const I = (f: string, amt: number | null, unit: SeedUnit, text: string, check?: string): SeedIngredient =>
  check ? { f, amt, unit, text, check } : { f, amt, unit, text };
const E = (f: string, amt: number | null, each: string, text: string, check?: string): SeedIngredient =>
  check ? { f, amt, unit: "each", each, text, check } : { f, amt, unit: "each", each, text };
const NO_AMT = "Sheet has no amount";

// Shared plate pieces
const RICE_QUARTER = I("rice", 0.25, "cup", "Rice, 1/4 cup (dry)", "Sheet's 160 kcal matches 1/4 cup dry rice");
const CHICKEN = (oz: number) => I("chicken", oz, "oz", `Chicken (raw), ${oz} oz`);

export const SEED_RECIPES: SeedRecipe[] = [
  // ===================== batch recipes (sheet has full ingredient lists) =====================
  {
    title: "Spicy Chipotle Chicken Pasta",
    servings: 4,
    url: "https://jalalsamfit.supersetapp.com/the-meal-prep-cookbook-15980/creamy-spicy-chipotle-chicken-pasta-533-calories-166608",
    cuisine: "mexican",
    tags: ["dinner", "meal prep"],
    steps: [
      "Marinate the chicken first.",
      "Cook the pasta.",
      "Blend the milk, cream cheese, parmesan, chipotle paste, chili flakes, garlic, salt and pasta water.",
      "Cook the chicken.",
      "Add the pasta, then the sauce.",
    ],
    ings: [
      I("chicken", 700, "g", "700 g chicken breast", "Your plate list used 108.75 g each (435 g total); the batch says 700 g"),
      I("chipotle-salsa", 130, "g", "80 g + 50 g chipotle paste/salsa"),
      I("honey", 25, "g", "25 g honey"),
      E("lime", 1, "lime|fruit", "1 whole lime"),
      I("salt", 1.5, "tsp", "1.5 tsp salt (marinade)"),
      I("cumin", null, "tsp", "cumin (marinade)", NO_AMT),
      I("paprika", null, "tsp", "paprika (marinade)", NO_AMT),
      I("pasta", 224, "g", "4 servings penne pasta", "4 × 56 g dry (your 210-kcal serving)"),
      I("milk", 300, "ml", "300 ml milk"),
      I("cream-cheese-light", 160, "g", "160 g light cream cheese"),
      I("parmesan", 40, "g", "40 g grated parmesan"),
      I("chili-flakes", null, "tsp", "sprinkle chili flakes", NO_AMT),
      I("salt", 1, "tsp", "1 tsp salt (sauce)"),
      E("garlic", null, "clove", "garlic", NO_AMT),
    ],
  },
  {
    title: "Honey Chipotle Chicken",
    servings: 4,
    cuisine: "mexican",
    tags: ["dinner", "meal prep"],
    steps: [
      "Cook the rice the day before.",
      "Season the chicken and mix until the color changes.",
      "Place on a baking sheet and bake at 400°F for 20–23 min.",
      "Blend the chipotle sauce ingredients.",
      "Rice: cook the onion with the seasonings for a few minutes, then stir in the rice, cilantro and lime juice.",
    ],
    ings: [
      I("chicken", 800, "g", "800 g raw chicken"),
      I("salt", 1.25, "tsp", "1.25 tsp salt"),
      I("oregano", 1.25, "tsp", "1.25 tsp oregano"),
      I("garlic-powder", 1.25, "tsp", "1.25 tsp garlic powder"),
      I("paprika", 1.25, "tsp", "1.25 tsp paprika"),
      I("cumin", 1.25, "tsp", "1.25 tsp cumin"),
      I("chipotle-adobo", 50, "g", "50 g chipotle peppers in adobo"),
      I("honey", 40, "g", "40 g honey"),
      E("lime", 0.5, "lime|fruit", "1/2 lime squeezed"),
      I("onion", null, "oz", "a little white onion, finely chopped", NO_AMT),
      I("salt", 0.75, "tsp", "3/4 tsp salt (rice)"),
      I("turmeric", 0.75, "tsp", "3/4 tsp turmeric"),
      I("garlic-powder", 0.625, "tsp", "5/8 tsp garlic powder (rice)"),
      I("paprika", 0.625, "tsp", "5/8 tsp paprika (rice)"),
      I("cumin", 0.375, "tsp", "3/8 tsp cumin (rice)"),
      I("rice", 220, "g", "220 g raw rice"),
      I("cilantro", null, "g", "chopped cilantro", NO_AMT),
      E("lime", 0.75, "lime|fruit", "3/4 lime squeezed (rice)"),
      I("greek-yogurt", 100, "g", "100 g nonfat yogurt (sauce)"),
      I("chipotle-adobo", 25, "g", "20–30 g chipotle peppers in adobo (sauce)"),
      I("pineapple", 50, "g", "50 g pineapple chunks"),
      I("salt", 0.5, "tsp", "1/2 tsp salt (sauce)"),
      I("garlic-powder", 0.5, "tsp", "1/2 tsp garlic powder (sauce)"),
      I("onion-powder", 0.5, "tsp", "1/2 tsp onion powder (sauce)"),
    ],
  },
  {
    title: "Pesto Chicken Pasta",
    servings: 4,
    url: "https://jalalsamfit.supersetapp.com/jalals-cookbook-364/high-protein-pesto-pasta-548-calories-121060",
    cuisine: "italian",
    tags: ["dinner", "meal prep"],
    steps: [
      "Cook the pasta.",
      "Season the chicken (garlic powder, paprika, dried basil, salt, pepper).",
      "In a blender add spinach, basil, olive oil, garlic, cream cheese, parmesan, cashews, salt, pepper, lemon juice and pasta water. Blend until completely smooth.",
      "Cook the chicken.",
      "Combine pasta, sauce and chicken. Garnish with parmesan, basil and chili flakes.",
    ],
    ings: [
      I("chicken", 600, "g", "2 large chicken breasts (~600 g raw)"),
      I("pasta", 224, "g", "pasta", "Your plate's 200-kcal pasta is ~56 g dry; ×4"),
      I("spinach", 2, "cup", "2 cup spinach"),
      I("basil", null, "g", "handful fresh basil", NO_AMT),
      I("olive-oil", 2, "tsp", "2 tsp olive oil"),
      E("garlic", 7, "clove", "6–8 garlic cloves"),
      I("salt", 1, "tsp", "2 tsp salt & pepper", "Split as 1 tsp each"),
      I("black-pepper", 1, "tsp", "2 tsp salt & pepper", "Split as 1 tsp each"),
      I("parmesan", 45, "g", "40–50 g grated parmesan"),
      I("cream-cheese-light", 160, "g", "160 g light cream cheese"),
      I("cashews", 30, "g", "30 g cashew nuts"),
      E("lemon", 2, "lemon|fruit", "2 lemon juice"),
      I("garlic-powder", null, "tsp", "garlic powder (chicken)", NO_AMT),
      I("paprika", null, "tsp", "paprika (chicken)", NO_AMT),
      I("basil-dried", null, "tsp", "dried basil (chicken)", NO_AMT),
    ],
  },
  {
    title: "Spicy Beef Noodles",
    servings: 4,
    cuisine: "chinese",
    tags: ["dinner", "meal prep"],
    ings: [
      I("ground-beef", 800, "g", "800 g lean beef mince"),
      I("light-butter", 20, "g", "20 g light butter for cooking"),
      E("garlic", null, "clove", "1 tbsp chopped garlic", "Enter as cloves or grams"),
      I("ginger", 1, "tbsp", "1 tbsp chopped ginger"),
      E("onion", 0.5, "medium|onion", "1/2 onion, diced small"),
      E("bell-pepper", 1, "medium|pepper", "1 medium red bell pepper, sliced"),
      I("egg-noodles", 220, "g", "220 g medium egg noodles (dry)"),
      I("soy-sauce", 70, "ml", "50 ml light soy + 20 ml dark soy"),
      I("honey", 30, "g", "30 g honey"),
      I("sweet-chili", 35, "g", "35 g sweet chilli sauce"),
      I("rice-vinegar", 25, "g", "25 g rice vinegar"),
      I("chili-garlic", 60, "g", "60 g chilli garlic paste"),
      I("chili-flakes", 1, "tsp", "1 tsp red pepper flakes"),
      I("sesame-seeds", 1, "tsp", "1 tsp sesame seeds"),
    ],
  },
  {
    title: "Creamy Beef Pasta",
    servings: 4,
    url: "https://jalalsamfit.supersetapp.com/jalals-cookbook-364/high-protein-creamy-beef-pasta-478-calories-115763",
    cuisine: "italian",
    tags: ["dinner", "meal prep"],
    ings: [
      I("ground-beef", 1, "lb", "1 lb 90% lean ground beef", "Your plate list used 93% ground turkey instead"),
      I("cream-cheese-light", 200, "g", "200 g light cream cheese"),
      I("olive-oil", 4, "tsp", "4 tsp olive oil"),
      I("pasta", 224, "g", "penne, 4 servings", "4 × 56 g dry"),
      I("parmesan", 40, "g", "parmesan, 10 g per serving"),
    ],
  },
  {
    title: "Garlic Shrimp Fried Rice",
    servings: 4,
    cuisine: "chinese",
    tags: ["dinner", "meal prep"],
    steps: [
      "Day before: cook the rice.",
      "Marinate the shrimp (soy sauces, black pepper, garlic powder, onion powder, chili flakes).",
      "Cook the shrimp, then the eggs.",
      "Combine rice, sauce, eggs and carrots; add the shrimp, mix and serve.",
    ],
    ings: [
      I("shrimp", null, "oz", "6 servings frozen shrimp (4 for Cam, 2 for Karla)", "Enter your bag's serving weight × 6"),
      I("soy-sauce", 40, "ml", "30 ml light + 10 ml dark soy sauce (marinade)"),
      I("black-pepper", 1, "tsp", "1 tsp black pepper"),
      I("garlic-powder", 1.5, "tsp", "1.5 tsp garlic powder"),
      I("onion-powder", 1.5, "tsp", "1.5 tsp onion powder"),
      I("chili-flakes", 1, "tsp", "1 tsp chili flakes"),
      I("rice", 1, "cup", "4 dry, raw servings of day-old rice", "4 × 1/4 cup dry"),
      I("carrot", 100, "g", "100 g carrots"),
      E("egg", 4, "large", "4 eggs"),
      I("soy-sauce", 15, "ml", "15 ml soy sauce"),
      I("oyster-sauce", 30, "g", "30 g oyster sauce"),
      E("garlic", null, "clove", "garlic", NO_AMT),
    ],
  },
  {
    title: "Thai Shrimp Pasta",
    servings: 4,
    url: "https://damndelicious.net/2015/07/21/thai-shrimp-noodles/",
    cuisine: "thai",
    tags: ["dinner"],
    ings: [
      I("shrimp", 1.2, "lb", "Shrimp, 1.2 lb (19.2 oz)"),
      I("pasta", 8, "oz", "Linguine, 4 servings (8 oz)"),
      E("carrot", 2, "medium|carrot", "Carrots, 2 (4 oz)"),
      I("peanuts", 1, "oz", "Peanuts, 1 oz"),
      I("soy-sauce", 1, "tbsp", "Soy sauce, .5 oz"),
      I("peanut-butter", 2, "tbsp", "Peanut butter, 2 tbl"),
      I("sesame-oil", 2, "tbsp", "Sesame oil, .5 tbl (240 kcal)", "Sheet says .5 tbl but 240 kcal is about 2 tbsp"),
      I("honey", 1, "tbsp", "Honey, .25 tbl (64 kcal)", "64 kcal is about 1 tbsp"),
      I("brown-sugar", 1, "tbsp", "Brown sugar, .25 tbl (36 kcal)", "Sheet amount unclear; ~1 tbsp"),
      I("olive-oil", 1, "tbsp", "Olive oil, .25 tbl (119 kcal)", "119 kcal is about 1 tbsp"),
    ],
  },
  {
    title: "Marry Me Tortellini",
    servings: 4,
    cuisine: "italian",
    tags: ["dinner"],
    steps: [
      "Cook the chicken first so you can add it at the end.",
      "Add olive oil, garlic, sun-dried tomatoes, Italian seasoning and red pepper flakes to a pot; cook 3–4 min until the garlic is fragrant.",
      "Add the flour and cook 3 min to make a roux.",
      "Add the broth and bring to a boil. Let thicken 3–5 min and add the tortellini.",
      "Turn off the heat; stir in heavy cream, cheese and spinach until the spinach wilts. Season to taste.",
    ],
    ings: [
      I("olive-oil", 2, "tbsp", "2 tbsp olive oil"),
      E("garlic", null, "clove", "bunch of garlic", NO_AMT),
      I("sun-dried-tomatoes", 0.5, "cup", "1/2 cup sun-dried tomatoes"),
      I("italian-seasoning", 1, "tsp", "1 tsp Italian seasoning"),
      I("chili-flakes", 0.125, "tsp", "pinch of red pepper flakes"),
      I("flour", 2, "tbsp", "2 tbsp flour"),
      I("chicken-broth", 2, "cup", "2 cup chicken broth"),
      I("tortellini", 20, "oz", "20 oz tortellini"),
      I("heavy-cream", 0.5, "cup", "1/2 cup heavy cream"),
      I("spinach", null, "cup", "fresh spinach", NO_AMT),
      I("parmesan", 1, "cup", "1 cup parm cheese"),
      I("chicken", null, "oz", "chicken", NO_AMT),
    ],
  },
  {
    title: "Huli Huli Pulled Pork",
    servings: 12,
    cuisine: "hawaiian",
    tags: ["dinner", "meal prep"],
    steps: [
      "Cut 4–5 lb pork shoulder or butt into baseball-sized chunks.",
      "Coat with seasoning, plenty of garlic, a splash of oil, a cup of pineapple juice and a cup of huli huli sauce. Marinate overnight or a few hours.",
      "Instant Pot (including the marinade): high pressure 50 min, natural release 10 min.",
    ],
    ings: [
      I("pork-shoulder", 4.5, "lb", "4–5 lb pork shoulder or butt", "Servings set to 12; change to how many you get"),
      E("garlic", null, "clove", "healthy amount of garlic", NO_AMT),
      I("veg-oil", 1, "tbsp", "splash of oil"),
      I("pineapple-juice", 1, "cup", "cup of pineapple juice"),
      I("huli-huli", 1, "cup", "cup of huli huli sauce"),
    ],
  },
  {
    title: "Chicken Fried Rice",
    servings: 4,
    url: "https://www.slenderkitchen.com/recipe/healthy-chicken-fried-rice",
    cuisine: "chinese",
    tags: ["dinner", "meal prep"],
    ings: [
      I("five-spice", 1, "tsp", "1 tsp Chinese five spice powder"),
      I("coriander", 1, "tsp", "1 tsp coriander"),
      I("cumin", 0.5, "tsp", "1/2 tsp cumin"),
      I("ginger", 1, "tbsp", "1 tbsp ginger, grated"),
      I("soy-sauce", 0.25, "cup", "1/4 cup reduced sodium soy sauce"),
      I("sesame-oil", 1, "tbsp", "1 tbsp sesame oil"),
      E("garlic", 2, "clove", "2 cloves garlic, minced"),
      E("carrot", 2, "medium|carrot", "2 carrots"),
      I("green-beans", 1, "cup", "1 cup green beans"),
      E("bell-pepper", 1, "medium|pepper", "1 red bell pepper, thinly sliced"),
      I("chicken", null, "lb", "1 lb cooked chicken breast, chopped", "Recipe is cooked weight; enter raw (roughly 1.3 lb raw)"),
      I("brown-rice-cooked", 2, "cup", "2 cups cooked brown rice"),
      I("green-onion", 0.25, "cup", "1/4 cup green onions"),
    ],
  },

  // ===================== single plates (same for both of you) =====================
  {
    title: "Teriyaki Chicken",
    servings: 1,
    cuisine: "japanese",
    tags: ["dinner"],
    ings: [
      CHICKEN(4),
      RICE_QUARTER,
      I("soy-sauce", 2, "tbsp", "Soy sauce, 2 tbsp"),
      I("mirin", 1, "tbsp", "Mirin, 1 tbsp"),
      I("brown-sugar", 0.5, "tbsp", "Light brown sugar, .5 tbsp"),
      I("peas", 0.5, "cup", "Green peas, .5 cup"),
      I("spinach", null, "cup", "Spinach", NO_AMT),
      I("corn", 0.5, "cup", "Sweet corn, .5 cup"),
    ],
  },
  {
    title: "Chicken Sandwich",
    servings: 1,
    cuisine: "american",
    tags: ["dinner"],
    ings: [
      CHICKEN(4),
      E("cheddar-lf", 1, "slice", "Lowfat cheddar, 1 slice"),
      E("bun", 1, "roll|bun", "Bun, 1 bun"),
      I("frozen-fries", 175, "g", "Frozen fries, 175 g (2 servings)"),
      I("mayo", 1.2, "tbsp", "Mayo, 1.2 tbl"),
      I("lettuce", null, "g", "Lettuce", NO_AMT),
      I("corn-flakes", null, "g", "Corn flakes (coating)", NO_AMT),
    ],
  },
  {
    title: "Poke (Cam)",
    servings: 1,
    cuisine: "hawaiian",
    tags: ["dinner"],
    ings: [
      I("rice", 0.5, "cup", "Rice, 1 bowl (310 kcal)", "310 kcal ≈ 1/2 cup dry rice"),
      I("ahi-tuna", null, "oz", "Tuna, 1 serving", "Enter the weight of your tuna serving"),
      I("corn", 0.5, "cup", "Corn, .5 cup"),
      I("cucumber", null, "g", "Cucumbers", NO_AMT),
      I("edamame", 0.25, "cup", "Edamame, .25 cup"),
      I("eel-sauce", null, "tbsp", "Eel sauce", NO_AMT),
      I("mayo", 1.2, "tbsp", "Mayo, 1.2 tbl"),
      I("ponzu", 1, "tbsp", "Ponzu, 1 tbl"),
      I("imitation-crab", null, "oz", "Fake crab, 1 serving", "Enter the weight of 1 serving"),
      I("shrimp", 2, "oz", "Shrimp, 2 oz cooked"),
    ],
  },
  {
    title: "Poke (Karla)",
    servings: 1,
    cuisine: "hawaiian",
    tags: ["dinner"],
    ings: [
      I("rice", 0.25, "cup", "Rice, 1/2 bowl (155 kcal)", "155 kcal ≈ 1/4 cup dry rice"),
      I("ahi-tuna", null, "oz", "Tuna, 1 serving", "Enter the weight of your tuna serving"),
      I("corn", 0.5, "cup", "Corn, .5 cup"),
      I("cucumber", null, "g", "Cucumbers", NO_AMT),
      I("edamame", 0.25, "cup", "Edamame, .25 cup"),
      I("eel-sauce", null, "tbsp", "Eel sauce", NO_AMT),
      I("mayo", 1.2, "tbsp", "Mayo, 1.2 tbl"),
      I("ponzu", 1, "tbsp", "Ponzu, 1 tbl"),
      I("imitation-crab", null, "oz", "Fake crab, 1 serving", "Enter the weight of 1 serving"),
      I("shrimp", 2, "oz", "Shrimp, 2 oz cooked"),
    ],
  },
  {
    title: "Fish Tacos",
    servings: 1,
    cuisine: "mexican",
    tags: ["dinner"],
    ings: [
      E("egg-white", 2, "large", "Egg whites, 2"),
      I("panko", null, "cup", "Panko bread crumbs", NO_AMT),
      I("tilapia", null, "oz", "Fish (108 kcal)", "108 kcal is roughly 4 oz tilapia; check your fish"),
      E("flour-tortilla", null, "tortilla", "Tortillas (300 kcal)", NO_AMT),
    ],
  },
  {
    title: "Peruvian Ceviche",
    servings: 1,
    url: "https://www.eatperu.com/ceviche-recipe/",
    cuisine: "peruvian",
    tags: ["dinner"],
    ings: [
      I("mahi", 6, "oz", "Mahi mahi, 6 oz"),
      I("lime-juice", 6, "tbsp", "Lime juice, 3 oz"),
      I("lemon-juice", 6, "tbsp", "Lemon juice, 3 oz"),
      E("habanero", 0.5, "pepper", "Habanero pepper, 1/2"),
      E("red-onion", 0.25, "medium|onion", "Red onion, 1/4"),
      E("shrimp", 7, "large", "Shrimp, 7 shrimps", "Check against your bag's count per serving"),
      I("crab", 85, "g", "Crab meat, 85 g"),
      E("tostadas", 3, "tostada|piece", "3 tostadas"),
      I("clamato", null, "cup", "Clamato", NO_AMT),
    ],
  },
  {
    title: "Grilled Shrimp Bowl",
    servings: 1,
    cuisine: "mexican",
    tags: ["dinner"],
    ings: [
      I("lettuce", null, "g", "Lettuce", "Untitled block in the sheet (680 kcal); rename if needed"),
      E("shrimp", 16, "large", "Grilled shrimp, 16 shrimp"),
      I("corn", null, "cup", "Corn", NO_AMT),
      I("sour-cream-light", 2, "tbsp", "Light sour cream (35 kcal)", "35 kcal ≈ 2 tbsp, per your other lines"),
      RICE_QUARTER,
      I("green-salsa", null, "tbsp", "Green salsa", NO_AMT),
    ],
  },
  {
    title: "Chicken Lettuce Wraps (Shrimp)",
    servings: 1,
    url: "https://damndelicious.net/2014/05/30/pf-changs-chicken-lettuce-wraps/",
    cuisine: "chinese",
    tags: ["dinner"],
    ings: [
      I("lettuce", null, "g", "Lettuce", NO_AMT),
      E("shrimp", 12, "large", "Shrimp, 12 shrimp"),
      I("celery", null, "g", "Celery", NO_AMT),
      I("carrot", null, "g", "Carrots, 4 carrots (14 kcal)", "Probably baby carrots; enter grams"),
      I("water-chestnuts", null, "g", "Water chestnuts", NO_AMT),
      I("hoisin", null, "tbsp", "Hoisin sauce", NO_AMT),
      I("soy-sauce", null, "tbsp", "Soy sauce", NO_AMT),
      I("rice-vinegar", null, "tbsp", "Rice wine vinegar", NO_AMT),
    ],
  },
  {
    title: "Shrimp Sandwiches",
    servings: 1,
    cuisine: "mexican",
    tags: ["dinner"],
    ings: [
      E("bolillo", 1, "roll", "Bolillo roll, 1"),
      I("panko", 0.375, "cup", "Panko, .75 c / 2"),
      I("flour", 1, "tbsp", "Flour, 1 tbsp"),
      I("cornstarch", 0.55, "tbsp", "Cornstarch, .55 tbsp"),
      E("shrimp", 8, "large", "Shrimp, 8 shrimps"),
      I("chipotle-sauce", 2, "tbsp", "Chipotle sauce, 2 tbl"),
      I("lettuce", null, "g", "Lettuce", NO_AMT),
    ],
  },
  {
    title: "Homemade Jerky",
    servings: 1,
    url: "https://www.jerkyholic.com/spicy-sweet/",
    tags: ["snack"],
    ings: [
      I("eye-round", 3, "oz", "Meat, 3 oz"),
      I("brown-sugar", 0.5, "tbsp", "Brown sugar, 1/2 tbl"),
      I("lemon-juice", 0.25, "tbsp", "Lemon juice, 1/4 tbl"),
      I("honey-mustard", 0.25, "tsp", "Honey mustard, 1/4 tsp"),
      I("honey", 0.25, "tbsp", "Honey, 1/4 tbl"),
      I("soy-sauce", 1, "tbsp", "Soy sauce, 1 tbl"),
      I("rice-vinegar", 0.5, "tsp", "Rice vinegar, 1/2 tsp"),
      I("ginger-ground", 0.25, "tsp", "Ginger (ground), 1/4 tsp"),
      I("chili-flakes", 0.5, "tsp", "Red pepper flakes, 1/2 tsp"),
      I("garlic-powder", 0.125, "tsp", "Garlic powder, 1/8 tsp"),
      I("black-pepper", 0.25, "tsp", "Black pepper, 1/4 tsp"),
      I("sesame-oil", 0.125, "tsp", "Sesame oil, 1/8 tsp"),
    ],
  },
  {
    title: "Naan Pizza (White Sauce Shrimp)",
    servings: 1,
    cuisine: "italian",
    tags: ["dinner"],
    ings: [
      E("naan", 1, "naan|piece", "Naan bread, 1"),
      I("cream-cheese-light", null, "tbsp", "White sauce, 1 serving", "White sauce is its own recipe (natashaskitchen.com/white-pizza-sauce); replace with its ingredients or a saved food"),
      I("ff-cheese", 0.25, "cup", "Fat free cheese, 1/4 cup"),
      I("parmesan", 0.25, "cup", "Fresh parmesan, 1/4 cup"),
      E("shrimp", 8, "large", "Shrimp, 8 shrimps"),
    ],
  },
  {
    title: "Pho with Steak",
    servings: 1,
    cuisine: "vietnamese",
    tags: ["dinner"],
    ings: [
      I("pho-broth", 1, "cup", "Pho broth, 1 cup"),
      I("rice-noodles", null, "g", "Noodles, 1 serving (202 kcal)", "Enter your noodle serving weight"),
      I("top-round", 4, "oz", "Steak, 2 servings (4 oz)"),
    ],
  },
  {
    title: "Tikka Masala with Rice and Naan",
    servings: 1,
    cuisine: "indian",
    tags: ["dinner"],
    ings: [
      I("tikka-masala", 5, "oz", "Costco tikka masala, 1 serving (5 oz)", "Add the Costco tikka masala by hand from its label"),
      I("rice", 0.25, "cup", "1/2 bowl of rice (155 kcal)", "155 kcal ≈ 1/4 cup dry rice"),
      E("naan-dippers", 4, "piece|dipper", "Naan dippers, 4"),
    ],
  },
  {
    title: "Onigiri",
    servings: 1,
    cuisine: "japanese",
    tags: ["lunch"],
    ings: [
      RICE_QUARTER,
      I("canned-tuna", 3, "oz", "Can tuna, 3 oz"),
      I("mayo", null, "tbsp", "Mayo (Kewpie)", NO_AMT),
      I("furikake", null, "tsp", "Furikake", NO_AMT),
    ],
  },
  {
    title: "Costco Chicken Katsu Bowl",
    servings: 1,
    url: "https://www.cookerru.com/katsu-sauce/",
    cuisine: "japanese",
    tags: ["dinner"],
    ings: [
      E("chicken-katsu", 1, "piece", "Costco chicken katsu, 1 piece", "Add the katsu by hand from its label"),
      RICE_QUARTER,
      I("ginger-dressing", null, "tbsp", "Litehouse ginger dressing", NO_AMT),
      I("lettuce", null, "g", "Lettuce", NO_AMT),
      I("cucumber", null, "g", "Cucumbers", NO_AMT),
      I("tomato", null, "g", "Tomato", NO_AMT),
      I("furikake", null, "tsp", "Furikake", NO_AMT),
      I("oyster-sauce", 1, "tbsp", "Katsu sauce: oyster sauce, 1 tbl", "Katsu sauce amounts look like a full batch; scale down if needed"),
      I("brown-sugar", 0.5, "tsp", "Katsu sauce: brown sugar, 1/2 tsp"),
      I("worcestershire", 2, "tbsp", "Katsu sauce: worcestershire, 2 tbl"),
      I("ketchup", 0.25, "cup", "Katsu sauce: ketchup, 1/4 c"),
    ],
  },
  {
    title: "Lemon Garlic Chicken",
    servings: 1,
    url: "https://jalalsamfit.supersetapp.com/jalals-cookbook-364/lemon-garlic-kebabs-478-calories-123191",
    cuisine: "mediterranean",
    tags: ["dinner"],
    ings: [CHICKEN(6), RICE_QUARTER, I("greek-yogurt", null, "g", "Greek yogurt, 1 container", "Enter your container's weight"), E("onion", 0.125, "medium|onion", "Onion, 1/8")],
  },

  // ===================== lunches =====================
  {
    title: "Tuna Melt Wrap",
    servings: 1,
    tags: ["lunch"],
    ings: [
      E("flour-tortilla", 1, "tortilla", "Tortilla, 1"),
      I("canned-tuna", 3, "oz", "Tuna, 3 oz"),
      I("mozzarella", 1, "oz", "Mozzarella, 1 oz"),
      E("egg-white", 3, "large", "Egg whites, 3"),
      I("mayo", 1.2, "tbsp", "Mayo, 1.2 tbl"),
      I("sun-chips", 28, "g", "Sun Chips, 28 g (15 chips)"),
    ],
  },
  {
    title: "Turkey Wrap",
    servings: 1,
    tags: ["lunch"],
    ings: [
      E("flour-tortilla", 1, "tortilla", "Tortilla, 1"),
      I("ground-turkey", null, "oz", "Deli turkey, 4 oz", "This is deli turkey; add a deli turkey food and swap it in"),
      I("mozzarella", 1, "oz", "Mozzarella, 1 oz"),
      E("egg-white", 3, "large", "Egg whites, 3"),
      I("sun-chips", 28, "g", "Sun Chips, 28 g (15 chips)"),
    ],
  },
  {
    title: "Chicken Noodle Bowl",
    servings: 1,
    tags: ["lunch"],
    ings: [
      I("egg-noodles", null, "g", "Noodles (290 kcal)", "Enter the noodle weight"),
      E("egg-white", 3, "large", "Egg whites, 3"),
      CHICKEN(4),
      I("sun-chips", 28, "g", "Sun Chips, 28 g (15 chips)"),
    ],
  },
  {
    title: "Egg Sandwich",
    servings: 1,
    tags: ["breakfast"],
    ings: [
      E("egg-white", 3, "large", "Egg whites, 3"),
      E("egg", 1, "large", "1 egg yolk", "The sheet uses just the yolk; a whole egg is close but not exact"),
      E("bread", 2, "slice", "Bread, 2 slices"),
      I("mayo", 0.5, "tbsp", "Mayo, 1/2 tbl"),
    ],
  },

  // ===================== two plates (Cam / Karla) =====================
  ...twoPlates("Burgers", { cuisine: "american", tags: ["dinner"] }, [
    I("ground-beef", 4, "oz", "88% lean ground beef, 4 oz"),
    E("cheddar-lf", 1, "slice", "Lowfat cheddar, 1 slice"),
    E("bun", 1, "roll|bun", "Bun, 1 bun"),
    I("frozen-fries", 87, "g", "Frozen fries, 87 g (1 serving)"),
    I("ketchup", 1, "tbsp", "Ketchup, 1 tbl"),
    I("lettuce", null, "g", "Lettuce", NO_AMT),
    I("sour-cream-light", 2, "tbsp", "Light sour cream (35 kcal)", "35 kcal ≈ 2 tbsp"),
  ], [
    I("ground-beef", 4, "oz", "88% lean ground beef, 4 oz"),
    I("mozzarella", 1, "oz", "Mozzarella, 1 oz"),
    E("bun", 1, "roll|bun", "Bun, 1 bun (200 kcal)", "Different bun than Cam's (200 vs 150 kcal)"),
    I("potatoes", 100, "g", "Potatoes, 100 g"),
    I("ketchup", 1, "tbsp", "Ketchup, 1 tbl"),
    I("lettuce", null, "g", "Lettuce", NO_AMT),
    I("chicken-sandwich-sauce", 1, "tbsp", "Chicken sandwich sauce, 1 tbl"),
  ]),
  ...twoPlates("Beef Bulgogi", { url: "https://damndelicious.net/2019/04/21/korean-beef-bulgogi/", cuisine: "korean", tags: ["dinner"] },
    bulgogi(6), bulgogi(3)),
  ...twoPlates("Turkey Arrabbiata Pasta", { cuisine: "italian", tags: ["dinner"] }, [
    I("marinara", null, "cup", "Arrabbiata spicy marinara (70 kcal)", NO_AMT),
    I("pasta", 84, "g", "Pasta (300 kcal)", "300 kcal ≈ 84 g dry"),
    I("ground-turkey", 4, "oz", "Ground turkey, 4 oz"),
    E("bread", 1, "slice", "Bread, 1 slice"),
    I("butter", null, "tbsp", "Butter (50 kcal)", NO_AMT),
    I("mozzarella", 0.5, "oz", "Mozzarella, .5 oz"),
  ], [
    I("marinara", null, "cup", "Arrabbiata spicy marinara (70 kcal)", NO_AMT),
    I("pasta", 56, "g", "Pasta (200 kcal)", "200 kcal ≈ 56 g dry"),
    I("ground-turkey", 4, "oz", "Ground turkey, 4 oz"),
    E("bread", 1, "slice", "Bread, 1 slice"),
    I("butter", null, "tbsp", "Butter (50 kcal)", NO_AMT),
  ]),
  ...twoPlates("Greek Chicken Shawarma", { url: "https://www.recipetineats.com/chicken-sharwama-middle-eastern/", cuisine: "greek", tags: ["dinner"] }, [
    ...shawarmaBase(),
    E("pita", 1, "pita", "Pita bread, 1 pita"),
  ], [
    ...shawarmaBase(),
    E("naan-dippers", 4, "piece|dipper", "Naan dippers, 4 pieces"),
  ]),
  ...twoPlates("Rasta Pasta", { url: "https://littlesunnykitchen.com/rasta-pasta/", cuisine: "caribbean", tags: ["dinner"] },
    rasta(112), rasta(56)),
  ...twoPlates("Japanese Curry with Chicken Katsu", { url: "https://pickledplum.com/japanese-curry-recipe/", cuisine: "japanese", tags: ["dinner"] },
    curry(6), curry(4)),
  ...twoPlates("Orange Chicken", { url: "https://www.joshuaweissman.com/post/panada-express-orange-chicken-but-better", cuisine: "chinese", tags: ["dinner"] },
    orangeChicken(6), orangeChicken(4)),
  ...twoPlates("Chimichurri Steak and Noodles", { url: "https://www.recipetineats.com/skirt-steak-with-chimichurri-sauce/", cuisine: "argentinian", tags: ["dinner"] },
    chimichurri(6), chimichurri(3)),
  ...twoPlates("Chicken Chow Mein", { url: "https://www.joshuaweissman.com/post/the-cheapest-noodle-dish-ever-chicken-chow-mein-but-cheaper", cuisine: "chinese", tags: ["dinner"] },
    chowMein(6), chowMein(3)),
  ...twoPlates("Naan Pizza (Chicken)", { cuisine: "italian", tags: ["dinner"] }, naanPizza(6), naanPizza(4)),
  ...twoPlates("Banh Mi with Pho", { url: "https://tastesbetterfromscratch.com/vietnamese-chicken-sandwich-banh-mi/", cuisine: "vietnamese", tags: ["dinner"] },
    banhMi(6), banhMi(4)),
  ...twoPlates("Huli Huli Chicken Sandwich", { cuisine: "hawaiian", tags: ["dinner"] }, [
    I("huli-huli", 2, "tbsp", "Huli huli sauce, 2 tbl"),
    I("pineapple-juice", 2, "tbsp", "Pineapple juice, 2 tbl (2 fl oz)", "Sheet says both 2 tbl and 2 fl oz; 30 kcal fits 2 tbsp"),
    CHICKEN(6),
    E("bun", 1, "roll|bun", "Bun, 1"),
    I("sour-cream-light", 4, "tbsp", "Light sour cream, 4 tbl"),
    I("ranch-seasoning", null, "tsp", "Ranch seasoning", NO_AMT),
    I("potatoes", 200, "g", "Potatoes, 200 g"),
    E("provolone", 1, "slice", "Provolone, 1 slice"),
  ], [
    I("huli-huli", 2, "tbsp", "Huli huli sauce, 2 tbl"),
    I("pineapple-juice", 2, "tbsp", "Pineapple juice, 2 tbl"),
    CHICKEN(4),
    E("bun", 1, "roll|bun", "Bun, 1"),
    I("sour-cream-light", 2, "tbsp", "Light sour cream, 2 tbl"),
    I("ranch-seasoning", null, "tsp", "Ranch seasoning", NO_AMT),
    I("potatoes", 100, "g", "Potatoes, 100 g"),
    I("chipotle-adobo", null, "tsp", "Adobo", NO_AMT),
  ]),
  ...twoPlates("Popcorn Chicken", {
    cuisine: "american",
    tags: ["dinner", "meal prep"],
    steps: [
      "Blend the 3 slices of bread; mix with the 2 lb ground chicken.",
      "Season with garlic powder and Johnny's / MSG.",
      "Blend the 6 rice cakes with paprika and garlic powder.",
      "Roll the chicken into balls and coat with the rice cake crumbs.",
      "Air fry at 360°F (180°C) for 12–15 min.",
    ],
  }, popcorn(2, 1), popcorn(1, 2)),
  ...twoPlates("Crunchy Tacos", { cuisine: "mexican", tags: ["dinner"] }, [
    I("ground-beef", 4, "oz", "88% lean ground beef, 4 oz"),
    E("taco-shells", 4, "shell", "Taco shells, 4"),
    I("chipotle-sauce", 2, "tbsp", "Chipotle sauce, 2 tbl"),
    I("chipotle-adobo", null, "tsp", "Adobo", NO_AMT),
    I("lettuce", null, "g", "Lettuce", NO_AMT),
    I("ff-cheese", null, "cup", "Fat free cheese (45 kcal)", NO_AMT),
  ], [
    I("ground-beef", 3, "oz", "88% lean ground beef, 3 oz"),
    E("taco-shells", 2, "shell", "Taco shells, 2"),
    I("chipotle-sauce", 2, "tbsp", "Chipotle sauce, 2 tbl"),
    I("chipotle-adobo", null, "tsp", "Adobo", NO_AMT),
    I("lettuce", null, "g", "Lettuce", NO_AMT),
    I("tomato", null, "g", "Tomato", NO_AMT),
    I("ff-cheese", null, "cup", "Fat free cheese (45 kcal)", NO_AMT),
  ]),
  ...twoPlates("Chicken Parm", { url: "https://www.julieseatsandtreats.com/air-fryer-chicken-parmesan/", cuisine: "italian", tags: ["dinner"] },
    chickenParm(6), chickenParm(4)),
  ...twoPlates("Chicken Enchiladas", { cuisine: "mexican", tags: ["dinner"] }, [
    E("corn-tortilla", 5, "tortilla", "Corn tortillas, 5"),
    CHICKEN(6),
    I("green-salsa", 100, "g", "Green salsa, 100 g"),
    E("string-cheese", 3, "stick|piece", "Mozzarella, 3 string cheeses"),
  ], [
    E("corn-tortilla", 3, "tortilla", "Corn tortillas, 3"),
    CHICKEN(3),
    I("green-salsa", 100, "g", "Green salsa, 100 g"),
    E("string-cheese", 2, "stick|piece", "Mozzarella, 2 string cheeses"),
  ]),
  ...twoPlates("Honey Garlic Meatballs", { url: "https://www.aheadofthyme.com/sticky-honey-garlic-meatballs/", cuisine: "chinese", tags: ["dinner"] }, [
    I("ground-beef", 8, "oz", "Ground beef, 8 oz"),
    E("egg", 0.5, "large", "Egg, 1/2"),
    I("soy-sauce", 2, "tbsp", "Soy sauce, 2 tbl"),
    I("brown-sugar", 1.25, "tbsp", "Brown sugar, 1 1/4 tbl"),
    I("garlic-powder", null, "tsp", "Garlic powder", NO_AMT),
    I("onion", 1, "tbsp", "A little onion, 1 tbl"),
    I("bread-crumbs", 0.25, "cup", "Bread crumbs, 1/4 cup"),
    I("rice-vinegar", null, "tbsp", "Rice vinegar", NO_AMT),
    I("honey", 1, "tbsp", "Honey, 1 tbl"),
    I("cornstarch", 0.25, "tbsp", "Cornstarch, 1/4 tbl"),
    RICE_QUARTER,
    I("broccoli", null, "cup", "Broccoli", NO_AMT),
  ], [
    I("ground-beef", 4, "oz", "Ground beef, 4 oz"),
    E("egg", 0.25, "large", "Egg, 1/4"),
    I("soy-sauce", 1, "tbsp", "Soy sauce, 1 tbl"),
    I("brown-sugar", 0.75, "tbsp", "Brown sugar, 3/4 tbl"),
    I("garlic-powder", null, "tsp", "Garlic powder", NO_AMT),
    I("onion", 1, "tbsp", "A little onion, 1 tbl"),
    I("bread-crumbs", 0.125, "cup", "Bread crumbs, 1/8 cup"),
    I("rice-vinegar", null, "tbsp", "Rice vinegar", NO_AMT),
    I("honey", 1, "tbsp", "Honey, 1 tbl"),
    I("cornstarch", 0.25, "tbsp", "Cornstarch, 1/4 tbl"),
    RICE_QUARTER,
    I("broccoli", null, "cup", "Broccoli", NO_AMT),
  ]),
  {
    title: "Pad Thai",
    servings: 1,
    url: "https://tastesbetterfromscratch.com/pad-thai/",
    cuisine: "thai",
    tags: ["dinner"],
    ings: [
      CHICKEN(6),
      I("rice-noodles", 3, "oz", "Noodles, 3 oz"),
      I("veg-oil", 0.75, "tbsp", "Oil, 1.5 tbl / 2"),
      ...padThaiSauce(),
    ],
  },
  {
    title: "Pad Thai with Low-Carb Noodles",
    servings: 1,
    url: "https://tastesbetterfromscratch.com/pad-thai/",
    cuisine: "thai",
    tags: ["dinner"],
    ings: [
      CHICKEN(6),
      E("egg", 1, "large", "Egg, 1"),
      I("low-carb-noodles", null, "g", "Noodles, 1 pack", "Enter the pack weight"),
      ...padThaiSauce(),
    ],
  },
];

// ---------------------------------------------------------------------
// builders for the two-plate dishes
// ---------------------------------------------------------------------
function twoPlates(
  title: string,
  meta: Omit<SeedRecipe, "title" | "servings" | "ings">,
  cam: SeedIngredient[],
  karla: SeedIngredient[],
): SeedRecipe[] {
  return [
    { ...meta, title: `${title} (Cam)`, servings: 1, ings: cam },
    { ...meta, title: `${title} (Karla)`, servings: 1, ings: karla },
  ];
}

function bulgogi(steakOz: number): SeedIngredient[] {
  const q = "(sauce is 1/4 of the batch)";
  return [
    E("asian-pear", 0.25, "medium|fruit|pear", `Asian pear, 1/4 ${q}`),
    I("soy-sauce", 1, "tbsp", `Soy sauce, 1 tbsp ${q}`),
    I("brown-sugar", 0.5, "tbsp", `Light brown sugar, 1/2 tbsp ${q}`),
    I("sesame-oil", 0.5, "tbsp", `Sesame oil, 1/2 tbsp ${q}`),
    E("garlic", null, "clove", "Garlic", NO_AMT),
    I("ginger", 0.75, "tsp", `Fresh ginger, 3/4 tsp ${q}`),
    I("gochujang", 0.75, "tsp", `Gochujang, 3/4 tsp ${q}`),
    I("top-round", steakOz, "oz", `Top round London broil, ${steakOz} oz`),
    RICE_QUARTER,
    I("broccoli", 2, "oz", "Broccoli, 2 oz"),
  ];
}

function shawarmaBase(): SeedIngredient[] {
  return [
    CHICKEN(4),
    E("garlic", 2, "clove", "2 cloves garlic, minced"),
    I("rice", 0.25, "cup", "Rice, 1/4 cup (201 kcal, Greek lemon rice)"),
    I("olive-oil", 0.75, "tbsp", "Olive oil (89 kcal)", "89 kcal ≈ 3/4 tbsp"),
    I("greek-yogurt", 0.25, "cup", "Greek yogurt, 1/4 cup"),
    I("lettuce", null, "g", "Lettuce", NO_AMT),
  ];
}

function rasta(pastaG: number): SeedIngredient[] {
  return [
    I("pasta", pastaG, "g", `Penne pasta, ${pastaG} g`),
    E("shrimp", 8, "large", "Shrimp, 8 shrimps"),
    I("chicken-broth", null, "cup", "Chicken stock", NO_AMT),
    I("heavy-cream", 1, "tbsp", "Heavy cream (50 kcal)", "50 kcal ≈ 1 tbsp"),
    I("parmesan", 1, "tbsp", "Parmesan cheese, 1 tbsp"),
  ];
}

function curry(chickenOz: number): SeedIngredient[] {
  return [
    E("garlic", null, "clove", "Garlic", NO_AMT),
    I("ginger", 1, "tbsp", "Fresh ginger, 1 tbl"),
    E("apple", 0.25, "medium|apple", "Apple, 1/4"),
    I("flour", 1.75, "tbsp", ".75 tbsp flour (curry) + 1 tbsp flour (katsu)"),
    I("garam-masala", null, "tsp", "Garam masala", NO_AMT),
    I("curry-powder", null, "tsp", "Curry powder", NO_AMT),
    I("tomato-paste", 0.5, "tbsp", "Tomato paste, .5 tbsp"),
    I("red-wine", 0.5, "cup", "Red wine, .5 cup"),
    I("sugar", 0.5, "tbsp", "Sugar, .5 tbsp"),
    I("soy-sauce", 0.5, "tbsp", "Soy sauce, .5 tbsp"),
    CHICKEN(chickenOz),
    E("egg-white", 1, "large", "Egg whites, 1"),
    I("panko", 0.375, "cup", "Panko, .75 c / 2"),
    I("cornstarch", 0.55, "tbsp", "Cornstarch, .55 tbsp"),
    RICE_QUARTER,
  ];
}

function orangeChicken(chickenOz: number): SeedIngredient[] {
  const q = "(sauce is 1/4 of the batch)";
  return [
    I("white-vinegar", 3, "tbsp", `White vinegar, 3 tbsp ${q}`),
    I("brown-sugar", 3, "tbsp", `Brown sugar, 3 tbsp ${q}`),
    I("soy-sauce", 1.83, "tbsp", `Soy sauce, (1/3 c + 2 tbsp) / 4 ${q}`),
    I("orange-juice", 1.33, "tbsp", `Orange juice, 1/3 c / 4 ${q}`),
    I("cornstarch", 0.8, "tbsp", "Cornstarch, 1/4 tbsp (sauce) + .55 tbsp (coating)"),
    E("garlic", null, "clove", "Garlic", NO_AMT),
    I("ginger", 0.75, "tsp", `Fresh ginger, 3/4 tsp ${q}`),
    E("fresno", 0.25, "pepper", `Fresno chili, 1/4 ${q}`),
    I("rice-vinegar", 0.5, "tbsp", `Rice vinegar, 1/2 tbsp ${q}`),
    I("broccoli", 1, "cup", "Broccoli, 1 cup"),
    E("egg-white", 1, "large", "Egg whites, 1"),
    I("flour", 1, "tbsp", "Flour, 1 tbsp"),
    CHICKEN(chickenOz),
    RICE_QUARTER,
    I("veg-oil", 0.75, "tbsp", "Vegetable oil, 3 tbl / all of it (90 kcal)", "90 kcal ≈ 3/4 tbsp absorbed"),
  ];
}

function chimichurri(steakOz: number): SeedIngredient[] {
  const q = "(chimichurri is 1/4 of the batch)";
  return [
    I("parsley", null, "cup", `Parsley ${q}`, NO_AMT),
    I("oregano", null, "tsp", `Oregano ${q}`, NO_AMT),
    E("garlic", null, "clove", "Garlic", NO_AMT),
    I("chili-flakes", null, "tsp", "Red pepper flakes", NO_AMT),
    I("red-wine-vinegar", null, "tbsp", "Red wine vinegar", NO_AMT),
    I("olive-oil", 1, "tbsp", `Olive oil (128 kcal per serving) ${q}`, "~1 tbsp per serving"),
    I("skirt-steak", steakOz, "oz", `Steak, ${steakOz} oz`),
    I("pasta", 56, "g", "Pasta (200 kcal)", "200 kcal ≈ 56 g dry"),
    I("marinara", null, "cup", "Sauce (70 kcal)", NO_AMT),
  ];
}

function chowMein(chickenOz: number): SeedIngredient[] {
  return [
    CHICKEN(chickenOz),
    I("egg-noodles", null, "g", "Noodles, .5 cup (190 kcal)", "Enter the dry noodle weight"),
    I("rice-vinegar", 2, "tbsp", "Rice vinegar, 2 tbl"),
    I("soy-sauce", 1.25, "tbsp", "Soy sauce, 5 tbl / 4"),
    I("hoisin", 1, "tbsp", "Hoisin sauce, 4 tbl / 4"),
    I("sesame-oil", 0.25, "tsp", "Sesame oil, 1 tsp / 4"),
    E("carrot", 0.5, "medium|carrot", "Carrots, 1/2 carrot"),
    I("celery", null, "g", "Celery", NO_AMT),
    I("veg-oil", 0.5, "tbsp", "Vegetable oil, 2 tbl / 4"),
  ];
}

function naanPizza(chickenOz: number): SeedIngredient[] {
  return [
    E("naan", 1, "naan|piece", "Naan bread, 1"),
    I("tomato-paste", 4, "tbsp", "Tomato paste, 4 tbls"),
    I("fresh-mozz", null, "oz", "Fresh mozzarella, 1.5 servings", "Enter 1.5 × your label's serving weight"),
    I("parmesan", 1, "tbsp", "Fresh parmesan, 1 tbl"),
    CHICKEN(chickenOz),
  ];
}

function banhMi(chickenOz: number): SeedIngredient[] {
  return [
    E("bolillo", 1, "roll", "Bolillo roll, 1"),
    CHICKEN(chickenOz),
    I("mayo", 0.5, "tbsp", "Mayo, 1/2 tbl"),
    I("cucumber", 0.5, "cup", "Cucumbers, 1/2 cup"),
    I("carrot", null, "g", "Carrots, a little", NO_AMT),
    I("daikon", null, "g", "Daikon, a little", NO_AMT),
    I("rice-noodles", null, "g", "Pho noodles, 1 serving", "Enter the noodle weight (Karla's serving is larger)"),
    I("chicken-broth", 1, "cup", "Chicken broth, 1 cup"),
    I("fish-sauce", 0.25, "tbsp", "Fish sauce, 1 tbsp / 4"),
    I("hoisin", 0.04, "tsp", "Hoisin sauce, 1/6 tsp / 4"),
    I("soy-sauce", 0.04, "tsp", "Soy sauce, 1/6 tsp / 4"),
    I("gochujang", 0.04, "tsp", "Gochujang, 1/6 tsp / 4"),
    E("shrimp", 4, "large", "Shrimp, 4 shrimps"),
  ];
}

function popcorn(ranchTbsp: number, chipotleTbsp: number): SeedIngredient[] {
  return [
    I("ground-chicken", 8, "oz", "98% lean ground chicken, 8 oz (2 lb batch / 4)"),
    E("bread", 0.75, "slice", "3 slices bread / 4"),
    I("garlic-powder", null, "tsp", "Garlic powder", NO_AMT),
    I("seasoning-salt", null, "tsp", "Johnny's / MSG", NO_AMT),
    I("paprika", null, "tsp", "Smoked paprika", NO_AMT),
    E("rice-cakes", 1.5, "cake|piece", "Cheese rice cakes, 6 / 4"),
    I("ranch", ranchTbsp, "tbsp", `Ranch, ${ranchTbsp} tbl`),
    I("chipotle-sauce", chipotleTbsp, "tbsp", `Chipotle sauce, ${chipotleTbsp} tbl`),
    I("chipotle-adobo", null, "tsp", "Adobo", NO_AMT),
  ];
}

function chickenParm(chickenOz: number): SeedIngredient[] {
  return [
    CHICKEN(chickenOz),
    E("egg-white", 1, "large", "Egg whites, 1"),
    I("panko", 0.375, "cup", "Panko, .75 c / 2"),
    I("flour", 1, "tbsp", "Flour, 1 tbsp"),
    I("cornstarch", 0.55, "tbsp", "Cornstarch, .55 tbsp"),
    I("parmesan", 0.25, "cup", "Parm cheese, 1/4 c"),
    I("marinara", null, "cup", "Arrabbiata marinara (70 + 35 kcal)", NO_AMT),
    I("pasta", 56, "g", "Pasta (200 kcal)", "200 kcal ≈ 56 g dry"),
    I("veg-oil", 0.5, "tbsp", "Vegetable oil, 2 tbl / 4"),
  ];
}

function padThaiSauce(): SeedIngredient[] {
  return [
    I("fish-sauce", 0.75, "tbsp", "Fish sauce, 1.5 tbl / 2"),
    I("soy-sauce", 0.25, "tbsp", "Soy sauce, 1/2 tbl / 2"),
    I("brown-sugar", 1.25, "tbsp", "Light brown sugar, 2.5 tbl / 2"),
    I("rice-vinegar", 0.5, "tbsp", "Rice vinegar, 1 tbl / 2"),
    I("sriracha", 0.5, "tbsp", "Sriracha, 1 tbl / 2"),
    I("peanut-butter", 0.5, "tbsp", "Peanut butter, 1 tbl / 2"),
  ];
}
