// Turns recipe text into structured ingredients. Pure functions: no network, no database.
//
// An ingredient looks like { name, amount, unit, aisle, check }
//   amount is for the whole recipe as written, unit is one of ALLOWED_UNITS,
//   check is true when the parser had to guess and the user should look at it.

const AISLES = ['Produce', 'Protein', 'Dairy & eggs', 'Bakery', 'Pantry'];
const ALLOWED_UNITS = ['g', 'ml', 'tbsp', 'tsp', 'cup', 'each', 'can', 'clove', 'slice'];

// Words people write -> [unit we store, multiplier]. Weights and volumes are converted
// to g and ml so that the same ingredient from two recipes can be added together.
const UNIT_WORDS = {
  g: ['g', 1], gram: ['g', 1], grams: ['g', 1],
  kg: ['g', 1000], kilogram: ['g', 1000], kilograms: ['g', 1000],
  oz: ['g', 28.35], ounce: ['g', 28.35], ounces: ['g', 28.35],
  lb: ['g', 453.6], lbs: ['g', 453.6], pound: ['g', 453.6], pounds: ['g', 453.6],
  ml: ['ml', 1], milliliter: ['ml', 1], milliliters: ['ml', 1], millilitre: ['ml', 1], millilitres: ['ml', 1],
  l: ['ml', 1000], liter: ['ml', 1000], liters: ['ml', 1000], litre: ['ml', 1000], litres: ['ml', 1000],
  tsp: ['tsp', 1], teaspoon: ['tsp', 1], teaspoons: ['tsp', 1],
  tbsp: ['tbsp', 1], tbs: ['tbsp', 1], tablespoon: ['tbsp', 1], tablespoons: ['tbsp', 1],
  cup: ['cup', 1], cups: ['cup', 1],
  can: ['can', 1], cans: ['can', 1],
  clove: ['clove', 1], cloves: ['clove', 1],
  slice: ['slice', 1], slices: ['slice', 1],
  pinch: ['tsp', 0.25], dash: ['tsp', 0.25],
};

const FRACTION_CHARS = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
const FR = '[¼½¾⅓⅔⅛]';
const QTY_RE = new RegExp(
  `^(\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?\\s*${FR}|${FR}|\\d+(?:\\.\\d+)?)`
);

function toNumber(str) {
  const s = str.trim();
  let m;
  if ((m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/))) return Number(m[1]) + Number(m[2]) / Number(m[3]);
  if ((m = s.match(/^(\d+)\/(\d+)$/))) return Number(m[1]) / Number(m[2]);
  if ((m = s.match(new RegExp(`^(\\d+(?:\\.\\d+)?)\\s*(${FR})$`)))) return Number(m[1]) + FRACTION_CHARS[m[2]];
  if (FRACTION_CHARS[s]) return FRACTION_CHARS[s];
  return parseFloat(s);
}

// ---- guess the store aisle from the ingredient name
const AISLE_RULES = [
  ['Pantry', /broth|stock|bouillon|coconut (milk|cream)|peanut butter|almond butter|black pepper|peppercorn|cream of|butter bean|cornstarch|baking/i],
  ['Bakery', /\b(bread|buns?|bagels?|tortillas?|pita|naan|rolls?|baguette|wraps?|croissants?)\b/i],
  ['Protein', /\b(chicken|beef|pork|turkey|bacon|sausages?|ham|salmon|shrimp|fish|tuna|cod|tilapia|tofu|tempeh|steak|lamb|prosciutto)\b/i],
  ['Dairy & eggs', /\b(milk|cream|butter|cheese|cheddar|mozzarella|parmesan|feta|yogurt|yoghurt|eggs?|ricotta|mascarpone)\b/i],
  ['Produce', /\b(onions?|garlic|tomato(es)?|potato(es)?|peppers?|lettuce|romaine|spinach|kale|carrots?|celery|cucumbers?|avocados?|lemons?|limes?|apples?|bananas?|berries|strawberr(y|ies)|blueberr(y|ies)|mushrooms?|broccoli|cauliflower|zucchini|ginger|cilantro|parsley|basil|mint|scallions?|green onions?|herbs?|corn|peas?|cabbage|squash|oranges?|mangos?|pineapple|grapes?|eggplant|asparagus|green beans?|jalape(ñ|n)os?|shallots?|arugula|leeks?|radish(es)?|beets?)\b/i],
];
function guessAisle(name) {
  for (const [aisle, re] of AISLE_RULES) if (re.test(name)) return aisle;
  return 'Pantry';
}

// ---- one ingredient line, for example "1 1/2 cups flour" or "3 cloves garlic, minced"
function parseIngredientLine(raw) {
  let s = String(raw).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^[-•*·▪◦☐□✓✔]+\s*/, '');
  if (!s) return null;

  // "1-2 cloves" or "2 to 3 cloves": use the larger number so you do not run short.
  s = s.replace(/^(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)(?=\s|[a-zA-Z])/, '$2');
  s = s.replace(/^(an?)\s+/i, '1 ');

  let amount = null;
  let unit = 'each';
  let check = false;
  const q = s.match(QTY_RE);
  if (q) {
    amount = toNumber(q[1]);
    s = s.slice(q[0].length).trim();
  }

  s = s.replace(/^\([^)]*\)\s*/, ''); // "1 (14 oz) can tomatoes" -> "1 can tomatoes"
  const u = s.match(/^([a-zA-Z]+)\.?(?=\s|$)/);
  if (u && UNIT_WORDS[u[1].toLowerCase()]) {
    const [canonical, mult] = UNIT_WORDS[u[1].toLowerCase()];
    unit = canonical;
    if (amount !== null) amount *= mult;
    s = s.slice(u[0].length).trim();
  }

  let name = s
    .replace(/\([^)]*\)/g, '')
    .split(/,|;| - /)[0]
    .replace(/^of\s+/i, '')
    .replace(/\b(to taste|optional|for serving|for garnish|as needed)\b/gi, '')
    .replace(/\b(large|medium|small|fresh|freshly|ripe|chopped|diced|minced|sliced|grated|shredded|finely|roughly|thinly)\b/gi, '')
    .replace(/[^\p{L}\p{N}\s&'’\-\/]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name) return null;

  if (amount === null) {
    // "salt to taste" and "a pinch of pepper" need a small amount, anything else needs a look.
    if (/to taste|as needed|pinch|dash/i.test(raw)) { amount = 0.25; unit = 'tsp'; }
    else { amount = 1; unit = 'each'; check = true; }
  }
  if (unit === 'g' || unit === 'ml') amount = Math.round(amount);
  else amount = Math.round(amount * 100) / 100;
  if (!(amount > 0)) { amount = 1; check = true; }

  name = name.charAt(0).toUpperCase() + name.slice(1);
  return { name, amount, unit, aisle: guessAisle(name), check };
}

// ---- a block of pasted text: a caption, a copied recipe, or just a list of ingredients
function parseIngredientText(text) {
  let lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  const start = lines.findIndex((l) => /^ingredients?\s*:?$/i.test(l));
  if (start !== -1) {
    lines = lines.slice(start + 1);
    const end = lines.findIndex((l) => /^(instructions?|directions?|method|steps?|preparation)\s*:?$/i.test(l));
    if (end !== -1) lines = lines.slice(0, end);
  }

  const out = [];
  for (const line of lines) {
    if (/:$/.test(line) && line.length < 40) continue;            // "For the sauce:"
    if (line.length > 90 && line.split(' ').length > 14) continue; // a sentence of instructions
    const parsed = parseIngredientLine(line);
    if (parsed) out.push(parsed);
  }
  return out;
}

// ---- web pages: most recipe sites describe the recipe in a JSON-LD block for search engines
function decodeEntities(s) {
  return String(s)
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function findRecipeNode(node) {
  if (Array.isArray(node)) {
    for (const n of node) { const r = findRecipeNode(n); if (r) return r; }
    return null;
  }
  if (!node || typeof node !== 'object') return null;
  const types = [].concat(node['@type'] || []);
  if (types.includes('Recipe')) return node;
  return findRecipeNode(node['@graph']) || findRecipeNode(node.mainEntity) || null;
}

function parseDuration(iso) {
  const m = String(iso || '').match(/^P(?:\d+D)?T?(?:(\d+)H)?(?:(\d+)M)?/i);
  if (!m) return null;
  const mins = (Number(m[1]) || 0) * 60 + (Number(m[2]) || 0);
  return mins > 0 ? mins : null;
}

function guessType(recipe) {
  const words = [].concat(recipe.recipeCategory || [], recipe.keywords || [], recipe.name || []).join(' ').toLowerCase();
  if (/breakfast|brunch|pancake|oatmeal|omelet|smoothie/.test(words)) return 'breakfast';
  if (/lunch|salad|sandwich|soup|wrap/.test(words)) return 'lunch';
  return 'dinner';
}

function extractRecipeFromHtml(html) {
  const blocks = [...String(html).matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const b of blocks) {
    let data;
    try { data = JSON.parse(b[1].trim()); } catch { continue; }
    const r = findRecipeNode(data);
    if (!r || !Array.isArray(r.recipeIngredient)) continue;

    const yieldText = [].concat(r.recipeYield || [])[0];
    const servings = Number(String(yieldText || '').match(/\d+/)?.[0]) || 2;
    const ingredients = r.recipeIngredient
      .map((line) => parseIngredientLine(decodeEntities(line)))
      .filter(Boolean);
    if (ingredients.length === 0) continue;

    return {
      name: decodeEntities(r.name || 'My recipe').trim().slice(0, 80),
      type: guessType(r),
      minutes: parseDuration(r.totalTime) || (parseDuration(r.prepTime) || 0) + (parseDuration(r.cookTime) || 0) || 30,
      servings: Math.min(50, Math.max(1, servings)),
      ingredients,
    };
  }
  return null;
}

// Stored amounts are for 2 people. A recipe written for 4 is halved, one for 1 is doubled.
function scaleToTwo(ingredients, servings) {
  const factor = 2 / servings;
  return ingredients.map((i) => ({
    ...i,
    amount: Math.round(i.amount * factor * 100) / 100,
  }));
}

module.exports = {
  AISLES, ALLOWED_UNITS, parseIngredientLine, parseIngredientText,
  extractRecipeFromHtml, scaleToTwo, guessAisle, parseDuration,
};
