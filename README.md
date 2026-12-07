# Macro Meals

A free, private macro tracker, cookbook, meal planner and grocery list for one household (up to 8 people), installed on iPhones from Safari. No app store.

**Stack:** Next.js + Tailwind (Vercel Hobby) · Supabase (Postgres, logins, row-level security) · USDA FoodData Central · optional Gemini.

## What's here (spine, phase 1)

| Path | What it is |
|---|---|
| `supabase/migrations/20261207000000_init.sql` | The whole database: tables, row-level security, invite codes, "repeat for N days", grocery math, workout burn, target history |
| `supabase/tests/` | Tests that prove households can't see each other's data (run on plain Postgres) |
| `src/lib/calc.ts` | BMR (Mifflin-St Jeor, revised Harris-Benedict, Katch-McArdle), TDEE, workout burn |
| `src/lib/units.ts` | Grams ⇄ oz/lb, cups/tbsp through a food's own portion weights |
| `src/lib/solver.ts` | Portion solver in 0.25 steps; checks any day against targets (±5% kcal, ±10 g macros) |
| `src/app/` | Login, household setup (start or join with a code), 5-tab shell, Menu with members + invite code |

## One-time setup (on your computer)

You need: [Node.js 22 LTS](https://nodejs.org), [VS Code](https://code.visualstudio.com), git.

### 1. Supabase (database + logins)
1. Create a free project at supabase.com. Pick a region near you (West US).
2. **SQL Editor → New query**: paste all of `supabase/migrations/20261207000000_init.sql`, run it. It should finish with no errors.
3. **Authentication → URL Configuration**:
   - Site URL: `http://localhost:3000` for now (change to your Vercel URL in step 4).
   - Redirect URLs: add `http://localhost:3000/auth/callback`.
4. **Project Settings → API**: copy the Project URL and the `anon` `public` key.

### 2. Run it locally
```bash
git clone https://github.com/cammertens/macro-meal-app.git
cd macro-meal-app
cp .env.example .env.local      # then paste the URL and anon key into .env.local
npm install
npm test                        # calculator + solver tests
npm run dev                     # open http://localhost:3000
```
Sign up → confirm the email → sign in → **Start a household**. Your invite code is under **Menu**. Your wife signs up on her phone and picks **Join with a code**.

### 3. Deploy (Vercel Hobby, free)
1. vercel.com → Add New → Project → import `macro-meal-app` from GitHub.
2. Add the two `NEXT_PUBLIC_SUPABASE_…` environment variables. Deploy.
3. Back in Supabase **URL Configuration**: set Site URL to your `https://….vercel.app` address and add `https://….vercel.app/auth/callback` to Redirect URLs.

### 4. Install on each iPhone
Open the Vercel URL in **Safari** → Share → **Add to Home Screen**.

## Things to know
- **Data privacy:** every table is locked to your household by row-level security. The `anon` key is public by design; never put the `service_role` key in this app.
- **Free-tier caveats:** Supabase free projects pause after a stretch of inactivity (check current terms); Supabase's built-in email sender is rate-limited, which is fine for two sign-ups. Vercel Hobby is for non-commercial use.
- **Workout MET values are empty on purpose.** They must be filled from the Compendium of Physical Activities, not guessed. Until then, burn shows as blank.
- **Calculators are estimates** (often off by 10–25% for one person). The UI must say so.

## Re-running the database tests (optional)
On any machine with Postgres 15+:
```bash
createdb macro_test
psql -d macro_test -v ON_ERROR_STOP=1 -f supabase/tests/local_supabase_stub.sql
psql -d macro_test -v ON_ERROR_STOP=1 -f supabase/migrations/20261207000000_init.sql
psql -d macro_test -v ON_ERROR_STOP=1 -f supabase/tests/rls_test.sql   # ends with ALL PASSED
```
