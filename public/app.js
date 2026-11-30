(function () {
  'use strict';
  var DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  var SLOTS = ['breakfast', 'lunch', 'dinner'];
  var UNITS = ['g', 'ml', 'tbsp', 'tsp', 'cup', 'each', 'can', 'clove', 'slice'];
  var AISLES = ['Produce', 'Protein', 'Dairy & eggs', 'Bakery', 'Pantry'];
  var JSON_HEADERS = { 'Content-Type': 'application/json' };

  var M = [], BY = {};          // meals from the server, and the same meals keyed by id
  var plan = {}, people = 2;    // plan looks like { "Mon-breakfast": "oats" }
  var filter = 'all', selected = null, view = 'recipe';
  var result = null;            // the grocery list the server sent back
  var timer = null;
  var draft = null;             // the recipe being reviewed in the "Add a recipe" window
  var addMode = 'link';

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(t) { var el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { el.hidden = true; }, 2600); }

  // Same rule the server enforces: breakfast meals only in breakfast slots.
  function allowed(type, slot) { return type === slot || (type !== 'breakfast' && slot !== 'breakfast'); }

  // Each browser gets a random id, kept in localStorage, so it can get its saved week and recipes back.
  var clientId = (function () {
    try {
      var id = localStorage.getItem('mealplanner-client-id');
      if (!id) { id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'c-' + Date.now() + Math.random().toString(16).slice(2).replace(/[^a-z0-9]/g, ''); localStorage.setItem('mealplanner-client-id', id); }
      return id;
    } catch (e) { return 'c-' + Date.now() + Math.random().toString(16).slice(2).replace(/[^a-z0-9]/g, ''); }
  })();

  // Small wrapper around fetch that turns error responses into thrown errors.
  function api(path, options) {
    return fetch(path, options).then(function (r) {
      return r.json().then(function (body) {
        if (!r.ok) throw new Error(body.error || 'Request failed');
        return body;
      });
    });
  }

  // ---- meal library
  function renderTabs() {
    var t = [['all', 'All'], ['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner']];
    $('tabs').innerHTML = t.map(function (x) { return '<button type="button" data-f="' + x[0] + '" aria-pressed="' + (filter === x[0]) + '">' + x[1] + '</button>'; }).join('');
  }
  function renderMeals() {
    $('meals').innerHTML = M.filter(function (m) { return filter === 'all' || m.type === filter; }).map(function (m) {
      return '<div class="mealwrap"><button type="button" class="meal" draggable="true" data-id="' + m.id + '" data-type="' + m.type + '" aria-pressed="' + (selected === m.id) + '"><span><b>' + esc(m.name) + '</b><small>' + m.type + ' · ' + m.minutes + ' min' + (m.custom ? ' · <span class="yours">yours</span>' : '') + '</small></span></button>' +
        (m.custom ? '<button type="button" class="del" data-del="' + m.id + '" aria-label="Remove ' + esc(m.name) + '">×</button>' : '') + '</div>';
    }).join('');
  }

  // ---- week grid
  function renderWeek() {
    $('week').innerHTML = DAYS.map(function (d) {
      return '<div class="day"><div class="dayname">' + d + '</div>' + SLOTS.map(function (s) {
        var k = d + '-' + s, m = plan[k] && BY[plan[k]];
        if (m) return '<div class="slot filled" data-slot="' + s + '" data-key="' + k + '" draggable="true"><span class="label">' + s + '</span><span class="name">' + esc(m.name) + '</span><button type="button" class="x" data-rm="' + k + '" aria-label="Remove ' + esc(m.name) + ' from ' + d + ' ' + s + '">×</button></div>';
        return '<div class="slot" data-slot="' + s + '" data-key="' + k + '" tabindex="0" role="button" aria-label="' + d + ' ' + s + ', empty"><span class="label">' + s + '</span><span class="hint">Drop a meal</span></div>';
      }).join('') + '</div>';
    }).join('');
    var n = Object.keys(plan).length;
    $('count').textContent = n + ' of 21 meals planned';
    $('submit').disabled = n === 0;
  }

  // The plan changed. If a list is already showing, refresh it after a short pause.
  function planChanged() {
    renderWeek();
    if (result) { clearTimeout(timer); timer = setTimeout(submitPlan, 400); }
  }
  function place(key, id) {
    if (!allowed(BY[id].type, key.split('-')[1])) { toast('Breakfast meals go in breakfast slots. Lunch and dinner meals go in lunch or dinner slots.'); return; }
    plan[key] = id; planChanged();
  }

  // ---- talking to the server
  // POST /api/plan: the server saves the week and sends back the grocery list.
  function submitPlan() {
    return api('/api/plan', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ clientId: clientId, people: people, slots: plan })
    }).then(function (body) {
      result = body.groceries;
      renderList();
    }).catch(function (e) { toast(e.message); });
  }

  // ---- grocery list (the server did the math, so this only draws it)
  function groupHtml(title, small, items) {
    return '<div class="group"><h3>' + esc(title) + '<small>' + esc(small) + '</small></h3><ul>' + items.map(function (i) {
      return '<li><label><input type="checkbox"><span>' + esc(i.name) + '</span><span class="amt">' + esc(i.display) + '</span></label></li>';
    }).join('') + '</ul></div>';
  }
  function renderList() {
    $('groceries').hidden = false;
    $('gnote').textContent = 'Amounts are totals for ' + result.people + ' ' + (result.people === 1 ? 'person' : 'people') + ', multiplied by how many times each recipe appears in your week. Saved.';
    if (!result.byRecipe.length) { $('groups').innerHTML = '<p class="empty">Add a meal to your week to build a list.</p>'; return; }
    $('groups').innerHTML = view === 'recipe'
      ? result.byRecipe.map(function (r) { return groupHtml(r.name, r.count + (r.count === 1 ? ' meal' : ' meals') + ' for ' + result.people, r.items); }).join('')
      : result.combined.map(function (g) { return groupHtml(g.aisle, g.items.length + ' items', g.items); }).join('');
  }
  function listText() {
    var t = 'Grocery list (for ' + result.people + ')\n';
    if (view === 'recipe') result.byRecipe.forEach(function (r) { t += '\n' + r.name + ' (x' + r.count + ')\n' + r.items.map(function (i) { return '- ' + i.name + ': ' + i.display; }).join('\n') + '\n'; });
    else result.combined.forEach(function (g) { t += '\n' + g.aisle + '\n' + g.items.map(function (i) { return '- ' + i.name + ': ' + i.display; }).join('\n') + '\n'; });
    return t;
  }

  // ---- add a recipe: paste a link or ingredients, review what the server understood, save
  var dlg = $('recipe-dialog');

  function setAddMode(m) {
    addMode = m;
    $('m-link').setAttribute('aria-pressed', m === 'link');
    $('m-text').setAttribute('aria-pressed', m === 'text');
    $('r-link').hidden = m !== 'link';
    $('r-paste').hidden = m !== 'text';
  }
  function openAdd() {
    draft = null;
    $('r-url').value = ''; $('r-text').value = ''; $('r-error').textContent = '';
    $('r-step1').hidden = false; $('r-step2').hidden = true;
    setAddMode('link');
    dlg.showModal();
  }
  function rowHtml(i) {
    return '<div class="irow' + (i.check ? ' check' : '') + '">' +
      '<input class="iamt" type="number" min="0" step="any" value="' + esc(i.amount) + '" aria-label="Amount">' +
      '<select class="iunit" aria-label="Unit">' + UNITS.map(function (u) { return '<option' + (u === i.unit ? ' selected' : '') + '>' + u + '</option>'; }).join('') + '</select>' +
      '<input class="iname" type="text" maxlength="80" value="' + esc(i.name) + '" aria-label="Ingredient name">' +
      '<select class="iaisle" aria-label="Store aisle">' + AISLES.map(function (a) { return '<option' + (a === i.aisle ? ' selected' : '') + '>' + esc(a) + '</option>'; }).join('') + '</select>' +
      '<button type="button" class="irm" aria-label="Remove ingredient">×</button></div>';
  }
  function showReview(d) {
    draft = d;
    $('r-name').value = d.name || '';
    $('r-type').value = d.type;
    $('r-min').value = d.minutes;
    $('r-serv').value = d.servings;
    $('r-rows').innerHTML = d.ingredients.map(rowHtml).join('');
    var n = d.ingredients.filter(function (i) { return i.check; }).length;
    $('r-note').textContent = 'Found ' + d.ingredients.length + ' ingredients.' + (n ? ' ' + n + ' with a highlighted amount had no number, so check them.' : '') + (d.name ? '' : ' Give the recipe a name.');
    $('r-error').textContent = '';
    $('r-step1').hidden = true; $('r-step2').hidden = false;
    $('r-name').focus();
  }
  function readRows() {
    return Array.prototype.map.call($('r-rows').querySelectorAll('.irow'), function (r) {
      return { name: r.querySelector('.iname').value.trim(), amount: parseFloat(r.querySelector('.iamt').value), unit: r.querySelector('.iunit').value, aisle: r.querySelector('.iaisle').value };
    });
  }

  $('add-recipe').addEventListener('click', openAdd);
  $('r-close').addEventListener('click', function () { dlg.close(); });
  $('m-link').addEventListener('click', function () { setAddMode('link'); });
  $('m-text').addEventListener('click', function () { setAddMode('text'); });
  $('r-back').addEventListener('click', function () { $('r-step1').hidden = false; $('r-step2').hidden = true; $('r-error').textContent = ''; });
  $('r-addrow').addEventListener('click', function () { $('r-rows').insertAdjacentHTML('beforeend', rowHtml({ name: '', amount: 1, unit: 'each', aisle: 'Pantry', check: false })); $('r-rows').lastElementChild.querySelector('.iname').focus(); });
  $('r-rows').addEventListener('click', function (e) { var b = e.target.closest('.irm'); if (b) b.closest('.irow').remove(); });

  // POST /api/recipes/parse: the server reads the link or the text and sends back a draft. Nothing is saved yet.
  $('r-read').addEventListener('click', function () {
    var body = addMode === 'link' ? { url: $('r-url').value } : { text: $('r-text').value };
    var btn = $('r-read');
    btn.disabled = true; btn.textContent = 'Reading…'; $('r-error').textContent = '';
    api('/api/recipes/parse', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) })
      .then(showReview)
      .catch(function (e) { $('r-error').textContent = e.message; })
      .then(function () { btn.disabled = false; btn.textContent = 'Read recipe'; });
  });

  // POST /api/recipes: save the reviewed recipe, then add it to the library.
  $('r-save').addEventListener('click', function () {
    var rows = readRows(), name = $('r-name').value.trim();
    if (!name) { $('r-error').textContent = 'Give the recipe a name.'; $('r-name').focus(); return; }
    if (!rows.length) { $('r-error').textContent = 'Add at least one ingredient.'; return; }
    for (var i = 0; i < rows.length; i++) {
      if (!rows[i].name) { $('r-error').textContent = 'Every ingredient needs a name. Remove the empty row.'; return; }
      if (!(rows[i].amount > 0)) { $('r-error').textContent = 'Check the amount for ' + rows[i].name + '.'; return; }
    }
    var btn = $('r-save');
    btn.disabled = true; btn.textContent = 'Saving…'; $('r-error').textContent = '';
    api('/api/recipes', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        clientId: clientId, name: name, type: $('r-type').value,
        minutes: parseInt($('r-min').value, 10), servings: parseInt($('r-serv').value, 10),
        sourceUrl: draft && draft.sourceUrl, ingredients: rows
      })
    }).then(function (meal) {
      M.push(meal); BY[meal.id] = meal;
      M.sort(function (a, b) { return a.name.localeCompare(b.name); });
      filter = 'all'; selected = meal.id;
      renderTabs(); renderMeals();
      dlg.close();
      toast('Saved. Drag "' + meal.name + '" into your week.');
    }).catch(function (e) { $('r-error').textContent = e.message; })
      .then(function () { btn.disabled = false; btn.textContent = 'Save recipe'; });
  });

  // DELETE /api/recipes/:id: remove one of your own recipes.
  function removeRecipe(id) {
    var m = BY[id];
    if (!m || !window.confirm('Remove "' + m.name + '" from your recipes?')) return;
    api('/api/recipes/' + encodeURIComponent(id) + '?clientId=' + encodeURIComponent(clientId), { method: 'DELETE' }).then(function () {
      M = M.filter(function (x) { return x.id !== id; }); delete BY[id];
      if (selected === id) selected = null;
      Object.keys(plan).forEach(function (k) { if (plan[k] === id) delete plan[k]; });
      renderMeals(); planChanged();
    }).catch(function (e) { toast(e.message); });
  }

  // ---- events
  $('tabs').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; filter = b.dataset.f; renderTabs(); renderMeals(); });
  $('meals').addEventListener('click', function (e) {
    var d = e.target.closest('.del'); if (d) { removeRecipe(d.dataset.del); return; }
    var b = e.target.closest('.meal'); if (!b) return;
    selected = selected === b.dataset.id ? null : b.dataset.id; renderMeals();
  });
  $('meals').addEventListener('dragstart', function (e) { var b = e.target.closest('.meal'); if (!b) return; e.dataTransfer.setData('text/plain', 'lib:' + b.dataset.id); e.dataTransfer.effectAllowed = 'copy'; });
  var week = $('week');
  week.addEventListener('dragstart', function (e) { var s = e.target.closest('.slot.filled'); if (!s) return; e.dataTransfer.setData('text/plain', 'slot:' + s.dataset.key); e.dataTransfer.effectAllowed = 'move'; });
  week.addEventListener('dragover', function (e) { var s = e.target.closest('.slot'); if (!s) return; e.preventDefault(); s.classList.add('over'); });
  week.addEventListener('dragleave', function (e) { var s = e.target.closest('.slot'); if (s) s.classList.remove('over'); });
  week.addEventListener('drop', function (e) {
    var s = e.target.closest('.slot'); if (!s) return; e.preventDefault(); s.classList.remove('over');
    var d = (e.dataTransfer.getData('text/plain') || '').split(':'), kind = d[0], val = d.slice(1).join(':');
    if (kind === 'lib' && BY[val]) place(s.dataset.key, val);
    else if (kind === 'slot' && plan[val] && val !== s.dataset.key) {
      // Moving a meal from one slot to another. If the target is taken, the two swap.
      var id = plan[val], prev = plan[s.dataset.key];
      if (!allowed(BY[id].type, s.dataset.slot)) { toast('That meal does not fit a ' + s.dataset.slot + ' slot.'); return; }
      if (prev && !allowed(BY[prev].type, val.split('-')[1])) { delete plan[val]; plan[s.dataset.key] = id; }
      else { if (prev) plan[val] = prev; else delete plan[val]; plan[s.dataset.key] = id; }
      planChanged();
    }
  });
  week.addEventListener('click', function (e) {
    var x = e.target.closest('[data-rm]');
    if (x) { delete plan[x.dataset.rm]; planChanged(); return; }
    var s = e.target.closest('.slot');
    if (s && selected) place(s.dataset.key, selected);
    else if (s && !plan[s.dataset.key]) toast('Pick a meal first, then tap a slot.');
  });
  week.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && selected) { var s = e.target.closest('.slot'); if (s) { e.preventDefault(); place(s.dataset.key, selected); } }
  });
  $('clear').addEventListener('click', function () { plan = {}; planChanged(); });
  $('submit').addEventListener('click', function () { submitPlan().then(function () { $('groceries').scrollIntoView({ behavior: 'smooth', block: 'start' }); }); });
  function setPeople(n) { people = Math.min(8, Math.max(1, n)); $('people').textContent = people; if (result) { clearTimeout(timer); timer = setTimeout(submitPlan, 400); } }
  $('less').addEventListener('click', function () { setPeople(people - 1); });
  $('more').addEventListener('click', function () { setPeople(people + 1); });
  function setView(v) { view = v; $('v-recipe').setAttribute('aria-pressed', v === 'recipe'); $('v-all').setAttribute('aria-pressed', v === 'all'); if (result) renderList(); }
  $('v-recipe').addEventListener('click', function () { setView('recipe'); });
  $('v-all').addEventListener('click', function () { setView('all'); });
  $('copy').addEventListener('click', function () {
    if (!result) return;
    var t = listText();
    function fallback() { var ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); toast('List copied'); } catch (e) { toast('Select the list and copy it'); } document.body.removeChild(ta); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { toast('List copied'); }, fallback); else fallback();
  });

  // ---- start: load the meals and this browser's saved week from the server
  $('meals').innerHTML = '<p class="hint">Loading meals…</p>';
  renderTabs(); renderWeek();
  Promise.all([api('/api/meals?clientId=' + encodeURIComponent(clientId)), api('/api/plan/' + encodeURIComponent(clientId))]).then(function (r) {
    M = r[0]; M.forEach(function (m) { BY[m.id] = m; });
    // Ignore saved meals that no longer exist in the database.
    Object.keys(r[1].slots).forEach(function (k) { if (BY[r[1].slots[k]]) plan[k] = r[1].slots[k]; });
    people = r[1].people; $('people').textContent = people;
    renderMeals(); renderWeek();
  }).catch(function (e) {
    $('meals').innerHTML = '<p class="hint">Could not load meals. Is the server running and the database set up?</p>';
    toast(e.message);
  });
})();
