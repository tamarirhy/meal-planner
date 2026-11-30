const test = require('node:test');
const assert = require('node:assert');
const { parseIngredientLine, parseIngredientText, extractRecipeFromHtml, scaleToTwo } = require('../parser');
const { isBlockedAddress } = require('../fetcher');

const line = (s) => parseIngredientLine(s);

test('amounts and units', () => {
  assert.deepStrictEqual(line('1 1/2 cups all-purpose flour'), { name: 'All-purpose flour', amount: 1.5, unit: 'cup', aisle: 'Pantry', check: false });
  assert.strictEqual(line('½ tsp salt').amount, 0.5);
  assert.strictEqual(line('2 tablespoons olive oil').unit, 'tbsp');
  assert.strictEqual(line('3 cloves garlic, minced').name, 'Garlic');
  assert.strictEqual(line('3 cloves garlic, minced').unit, 'clove');
});

test('attached units and conversions', () => {
  const a = line('200g spaghetti');
  assert.strictEqual(a.amount, 200); assert.strictEqual(a.unit, 'g');
  const b = line('8 oz mozzarella');
  assert.strictEqual(b.amount, 227); assert.strictEqual(b.unit, 'g');
  const c = line('1 lb ground beef');
  assert.strictEqual(c.amount, 454); assert.strictEqual(c.aisle, 'Protein');
});

test('cans with a size in brackets', () => {
  const r = line('1 (14 oz) can diced tomatoes');
  assert.strictEqual(r.amount, 1); assert.strictEqual(r.unit, 'can'); assert.strictEqual(r.name, 'Tomatoes');
});

test('ranges use the larger number, counts use each', () => {
  assert.strictEqual(line('2-3 cloves garlic').amount, 3);
  const e = line('2 large eggs');
  assert.deepStrictEqual([e.amount, e.unit, e.name, e.aisle], [2, 'each', 'Eggs', 'Dairy & eggs']);
});

test('no amount: small for seasoning, flagged otherwise', () => {
  const salt = line('Salt to taste');
  assert.deepStrictEqual([salt.amount, salt.unit, salt.check], [0.25, 'tsp', false]);
  const x = line('Fresh basil');
  assert.deepStrictEqual([x.amount, x.unit, x.check], [1, 'each', true]);
});

test('aisle guesses', () => {
  assert.strictEqual(line('1 can coconut milk').aisle, 'Pantry');
  assert.strictEqual(line('1 tsp black pepper').aisle, 'Pantry');
  assert.strictEqual(line('2 cups chicken broth').aisle, 'Pantry');
  assert.strictEqual(line('1 red bell pepper').aisle, 'Produce');
  assert.strictEqual(line('4 slices bread').aisle, 'Bakery');
});

test('pasted text: heading, bullets, instructions ignored', () => {
  const text = `Easy garlic noodles

Ingredients:
- 8 oz spaghetti
- 3 cloves garlic, minced
- 2 tbsp butter

Instructions
Boil the pasta in salted water until it is just done, then toss everything together in a pan over low heat.`;
  const r = parseIngredientText(text);
  assert.deepStrictEqual(r.map((i) => i.name), ['Spaghetti', 'Garlic', 'Butter']);
});

test('web page with a recipe block', () => {
  const html = `<html><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite"},
    {"@type":"Recipe","name":"Lemon &amp; Herb Chicken","recipeYield":["4","4 servings"],"totalTime":"PT1H15M","recipeCategory":"Dinner",
     "recipeIngredient":["4 chicken thighs","2 tbsp olive oil","1 lemon"]}]}</script></html>`;
  const r = extractRecipeFromHtml(html);
  assert.strictEqual(r.name, 'Lemon & Herb Chicken');
  assert.strictEqual(r.servings, 4);
  assert.strictEqual(r.minutes, 75);
  assert.strictEqual(r.type, 'dinner');
  assert.strictEqual(r.ingredients.length, 3);
});

test('page without a recipe gives null', () => {
  assert.strictEqual(extractRecipeFromHtml('<html><body>Hello</body></html>'), null);
});

test('scaling to 2 servings', () => {
  const r = scaleToTwo([{ name: 'Rice', amount: 400, unit: 'g' }], 4);
  assert.strictEqual(r[0].amount, 200);
  assert.strictEqual(scaleToTwo([{ name: 'Egg', amount: 1, unit: 'each' }], 1)[0].amount, 2);
});

test('private addresses are blocked', () => {
  for (const ip of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.20.0.1', '169.254.169.254', '::1', '::ffff:127.0.0.1', 'fd00::1']) {
    assert.strictEqual(isBlockedAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '93.184.216.34']) assert.strictEqual(isBlockedAddress(ip), false, ip);
});
