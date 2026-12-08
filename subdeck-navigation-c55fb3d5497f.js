const subdeckDisclosureKey = 'apkg-subdeck-disclosure:';

export function isSubdeckListOpen(deckId) {
  try {
    return localStorage.getItem(subdeckDisclosureKey + deckId) !== 'closed';
  } catch {
    return true;
  }
}

export function bindSubdeckDisclosure(list) {
  const deckId = list.closest('[data-deck-card]')?.dataset.deckCard;
  if (!deckId) return;
  list.addEventListener('toggle', () => storeSubdeckDisclosure(deckId, list.open));
}

function storeSubdeckDisclosure(deckId, open) {
  try {
    const key = subdeckDisclosureKey + deckId;
    if (open) localStorage.removeItem(key);
    else localStorage.setItem(key, 'closed');
  } catch {
    // The list remains usable even if the browser does not allow storage.
  }
}

function arrangeSubdeckRows(list, subdeckPath) {
  const rows = [...list.querySelectorAll(':scope > .subdeck-row[data-subdeck-id]')];
  if (!rows.length) return;
  const entries = rows.map(row => {
    const {parentDeck, subdeckId} = row.dataset;
    const id = `subdeck:${JSON.stringify([parentDeck, subdeckId])}`;
    const title = row.title;
    const branch = document.createElement('div');
    const line = document.createElement('div');
    line.className = 'subdeck-tree-row';
    line.append(row);
    const children = document.createElement('div');
    branch.append(line, children);
    return {id, title, path: subdeckPath(title), branch, line, children};
  });

  const byPath = new Map(entries.map(entry => [JSON.stringify(entry.path), entry]));
  const tree = document.createDocumentFragment();
  for (const entry of entries) {
    let parent;
    for (let depth = entry.path.length - 1; depth > 0 && !parent; depth--) {
      parent = byPath.get(JSON.stringify(entry.path.slice(0, depth)));
    }
    (parent?.children ?? tree).append(entry.branch);
  }
  for (const {id, title, line, children} of entries) {
    if (!children.childElementCount) continue;
    children.id = `subdeck-children-${crypto.randomUUID()}`;
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'secondary-button subdeck-tree-toggle';
    toggle.setAttribute('aria-controls', children.id);
    function showChildren(open) {
      children.hidden = !open;
      toggle.textContent = open ? '⌄' : '›';
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', `${title}の配下を${open ? '閉じる' : '開く'}`);
    }
    showChildren(isSubdeckListOpen(id));
    toggle.onclick = () => {
      const open = children.hidden;
      showChildren(open);
      storeSubdeckDisclosure(id, open);
    };
    line.append(toggle);
  }
  list.append(tree);
}

export function mountSubdeckNavigation(app, subdeckPath) {
  function arrangeSubdeckLists() {
    for (const list of app.querySelectorAll('[data-subdeck-list] > .subdeck-list')) {
      arrangeSubdeckRows(list, subdeckPath);
    }
  }
  new MutationObserver(arrangeSubdeckLists).observe(app, {childList: true, subtree: true});
  arrangeSubdeckLists();
}
