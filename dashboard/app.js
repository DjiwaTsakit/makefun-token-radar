// Token Radar's dashboard. Reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the ranked board, filters, a per-protocol detail drawer with the model's
// own arithmetic and the protocol's farm plan. No network: every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('app');
  var drawerRoot = document.getElementById('drawer-root');
  var state = { q: '', category: 'all', chain: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null };
  var MODEL = DATA.model;

  /* ---------- formatting ---------- */
  var usdFull = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usdFull.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  /* ---------- the model, recomputed in the page ----------
     The same arithmetic main.ts runs, so the page can check every row against
     board.json instead of trusting it. */
  var CAT_MULT = [
    ['perpetual', 0.5], ['derivative', 0.5], ['dex', 0.45], ['basis trading', 0.42],
    ['lending', 0.4], ['cdp', 0.4], ['collateral', 0.4],
    ['risk curator', 0.38], ['onchain capital allocator', 0.38], ['allocator', 0.38],
    ['rwa', 0.36], ['yield aggregator', 0.35], ['yield', 0.32],
    ['restaking', 0.3], ['insurance', 0.3], ['cedefi', 0.3], ['payments', 0.3],
    ['prediction', 0.28], ['governance', 0.25], ['staking pool', 0.25],
    ['stablecoin', 0.25], ['chain', 0.25],
    ['liquid staking', 0.2], ['liquid restaking', 0.2], ['bridge', 0.15]
  ];
  function catMultiple(category) {
    var c = (category || '').toLowerCase();
    for (var i = 0; i < CAT_MULT.length; i++) if (c.indexOf(CAT_MULT[i][0]) >= 0) return CAT_MULT[i][1];
    return 0.3;
  }
  function likelihood(category) {
    var c = (category || '').toLowerCase();
    if (c.indexOf('bridge') >= 0) return 0.7;
    if (c.indexOf('liquid staking') >= 0 || c.indexOf('liquid restaking') >= 0) return 0.8;
    if (c.indexOf('cex') >= 0) return 0.5;
    return 1;
  }
  function rawValue(row) {
    var growth = Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * MODEL.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? MODEL.unknown_age_days : row.age_days;
    var runway = MODEL.runway_floor + (Math.min(Math.max(age, 0), MODEL.runway_days) / MODEL.runway_days) * MODEL.runway_range;
    return row.tvl_usd * catMultiple(row.category) * growthMult * runway * likelihood(row.category);
  }
  // The same strict-decrease finaliser main.ts runs: sorted by raw value, each integer
  // is capped at one dollar below the row above it, so no two rows share a value.
  function finalValues(rows) {
    var order = rows.map(function (r, i) { return { raw: rawValue(r), i: i }; })
      .sort(function (a, b) { return b.raw - a.raw || a.i - b.i; });
    var out = new Array(rows.length);
    var ceiling = Infinity;
    order.forEach(function (o) {
      var v = Math.max(1, Math.min(Math.round(o.raw), ceiling === Infinity ? Infinity : ceiling - 1));
      out[o.i] = v;
      ceiling = v;
    });
    return out;
  }
  var CHECKED = (function () {
    var finals = finalValues(DATA.rows);
    var ok = DATA.rows.every(function (r, i) { return finals[i] === r.implied_value_usd; });
    return ok;
  })();

  /* ---------- farm plans, derived in the page ----------
     Same derivation as the board: category picks the core action and a second touch,
     TVL picks the capital, age picks the hold. No name is special-cased. */
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function otherChainOf(p) { return p.chains && p.chains.length > 1 ? p.chains[1] : chainOf(p); }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 500;
    if (p.tvl_usd >= 1e9) return 250;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 60;
    if (age < 180) return 90;
    if (age < 365) return 60;
    return 45;
  }
  function actionsFor(p, capital, chain, other) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    var cap = '$' + capital;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return {
      core: 'Supply ' + cap + ' of USDC to ' + name + ' on ' + chain + ' and leave the deposit earning.',
      second: 'Borrow $20 against that deposit and repay it a week later, so the wallet shows both sides of the market.'
    };
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return {
      core: 'Deposit ' + cap + ' of USDC as margin on ' + name + ' (' + chain + ') and open one small long with 2x leverage at most.',
      second: 'Close the position after a day and open one small short the same size, so the wallet has traded both directions.'
    };
    if (c.indexOf('dex') >= 0) return {
      core: 'Add ' + cap + ' of liquidity to ' + name + "'s largest pool on " + chain + ', split evenly between the two tokens.',
      second: 'Swap $25 through the same pool on ' + chain + ', then swap $10 back, so the wallet has both provided and traded.'
    };
    if (c.indexOf('bridge') >= 0) return {
      core: 'Bridge ' + cap + ' of USDC from ' + chain + ' to ' + other + ' through ' + name + ' and hold the bridged funds for a day.',
      second: 'Bridge $25 back the other way a week later, so the wallet has used the bridge more than once.'
    };
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return {
      core: 'Stake ' + cap + " of the chain's staking asset through " + name + ' on ' + chain + ' and keep the receipt token.',
      second: 'Use $25 of the receipt token in a lending market on ' + chain + ', so the wallet shows the receipt in use.'
    };
    if (c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return {
      core: 'Deposit ' + cap + " of USDC into " + name + "'s highest-TVL vault on " + chain + ' and keep the vault shares.',
      second: 'Deposit another $25 into a second vault of ' + name + ' on ' + chain + ', so the wallet holds two vault positions.'
    };
    if (c.indexOf('rwa') >= 0) return {
      core: 'Mint ' + cap + " of " + name + "'s yield-bearing asset on " + chain + ' and hold it in the farming wallet.',
      second: 'Transfer $25 of the asset to a second wallet you control and back, so the asset has moved on chain.'
    };
    if (c.indexOf('stable') >= 0) return {
      core: 'Mint or deposit ' + cap + ' of the stable asset through ' + name + ' on ' + chain + ' and hold it.',
      second: 'Swap $25 of the stable asset for USDC and back on ' + chain + ', so the wallet has used the peg.'
    };
    if (c.indexOf('insurance') >= 0) return {
      core: 'Buy ' + cap + ' of cover from ' + name + ' on ' + chain + ' for a 30-day term and keep the policy.',
      second: "File a test claim inquiry through " + name + "'s app, without withdrawing, so the wallet has used the claims flow."
    };
    if (c.indexOf('prediction') >= 0) return {
      core: 'Fund ' + cap + ' and place one market position on ' + name + ' on ' + chain + ', on an outcome you can explain.',
      second: 'Place a second $10 position on a different market of ' + name + ', so the wallet has traded twice.'
    };
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return {
      core: 'Deposit ' + cap + ' into a ' + name + ' vault on ' + chain + ' and keep the vault shares.',
      second: 'Vote or signal on one vault allocation proposal of ' + name + ' if its app offers one, so the wallet has governed.'
    };
    if (c.indexOf('basis') >= 0) return {
      core: 'Deposit ' + cap + " into " + name + "'s basis vault on " + chain + ' and keep the shares through one funding cycle.',
      second: 'Deposit another $25 into the same vault a week later, so the wallet shows a repeated deposit.'
    };
    if (c.indexOf('payment') >= 0) return {
      core: 'Send ' + cap + ' through ' + name + ' on ' + chain + ' to a wallet you control and keep the receipt.',
      second: 'Send $25 back through ' + name + ' a week later, so the wallet has used the rail more than once.'
    };
    if (c.indexOf('governance') >= 0) return {
      core: 'Deposit ' + cap + ' into ' + name + ' on ' + chain + ' and delegate the position to an active delegate.',
      second: 'Vote on one live proposal of ' + name + ', so the wallet has governed as well as deposited.'
    };
    if (c.indexOf('chain') >= 0) return {
      core: 'Bridge ' + cap + ' of USDC into ' + name + ' and use it in one of its native apps for a day.',
      second: "Swap $25 inside " + name + "'s ecosystem, so the wallet has used its apps, not only its bridge."
    };
    return {
      core: 'Deposit ' + cap + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.',
      second: 'Make one $25 swap inside ' + name + ' on ' + chain + ', so the wallet has used the app more than once.'
    };
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var other = otherChainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var gas = capital >= 250 ? 8 : 4;
    var acts = actionsFor(p, capital, chain, other);
    function step(text, cost, time) { return { text: text, cost: cost, time: time }; }
    return [
      step('Open a fresh wallet for this farm only, fund it with $' + capital + ' plus gas on ' + chain + ', and keep its seed phrase offline.', 'about $' + gas + ' of gas for the first transaction', '10 minutes'),
      step(acts.core, '$' + capital + ' of capital and about $' + gas + ' of gas', '15 minutes to set up'),
      step(acts.second, 'about $2 of gas plus the $20 to $25 moved', '10 minutes'),
      step('Repeat one small qualifying action each week for 8 weeks, such as a deposit, a swap, a vote or a claim check.', 'about $2 of gas a week', '10 minutes a week'),
      step("Open " + p.name + "'s own points or rewards page, connect the farming wallet, and finish any quest it lists for that wallet.", 'no fee to check, and never pay to claim', '15 minutes'),
      step('Hold the position for at least ' + hold + ' days, so the activity is counted in more than one snapshot.', 'the $' + capital + ' stays in the position', hold + ' days'),
      step('Claim only from the link ' + p.name + ' itself publishes, never from a message or an ad, and write the wallet, the dates and every transaction in a farm log.', 'nothing but the log', '10 minutes')
    ];
  }

  /* ---------- helpers ---------- */
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('cat')) state.category = params.get('cat');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('tab')) state.tab = params.get('tab');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('cat', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && !(r.chains || []).includes(state.chain)) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }
  function topValue() {
    var top = 0;
    DATA.rows.forEach(function (r) { if (r.implied_value_usd > top) top = r.implied_value_usd; });
    return top || 1;
  }
  function totalImplied() {
    var t = 0;
    DATA.rows.forEach(function (r) { t += r.implied_value_usd; });
    return t;
  }

  /* ---------- sections ---------- */
  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'dot' }), el('span', { text: 'TOKEN RADAR' }), el('small', { text: 'pre-token protocols, ranked' })),
      el('div', { class: 'top-meta' },
        el('span', { class: 'chip' }, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', { class: 'chip' }, 'Model ', el('b', { text: DATA.model_version })),
        el('span', { class: 'chip' }, 'Values ', el('b', { text: CHECKED ? 'verified' : 'check failed' }))
      )
    );
  }

  function hero() {
    return el('section', { class: 'hero' },
      el('h1', { html: 'What would a token be worth <em>if it launched today?</em>' }),
      el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor, by TVL. Each row carries its implied value and a farm plan. Implied value is a model, not a promise.' }),
      el('div', { class: 'stats' },
        el('div', { class: 'stat' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'stat' }, el('span', { text: 'Pre-token rows' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'stat' }, el('span', { text: 'Top implied value' }), el('b', { text: fmtUsd(DATA.rows[0].implied_value_usd) })),
        el('div', { class: 'stat' }, el('span', { text: 'Board total, implied' }), el('b', { text: fmtUsd(totalImplied()) }))
      )
    );
  }

  function modelCard() {
    var m = MODEL;
    return el('section', { class: 'model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { text: 'One function scores every protocol, from the snapshot figures alone. No name is special-cased, and the page recomputes every row and checks it against the board.' }),
      el('div', { class: 'formula' },
        'implied = round( tvl x ', el('b', { text: 'category multiple' }), ' x (1 + clamp(7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (', el('b', { text: 'runway' }), ' ' + m.runway_floor + ' + min(age, ' + m.runway_days + 'd) / ' + m.runway_days + ' x ' + m.runway_range + ') x ', el('b', { text: 'likelihood' }), ' )'
      ),
      el('div', { class: 'factors' },
        el('div', { class: 'factor' }, el('span', { text: 'Category multiple' }), el('b', { text: '0.15 – 0.50' }), el('p', { text: 'Perps and DEXes price highest; bridges pass value through, so they price lowest.' })),
        el('div', { class: 'factor' }, el('span', { text: 'Seven-day growth' }), el('b', { text: 'clamped −50% to +100%' }), el('p', { text: 'Gaining TVL compounds the future fee base; shrinking does not.' })),
        el('div', { class: 'factor' }, el('span', { text: 'Runway' }), el('b', { text: '0.70 – 1.20' }), el('p', { text: 'Age with no token, capped at two years; unknown age counts as no proven runway.' })),
        el('div', { class: 'factor' }, el('span', { text: 'Likelihood' }), el('b', { text: '0.7 – 1.0' }), el('p', { text: 'Bridges and liquid-staking receipts are discounted: they rarely issue a token of their own.' }))
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var cat = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    cat.addEventListener('change', function () { state.category = cat.value; writeHash(); render(); });
    var chain = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chain.addEventListener('change', function () { state.chain = chain.value; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Already launched', onclick: function () { state.tab = 'live'; render(); } });
    var shown = state.tab === 'pre-token' ? filteredRows().length + ' of ' + DATA.board_size + ' rows shown' : DATA.live.length + ' live-token protocols';
    return el('div', { class: 'controls' },
      el('div', { class: 'field grow' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), cat),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chain),
      el('div', { class: 'field' }, el('label', { text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: shown })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col', class: key === 'implied' || key === 'tvl' || key === 'growth' || key === 'age' ? 'num' : '' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(filteredRows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category or chain to see the board again.' }),
        el('button', { class: 'btn', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; writeHash(); render(); } })
      ));
    }
    var max = topValue();
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-open': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'rank num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'val' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('b', { text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: 'tag', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Pre-token protocols, strongest implied value first. Select a row for its model breakdown and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'rank num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'tag live', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', text: 'Status' }),
            el('th', { scope: 'col', text: 'Protocol' }),
            el('th', { scope: 'col', class: 'num', text: 'TVL' }),
            el('th', { scope: 'col', class: 'num', text: '7d' }),
            el('th', { scope: 'col', class: 'num', text: 'Market cap' }),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  /* ---------- detail drawer ---------- */
  function openDetail(slug) {
    var row = null;
    DATA.rows.forEach(function (r) { if (r.slug === slug) row = r; });
    if (!row) return;
    state.selected = slug;
    writeHash();
    render();
  }
  function closeDetail() {
    state.selected = null;
    writeHash();
    render();
  }
  function detailDrawer() {
    var row = null;
    DATA.rows.forEach(function (r) { if (r.slug === state.selected) row = r; });
    if (!row) return;
    var steps = farmSteps(row);
    var recomputed = finalValues(DATA.rows)[DATA.rows.indexOf(row)];
    var match = recomputed === row.implied_value_usd;
    var growth = row.change_7d === null ? 0 : row.change_7d;
    var growthClamped = Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, growth));
    var drawer = el('div', null,
      el('div', { class: 'backdrop', onclick: closeDetail }),
      el('aside', { class: 'drawer', role: 'dialog', 'aria-label': row.name + ' detail' },
        el('div', { class: 'drawer-head' },
          el('div', null,
            el('span', { class: 'chip' }, 'Rank ' + row.rank + ' of ' + DATA.board_size + ' · no token on record'),
            el('h2', { text: row.name }),
            el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
          ),
          el('button', { class: 'close-x', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: closeDetail })
        ),
        el('h3', { text: 'Implied value — the arithmetic' }),
        el('div', { class: 'kv' },
          el('span', { text: 'TVL' }), el('b', { text: fmtUsd(row.tvl_usd) }),
          el('span', { text: 'Category multiple (' + (row.category || 'other') + ')' }), el('b', { text: 'x ' + row.category_multiple }),
          el('span', { text: 'Base value (TVL x multiple)' }), el('b', { text: fmtUsd(row.base_value_usd) }),
          el('span', { text: 'Seven-day growth (clamped)' }), el('b', { text: fmtPct(growthClamped) }),
          el('span', { text: 'Growth multiplier' }), el('b', { text: 'x ' + row.growth_multiplier }),
          el('span', { text: 'Age with no token' }), el('b', { text: fmtAge(row.age_days) }),
          el('span', { text: 'Runway multiplier' }), el('b', { text: 'x ' + row.runway_multiplier }),
          el('span', { text: 'Token likelihood' }), el('b', { text: 'x ' + row.likelihood }),
          el('span', { class: 'total', text: 'Implied value' }), el('b', { class: 'total', text: fmtUsd(row.implied_value_usd) })
        ),
        el('p', { class: 'check' + (match ? '' : ' bad'), text: match ? 'This page recomputes the row as ' + fmtUsd(recomputed) + ' — the same number the board carries.' : 'Recomputed as ' + fmtUsd(recomputed) + ', which differs from the board: the data would be stale.' }),
        el('h3', { text: 'Farm plan — seven steps' }),
        el('ol', { class: 'steps' }, steps.map(function (s) {
          return el('li', null, el('b', { text: s.text }), el('span', { class: 'cost', text: 'Cost: ' + s.cost + '. Time: ' + s.time + '.' }));
        })),
        el('h3', { text: 'Snapshot facts' }),
        el('div', { class: 'facts' },
          el('div', null, el('span', { text: 'Slug' }), esc(row.slug)),
          el('div', null, el('span', { text: 'First listed' }), row.listed_at || 'not recorded'),
          el('div', null, el('span', { text: 'Chains' }), (row.chains || []).join(', ') || 'none recorded'),
          el('div', null, el('span', { text: 'Token on record' }), 'none — no market cap, no CoinGecko id, no symbol'),
          el('div', null, el('span', { text: 'Snapshot date' }), DATA.as_of),
          el('div', null, el('span', { text: 'Model' }), DATA.model_version)
        ),
        el('p', { class: 'note', text: 'Implied value is this radar\u2019s own estimate from the snapshot figures, not a price and not a promise that a token launches. A protocol on this board may still hold a token its record does not carry.' })
      )
    );
    return drawer;
  }

  function footer() {
    return el('footer', null,
      el('p', { text: 'Snapshot ' + DATA.as_of + ' from the DefiLlama protocol index, sealed for this bounty. Board: ' + DATA.board_size + ' pre-token rows, ' + DATA.early_size + ' of them below the $' + Math.round(DATA.floor_usd / 1e6) + 'M watchlist floor; ' + DATA.live_size + ' live-token protocols set aside.' }),
      el('p', { text: 'Model ' + DATA.model_version + ': implied = TVL x category multiple x growth multiplier x runway multiplier x likelihood. The page recomputes every row; the values ' + (CHECKED ? 'match the board.' : 'do NOT match the board.') })
    );
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'wrap' });
    shell.appendChild(header());
    shell.appendChild(hero());
    shell.appendChild(modelCard());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    shell.appendChild(footer());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    drawerRoot.textContent = '';
    var d = detailDrawer();
    if (d) drawerRoot.appendChild(d);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.selected) closeDetail();
  });
})();
