(function () {
  'use strict';
  var DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  var SLOTS = ['breakfast', 'lunch', 'dinner'];

  var M = [], BY = {};          // meals from the server, and the same meals keyed by id
  var plan = {}, people = 2;    // plan looks like { "Mon-breakfast": "oats" }
  var filter = 'all', selected = null, view = 'recipe';
  var result = null;            // the grocery list the server sent back
  var timer = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function toast(t) { var el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { el.hidden = true; }, 2600); }

  // Same rule the server enforces: breakfast meals only in breakfast slots.
  function allowed(type, slot) { return type === slot || (type !== 'breakfast' && slot !== 'breakfast'); }

  // Each browser gets a random id, kept in localStorage, so it can get its saved week back.
  var clientId = (function () {
    try {
      var id = localStorage.getItem('mealplanner-client-id');
      if (!id) { id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'c-' + Date.now() + Math.random().toString(16).slice(2); localStorage.setItem('mealplanner-client-id', id); }
      return id;
    } catch (e) { return 'c-' + Date.now() + Math.random().toString(16).slice(2); }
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
      return '<button type="button" class="meal" draggable="true" data-id="' + m.id + '" data-type="' + m.type + '" aria-pressed="' + (selected === m.id) + '"><span><b>' + esc(m.name) + '</b><small>' + m.type + ' · ' + m.minutes + ' min</small></span></button>';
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
      headers: { 'Content-Type': 'application/json' },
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
      ? result.byRecipe.map(function (r) { return groupHtml(r.name, 'x' + r.count + (r.count === 1 ? ' meal' : ' meals'), r.items); }).join('')
      : result.combined.map(function (g) { return groupHtml(g.aisle, g.items.length + ' items', g.items); }).join('');
  }
  function listText() {
    var t = 'Grocery list (for ' + result.people + ')\n';
    if (view === 'recipe') result.byRecipe.forEach(function (r) { t += '\n' + r.name + ' (x' + r.count + ')\n' + r.items.map(function (i) { return '- ' + i.name + ': ' + i.display; }).join('\n') + '\n'; });
    else result.combined.forEach(function (g) { t += '\n' + g.aisle + '\n' + g.items.map(function (i) { return '- ' + i.name + ': ' + i.display; }).join('\n') + '\n'; });
    return t;
  }

  // ---- events
  $('tabs').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; filter = b.dataset.f; renderTabs(); renderMeals(); });
  $('meals').addEventListener('click', function (e) { var b = e.target.closest('.meal'); if (!b) return; selected = selected === b.dataset.id ? null : b.dataset.id; renderMeals(); });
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
  Promise.all([api('/api/meals'), api('/api/plan/' + encodeURIComponent(clientId))]).then(function (r) {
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
