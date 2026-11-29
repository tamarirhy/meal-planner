# Walkthrough notes (3 to 5 minutes)

Rehearse this with the app running. Edit the "plan" part to match your proposal.

## 1. Demo (about 1 minute)
1. Open http://localhost:3000 (or the Render URL). Say: "This plans a week of meals and turns it into a grocery list."
2. Drag Berry overnight oats into Monday breakfast, a lunch into Monday lunch, a dinner into Monday dinner.
3. Try dragging a breakfast meal into a dinner slot. It is refused. That rule is enforced in the browser and again on the server.
4. Set people to 4, press Submit. Show "By recipe", then "All together".
5. Refresh the page. The week is still there, because it was saved in Supabase.

## 2. One feature end to end: Submit (about 2 minutes)
- **User:** presses "Submit and get grocery list".
- **Browser** (`public/app.js`, `submitPlan`): sends `POST /api/plan` with `{ clientId, people, slots }`. `slots` is like `{"Mon-dinner": "pasta"}`.
- **Server** (`server.js`, `POST /api/plan`), in four steps:
  1. Validates the input: people is 1 to 8, every slot name is a real day and slot.
  2. Reads the meals used in the plan, with their ingredients, from Supabase.
  3. Checks every meal exists and fits its slot.
  4. Upserts the week into the `plans` table (one row per browser), then calls `buildGroceryList`.
- **Grocery logic** (`grocery.js`): scales amounts by people / 2, multiplies by how many times a meal is used, adds the same ingredient across recipes, rounds once at the end (cans up, grams to 5, spoons to quarters).
- **Data:** reads `meals` and `ingredients`; writes `plans`.
- **Back in the browser:** draws the list. Switching views does not call the server again.

## 3. Plan vs proposal (about 1 minute)
- Done: drag and drop planner, Express API, Supabase tables, saved weeks, grocery list per recipe and combined, unit tests for the grocery math, deploy instructions for Render.
- Not done yet (edit to match your proposal): user accounts, adding your own recipes, pantry items ("I already have this"), pricing or store sections.
- Next: say which one you will finish next and why.

## Questions to be ready for
- Why compute the list on the server? One place for the rules, testable without a browser, and the browser stays simple.
- Why a service role key? Only the server touches the database. Row level security is on with no policies, so no one else can.
- Why `upsert`? One row per browser. Saving again updates it instead of adding a new row.
- What happens if the same ingredient has different units in two recipes? They stay on separate lines. Converting units is a possible next step.
