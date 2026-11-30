require('dotenv').config();
const path = require('path');
const crypto = require('node:crypto');
const express = require('express');
const { createClient } = require('@supabase/supabase-js');
const { buildGroceryList } = require('./grocery');
const { AISLES, ALLOWED_UNITS, parseIngredientText, extractRecipeFromHtml, scaleToTwo } = require('./parser');
const { fetchHtml, UserError } = require('./fetcher');

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, PORT = 3000 } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Copy .env.example to .env and fill them in.');
  process.exit(1);
}

// The service role key stays on the server. The browser never sees it.
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SLOTS = ['breakfast', 'lunch', 'dinner'];
const TYPES = ['breakfast', 'lunch', 'dinner'];

// Breakfast meals only go in breakfast slots. Lunch and dinner meals can go in either lunch or dinner.
const fitsSlot = (mealType, slot) => mealType === slot || (mealType !== 'breakfast' && slot !== 'breakfast');

// Browser ids are random strings. Only letters, digits and dashes are allowed, which also
// makes them safe to put inside a database filter.
const validClientId = (id) => typeof id === 'string' && /^[A-Za-z0-9-]{1,80}$/.test(id);

// A meal is visible to a browser if it is a built-in meal (client_id is null) or one that browser added.
const visibleTo = (clientId) => `client_id.is.null,client_id.eq.${clientId}`;

const app = express();
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// GET /api/meals?clientId=... -> built-in meals plus this browser's own recipes (fills the meal library)
app.get('/api/meals', async (req, res) => {
  const clientId = req.query.clientId;
  if (!validClientId(clientId)) return bad(res, 'clientId is required');
  const { data, error } = await supabase
    .from('meals')
    .select('id, name, type, minutes, client_id, source_url, ingredients(name, amount, unit, aisle)')
    .or(visibleTo(clientId))
    .order('name');
  if (error) return fail(res, error);
  res.json(data.map(({ client_id, ...meal }) => ({ ...meal, custom: client_id !== null })));
});

// GET /api/plan/:clientId -> the saved week for this browser, or an empty one
app.get('/api/plan/:clientId', async (req, res) => {
  if (!validClientId(req.params.clientId)) return bad(res, 'clientId is required');
  const { data, error } = await supabase
    .from('plans')
    .select('people, slots')
    .eq('client_id', req.params.clientId)
    .maybeSingle();
  if (error) return fail(res, error);
  res.json(data || { people: 2, slots: {}, saved: false });
});

// POST /api/plan { clientId, people, slots } -> saves the week and returns the grocery list
app.post('/api/plan', async (req, res) => {
  const { clientId, people, slots } = req.body || {};

  // 1. Validate what the browser sent. Never trust the client.
  if (!validClientId(clientId)) return bad(res, 'clientId is required');
  if (!Number.isInteger(people) || people < 1 || people > 8) return bad(res, 'people must be a whole number from 1 to 8');
  if (!slots || typeof slots !== 'object' || Array.isArray(slots)) return bad(res, 'slots must be an object');
  for (const [key, mealId] of Object.entries(slots)) {
    const [day, slot] = key.split('-');
    if (!DAYS.includes(day) || !SLOTS.includes(slot)) return bad(res, `Unknown slot: ${key}`);
    if (typeof mealId !== 'string') return bad(res, `Invalid meal in ${key}`);
  }

  // 2. Read the meals used in the plan (with ingredients) from the database.
  //    Only built-in meals and this browser's own recipes are allowed.
  const mealIds = [...new Set(Object.values(slots))];
  let meals = [];
  if (mealIds.length > 0) {
    const { data, error } = await supabase
      .from('meals')
      .select('id, name, type, ingredients(name, amount, unit, aisle)')
      .in('id', mealIds)
      .or(visibleTo(clientId));
    if (error) return fail(res, error);
    meals = data;
  }
  const byId = Object.fromEntries(meals.map((m) => [m.id, m]));
  for (const [key, mealId] of Object.entries(slots)) {
    if (!byId[mealId]) return bad(res, `Unknown meal: ${mealId}`);
    if (!fitsSlot(byId[mealId].type, key.split('-')[1])) return bad(res, `${byId[mealId].name} does not fit ${key}`);
  }

  // 3. Save the week (one row per browser, updated in place).
  const { error: saveError } = await supabase
    .from('plans')
    .upsert({ client_id: clientId, people, slots, updated_at: new Date().toISOString() }, { onConflict: 'client_id' });
  if (saveError) return fail(res, saveError);

  // 4. Work out the grocery list and send it back.
  res.json({ saved: true, groceries: buildGroceryList(meals, slots, people) });
});

// POST /api/recipes/parse { url } or { text } -> a draft recipe to review. Nothing is saved yet.
app.post('/api/recipes/parse', async (req, res) => {
  try {
    const { url, text } = req.body || {};

    if (typeof url === 'string' && url.trim()) {
      if (/(^|\.)tiktok\.com$/i.test(safeHost(url))) {
        throw new UserError('TikTok links do not include the recipe. Copy the ingredients from the caption or comments and paste them in the "Paste ingredients" tab.');
      }
      const html = await fetchHtml(url.trim());
      const draft = extractRecipeFromHtml(html);
      if (!draft) throw new UserError('Could not find a recipe on that page. Try the "Paste ingredients" tab instead.');
      return res.json({ ...draft, sourceUrl: url.trim() });
    }

    if (typeof text === 'string' && text.trim()) {
      const ingredients = parseIngredientText(text.slice(0, 20000));
      if (ingredients.length === 0) throw new UserError('Could not find any ingredients in that text. Put one ingredient per line, like "2 cups rice".');
      return res.json({ name: '', type: 'dinner', minutes: 30, servings: 2, ingredients: ingredients.slice(0, 40), sourceUrl: null });
    }

    throw new UserError('Paste a recipe link or the ingredients.');
  } catch (e) {
    if (e instanceof UserError) return bad(res, e.message);
    return fail(res, e);
  }
});

// POST /api/recipes { clientId, name, type, minutes, servings, sourceUrl, ingredients } -> saves a recipe
app.post('/api/recipes', async (req, res) => {
  const { clientId, name, type, minutes, servings, sourceUrl, ingredients } = req.body || {};

  // 1. Validate. The review form is just a form, so check everything again here.
  if (!validClientId(clientId)) return bad(res, 'clientId is required');
  if (typeof name !== 'string' || !name.trim() || name.length > 80) return bad(res, 'Give the recipe a name (80 characters or fewer).');
  if (!TYPES.includes(type)) return bad(res, 'Pick breakfast, lunch or dinner.');
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 600) return bad(res, 'Minutes must be a whole number from 0 to 600.');
  if (!Number.isInteger(servings) || servings < 1 || servings > 50) return bad(res, 'Servings must be a whole number from 1 to 50.');
  if (!Array.isArray(ingredients) || ingredients.length === 0 || ingredients.length > 40) return bad(res, 'Add between 1 and 40 ingredients.');
  for (const i of ingredients) {
    if (!i || typeof i.name !== 'string' || !i.name.trim() || i.name.length > 80) return bad(res, 'Every ingredient needs a name.');
    if (typeof i.amount !== 'number' || !(i.amount > 0) || i.amount > 100000) return bad(res, `Check the amount for ${i.name}.`);
    if (!ALLOWED_UNITS.includes(i.unit)) return bad(res, `Unknown unit for ${i.name}.`);
    if (!AISLES.includes(i.aisle)) return bad(res, `Unknown aisle for ${i.name}.`);
  }
  const link = typeof sourceUrl === 'string' && /^https?:\/\//i.test(sourceUrl) ? sourceUrl.slice(0, 500) : null;

  // 2. Limit how many recipes one browser can add.
  const { count, error: countError } = await supabase
    .from('meals').select('id', { count: 'exact', head: true }).eq('client_id', clientId);
  if (countError) return fail(res, countError);
  if (count >= 50) return bad(res, 'You can save up to 50 recipes. Remove one first.');

  // 3. Save the meal, then its ingredients. Amounts are stored for 2 people, like the built-in meals.
  const id = `c-${crypto.randomBytes(6).toString('hex')}`;
  const { error: mealError } = await supabase
    .from('meals').insert({ id, name: name.trim(), type, minutes, client_id: clientId, source_url: link });
  if (mealError) return fail(res, mealError);

  const rows = scaleToTwo(ingredients, servings).map((i) => ({
    meal_id: id, name: i.name.trim(), amount: i.amount, unit: i.unit, aisle: i.aisle,
  }));
  const { error: ingError } = await supabase.from('ingredients').insert(rows);
  if (ingError) {
    await supabase.from('meals').delete().eq('id', id); // do not leave a recipe with no ingredients
    return fail(res, ingError);
  }

  res.status(201).json({
    id, name: name.trim(), type, minutes, custom: true, source_url: link,
    ingredients: rows.map(({ meal_id, ...i }) => i),
  });
});

// DELETE /api/recipes/:id?clientId=... -> removes one of this browser's own recipes
app.delete('/api/recipes/:id', async (req, res) => {
  const clientId = req.query.clientId;
  if (!validClientId(clientId)) return bad(res, 'clientId is required');
  const { data, error } = await supabase
    .from('meals').delete().eq('id', req.params.id).eq('client_id', clientId).select('id');
  if (error) return fail(res, error);
  if (data.length === 0) return res.status(404).json({ error: 'Recipe not found.' });
  res.json({ deleted: true }); // ingredients are removed by the database (on delete cascade)
});

function safeHost(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}
function bad(res, message) {
  return res.status(400).json({ error: message });
}
function fail(res, error) {
  console.error(error);
  return res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

app.listen(PORT, () => console.log(`Meal planner running at http://localhost:${PORT}`));
