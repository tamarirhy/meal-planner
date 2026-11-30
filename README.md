# Weekly Meal Planner

Plan a week of breakfast, lunch and dinner by dragging meals into slots. Press
Submit and the server saves your week and returns a grocery list with the amount
of each ingredient per recipe, or combined and grouped by store aisle.

**Stack:** Express (Node) backend, Supabase (Postgres) database, plain HTML/CSS/JS front end served by Express.

## How it works

| User does | Request | Backend does | Data |
| --- | --- | --- | --- |
| Opens the page | `GET /api/meals`, `GET /api/plan/:clientId` | Reads meals + ingredients, and this browser's saved week | reads `meals`, `ingredients`, `plans` |
| Drags meals into slots, presses Submit | `POST /api/plan` `{ clientId, people, slots }` | Validates, loads the meals used, saves the week, builds the list in `grocery.js` | reads `meals`, `ingredients`; writes `plans` |
| Switches "By recipe" / "All together" | none | Nothing. Both views came back in the same response | none |
| Pastes a recipe link or ingredients | `POST /api/recipes/parse` `{ url }` or `{ text }` | Fetches the page and reads its recipe data (links), or parses each line (text). Returns a draft. Saves nothing | none |
| Fixes the draft and presses Save recipe | `POST /api/recipes` | Validates, scales amounts to 2 servings, saves the recipe and its ingredients | writes `meals`, `ingredients` |
| Removes one of their recipes | `DELETE /api/recipes/:id` | Deletes it if it belongs to that browser | deletes from `meals` (ingredients cascade) |

## Run locally

1. Create a free project at https://supabase.com.
2. In the Supabase SQL editor, run `supabase/schema.sql`, then `supabase/seed.sql`.
3. Copy `.env.example` to `.env`. Fill in `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (Project Settings > API).
4. Install and start:

```
npm install
npm start
```

Open http://localhost:3000. Run the unit tests with `npm test`.

## Deploy on Render

1. Push this repo to GitHub.
2. Render > New > Web Service > connect the repo.
3. Build command `npm install`, start command `npm start`.
4. Add environment variables `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
5. Deploy. Render sets `PORT` itself.

## Files

- `server.js`: routes, validation, database calls
- `parser.js`: reads ingredient lines ("1 1/2 cups flour") and recipe web pages. Pure functions, tested in `test/parser.test.js`
- `fetcher.js`: downloads a recipe page safely (blocks private addresses, limits redirects, size and time)
- `grocery.js`: the grocery math (scaling, adding across recipes, rounding). Pure functions, covered by `test/grocery.test.js`
- `public/`: the page (`index.html`, `style.css`, `app.js`)
- `supabase/schema.sql`, `supabase/seed.sql`: tables and 13 sample meals

## Adding your own recipes

Click **+ Add a recipe**, paste a link or the ingredients, and check what the app understood.
Fix any amount, unit or aisle, set the number of servings, and save. The recipe then shows up
in the meal library (marked "yours") and can be dragged into the week like any other meal.

- **Links** work when the site publishes standard recipe data, which most recipe sites do.
- **TikTok and Instagram links** do not contain the recipe. Copy the ingredients from the caption and use "Paste ingredients".
- Amounts are stored for 2 people, so a recipe for 4 is halved when it is saved.
- Recipes are private to the browser that added them (up to 50 per browser).
- If you set up the database before this feature existed, run `supabase/migration-custom-recipes.sql` once in the Supabase SQL editor.

## Notes

- There are no accounts yet. Each browser gets a random id stored in localStorage and its week is saved under that id.
- The service role key must stay on the server. Never put it in `public/` or commit `.env`.
- Add meals by inserting rows into `meals` and `ingredients`. Amounts are for 2 people. Units that add up across recipes: g, ml, tbsp, tsp, cup, each, can, clove, slice.
