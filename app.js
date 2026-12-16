const $ = id => document.getElementById(id);
let session = null;
let currentPath = [];
let children = [];
let busy = false;
let previewRows = [];
let previewColumns = [];
let columnFilters = new Map();
let previewLoaded = false;
let previewMode = 'table';
let previewPage = 1;
let sortColumn = null;
let sortDirection = 1;
const keyColumn = Symbol('key');
const valueColumn = Symbol('value');
let loadedData;
let inspectedRow = null;
let selectedRowKey = null;
const treeCache = new Map();
const fullTreePaths = new Set();
const expandedPaths = new Set(['[]']);
const demoData = {
  users: {
    user_001: { name: 'Aarav Sharma', email: 'aarav@example.com', role: 'admin', active: true, orders: 12, profile: { city: 'Delhi', plan: 'Pro' } },
    user_002: { name: 'Priya Mehta', email: 'priya@example.com', role: 'editor', active: true, orders: 8, profile: { city: 'Mumbai', plan: 'Team' } },
    user_003: { name: 'Kabir Singh', email: 'kabir@example.com', role: 'viewer', active: false, orders: 3, profile: { city: 'Jaipur', plan: 'Free' } },
    user_004: { name: 'Ananya Rao', email: 'ananya@example.com', role: 'editor', active: true, orders: 24, profile: { city: 'Bengaluru', plan: 'Pro' } }
  },
  products: { prod_001: { name: 'Studio headphones', price: 4999, stock: 45, tags: ['audio', 'wireless'] }, prod_002: { name: 'Mechanical keyboard', price: 6499, stock: 18, tags: ['desk', 'keyboard'] } },
  orders: { order_001: { user: 'user_001', total: 4999, status: 'delivered', items: [{ product: 'prod_001', quantity: 1 }] } },
  settings: { currency: 'INR', maintenance: false, version: 3, contact: null }
};

function status(message, error = false) {
  $('status').textContent = message;
  $('status').classList.toggle('error', error);
}

function setBusy(value) {
  busy = value;
  document.body.classList.toggle('loading', value);
  document.querySelectorAll('button').forEach(button => { button.disabled = value; });
  if (!value) {
    ['up', 'refresh', 'download', 'previewButton', 'go'].forEach(id => { $(id).disabled = !session; });
    $('up').disabled = !session || currentPath.length === 0;
    updatePreviewButtons();
    $('inspectOpen').disabled = !inspectedRow;
    $('inspectDownload').disabled = !inspectedRow;
  }
  if (typeof syncSelects === 'function') syncSelects();
}

async function request(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(120000), cache: 'no-store', referrerPolicy: 'no-referrer' });
  const data = await response.json();
  if (!response.ok) {
    const message = typeof data.error === 'string' ? data.error : data.error?.message;
    throw new Error(message || `Request failed (${response.status})`);
  }
  return data;
}

async function readNode(path, shallow) {
  if (session.demo) {
    let value = demoData;
    for (const key of path) value = value !== null && typeof value === 'object' && Object.hasOwn(value, key) ? value[key] : null;
    return shallow && value !== null && typeof value === 'object' ? Object.fromEntries(Object.keys(value).map(key => [key, true])) : value;
  }
  const url = new URL(session.base + '/' + path.map(encodeURIComponent).join('/') + '.json');
  if (session.token) url.searchParams.set('auth', session.token);
  if (shallow) url.searchParams.set('shallow', 'true');
  return request(url);
}

async function run(action) {
  if (busy) return;
  setBusy(true);
  try { await action(); }
  catch (error) {
    status(error.name === 'TimeoutError' ? 'Request timed out. Try a smaller node.' : error.message === 'Failed to fetch' ? 'Could not reach Firebase. Check the URL and your internet connection.' : error.message, true);
  }
  finally { setBusy(false); }
}

function renderBreadcrumbs() {
  $('breadcrumbs').replaceChildren();
  ['root', ...currentPath].forEach((name, index) => {
    if (index) $('breadcrumbs').append(document.createTextNode('/'));
    const button = document.createElement('button');
    button.textContent = name;
    button.onclick = () => run(() => navigate(currentPath.slice(0, index)));
    $('breadcrumbs').append(button);
  });
  $('path').value = currentPath.join('/');
}

function renderNodes() {
  const filter = $('search').value.toLowerCase();
  const matches = children.filter(key => key.toLowerCase().includes(filter));
  $('nodes').replaceChildren();
  $('count').textContent = `${children.length.toLocaleString()} child nodes${filter ? ` · ${matches.length.toLocaleString()} matching` : ''}`;
  if (!matches.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = filter ? 'No matching nodes.' : 'No child nodes at this path.';
    $('nodes').append(empty);
  }
  const fragment = document.createDocumentFragment();
  matches.forEach(key => {
    const row = document.createElement('div');
    row.className = 'node';
    const icon = document.createElement('span');
    icon.className = 'node-icon';
    icon.textContent = '◇';
    const open = document.createElement('button');
    open.className = 'node-name';
    open.textContent = key;
    open.title = 'Explore this node';
    open.onclick = () => run(() => navigate([...currentPath, key]));
    const download = document.createElement('button');
    download.className = 'secondary';
    download.textContent = '↓ JSON';
    download.setAttribute('aria-label', `Download ${key}`);
    download.onclick = () => run(() => downloadNode([...currentPath, key]));
    row.append(icon, open, download);
    fragment.append(row);
  });
  $('nodes').append(fragment);
}

async function navigate(path) {
  status('Loading node…');
  const data = await readNode(path, true);
  currentPath = path;
  treeCache.set(JSON.stringify(path), data);
  for (let depth = 0; depth <= path.length; depth++) expandedPaths.add(JSON.stringify(path.slice(0, depth)));
  renderTree();
  $('nodeTitle').textContent = path.at(-1) || 'Database root';
  children = data !== null && typeof data === 'object' ? Object.keys(data).sort() : [];
  $('search').value = '';
  renderBreadcrumbs();
  renderNodes();
  resetPreview();
  if (!children.length) {
    loadPreview(data);
    status(`Connected · /${path.join('/')}`);
  } else {
    await fetchPreview();
  }
}

async function downloadNode(path) {
  status(`Downloading /${path.join('/')}…`);
  const data = await readNode(path, false);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = (path.length ? path.join('__') : 'database-root').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 180) + '.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  status(`Downloaded /${path.join('/')} · ${blob.size.toLocaleString()} bytes`);
}

$('authMode').onchange = () => {
  $('emailFields').hidden = $('authMode').value !== 'email';
  $('tokenField').hidden = $('authMode').value !== 'token';
};

$('connection').onsubmit = event => {
  event.preventDefault();
  run(async () => {
    const url = new URL($('url').value.trim());
    if (url.protocol !== 'https:' || !/^[a-z0-9-]+\.(?:firebaseio\.com|[a-z0-9-]+\.firebasedatabase\.app)$/i.test(url.hostname) || url.port || url.username || url.password) {
      throw new Error('Enter a valid HTTPS Firebase Realtime Database URL.');
    }
    const base = url.origin;
    const initialPath = url.pathname.replace(/\.json$/, '').split('/').filter(Boolean).map(decodeURIComponent);
    let token = '';
    if ($('authMode').value === 'email') {
      if (!$('apiKey').value.trim() || !$('email').value.trim() || !$('password').value) throw new Error('Enter API key, email, and password.');
      status('Signing in…');
      const result = await request('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent($('apiKey').value.trim()), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: $('email').value.trim(), password: $('password').value, returnSecureToken: true })
      });
      token = result.idToken;
    } else if ($('authMode').value === 'token') {
      token = $('token').value.trim();
      if (!token) throw new Error('Enter a Firebase ID token or database secret.');
    }
    const previousSession = session;
    session = { base, token };
    treeCache.clear();
    fullTreePaths.clear();
    expandedPaths.clear();
    expandedPaths.add('[]');
    try { await navigate(initialPath); }
    catch (error) { session = previousSession; throw error; }
    $('path').disabled = false;
    $('search').disabled = false;
    $('password').value = '';
    $('projectName').textContent = url.hostname;
    $('connectionDrawer').open = false;
  });
};

$('search').oninput = renderNodes;
$('up').onclick = () => run(() => navigate(currentPath.slice(0, -1)));
$('refresh').onclick = () => run(() => navigate(currentPath));
$('download').onclick = () => run(() => downloadNode(currentPath));
$('pathForm').onsubmit = event => {
  event.preventDefault();
  if (session) run(() => navigate($('path').value.split('/').filter(Boolean)));
};
$('previewButton').onclick = () => run(fetchPreview);

async function fetchPreview() {
  status('Loading full node preview…');
  $('previewHint').hidden = false;
  $('previewHint').textContent = 'Loading table preview…';
  $('previewButton').textContent = 'Loading preview…';
  try {
    const data = await readNode(currentPath, false);
    loadPreview(data);
    status(`Connected · /${currentPath.join('/')} · Preview loaded`);
  } catch (error) {
    $('previewHint').textContent = `Preview could not load: ${error.message}. Click “Reload preview” to retry, or open a smaller child node.`;
    status(`Nodes loaded, but preview failed: ${error.message}`, true);
  } finally {
    $('previewButton').textContent = 'Reload preview';
  }
}

function valueType(value) {
  return value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
}

function displayValue(value) {
  return value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
}

function cellValue(row, column) {
  if (column === keyColumn) return row.key;
  if (column === valueColumn) return row.value;
  return row.value !== null && typeof row.value === 'object' && Object.hasOwn(row.value, column) ? row.value[column] : undefined;
}

function resetPreview() {
  previewLoaded = false;
  previewRows = [];
  previewColumns = [];
  columnFilters.clear();
  previewPage = 1;
  previewMode = 'table';
  sortColumn = null;
  sortDirection = 1;
  $('previewSearch').value = '';
  $('typeFilter').value = 'all';
  if (typeof syncSelects === 'function') syncSelects();
  $('previewPanel').hidden = true;
  $('previewHint').hidden = false;
  $('previewHint').textContent = 'Loading table preview…';
  $('tableHead').replaceChildren();
  $('tableBody').replaceChildren();
  $('preview').textContent = '';
  loadedData = undefined;
  inspectedRow = null;
  selectedRowKey = null;
  ['statRecords', 'statFields', 'statSize', 'statDepth'].forEach(id => { $(id).textContent = '—'; });
  $('inspectorPath').textContent = '/' + currentPath.join('/');
  $('inspectorType').textContent = '—';
  $('inspectorDescription').textContent = 'Select a row to inspect its fields, types and nested values.';
  $('inspectorFields').replaceChildren();
  $('schemaFields').replaceChildren();
  $('schemaCount').textContent = '';
  $('structurePanel').replaceChildren();
}

function loadPreview(data) {
  resetPreview();
  loadedData = data;
  previewLoaded = true;
  previewRows = data !== null && typeof data === 'object'
    ? Object.entries(data).map(([key, value]) => ({ key, value, path: [...currentPath, key] }))
    : [{ key: currentPath.at(-1) || '(root)', value: data, path: [...currentPath] }];
  const fields = new Set();
  let hasValues = false;
  previewRows.forEach(row => {
    if (valueType(row.value) === 'object') Object.keys(row.value).forEach(key => fields.add(key));
    else hasValues = true;
  });
  previewColumns = [keyColumn, ...fields];
  if (hasValues || !fields.size) previewColumns.push(valueColumn);
  $('previewHint').hidden = true;
  $('previewPanel').hidden = false;
  buildTableHead();
  renderPreview();
  renderStats(data);
  renderSchema();
  renderStructure();
  inspectRow({ key: currentPath.at(-1) || 'root', value: data, path: [...currentPath] });
  treeCache.set(JSON.stringify(currentPath), data);
  fullTreePaths.add(JSON.stringify(currentPath));
  renderTree();
}

function buildTableHead() {
  $('tableHead').replaceChildren();
  const headings = document.createElement('tr');
  const filters = document.createElement('tr');
  previewColumns.forEach(column => {
    const name = column === keyColumn ? 'Node key' : column === valueColumn ? 'Value' : column;
    const th = document.createElement('th');
    th.scope = 'col';
    const button = document.createElement('button');
    button.className = 'sort-button';
    button.textContent = name + (sortColumn === column ? sortDirection === 1 ? ' ↑' : ' ↓' : ' ↕');
    th.setAttribute('aria-sort', sortColumn === column ? sortDirection === 1 ? 'ascending' : 'descending' : 'none');
    button.onclick = () => {
      sortDirection = sortColumn === column ? -sortDirection : 1;
      sortColumn = column;
      previewPage = 1;
      buildTableHead();
      renderPreview();
    };
    th.append(button);
    headings.append(th);
    const filterCell = document.createElement('th');
    const input = document.createElement('input');
    input.type = 'search';
    input.placeholder = 'Filter…';
    input.value = columnFilters.get(column) || '';
    input.setAttribute('aria-label', `Filter ${name}`);
    input.oninput = () => {
      columnFilters.set(column, input.value);
      previewPage = 1;
      renderPreview();
    };
    filterCell.append(input);
    filters.append(filterCell);
  });
  const actions = document.createElement('th');
  actions.textContent = 'Actions';
  actions.scope = 'col';
  headings.append(actions);
  filters.append(document.createElement('th'));
  $('tableHead').append(headings, filters);
}

function filteredPreviewRows() {
  const query = $('previewSearch').value.trim().toLowerCase();
  const type = $('typeFilter').value;
  const rows = previewRows.filter(row => {
    if (type !== 'all' && valueType(row.value) !== type) return false;
    if (query && !`${row.key} ${displayValue(row.value)}`.toLowerCase().includes(query)) return false;
    return [...columnFilters].every(([column, filter]) => displayValue(cellValue(row, column)).toLowerCase().includes(filter.toLowerCase()));
  });
  if (sortColumn !== null) rows.sort((a, b) => {
    const left = cellValue(a, sortColumn);
    const right = cellValue(b, sortColumn);
    if (typeof left === 'number' && typeof right === 'number') return (left - right) * sortDirection;
    return displayValue(left).localeCompare(displayValue(right), undefined, { numeric: true, sensitivity: 'base' }) * sortDirection;
  });
  return rows;
}

function updatePreviewButtons() {
  const pages = Math.max(1, Math.ceil(filteredPreviewRows().length / Number($('pageSize').value || 25)));
  $('prevPage').disabled = busy || !previewLoaded || previewPage <= 1;
  $('nextPage').disabled = busy || !previewLoaded || previewPage >= pages;
}

function renderPreview() {
  if (!previewLoaded) return;
  const rows = filteredPreviewRows();
  const size = Number($('pageSize').value || 25);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  previewPage = Math.min(previewPage, pages);
  const start = (previewPage - 1) * size;
  const page = rows.slice(start, start + size);
  $('tableBody').replaceChildren();
  const fragment = document.createDocumentFragment();
  page.forEach(row => {
    const tr = document.createElement('tr');
    tr.classList.toggle('selected', selectedRowKey === row.key);
    tr.tabIndex = 0;
    tr.setAttribute('aria-label', `Inspect ${row.key}`);
    tr.onclick = event => {
      if (event.target.closest('button')) return;
      selectedRowKey = row.key;
      inspectRow(row);
      renderPreview();
    };
    tr.onkeydown = event => {
      if (event.target === tr && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        selectedRowKey = row.key;
        inspectRow(row);
        renderPreview();
      }
    };
    previewColumns.forEach(column => {
      const td = document.createElement('td');
      const value = cellValue(row, column);
      const type = valueType(value);
      td.className = `cell-${type}`;
      if (value !== null && typeof value === 'object') {
        const button = document.createElement('button');
        button.className = 'nested-value secondary';
        button.textContent = `${type === 'array' ? 'Array' : 'Object'} · ${Object.keys(value).length} items →`;
        button.onclick = () => run(() => navigate(column === valueColumn ? row.path : [...row.path, column]));
        td.append(button);
      } else {
        const text = displayValue(value);
        td.textContent = value === undefined ? '—' : text.length > 220 ? text.slice(0, 220) + '…' : text;
        td.title = text;
      }
      tr.append(td);
    });
    const actions = document.createElement('td');
    actions.className = 'record-actions';
    const open = document.createElement('button');
    open.className = 'secondary';
    open.textContent = 'Open';
    open.onclick = () => run(() => navigate(row.path));
    const download = document.createElement('button');
    download.className = 'secondary';
    download.textContent = '↓ JSON';
    download.setAttribute('aria-label', `Download ${row.key}`);
    download.onclick = () => run(() => downloadNode(row.path));
    actions.append(open, download);
    tr.append(actions);
    fragment.append(tr);
  });
  $('tableBody').append(fragment);
  $('tableEmpty').hidden = rows.length > 0;
  $('previewCount').textContent = `${rows.length ? start + 1 : 0}–${Math.min(start + size, rows.length)} of ${rows.length.toLocaleString()} records · ${previewRows.length.toLocaleString()} total`;
  $('pageInfo').textContent = `${previewPage} / ${pages}`;
  $('tableWrap').hidden = previewMode !== 'table';
  $('preview').hidden = previewMode !== 'json';
  $('structurePanel').hidden = previewMode !== 'structure';
  if (previewMode === 'json') {
    const json = JSON.stringify(page.map(row => ({ key: row.key, value: row.value })), null, 2);
    $('preview').textContent = json.length > 500000 ? json.slice(0, 500000) + '\n… Preview truncated. Download the node for full JSON.' : json;
  }
  $('tableView').className = previewMode === 'table' ? 'active' : 'secondary';
  $('jsonView').className = previewMode === 'json' ? 'active' : 'secondary';
  $('tableView').setAttribute('aria-pressed', String(previewMode === 'table'));
  $('jsonView').setAttribute('aria-pressed', String(previewMode === 'json'));
  $('structureView').className = previewMode === 'structure' ? 'active' : 'secondary';
  $('structureView').setAttribute('aria-pressed', String(previewMode === 'structure'));
  $('previewNote').textContent = previewMode === 'structure' ? 'Complete selected node hierarchy. Expand branches to see nested fields, types and values.' : 'Search and filters apply to loaded records. Select a row to inspect. Click a heading to sort.';
  updatePreviewButtons();
}

['previewSearch', 'typeFilter', 'pageSize'].forEach(id => {
  $(id)[id === 'previewSearch' ? 'oninput' : 'onchange'] = () => { previewPage = 1; renderPreview(); };
});
$('clearFilters').onclick = () => {
  columnFilters.clear();
  $('previewSearch').value = '';
  $('typeFilter').value = 'all';
  if (typeof syncSelects === 'function') syncSelects();
  previewPage = 1;
  buildTableHead();
  renderPreview();
};
$('prevPage').onclick = () => { previewPage = Math.max(1, previewPage - 1); renderPreview(); };
$('nextPage').onclick = () => { previewPage++; renderPreview(); };
$('tableView').onclick = () => { previewMode = 'table'; renderPreview(); };
$('jsonView').onclick = () => { previewMode = 'json'; renderPreview(); };

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function cachedTreeValue(path) {
  for (let depth = path.length; depth >= 0; depth--) {
    const prefix = JSON.stringify(path.slice(0, depth));
    if (!treeCache.has(prefix)) continue;
    let value = treeCache.get(prefix);
    for (const key of path.slice(depth)) {
      if (value === null || typeof value !== 'object' || !Object.hasOwn(value, key)) return undefined;
      value = value[key];
    }
    if (depth < path.length && value === true && !fullTreePaths.has(prefix)) continue;
    return value;
  }
  return undefined;
}

function renderTree() {
  $('databaseTree').replaceChildren();
  const query = $('treeSearch').value.trim().toLowerCase();
  let rendered = 0;
  function branch(path, name, depth) {
    if (rendered >= 1500) return;
    rendered++;
    const value = cachedTreeValue(path);
    const id = JSON.stringify(path);
    const expanded = expandedPaths.has(id);
    const keys = value !== null && typeof value === 'object' ? Object.keys(value).sort() : [];
    const knownValue = path.some((part, index) => fullTreePaths.has(JSON.stringify(path.slice(0, index)))) || fullTreePaths.has(id);
    const expandable = keys.length > 0 || value === undefined || value === true && !knownValue;
    const row = makeElement('div', 'tree-row');
    row.style.paddingLeft = `${depth * 15 + 4}px`;
    row.classList.toggle('selected', id === JSON.stringify(currentPath));
    const toggle = makeElement('button', 'tree-toggle', expandable ? expanded ? '⌄' : '›' : '·');
    toggle.setAttribute('aria-label', `${expanded ? 'Collapse' : 'Expand'} ${name}`);
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.onclick = () => run(async () => {
      if (!expandable) return;
      if (expanded) expandedPaths.delete(id);
      else {
        if (value === undefined || value === true) treeCache.set(id, await readNode(path, true));
        expandedPaths.add(id);
      }
      renderTree();
    });
    const open = makeElement('button', 'tree-name', `${keys.length ? '▧' : '◇'} ${name}`);
    open.title = '/' + path.join('/');
    open.onclick = () => run(() => navigate(path));
    const type = makeElement('span', 'tree-type', keys.length ? String(keys.length) : value === undefined || value === true && !knownValue ? '' : valueType(value));
    row.append(toggle, open, type);
    if (!query || name.toLowerCase().includes(query) || path.join('/').toLowerCase().includes(query)) $('databaseTree').append(row);
    if (expanded || query) {
      const childKeys = keys.length ? keys : path.length < currentPath.length && path.every((part, index) => part === currentPath[index]) ? [currentPath[path.length]] : [];
      childKeys.forEach(key => branch([...path, key], key, depth + 1));
    }
  }
  branch([], 'Database root', 0);
  if (rendered >= 1500) $('databaseTree').append(makeElement('p', 'preview-note', 'Tree limited to 1,500 nodes. Open a branch to explore further.'));
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

function renderStats(data) {
  let maxDepth = 0;
  const stack = [[data, 0]];
  while (stack.length) {
    const [value, depth] = stack.pop();
    maxDepth = Math.max(depth, maxDepth);
    if (value !== null && typeof value === 'object') Object.values(value).forEach(child => stack.push([child, depth + 1]));
  }
  $('statRecords').textContent = (data !== null && typeof data === 'object' ? Object.keys(data).length : 1).toLocaleString();
  $('statFields').textContent = previewColumns.filter(column => typeof column === 'string').length.toLocaleString();
  $('statSize').textContent = formatBytes(new Blob([JSON.stringify(data)]).size);
  $('statDepth').textContent = String(maxDepth);
}

function inspectRow(row) {
  inspectedRow = row;
  $('inspectorPath').textContent = '/' + row.path.join('/');
  const type = valueType(row.value);
  $('inspectorType').textContent = type.toUpperCase();
  const entries = row.value !== null && typeof row.value === 'object' ? Object.entries(row.value) : [['value', row.value]];
  $('inspectorDescription').textContent = `${type === 'object' || type === 'array' ? `${entries.length} direct fields` : 'Scalar value'} · ${formatBytes(new Blob([JSON.stringify(row.value)]).size)} · ${row.path.length} levels from root`;
  $('inspectorFields').replaceChildren();
  entries.slice(0, 200).forEach(([key, value]) => {
    const item = makeElement('div', 'field-item');
    const top = makeElement('div', 'field-top');
    const type = valueType(value);
    top.append(makeElement('span', 'field-name', key), makeElement('span', `type-chip ${type}`, type));
    item.append(top);
    const text = displayValue(value);
    item.append(makeElement('div', 'field-value', text.length > 1500 ? text.slice(0, 1500) + '…' : text));
    if (value !== null && typeof value === 'object') {
      const open = makeElement('button', 'secondary', `Explore ${Object.keys(value).length} children ↗`);
      open.onclick = () => run(() => navigate([...row.path, key]));
      item.append(open);
    }
    $('inspectorFields').append(item);
  });
  if (entries.length > 200) $('inspectorFields').append(makeElement('p', 'preview-note', 'Showing the first 200 fields. Open this node to explore all fields.'));
  $('inspectOpen').disabled = busy;
  $('inspectDownload').disabled = busy;
}

function renderSchema() {
  $('schemaFields').replaceChildren();
  const columns = previewColumns.filter(column => column !== keyColumn);
  $('schemaCount').textContent = `(${columns.length})`;
  columns.forEach(column => {
    const present = previewRows.map(row => cellValue(row, column)).filter(value => value !== undefined);
    const types = [...new Set(present.map(valueType))];
    const percent = previewRows.length ? Math.round(present.length / previewRows.length * 100) : 0;
    const item = makeElement('div', 'field-item');
    const top = makeElement('div', 'field-top');
    top.append(makeElement('span', 'field-name', column === valueColumn ? 'Value' : column), makeElement('span', 'type-chip', types.join(' | ') || 'empty'));
    item.append(top, makeElement('div', 'schema-meta', `${present.length}/${previewRows.length} records · ${percent}% present`));
    const bar = makeElement('div', 'schema-bar');
    const fill = makeElement('span');
    fill.style.width = `${percent}%`;
    bar.append(fill);
    item.append(bar);
    $('schemaFields').append(item);
  });
}

function renderStructure() {
  $('structurePanel').replaceChildren();
  function branch(key, value, depth) {
    const type = valueType(value);
    if (value !== null && typeof value === 'object') {
      const details = makeElement('details', 'structure-node');
      details.open = depth === 0;
      const entries = Object.entries(value);
      const summary = makeElement('summary', '', `${key}  ${type === 'array' ? '[ ]' : '{ }'}  ${entries.length} ${type === 'array' ? 'items' : 'fields'}`);
      details.append(summary);
      let populated = false;
      const populate = () => {
        if (populated) return;
        populated = true;
        let offset = 0;
        const more = makeElement('button', 'secondary structure-more', 'Load more fields');
        const batch = () => {
          more.remove();
          const end = Math.min(offset + 100, entries.length);
          for (; offset < end; offset++) details.append(branch(entries[offset][0], entries[offset][1], depth + 1));
          if (offset < entries.length) {
            more.textContent = `Load more · ${entries.length - offset} remaining`;
            details.append(more);
          }
        };
        more.onclick = batch;
        batch();
      };
      details.ontoggle = () => { if (details.open) populate(); };
      if (details.open) populate();
      return details;
    }
    const leaf = makeElement('div', 'structure-leaf');
    const text = displayValue(value);
    leaf.append(makeElement('strong', '', `${key}: `), makeElement('span', '', text.length > 300 ? text.slice(0, 300) + '…' : text), document.createTextNode(' '), makeElement('small', `type-chip ${type}`, type));
    return leaf;
  }
  $('structurePanel').append(branch(currentPath.at(-1) || 'root', loadedData, 0));
}

$('treeSearch').oninput = renderTree;
$('structureView').onclick = () => { previewMode = 'structure'; renderPreview(); };
$('inspectOpen').onclick = () => { if (inspectedRow) run(() => navigate(inspectedRow.path)); };
$('inspectDownload').onclick = () => { if (inspectedRow) run(() => downloadNode(inspectedRow.path)); };
$('connectionToggle').onclick = () => { $('connectionDrawer').open = !$('connectionDrawer').open; };
$('demoButton').onclick = () => run(async () => {
  session = { demo: true, base: '', token: '' };
  treeCache.clear();
  fullTreePaths.clear();
  treeCache.set('[]', demoData);
  fullTreePaths.add('[]');
  expandedPaths.clear();
  expandedPaths.add('[]');
  $('projectName').textContent = 'Demo workspace · sample data';
  $('connectionDrawer').open = false;
  $('path').disabled = false;
  $('search').disabled = false;
  await navigate(['users']);
});
$('exportFiltered').onclick = () => {
  const rows = filteredPreviewRows();
  const data = Object.fromEntries(rows.map(row => [row.key, row.value]));
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = makeElement('a');
  link.href = url;
  link.download = 'filtered-records.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  status(`Exported ${rows.length} matching records.`);
};
