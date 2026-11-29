require('dotenv').config();
const path = require('path');
const express = require('express');
const { createClient } = require('@supabase/supabase-js');
const { buildGroceryList } = require('./grocery');

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, PORT = 3000 } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Copy .env.example to .env and fill them in.');
  process.exit(1);
}

// The service role key stays on the server. The browser never sees it.
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SLOTS = ['breakfast', 'lunch', 'dinner'];

// Breakfast meals only go in breakfast slots. Lunch and dinner meals can go in either lunch or dinner.
const fitsSlot = (mealType, slot) => mealType === slot || (mealType !== 'breakfast' && slot !== 'breakfast');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// GET /api/meals -> every meal with its ingredients (fills the meal library)
app.get('/api/meals', async (req, res) => {
  const { data, error } = await supabase
    .from('meals')
    .select('id, name, type, minutes, ingredients(name, amount, unit, aisle)')
    .order('name');
  if (error) return fail(res, error);
  res.json(data);
});

// GET /api/plan/:clientId -> the saved week for this browser, or an empty one
app.get('/api/plan/:clientId', async (req, res) => {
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
  if (typeof clientId !== 'string' || !clientId || clientId.length > 80) return bad(res, 'clientId is required');
  if (!Number.isInteger(people) || people < 1 || people > 8) return bad(res, 'people must be a whole number from 1 to 8');
  if (!slots || typeof slots !== 'object' || Array.isArray(slots)) return bad(res, 'slots must be an object');
  for (const [key, mealId] of Object.entries(slots)) {
    const [day, slot] = key.split('-');
    if (!DAYS.includes(day) || !SLOTS.includes(slot)) return bad(res, `Unknown slot: ${key}`);
    if (typeof mealId !== 'string') return bad(res, `Invalid meal in ${key}`);
  }

  // 2. Read the meals used in the plan (with ingredients) from the database.
  const mealIds = [...new Set(Object.values(slots))];
  let meals = [];
  if (mealIds.length > 0) {
    const { data, error } = await supabase
      .from('meals')
      .select('id, name, type, ingredients(name, amount, unit, aisle)')
      .in('id', mealIds);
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

function bad(res, message) {
  return res.status(400).json({ error: message });
}
function fail(res, error) {
  console.error(error);
  return res.status(500).json({ error: 'Database error. Please try again.' });
}

app.listen(PORT, () => console.log(`Meal planner running at http://localhost:${PORT}`));
