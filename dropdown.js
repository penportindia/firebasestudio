const enhancedSelects = [];
let openSelect = null;
const selectDetails = {
  public: ['◎', 'Read nodes allowed by public rules'],
  email: ['@', 'Sign in with your Firebase account'],
  token: ['⌘', 'Use an existing token or database secret'],
  all: ['◈', 'Show every record type'],
  object: ['{ }', 'Records with named fields'],
  array: ['[ ]', 'Ordered collections of values'],
  string: ['Aa', 'Text and character values'],
  number: ['#', 'Integer and decimal values'],
  boolean: ['◐', 'True or false values'],
  null: ['∅', 'Empty values']
};
const selectIconPaths = {
  public: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c-4 4-4 14 0 18 4-4 4-14 0-18Z',
  email: 'M4 5h16v14H4V5Zm0 1 8 7 8-7',
  token: 'M14 5a5 5 0 1 1-3 9l-6 6H2v-3l6-6a5 5 0 0 1 6-6ZM16 8h.01',
  all: 'M4 4h6v6H4V4Zm10 0h6v6h-6V4ZM4 14h6v6H4v-6Zm10 0h6v6h-6v-6Z',
  object: 'M9 3H7v6l-3 3 3 3v6h2M15 3h2v6l3 3-3 3v6h-2',
  array: 'M9 3H5v18h4M15 3h4v18h-4M10 12h.01M14 12h.01',
  string: 'm3 19 5-14 5 14M5 14h6M16 10c7-3 6 10 0 8-3-1-1-5 5-4M21 11v8',
  number: 'M10 3 8 21M16 3l-2 18M4 9h17M3 15h17',
  boolean: 'M7 7h10a5 5 0 0 1 0 10H7A5 5 0 0 1 7 7Zm0 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
  null: 'M5 19 19 5M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z',
  rows: 'M4 5h16v14H4V5Zm0 5h16M4 14h16',
  chevron: 'm6 9 6 6 6-6',
  check: 'm5 12 4 4L19 6'
};

function selectSvg(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', selectIconPaths[name] || selectIconPaths.rows);
  svg.append(path);
  return svg;
}

function syncSelects() {
  enhancedSelects.forEach(control => {
    const option = control.select.selectedOptions[0];
    control.text.textContent = option?.textContent || 'Select an option';
    control.icon.replaceChildren(selectSvg(control.select.value));
    control.button.disabled = control.select.disabled || document.body.classList.contains('loading');
    control.button.setAttribute('aria-label', `${control.label}: ${option?.textContent || ''}`);
    control.items.forEach((item, index) => {
      const selected = control.select.options[index].selected;
      item.classList.toggle('is-selected', selected);
      item.setAttribute('aria-selected', String(selected));
    });
    if (control.button.disabled && openSelect === control) closeSelect();
  });
}

function closeSelect(restoreFocus = false) {
  if (!openSelect) return;
  const control = openSelect;
  control.menu.hidden = true;
  control.button.setAttribute('aria-expanded', 'false');
  control.button.removeAttribute('aria-activedescendant');
  control.wrapper.classList.remove('is-open');
  openSelect = null;
  if (restoreFocus) control.button.focus({ preventScroll: true });
}

function activateOption(control, index) {
  control.active = index;
  control.items.forEach((item, itemIndex) => item.classList.toggle('is-active', itemIndex === index));
  const item = control.items[index];
  if (!item) return;
  control.button.setAttribute('aria-activedescendant', item.id);
  control.search?.setAttribute('aria-activedescendant', item.id);
  const list = item.parentElement;
  if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
  else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight;
}

function chooseOption(control, index) {
  const option = control.select.options[index];
  if (!option || option.disabled) return;
  control.select.value = option.value;
  closeSelect(true);
  control.select.dispatchEvent(new Event('input', { bubbles: true }));
  control.select.dispatchEvent(new Event('change', { bubbles: true }));
  syncSelects();
}

function openSelectMenu(control) {
  if (control.button.disabled) return;
  closeSelect();
  openSelect = control;
  control.menu.hidden = false;
  control.wrapper.classList.add('is-open');
  control.button.setAttribute('aria-expanded', 'true');
  if (control.search) control.search.value = '';
  control.items.forEach(item => { item.hidden = false; });
  control.empty.hidden = true;
  positionSelectMenu(control);
  activateOption(control, control.select.selectedIndex);
  if (control.search) control.search.focus({ preventScroll: true });
}

function positionSelectMenu(control) {
  const bounds = control.button.getBoundingClientRect();
  const width = Math.min(Math.max(bounds.width, control.select.id === 'pageSize' ? 180 : 290), window.innerWidth - 24);
  control.menu.style.width = `${width}px`;
  control.menu.style.left = `${Math.max(12, Math.min(bounds.left, window.innerWidth - width - 12))}px`;
  const roomBelow = window.innerHeight - bounds.bottom - 12;
  const roomAbove = bounds.top - 12;
  const above = roomBelow < 270 && roomAbove > roomBelow;
  control.menu.style.maxHeight = `${Math.max(100, Math.min(390, above ? roomAbove - 8 : roomBelow - 8))}px`;
  control.menu.style.top = above ? 'auto' : `${bounds.bottom + 7}px`;
  control.menu.style.bottom = above ? `${window.innerHeight - bounds.top + 7}px` : 'auto';
}

function selectKeyboard(event, control) {
  if (event.key === 'Escape') {
    if (openSelect === control) { event.preventDefault(); closeSelect(true); }
    return;
  }
  if (event.key === 'Tab') { closeSelect(); return; }
  if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    event.preventDefault();
    if (openSelect !== control) { openSelectMenu(control); return; }
    const visible = control.items.map((item, index) => !item.hidden && !control.select.options[index].disabled ? index : -1).filter(index => index >= 0);
    const current = visible.indexOf(control.active);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? visible.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length;
    activateOption(control, visible[next]);
  } else if (event.key === 'Enter' || event.key === ' ' && event.target === control.button) {
    event.preventDefault();
    if (openSelect === control) chooseOption(control, control.active);
    else openSelectMenu(control);
  }
}

document.querySelectorAll('select').forEach(select => {
  const label = select.getAttribute('aria-label') || select.closest('label')?.firstChild.textContent.trim() || 'Select';
  const wrapper = makeElement('span', `custom-select custom-select-${select.id}`);
  const button = makeElement('button', 'select-trigger');
  button.type = 'button';
  button.setAttribute('role', 'combobox');
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', `${select.id}-options`);
  const icon = makeElement('span', 'select-icon');
  icon.setAttribute('aria-hidden', 'true');
  const text = makeElement('span', 'select-text');
  const chevron = makeElement('span', 'select-chevron');
  chevron.append(selectSvg('chevron'));
  chevron.setAttribute('aria-hidden', 'true');
  button.append(icon, text, chevron);
  const menu = makeElement('div', 'select-menu');
  menu.hidden = true;
  const heading = makeElement('div', 'select-menu-heading', label);
  menu.append(heading);
  const list = makeElement('div', 'select-options');
  list.id = `${select.id}-options`;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', label);
  const control = { select, wrapper, button, menu, text, icon, label, items: [], active: select.selectedIndex, search: null, empty: makeElement('div', 'select-no-results', 'No matching options') };
  if (select.id !== 'pageSize') {
    const search = makeElement('input', 'select-option-search');
    search.type = 'search';
    search.placeholder = 'Search options…';
    search.setAttribute('aria-label', `Search ${label.toLowerCase()} options`);
    search.setAttribute('aria-controls', list.id);
    search.autocomplete = 'off';
    search.oninput = () => {
      const query = search.value.trim().toLowerCase();
      control.items.forEach((item, index) => {
        item.hidden = !`${select.options[index].textContent} ${selectDetails[select.options[index].value]?.[1] || ''}`.toLowerCase().includes(query);
      });
      const first = control.items.findIndex(item => !item.hidden);
      control.empty.hidden = first !== -1;
      activateOption(control, first);
    };
    search.onkeydown = event => selectKeyboard(event, control);
    control.search = search;
    menu.append(search);
  }
  [...select.options].forEach((option, index) => {
    const item = makeElement('div', 'select-option');
    item.id = `${select.id}-option-${index}`;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-disabled', String(option.disabled));
    const details = selectDetails[option.value];
    const symbol = makeElement('span', `option-symbol option-${option.value}`);
    symbol.append(selectSvg(option.value));
    item.append(symbol);
    const copy = makeElement('span', 'option-copy');
    copy.append(makeElement('span', 'option-title', select.id === 'pageSize' ? `${option.textContent} rows` : option.textContent));
    if (details) copy.append(makeElement('small', 'option-description', details[1]));
    const check = makeElement('span', 'option-check');
    check.append(selectSvg('check'));
    item.append(copy, check);
    item.onclick = () => chooseOption(control, index);
    item.onpointerenter = () => activateOption(control, index);
    list.append(item);
    control.items.push(item);
  });
  menu.append(list, control.empty, makeElement('div', 'select-menu-footer', '↑ ↓ Navigate   ↵ Select   Esc Close'));
  select.before(wrapper);
  wrapper.append(select, button);
  select.classList.add('native-select');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  select.addEventListener('change', syncSelects);
  button.onclick = event => { event.preventDefault(); openSelect === control ? closeSelect(true) : openSelectMenu(control); };
  button.onkeydown = event => selectKeyboard(event, control);
  document.body.append(menu);
  enhancedSelects.push(control);
});

document.addEventListener('pointerdown', event => {
  if (openSelect && !openSelect.wrapper.contains(event.target) && !openSelect.menu.contains(event.target)) closeSelect();
});
document.addEventListener('focusin', event => {
  if (openSelect && !openSelect.wrapper.contains(event.target) && !openSelect.menu.contains(event.target)) closeSelect();
});
window.addEventListener('resize', () => closeSelect());
window.addEventListener('scroll', event => {
  if (openSelect && event.target instanceof Node && openSelect.menu.contains(event.target)) return;
  if (openSelect) positionSelectMenu(openSelect);
}, true);
syncSelects();
