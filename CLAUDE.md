# Macro Meals: notes for Claude

Private household app (macros, cookbook, meal plan, grocery, workouts). Product decisions live in the claude.ai project docs (macro-handoff.md, macro-schema.md, macro-calculators.md, macro-open-questions.md). Don't reopen a decided rule without saying so explicitly.

## Hard rules
- **Grams are canonical for weighed foods; millilitres for measured (liquid) foods** (`foods.measure = 'ml'`, set once at creation). For measured foods every "grams"/"per_100g" column about that food holds ml. Convert only for display (`src/lib/units.ts`). Weighed foods: volume → grams only through the food's own portion weight. Never guess a density. Anything that adds amounts across foods or shows them (e.g. the grocery list) must check `measure`.
- **Every household table has `household_id`** and the same RLS policy (`household_id = (select private.my_household_id())`). Child rows use composite FKs `(x_id, household_id)` so cross-household links are impossible. New tables must follow this pattern and get a test in `supabase/tests/rls_test.sql`.
- **Supabase auto-grants new public tables to `anon` and `authenticated`.** Every new table's migration must `enable row level security`, `revoke all ... from anon, authenticated`, then grant only what's needed (see the init migration).
- **Schema changes = new migration file** in `supabase/migrations/` (never edit the applied init file). Re-run the RLS tests.
- **Trigger-owned columns** (eaten_* snapshot, workout burn, created_by, target_history) are not writable by the app. Keep it that way with column grants.
- **AI proposes, code checks.** Any AI meal plan goes through `checkDay`/`solvePortions` in `src/lib/solver.ts` before saving. AI features are optional; the app must work without them.
- **Don't invent numbers:** MET values, USDA nutrition, free-tier limits. Look them up or leave null.
- **Never** use or commit the Supabase `service_role` key. Never put real health stats in code, docs or fixtures.
- Calculators are estimates; any screen showing BMR/TDEE shows `ESTIMATE_NOTE`.

## Commands
- `npm run dev` · `npm run build` · `npm run typecheck`
- `npm test` — calculator, units and solver tests (Node built-in runner)
- DB tests: see README "Re-running the database tests"
