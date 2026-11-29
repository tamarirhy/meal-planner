// Pure grocery-list logic. No database or HTTP in here, so it is easy to test.
//
// meals: [{ id, name, type, ingredients: [{ name, amount, unit, aisle }] }]  (amounts are for 2 people)
// slots: { "Mon-breakfast": "oats", ... }
// people: 1-8

const AISLES = ['Produce', 'Protein', 'Dairy & eggs', 'Bakery', 'Pantry'];
const COUNT_UNITS = ['each', 'can', 'clove', 'slice'];
const FRACTIONS = { 0: '', 0.25: '¼', 0.5: '½', 0.75: '¾' };

// Turn a number and unit into text a shopper can use.
function formatAmount(n, unit) {
  let v;
  if (unit === 'g' || unit === 'ml') {
    v = Math.round(n / 5) * 5 || 5; // nearest 5
  } else if (COUNT_UNITS.includes(unit)) {
    v = Math.ceil(n - 1e-9); // you cannot buy 1.3 cans
  } else {
    const r = Math.max(0.25, Math.round(n * 4) / 4); // quarters for spoons and cups
    const whole = Math.floor(r);
    v = `${whole || ''}${FRACTIONS[r - whole]}`;
  }
  return `${v}${unitSuffix(unit, v)}`;
}

function unitSuffix(unit, v) {
  if (unit === 'each') return '';
  if (unit === 'can') return v === 1 ? ' can' : ' cans';
  if (unit === 'clove') return v === 1 ? ' clove' : ' cloves';
  if (unit === 'slice') return v === 1 ? ' slice' : ' slices';
  return ` ${unit}`;
}

// How many times each meal appears in the week: { oats: 2, pasta: 1 }
function countMeals(slots) {
  const counts = {};
  for (const id of Object.values(slots)) counts[id] = (counts[id] || 0) + 1;
  return counts;
}

function buildGroceryList(meals, slots, people) {
  const byId = Object.fromEntries(meals.map((m) => [m.id, m]));
  const counts = countMeals(slots);
  const factor = people / 2;

  // View 1: one block per recipe, amounts multiplied by how often it is cooked.
  const byRecipe = Object.keys(counts)
    .filter((id) => byId[id])
    .sort((a, b) => byId[a].name.localeCompare(byId[b].name))
    .map((id) => ({
      id,
      name: byId[id].name,
      count: counts[id],
      items: byId[id].ingredients.map((i) => ({
        name: i.name,
        display: formatAmount(i.amount * factor * counts[id], i.unit),
      })),
    }));

  // View 2: add the same ingredient and unit across recipes, then group by aisle.
  // Sum first and round once at the end, so 3 recipes needing 1 clove each gives 3 cloves.
  const totals = {};
  for (const id of Object.keys(counts)) {
    if (!byId[id]) continue;
    for (const i of byId[id].ingredients) {
      const key = `${i.name}|${i.unit}`;
      if (!totals[key]) totals[key] = { name: i.name, unit: i.unit, aisle: i.aisle, amount: 0 };
      totals[key].amount += i.amount * factor * counts[id];
    }
  }
  const combined = AISLES.map((aisle) => ({
    aisle,
    items: Object.values(totals)
      .filter((t) => t.aisle === aisle)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((t) => ({ name: t.name, display: formatAmount(t.amount, t.unit) })),
  })).filter((g) => g.items.length > 0);

  return { people, byRecipe, combined };
}

module.exports = { buildGroceryList, formatAmount, countMeals, AISLES };
