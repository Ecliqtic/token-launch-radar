'use strict';

// Token Launch Radar dashboard. Static and offline: all data arrives in
// window.RADAR from the generated data.js beside this page's parent folder.
// No network requests, no external fonts, no framework.

const DATA = window.RADAR;
const app = document.getElementById('app');

function esc(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function money(value) {
  if (value === null || value === undefined) return '—';
  const abs = Math.abs(value);
  if (abs >= 1e9) return '$' + (value / 1e9).toFixed(2) + 'B';
  if (abs >= 1e6) return '$' + (value / 1e6).toFixed(abs >= 1e8 ? 0 : 1) + 'M';
  if (abs >= 1e3) return '$' + (value / 1e3).toFixed(0) + 'K';
  return '$' + Math.round(value);
}

function moneyFull(value) {
  return '$' + Math.round(value).toLocaleString('en-US');
}

function pct(change) {
  if (change === null || change === undefined) return '<span class="muted">not recorded</span>';
  if (Math.abs(change) < 0.05) return '<span class="muted">0.0%</span>';
  const cls = change > 0 ? 'pos' : 'neg';
  const sign = change > 0 ? '+' : '';
  return '<span class="' + cls + '">' + sign + change.toFixed(1) + '%</span>';
}

function scoreCell(score) {
  const cls = score < 35 ? 'low' : score < 60 ? 'mid' : '';
  return (
    '<div class="score"><div class="bar"><div class="fill ' + cls +
    '" style="width:' + score + '%"></div></div><span class="n num">' + score + '</span></div>'
  );
}

function ageText(row) {
  if (row.age_days === null) return 'listing date not recorded';
  if (row.age_days < 60) return 'tracked ' + row.age_days + ' days';
  if (row.age_days < 730) return 'tracked ' + Math.round(row.age_days / 30) + ' months';
  return 'tracked ' + (row.age_days / 365).toFixed(1) + ' years';
}

// ---- Routing -------------------------------------------------------------
// #/board, #/watchlist, #/early, #/live, #/method, #/p/<slug>
// Board filters can ride along: #/board?cat=RWA&q=vault&sort=priority

function parseRoute() {
  const hash = location.hash.replace(/^#\/?/, '');
  const [path, query] = hash.split('?');
  const params = new URLSearchParams(query || '');
  if (path.startsWith('p/')) return { view: 'detail', slug: decodeURIComponent(path.slice(2)), params };
  const view = ['watchlist', 'early', 'live', 'method'].includes(path) ? path : 'board';
  return { view, params };
}

const state = {
  segment: 'board',
  query: '',
  category: 'all',
  sort: 'rank',
  sortDir: 1,
};

const SORTS = {
  rank: { label: 'Implied value (rank)', key: (r) => r.rank, dir: 1 },
  value: { label: 'Implied value', key: (r) => r.implied_value_usd, dir: -1 },
  likelihood: { label: 'Launch likelihood', key: (r) => r.launch_likelihood, dir: -1 },
  priority: { label: 'Farm priority', key: (r) => r.farm_priority, dir: -1 },
  tvl: { label: 'TVL', key: (r) => r.tvl_usd, dir: -1 },
  momentum: { label: '7-day TVL change', key: (r) => (r.change_7d === null ? -Infinity : r.change_7d), dir: -1 },
};

function categories() {
  const counts = new Map();
  for (const row of DATA.rows) counts.set(row.category, (counts.get(row.category) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function visibleRows() {
  let rows = DATA.rows;
  if (state.segment === 'watchlist') rows = rows.filter((r) => r.watchlist);
  if (state.segment === 'early') rows = rows.filter((r) => !r.watchlist);
  if (state.category !== 'all') rows = rows.filter((r) => r.category === state.category);
  const q = state.query.trim().toLowerCase();
  if (q) {
    rows = rows.filter((r) =>
      [r.name, r.slug, r.category, r.chains.join(' ')].join(' ').toLowerCase().includes(q),
    );
  }
  const sort = SORTS[state.sort] || SORTS.rank;
  const dir = state.sortDir * sort.dir;
  return [...rows].sort((a, b) => dir * (sort.key(a) - sort.key(b)) || a.rank - b.rank);
}

// ---- Shared chrome --------------------------------------------------------

function statsHtml() {
  const top = DATA.rows[0];
  return (
    '<section class="stats">' +
    stat(DATA.board_count, 'protocols ranked<br>by implied value', 'teal') +
    stat(DATA.watchlist_count + ' / ' + DATA.watchlist_count, 'watchlist covered<br>at or above ' + money(DATA.floor_usd) + ' TVL', 'amber') +
    stat(DATA.early_count, 'early protocols<br>below the floor, still clean', '') +
    stat(DATA.peer_count, 'valuation peers<br>token + market cap recorded', '') +
    stat(money(top.implied_value_usd), 'highest implied value<br>' + esc(top.name), '') +
    '</section>'
  );
}

function stat(value, label, cls) {
  return '<div class="stat"><div class="value ' + cls + '">' + value + '</div><div class="label">' + label + '</div></div>';
}

function tabsHtml() {
  const tabs = [
    ['board', 'Full board', DATA.board_count],
    ['watchlist', 'Watchlist', DATA.watchlist_count],
    ['early', 'Early', DATA.early_count],
    ['live', 'Live token', DATA.live_count],
    ['method', 'Methodology', ''],
  ];
  return (
    '<nav class="tabs">' +
    tabs
      .map(
        ([id, label, count]) =>
          '<button class="tab' + (state.segment === id ? ' active' : '') + '" data-segment="' + id + '">' +
          label + (count === '' ? '' : '<span class="count">' + count + '</span>') + '</button>',
      )
      .join('') +
    '</nav>'
  );
}

function controlsHtml(showFilters) {
  let html = '<div class="controls">' + tabsHtml();
  if (showFilters) {
    html +=
      '<div class="spacer"></div>' +
      '<label>Search <input type="search" id="q" placeholder="Name or chain…" value="' + esc(state.query) + '"></label>' +
      '<label>Category <select id="cat"><option value="all">All categories</option>' +
      categories()
        .map(
          ([name, count]) =>
            '<option value="' + esc(name) + '"' + (state.category === name ? ' selected' : '') + '>' +
            esc(name) + ' (' + count + ')</option>',
        )
        .join('') +
      '</select></label>' +
      '<label>Sort <select id="sort">' +
      Object.entries(SORTS)
        .map(
          ([id, s]) =>
            '<option value="' + id + '"' + (state.sort === id ? ' selected' : '') + '>' + s.label + '</option>',
        )
        .join('') +
      '</select></label>';
  }
  return html + '</div>';
}

function bindControls() {
  for (const tab of document.querySelectorAll('[data-segment]')) {
    tab.addEventListener('click', () => {
      state.segment = tab.dataset.segment;
      location.hash = state.segment === 'board' ? '#/board' : '#/' + state.segment;
      render();
    });
  }
  const q = document.getElementById('q');
  if (q) {
    q.addEventListener('input', () => {
      state.query = q.value;
      renderBoardTable();
    });
  }
  const cat = document.getElementById('cat');
  if (cat) {
    cat.addEventListener('change', () => {
      state.category = cat.value;
      renderBoardTable();
    });
  }
  const sort = document.getElementById('sort');
  if (sort) {
    sort.addEventListener('change', () => {
      state.sort = sort.value;
      state.sortDir = 1;
      renderBoardTable();
    });
  }
}

// ---- Board ----------------------------------------------------------------

function headerCell(id, label, cls) {
  const active = state.sort === id;
  const arrow = active ? ' <span class="arrow">' + (state.sortDir === 1 ? '▾' : '▴') + '</span>' : '';
  return '<th class="sortable ' + (cls || '') + '" data-sort="' + id + '">' + label + arrow + '</th>';
}

function boardTableHtml(rows) {
  if (rows.length === 0) {
    return '<div class="table-wrap"><p class="empty">No protocols match this filter. Clear the search or pick another category.</p></div>';
  }
  const body = rows
    .map(
      (r) =>
        '<tr data-slug="' + esc(r.slug) + '"' + (r.rank <= 3 ? ' class="top3"' : '') + '>' +
        '<td class="rank num">' + r.rank + '</td>' +
        '<td><span class="proto-name">' + esc(r.name) + '</span>' +
        (r.watchlist ? '<span class="badge watch">WATCHLIST</span>' : '<span class="badge early">EARLY</span>') +
        '<div class="proto-sub">' + esc(r.category) + ' · ' + r.chain_count + (r.chain_count === 1 ? ' chain' : ' chains') +
        ' · ' + ageText(r) + '</div></td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num hide-narrow">' + pct(r.change_7d) + '</td>' +
        '<td class="value"><span class="base num">' + money(r.implied_value_usd) + '</span>' +
        '<div class="range num">' + money(r.conservative_value_usd) + ' – ' + money(r.stretch_value_usd) + '</div></td>' +
        '<td class="num hide-narrow">' + r.effective_multiple.toFixed(3) + '×</td>' +
        '<td>' + scoreCell(r.launch_likelihood) + '</td>' +
        '<td>' + scoreCell(r.farm_priority) + '</td>' +
        '</tr>',
    )
    .join('');
  return (
    '<div class="table-wrap"><table><thead><tr>' +
    headerCell('rank', 'Rank') +
    '<th>Protocol</th>' +
    headerCell('tvl', 'TVL') +
    headerCell('momentum', '7d TVL', 'hide-narrow') +
    headerCell('value', 'Implied value · range') +
    '<th class="hide-narrow">Value / TVL</th>' +
    headerCell('likelihood', 'Launch likelihood') +
    headerCell('priority', 'Farm priority') +
    '</tr></thead><tbody>' + body + '</tbody></table></div>'
  );
}

function renderBoardTable() {
  const rows = visibleRows();
  const holder = document.getElementById('board-holder');
  if (!holder) return;
  const segmentLabel =
    state.segment === 'watchlist'
      ? 'watchlist protocols'
      : state.segment === 'early'
        ? 'early protocols below the ' + money(DATA.floor_usd) + ' floor'
        : 'ranked protocols';
  holder.innerHTML =
    '<p class="result-count">Showing <strong>' + rows.length + '</strong> of ' + DATA.board_count + ' ' + segmentLabel +
    (state.category !== 'all' ? ' in <strong>' + esc(state.category) + '</strong>' : '') +
    '. Rank is by base implied value; likelihood and priority never move it. Click a row for the full model and farm plan.</p>' +
    boardTableHtml(rows);
  for (const tr of holder.querySelectorAll('tr[data-slug]')) {
    tr.addEventListener('click', () => {
      location.hash = '#/p/' + encodeURIComponent(tr.dataset.slug);
    });
  }
  for (const th of holder.querySelectorAll('th[data-sort]')) {
    th.addEventListener('click', () => {
      if (state.sort === th.dataset.sort) state.sortDir *= -1;
      else {
        state.sort = th.dataset.sort;
        state.sortDir = 1;
      }
      const select = document.getElementById('sort');
      if (select) select.value = state.sort;
      renderBoardTable();
    });
  }
}

function renderBoard() {
  app.innerHTML = statsHtml() + controlsHtml(true) + '<div id="board-holder"></div>';
  bindControls();
  renderBoardTable();
}

// ---- Detail ---------------------------------------------------------------

function rangeViz(row) {
  // Log scale: peer multiples span orders of magnitude, so a linear bar
  // would crush the conservative end into invisibility.
  const lo = Math.log(row.conservative_value_usd);
  const hi = Math.log(row.stretch_value_usd);
  const pad = (hi - lo) * 0.12 || 0.5;
  const min = lo - pad;
  const span = hi + pad - min;
  const pos = (v) => (((Math.log(v) - min) / span) * 100).toFixed(1) + '%';
  return (
    '<div class="range-viz" role="img" aria-label="Implied value range ' +
    money(row.conservative_value_usd) + ' to ' + money(row.stretch_value_usd) +
    ', base ' + money(row.implied_value_usd) + '">' +
    '<div class="range-track"></div>' +
    '<div class="range-band" style="left:' + pos(row.conservative_value_usd) +
    ';width:calc(' + pos(row.stretch_value_usd) + ' - ' + pos(row.conservative_value_usd) + ')"></div>' +
    '<div class="range-dot" style="left:' + pos(row.implied_value_usd) + '"></div>' +
    '<div class="range-labels">' +
    '<span class="lo">Conservative ' + money(row.conservative_value_usd) + '</span>' +
    '<span class="mid" style="left:' + pos(row.implied_value_usd) + '">Base ' + money(row.implied_value_usd) + '</span>' +
    '<span class="hi">Stretch ' + money(row.stretch_value_usd) + '</span>' +
    '</div></div>'
  );
}

function factorRow(label, note, factor) {
  return (
    '<tr><td>' + label + (note ? '<div class="note">' + note + '</div>' : '') +
    '</td><td class="factor num">× ' + factor.toFixed(3) + '</td></tr>'
  );
}

function decomposition(row) {
  const peerNote =
    row.peer_count === 0
      ? 'No ' + esc(row.category) + ' peer records a market cap, so the global peer median is used at full width.'
      : row.peer_count + ' peer' + (row.peer_count === 1 ? '' : 's') + ' in ' + esc(row.category) +
        ' (raw median ' + row.raw_category_median_multiple.toFixed(3) + '×), shrunk toward the global ' +
        DATA.global_median_multiple.toFixed(3) + '× with weight n/(n+6).';
  let html =
    '<table class="decomp">' +
    '<tr><td>TVL recorded in the snapshot</td><td class="factor num">' + moneyFull(row.tvl_usd) + '</td></tr>' +
    factorRow('Peer mcap/TVL multiple', peerNote, row.peer_median_multiple) +
    factorRow(
      'Momentum',
      row.change_7d === null
        ? '7-day change not recorded, so this factor is neutral.'
        : '7-day TVL change ' + (row.change_7d > 0 ? '+' : '') + row.change_7d.toFixed(1) + '%, clamped at ±30%.',
      row.momentum_factor,
    ) +
    factorRow(
      'Age',
      row.age_days === null
        ? 'Listing date not recorded, so this factor is neutral.'
        : 'Tracked ' + row.age_days + ' days at the snapshot date; 0.90× young to 1.10× established.',
      row.age_factor,
    ) +
    factorRow('Chain breadth', row.chain_count + ' chain' + (row.chain_count === 1 ? '' : 's') + ' recorded, capped at +10%.', row.breadth_factor);
  if (row.capture_haircut < 1) {
    html += factorRow(
      'Capture haircut',
      esc(row.category) + ' TVL is assets belonging to other protocols; a token captures a fee/governance slice, not the assets. Pre-haircut value would be ' +
        money(row.implied_value_usd / row.capture_haircut) + '.',
      row.capture_haircut,
    );
  }
  html +=
    '<tr class="total"><td>Base implied value (rank #' + row.rank + ')</td><td class="factor num">' +
    moneyFull(row.implied_value_usd) + '</td></tr></table>';
  return html;
}

function caveats(row) {
  const items = [
    '<strong>Records no token is not proof.</strong> The snapshot carries neither a CoinGecko id nor a symbol for ' +
      esc(row.name) + '; a token may exist outside that record. Verify on official channels first.',
    '<strong>The range is the estimate.</strong> Peer multiples are widely dispersed, so conservative-to-stretch spans ' +
      (row.stretch_value_usd / row.conservative_value_usd).toFixed(1) + '× here. Anyone quoting one number is hiding that.',
  ];
  if (row.peer_count < 3) {
    items.push(
      '<strong>Thin peer evidence.</strong> Only ' + row.peer_count + ' ' + esc(row.category) +
        ' peer(s) record a market cap, so the multiple leans heavily on the global median. Treat the category signal as weak.',
    );
  }
  if (row.change_7d !== null && row.change_7d <= -10) {
    items.push(
      '<strong>Shrinking TVL.</strong> Down ' + Math.abs(row.change_7d).toFixed(1) +
        '% in 7 days at the snapshot. Stage any farming capital and re-check live TVL before committing.',
    );
  }
  if (row.age_days !== null && row.age_days < 180) {
    items.push(
      '<strong>Young record.</strong> Tracked for ' + row.age_days +
        ' days in the snapshot. Contract, audit and admin-key checks matter more than speed here.',
    );
  }
  if (row.capture_haircut < 1) {
    items.push(
      '<strong>Capture risk.</strong> Even if a token launches, how much value it captures from managed assets is a governance and fee-design question the snapshot cannot answer.',
    );
  }
  items.push(
    '<strong>No programme is recorded.</strong> The snapshot says nothing about points or quests; confirm any programme on official channels and never sign a claim from a link sent to you.',
  );
  return '<ul class="plain">' + items.map((i) => '<li>' + i + '</li>').join('') + '</ul>';
}

function renderDetail(slug) {
  const row = DATA.rows.find((r) => r.slug === slug);
  if (!row) {
    app.innerHTML = '<p class="empty">That protocol is not on the ranked board. <a href="#/board">Back to the board</a></p>';
    return;
  }
  const categoryPeers = DATA.categories.find((c) => c.category === row.category);
  app.innerHTML =
    '<a class="back" href="#/board">← Back to the board</a>' +
    '<section class="detail-head">' +
    '<h2>' + esc(row.name) +
    (row.watchlist ? '<span class="badge watch">WATCHLIST</span>' : '<span class="badge early">EARLY</span>') + '</h2>' +
    '<p class="sub">Rank #' + row.rank + ' of ' + DATA.board_count + ' · ' + esc(row.category) + ' · ' +
    ageText(row) + ' · records no token in the ' + DATA.as_of + ' snapshot</p>' +
    '<div class="big-value num">' + money(row.implied_value_usd) +
    ' <small>base implied value if a token launched against current TVL</small></div>' +
    rangeViz(row) +
    '</section>' +
    '<div class="detail-grid"><div>' +
    '<section class="card"><h3>How the value is built<span class="hint">every factor shown, nothing hidden</span></h3>' +
    decomposition(row) + '</section>' +
    '<section class="card"><h3>Farm plan<span class="hint">category playbook, sized to this protocol</span></h3>' +
    '<div class="plan-meta">' +
    '<span class="chip">Capital <strong>' + esc(row.capital_tier) + '</strong></span>' +
    '<span class="chip">Effort <strong>' + esc(row.effort_tier) + '</strong></span>' +
    '<span class="chip">Farm priority <strong>' + row.farm_priority + '/100</strong></span>' +
    '</div>' +
    '<ol class="farm">' + row.farm_steps.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ol></section>' +
    '</div><div>' +
    '<section class="card"><h3>Snapshot record</h3><dl class="kv">' +
    '<dt>TVL</dt><dd class="num">' + moneyFull(row.tvl_usd) + '</dd>' +
    '<dt>7-day TVL change</dt><dd class="num">' + (row.change_7d === null ? 'not recorded' : pct(row.change_7d)) + '</dd>' +
    '<dt>Listed (tracked from)</dt><dd>' + (row.listed_at || 'not recorded') + '</dd>' +
    '<dt>Chains</dt><dd>' + row.chain_count + '</dd>' +
    '<dt>Effective value / TVL</dt><dd class="num">' + row.effective_multiple.toFixed(3) + '×</dd>' +
    '<dt>Launch likelihood</dt><dd class="num">' + row.launch_likelihood + '/100</dd>' +
    '<dt>Farm priority</dt><dd class="num">' + row.farm_priority + '/100</dd>' +
    '</dl>' +
    '<p class="muted" style="font-size:13px">Chains: ' + esc(row.chains.join(', ')) + '</p></section>' +
    '<section class="card"><h3>Why likelihood is ' + row.launch_likelihood + '/100</h3>' +
    '<p class="muted" style="margin:0">In ' + esc(row.category) + ', ' +
    (categoryPeers ? categoryPeers.token_bearing + ' of ' + categoryPeers.protocols : 'few') +
    ' protocols record a token. That observed share is the starting point, adjusted for this protocol size, momentum, chain breadth and age. ' +
    'It is a relative score, not a calibrated probability, and it never feeds the implied value or the rank.</p></section>' +
    '<section class="card"><h3>Risks and caveats</h3>' + caveats(row) + '</section>' +
    '</div></div>';
  window.scrollTo(0, 0);
}

// ---- Live token view --------------------------------------------------------

function renderLive() {
  const body = DATA.live
    .map(
      (r) =>
        '<tr><td><span class="proto-name">' + esc(r.name) + '</span>' +
        '<div class="proto-sub">' + esc(r.category) + (r.symbol ? ' · ' + esc(r.symbol) : '') + '</div></td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + (r.mcap_usd === null ? '<span class="muted">not recorded</span>' : money(r.mcap_usd)) + '</td>' +
        '<td class="num">' + (r.multiple === null ? '—' : r.multiple.toFixed(3) + '×') + '</td>' +
        '<td class="num">' + r.chain_count + '</td></tr>',
    )
    .join('');
  app.innerHTML =
    statsHtml() + controlsHtml(false) +
    '<p class="result-count"><strong>' + DATA.live_count + '</strong> protocols already record a token and are kept off the ranked board entirely. ' +
    DATA.live_with_mcap + ' of them record a positive market cap and form the peer set the valuation model learns from. ' +
    'Showing the ' + DATA.live.length + ' largest by recorded market cap, unranked.</p>' +
    '<div class="table-wrap"><table class="peer-table"><thead><tr><th>Protocol</th><th>TVL</th>' +
    '<th>Recorded market cap</th><th>mcap / TVL</th><th>Chains</th></tr></thead><tbody>' + body + '</tbody></table></div>';
  bindControls();
}

// ---- Methodology ------------------------------------------------------------

function renderMethod() {
  const peerRows = DATA.categories
    .filter((c) => c.peer_count > 0 || c.protocols >= 5)
    .map(
      (c) =>
        '<tr><td>' + esc(c.category) + '</td><td class="num">' + c.peer_count + '</td>' +
        '<td class="num">' + (c.raw_median_multiple === null ? '—' : c.raw_median_multiple.toFixed(3) + '×') + '</td>' +
        '<td class="num">' + c.shrunk_median_multiple.toFixed(3) + '×</td>' +
        '<td class="num">' + c.token_bearing + ' / ' + c.protocols + ' (' + Math.round(c.token_share * 100) + '%)</td></tr>',
    )
    .join('');
  app.innerHTML =
    statsHtml() + controlsHtml(false) +
    '<section class="card method"><h3>Methodology</h3>' +
    '<p>The board answers one question for every protocol that <strong>records no token</strong> in the ' + DATA.as_of +
    ' snapshot: if a token launched against its current TVL, what market cap would peer protocols imply, and what should a reader do to farm it meanwhile? ' +
    'It does not predict whether or when any token launches.</p>' +
    '<div class="formula">implied value = TVL × shrunk category mcap/TVL multiple × momentum × age × breadth × capture haircut</div>' +
    '<ul class="plain">' + DATA.assumptions.map((a) => '<li>' + esc(a) + '</li>').join('') + '</ul>' +
    '<p><strong>Universe.</strong> All ' + DATA.watchlist_count + ' watchlist protocols at or above the ' + money(DATA.floor_usd) +
    ' floor, plus ' + DATA.early_count + ' clean protocols below it: records no token, and not a wrapped, staked or bridged product, a CEX, or a versioned re-deploy. ' +
    DATA.live_count + ' protocols that already record a token are shown separately and never ranked.</p>' +
    '<p><strong>Three scores, kept apart.</strong> Implied value (with its conservative–stretch range) sets the rank. ' +
    'Launch likelihood and farm priority are separate action scores; sorting by them never changes a rank or a value.</p></section>' +
    '<section class="card"><h3>Peer evidence by category<span class="hint">raw median vs the shrunk multiple actually used</span></h3>' +
    '<div class="table-wrap" style="border:none"><table class="peer-table"><thead><tr><th>Category</th><th>Peers</th>' +
    '<th>Raw median</th><th>Shrunk median</th><th>Record a token</th></tr></thead><tbody>' + peerRows + '</tbody></table></div>' +
    '<p class="muted" style="font-size:13px">Global peer median ' + DATA.global_median_multiple.toFixed(3) + '×, quartiles ' +
    DATA.global_q1_multiple.toFixed(3) + '× to ' + DATA.global_q3_multiple.toFixed(3) + '× across ' + DATA.peer_count +
    ' peers. Thin categories shrink toward that global figure instead of trusting one observation.</p></section>';
  bindControls();
}

// ---- Init -------------------------------------------------------------------

function render() {
  if (!DATA) {
    app.innerHTML = '<p class="empty">Dashboard data did not load. Run the program first so data.js is written beside the dashboard folder.</p>';
    return;
  }
  const route = parseRoute();
  if (route.view === 'detail') {
    renderDetail(route.slug);
    return;
  }
  state.segment = route.view;
  if (route.params.get('cat')) state.category = route.params.get('cat');
  if (route.params.get('q')) state.query = route.params.get('q');
  if (route.params.get('sort') && SORTS[route.params.get('sort')]) state.sort = route.params.get('sort');
  if (route.view === 'live') renderLive();
  else if (route.view === 'method') renderMethod();
  else renderBoard();
}

if (DATA) {
  document.getElementById('snapshot-meta').innerHTML =
    '<strong>Snapshot ' + esc(DATA.as_of) + '</strong>' + DATA.protocol_count + ' protocols · floor ' + money(DATA.floor_usd) + ' TVL';
}
window.addEventListener('hashchange', render);
render();
