const test = require('node:test');
const assert = require('node:assert');
const { buildGroceryList, formatAmount } = require('../grocery');

const meals = [
  { id: 'pasta', name: 'Spaghetti', type: 'dinner', ingredients: [
    { name: 'Garlic', amount: 2, unit: 'clove', aisle: 'Produce' },
    { name: 'Spaghetti', amount: 200, unit: 'g', aisle: 'Pantry' },
  ] },
  { id: 'curry', name: 'Curry', type: 'dinner', ingredients: [
    { name: 'Garlic', amount: 2, unit: 'clove', aisle: 'Produce' },
    { name: 'Olive oil', amount: 1, unit: 'tbsp', aisle: 'Pantry' },
  ] },
];

test('formats amounts', () => {
  assert.strictEqual(formatAmount(1.5, 'tbsp'), '1½ tbsp');
  assert.strictEqual(formatAmount(0.1, 'tsp'), '¼ tsp');
  assert.strictEqual(formatAmount(1.2, 'can'), '2 cans');
  assert.strictEqual(formatAmount(1, 'each'), '1');
  assert.strictEqual(formatAmount(203, 'g'), '205 g');
});

test('by recipe: multiplies by how often a meal is cooked', () => {
  const r = buildGroceryList(meals, { 'Mon-dinner': 'pasta', 'Wed-dinner': 'pasta' }, 2);
  assert.strictEqual(r.byRecipe.length, 1);
  assert.strictEqual(r.byRecipe[0].count, 2);
  assert.strictEqual(r.byRecipe[0].items.find((i) => i.name === 'Spaghetti').display, '400 g');
});

test('scales to party size', () => {
  const r = buildGroceryList(meals, { 'Mon-dinner': 'pasta' }, 4);
  assert.strictEqual(r.byRecipe[0].items.find((i) => i.name === 'Spaghetti').display, '400 g');
});

test('combined: same ingredient across recipes is added up and grouped by aisle', () => {
  const r = buildGroceryList(meals, { 'Mon-dinner': 'pasta', 'Tue-dinner': 'curry' }, 2);
  const produce = r.combined.find((g) => g.aisle === 'Produce');
  assert.deepStrictEqual(produce.items, [{ name: 'Garlic', display: '4 cloves' }]);
});

test('empty week gives an empty list', () => {
  const r = buildGroceryList(meals, {}, 2);
  assert.deepStrictEqual(r.byRecipe, []);
  assert.deepStrictEqual(r.combined, []);
});
