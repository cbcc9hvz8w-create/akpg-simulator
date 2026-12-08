import { currentQuestion, reconcilePractice, startPractice, submitAnswer, undoAnswer } from './practice-37d418a3cbbd.js';
import { loadPracticeSession, updatePracticeSession } from './practice-storage-80378596a764.js';

const buttonText = '全問正解まで演習';
const storagePrefix = 'apkg-exam-practice-preview-v1:';
const lastDeckSelectionKey = 'apkg-exam-last-deck-selection';
const interactiveCardElements = 'audio, video, details, summary, a, button, input, select, textarea, [contenteditable], [data-card-interactive]';
const subdeckDisclosureKey = 'apkg-subdeck-disclosure:';
const practiceGamepads = new WeakMap();
const cardIdOrder = new Intl.Collator('en', {numeric: true});
const gradeShortcuts = ['again', 'hard', 'good', 'easy'];

function activePracticeGamepad() {
  return practiceGamepads.get(document.querySelector('.exam-practice-dialog[open]'));
}

export function practiceGamepadPhase() {
  return activePracticeGamepad()?.phase();
}

export function handlePracticeGamepad(action) {
  const gamepad = activePracticeGamepad();
  if (!gamepad) return false;
  gamepad.run(action);
  return true;
}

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

function bindCardTap(layer, frame, onTap) {
  let start = null;
  let lastY = 0;
  let tapReady = false;
  layer.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    tapReady = false;
    start = {id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp, moved: false};
    lastY = event.clientY;
    layer.setPointerCapture(event.pointerId);
  });
  layer.addEventListener('pointermove', event => {
    if (start?.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 24) start.moved = true;
    if (!start.moved) return;
    frame.contentWindow?.scrollBy(0, lastY - event.clientY);
    lastY = event.clientY;
  });
  layer.addEventListener('pointercancel', () => { start = null; });
  layer.addEventListener('lostpointercapture', () => { start = null; });
  layer.addEventListener('pointerup', event => {
    if (start?.id !== event.pointerId) return;
    tapReady = !start.moved
      && Math.hypot(event.clientX - start.x, event.clientY - start.y) <= 24
      && event.timeStamp - start.time <= 900;
    start = null;
  });
  layer.addEventListener('click', event => {
    event.preventDefault();
    if (!tapReady) return;
    tapReady = false;
    const box = frame.getBoundingClientRect();
    onTap(frame.contentDocument?.elementFromPoint(event.clientX - box.left, event.clientY - box.top));
  });
  layer.addEventListener('wheel', event => {
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? frame.clientHeight : 1;
    frame.contentWindow?.scrollBy(0, event.deltaY * unit);
  }, {passive: true});
}

function createImageViewer(bridge) {
  const dialog = document.createElement('dialog');
  dialog.className = 'card-image-dialog exam-image-dialog';
  dialog.setAttribute('aria-label', 'カード画像の拡大表示');
  dialog.innerHTML = `
    <div class="image-viewer-toolbar">
      <strong>カード画像</strong>
      <div class="exam-image-navigation" hidden>
        <button type="button" class="secondary-button" data-prev aria-label="前の画像">‹</button>
        <output data-image-position></output>
        <button type="button" class="secondary-button" data-next aria-label="次の画像">›</button>
      </div>
      <button type="button" class="close-button" data-close-image aria-label="画像を閉じる">×</button>
    </div>
    <div class="image-viewer-canvas"><img alt="カード画像"></div>`;
  const image = dialog.querySelector('img');
  const previous = dialog.querySelector('[data-prev]');
  const next = dialog.querySelector('[data-next]');
  const close = dialog.querySelector('[data-close-image]');
  const canvas = dialog.querySelector('.image-viewer-canvas');
  let images = [];
  let index = 0;

  function show() {
    previous.disabled = index === 0;
    next.disabled = index === images.length - 1;
    dialog.querySelector('[data-image-position]').textContent = `${index + 1} / ${images.length}`;
    dialog.querySelector('.exam-image-navigation').hidden = images.length < 2;
    bridge.openImage(images[index], dialog);
    canvas.scrollTo(0, 0);
  }

  previous.onclick = () => { if (index > 0) { index -= 1; show(); } };
  next.onclick = () => { if (index + 1 < images.length) { index += 1; show(); } };
  close.onclick = () => dialog.close();
  image.onclick = () => dialog.classList.toggle('image-zoomed');
  dialog.addEventListener('close', () => {
    images = [];
    image.removeAttribute('src');
  });

  return {
    dialog,
    open(pictures, selected) {
      if (pictures.length === 0) return;
      images = pictures;
      index = Math.max(0, pictures.indexOf(selected));
      show();
      close.focus({preventScroll: true});
    },
  };
}

function readState(key) {
  const data = localStorage.getItem(key);
  return data === null ? null : JSON.parse(data);
}

function choosePracticeDecks(decks, onSelect) {
  const dialog = document.createElement('dialog');
  dialog.className = 'exam-deck-picker';
  dialog.setAttribute('aria-labelledby', 'exam-deck-picker-title');
  dialog.innerHTML = `
    <form method="dialog" class="dialog-body">
      <div class="dialog-header"><h2 id="exam-deck-picker-title">演習するデッキ</h2></div>
      <fieldset class="exam-deck-options" aria-label="デッキを選択"></fieldset>
      <div class="dialog-actions">
        <button type="button" class="secondary-button" data-exam-cancel>閉じる</button>
        <button type="submit" class="primary-button" disabled></button>
      </div>
    </form>`;
  const form = dialog.querySelector('form');
  const choices = dialog.querySelector('fieldset');
  const start = dialog.querySelector('[type="submit"]');
  let previousSelection = [];
  try {
    const saved = readState(lastDeckSelectionKey);
    if (Array.isArray(saved)) previousSelection = saved;
  } catch {
    // A damaged selection cannot prevent opening a fresh list.
  }
  for (const deck of decks) {
    const label = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.name = 'deck';
    checkbox.value = deck.id;
    checkbox.checked = previousSelection.includes(deck.id);
    label.append(checkbox, document.createTextNode(deck.title));
    choices.append(label);
  }
  const selectedIds = () => new FormData(form).getAll('deck');
  let selectionRevision = 0;
  async function updateButton() {
    const ids = selectedIds();
    const revision = ++selectionRevision;
    start.disabled = ids.length < 2;
    start.textContent = '演習を開く';
    if (start.disabled) return;
    let inProgress = false;
    try {
      const saved = await loadPracticeSession(storagePrefix + combinedDeckId(ids));
      inProgress = !!saved && !!currentQuestion(saved);
    } catch {
      // Exercise loading reports the error if the session itself cannot be read.
    }
    if (revision === selectionRevision && inProgress) start.textContent = '続きから演習';
  }
  form.addEventListener('change', updateButton);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const ids = selectedIds();
    if (ids.length < 2) return;
    try {
      localStorage.setItem(lastDeckSelectionKey, JSON.stringify(ids));
    } catch {
      // The exercise reports storage errors through its normal save path.
    }
    dialog.close();
    onSelect(decks.filter(deck => ids.includes(deck.id)));
  });
  dialog.querySelector('[data-exam-cancel]').onclick = () => dialog.close();
  dialog.addEventListener('close', () => dialog.remove(), {once: true});
  updateButton();
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

function combinedDeckId(deckIds) {
  return 'decks:' + JSON.stringify([...deckIds].sort());
}

function deckScope(row) {
  if (row.matches('[data-subdeck-id]')) {
    const {parentDeck: deckId, subdeckId: sourceDeckId} = row.dataset;
    return {id: `subdeck:${JSON.stringify([deckId, sourceDeckId])}`, deckId, sourceDeckId, title: row.title};
  }
  const deckId = row.dataset.deckCard;
  return {id: deckId, deckId, title: row.querySelector('h3')?.textContent ?? buttonText};
}

function arrangeSubdeckRows(list, subdeckPath, launch) {
  const rows = [...list.querySelectorAll(':scope > .subdeck-row[data-subdeck-id]')];
  if (!rows.length) return;
  const entries = rows.map(row => {
    const scope = deckScope(row);
    const branch = document.createElement('div');
    const line = document.createElement('div');
    line.className = 'exam-subdeck-row';
    const practice = document.createElement('button');
    practice.type = 'button';
    practice.className = 'secondary-button exam-subdeck-launch';
    practice.textContent = '反復演習';
    practice.setAttribute('aria-label', `${scope.title}の反復演習`);
    practice.onclick = event => {
      event.stopPropagation();
      launch({title: scope.title, selection: [scope]});
    };
    line.append(row, practice);
    const children = document.createElement('div');
    branch.append(line, children);
    return {scope, path: subdeckPath(scope.title), branch, line, children, practice};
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
  for (const {scope, line, children, practice} of entries) {
    if (!children.childElementCount) continue;
    children.id = `subdeck-children-${crypto.randomUUID()}`;
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'secondary-button exam-subdeck-toggle';
    toggle.setAttribute('aria-controls', children.id);
    function showChildren(open) {
      children.hidden = !open;
      toggle.textContent = open ? '⌄' : '›';
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', `${scope.title}の配下を${open ? '閉じる' : '開く'}`);
    }
    showChildren(isSubdeckListOpen(scope.id));
    toggle.onclick = () => {
      const open = children.hidden;
      showChildren(open);
      storeSubdeckDisclosure(scope.id, open);
    };
    line.classList.add('exam-subdeck-parent');
    practice.before(toggle);
  }
  list.append(tree);
}

function comparePracticeCards(first, second) {
  const firstPosition = first.importedNewPosition ?? Infinity;
  const secondPosition = second.importedNewPosition ?? Infinity;
  if (firstPosition !== secondPosition) return firstPosition - secondPosition;
  return cardIdOrder.compare(first.id, second.id);
}

export function mountPracticePreview(app, bridge) {
  let activeDialog = null;
  function launch(options) {
    if (!activeDialog?.open) activeDialog = openPractice(options, bridge);
  }

  function addDeckButtons() {
    const deckElements = [...app.querySelectorAll('[data-deck-card]')];
    for (const deck of deckElements) {
      if (deck.querySelector('[data-exam-practice]')) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary-button exam-practice-launch';
      button.dataset.examPractice = '';
      button.textContent = buttonText;
      button.addEventListener('click', event => {
        event.stopPropagation();
        const scope = deckScope(deck);
        launch({title: scope.title, selection: [scope]});
      });
      deck.querySelector('.today-quota')?.after(button);
    }
    for (const list of app.querySelectorAll('[data-subdeck-list] > .subdeck-list')) {
      arrangeSubdeckRows(list, bridge.subdeckPath, launch);
    }
    const subdeckRows = app.querySelectorAll('.subdeck-row[data-subdeck-id]');
    const heading = app.querySelector('.library-heading');
    if (deckElements.length + subdeckRows.length < 2 || !heading || app.querySelector('[data-exam-multiple]')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary-button exam-practice-multiple';
    button.dataset.examMultiple = '';
    button.textContent = '複数のデッキを演習';
    button.onclick = () => {
      if (activeDialog?.open) return;
      const decks = [...app.querySelectorAll('[data-deck-card], .subdeck-row[data-subdeck-id]')].map(deckScope);
      activeDialog = choosePracticeDecks(decks, selection => {
        launch({title: '複数デッキの演習', selection});
      });
    };
    heading.after(button);
  }
  new MutationObserver(addDeckButtons).observe(app, {childList: true, subtree: true});
  addDeckButtons();
}

function openPractice({title, selection}, bridge) {
  const selectedByDeck = new Map();
  for (const {deckId, sourceDeckId} of selection) {
    if (sourceDeckId === undefined) selectedByDeck.set(deckId, undefined);
    else if (selectedByDeck.has(deckId)) selectedByDeck.get(deckId)?.push(sourceDeckId);
    else selectedByDeck.set(deckId, [sourceDeckId]);
  }
  const deckIds = [...selectedByDeck.keys()];
  const combined = deckIds.length > 1;
  const sessionId = selection.length === 1 ? selection[0].id : combinedDeckId(selection.map(scope => scope.id));
  const key = storagePrefix + sessionId;
  const dialog = document.createElement('dialog');
  dialog.className = 'exam-practice-dialog';
  dialog.innerHTML = `
    <div class="exam-practice-body">
      <header>
        <div><h2></h2><p data-exam-count role="status"></p></div>
        <div class="exam-practice-actions">
          <button class="secondary-button" type="button" data-exam-images hidden>画像</button>
          <button class="secondary-button" type="button" data-exam-masks hidden>マスクを切り替え</button>
          <button class="secondary-button" type="button" data-exam-browse hidden>ブラウザ</button>
          <button class="secondary-button" type="button" data-exam-edit aria-keyshortcuts="E" hidden>編集</button>
          <button class="secondary-button" type="button" data-exam-undo aria-keyshortcuts="U Control+Z Meta+Z" hidden>1つ戻す</button>
          <button class="secondary-button" type="button" data-exam-close>閉じる</button>
        </div>
      </header>
      <p data-exam-message role="status">カードを読み込んでいます…</p>
      <div class="exam-practice-card" data-exam-card hidden>
        <iframe title="演習カード" sandbox="allow-same-origin"></iframe>
        <div class="exam-practice-tap" data-exam-tap aria-hidden="true" hidden></div>
      </div>
      <footer>
        <button class="primary-button" type="button" data-exam-reveal hidden>答えを表示</button>
        <div class="exam-practice-grades" data-exam-grades hidden>
          <button class="secondary-button" type="button" data-exam-grade="again">不正解</button>
          <button class="secondary-button" type="button" data-exam-grade="hard">難しい</button>
          <button class="primary-button" type="button" data-exam-grade="good">正解</button>
          <button class="secondary-button" type="button" data-exam-grade="easy">簡単</button>
        </div>
        <button class="primary-button" type="button" data-exam-restart hidden>全件をもう一度</button>
      </footer>
    </div>`;
  const heading = dialog.querySelector('h2');
  heading.textContent = title;
  const count = dialog.querySelector('[data-exam-count]');
  const message = dialog.querySelector('[data-exam-message]');
  const frame = dialog.querySelector('iframe');
  const cardFrame = dialog.querySelector('[data-exam-card]');
  const tapLayer = dialog.querySelector('[data-exam-tap]');
  const reveal = dialog.querySelector('[data-exam-reveal]');
  const grades = dialog.querySelector('[data-exam-grades]');
  const gradeButtons = new Map([...grades.querySelectorAll('[data-exam-grade]')].map(
    button => [button.dataset.examGrade, button]
  ));
  const restart = dialog.querySelector('[data-exam-restart]');
  const undo = dialog.querySelector('[data-exam-undo]');
  const browse = dialog.querySelector('[data-exam-browse]');
  const edit = dialog.querySelector('[data-exam-edit]');
  const imagesButton = dialog.querySelector('[data-exam-images]');
  const masksButton = dialog.querySelector('[data-exam-masks]');
  const viewer = bridge.openImage ? createImageViewer(bridge) : null;
  dialog.querySelector('[data-exam-close]').onclick = () => dialog.close();
  document.body.append(dialog);
  if (viewer) document.body.append(viewer.dialog);
  dialog.showModal();

  let cards = new Map();
  let practice;
  let question;
  let urls = [];
  let renderRevision = 0;
  let activeWorkspace = null;
  let saving = false;
  const keyboard = new AbortController();
  const revoke = () => {
    for (const url of urls) URL.revokeObjectURL(url);
    urls = [];
  };
  dialog.addEventListener('close', () => {
    keyboard.abort();
    activeWorkspace?.remove();
    viewer?.dialog.remove();
    revoke();
    dialog.remove();
  }, {once: true});

  function withError(action) {
    return async () => {
      try {
        await action();
      } catch (error) {
        message.hidden = false;
        message.textContent = error.message || '演習を続けられませんでした。';
      }
    };
  }

  function visibleCard() {
    const doc = frame.contentDocument;
    const face = doc?.body?.dataset.apkgFace;
    return face ? doc.getElementById(`apkg-card-${face}`) : null;
  }

  function cardImages(face) {
    return [...(face?.querySelectorAll('img[src], img[srcset]') ?? [])].filter(image =>
      (image.currentSrc || image.getAttribute('src')) && image.getClientRects().length > 0
    );
  }

  function updateCardActions() {
    const face = visibleCard();
    const hasImages = !!viewer && cardImages(face).length > 0;
    const onQuestion = face?.id === 'apkg-card-question';
    imagesButton.hidden = !hasImages;
    masksButton.hidden = !maskImage(face);
    tapLayer.hidden = !face || (!onQuestion && !hasImages) || !!face.querySelector(interactiveCardElements);
  }

  function maskImage(face) {
    return face?.id === 'apkg-card-answer' ? face.querySelector('img[data-apkg-masked-image][data-apkg-unmasked-image]') : null;
  }

  async function showCard(answerCardId) {
    const revision = ++renderRevision;
    frame.onload = null;
    revoke();
    question = currentQuestion(practice);
    count.textContent = `正解済み ${practice.passed} / ${practice.total} 枚 · ${practice.round}周目`;
    if (practice.excluded) count.textContent += ` · 対象外 ${practice.excluded}枚`;
    restart.hidden = !!question || cards.size === 0;
    undo.hidden = !practice.lastAnswer;
    browse.hidden = edit.hidden = !question || !bridge.openWorkspace;
    grades.hidden = reveal.hidden = cardFrame.hidden = tapLayer.hidden = imagesButton.hidden = masksButton.hidden = true;
    message.hidden = false;
    if (!question) {
      message.textContent = practice.total ? '全問正解です。' : '演習できるカードがありません。';
      return;
    }
    message.textContent = 'カードを表示しています…';
    const card = cards.get(question.cardId);
    if (!card) throw new Error('対象のカードが見つかりません。');
    if (combined) heading.textContent = card.deckName || title;
    const content = await bridge.prepareCard(card);
    if (!dialog.open || revision !== renderRevision) {
      for (const url of content.objectUrls) URL.revokeObjectURL(url);
      return;
    }
    urls = content.objectUrls;
    frame.onload = () => {
      frame.onload = null;
      if (!dialog.open || revision !== renderRevision) return;
      cardFrame.hidden = false;
      bridge.applyScale?.(frame);
      updateCardActions();
      message.hidden = true;
      reveal.hidden = false;
      reveal.focus({preventScroll: true});
      if (question.cardId === answerCardId) revealAnswer();
    };
    frame.srcdoc = bridge.document(card, content);
  }

  const cardKey = card => combined ? JSON.stringify([card.deckId, card.id]) : card.id;

  async function refreshCards(ids) {
    const refreshed = await Promise.all(ids.map(id => bridge.loadCards(id, selectedByDeck.get(id))));
    if (!dialog.open) return;
    const refreshedDecks = new Set(ids);
    for (const [id, cached] of cards) {
      if (refreshedDecks.has(cached.deckId)) cards.delete(id);
    }
    for (const deckCards of refreshed) {
      for (const card of deckCards) cards.set(cardKey(card), card);
    }
  }

  function openWorkspace(mode) {
    return withError(async () => {
      if (!question || activeWorkspace || saving) return;
      const card = cards.get(question.cardId);
      if (!card) return;
      const answerCardId = grades.hidden ? undefined : cardKey(card);
      const workspace = document.createElement('dialog');
      workspace.dataset.examWorkspace = '';
      activeWorkspace = workspace;
      workspace.addEventListener('close', withError(async () => {
        workspace.remove();
        try {
          await refreshCards([card.deckId]);
          if (!dialog.open) return;
          await updatePractice(state => reconcilePractice(state, cards), {refresh: true, answerCardId});
        } finally {
          activeWorkspace = null;
        }
      }), {once: true});
      document.body.append(workspace);
      try {
        await bridge.openWorkspace(card, mode, workspace);
        if (!workspace.open) throw new Error('カードを開けませんでした。');
      } catch (error) {
        workspace.remove();
        activeWorkspace = null;
        throw error;
      }
    });
  }
  async function updatePractice(change, {refresh = false, answerCardId} = {}) {
    if (saving) return;
    saving = true;
    const expected = practice;
    try {
      const updated = await updatePracticeSession(key, saved => {
        if (!dialog.open) return null;
        if (!saved || saved.run !== expected.run || saved.attempt !== expected.attempt) {
          throw new Error('別の画面で演習が進みました。閉じてから開き直してください。');
        }
        const next = change(expected);
        return next === expected ? null : next;
      });
      if (!dialog.open || (!updated && !refresh)) return;
      if (updated) practice = updated;
      await showCard(answerCardId);
    } finally {
      saving = false;
    }
  }

  function grade(correct) {
    if (!question || grades.hidden || activeWorkspace) return;
    const {attempt} = question;
    return updatePractice(state => submitAnswer(state, attempt, correct));
  }

  function newPractice() {
    const deckOrder = new Map(deckIds.map((id, index) => [id, index]));
    const orderedCards = [...cards.values()].sort((first, second) =>
      deckOrder.get(first.deckId) - deckOrder.get(second.deckId) || comparePracticeCards(first, second)
    );
    return {...startPractice(sessionId, orderedCards.map(cardKey)), run: crypto.randomUUID()};
  }
  const revealAnswer = withError(() => {
    if (inputBlocked() || reveal.hidden) return;
    if (bridge.revealAnswer(frame)) {
      bridge.applyScale?.(frame, true);
      reveal.hidden = true;
      grades.hidden = false;
      updateCardActions();
      gradeButtons.get('good').focus({preventScroll: true});
    }
  });
  reveal.onclick = revealAnswer;
  bindCardTap(tapLayer, frame, target => {
    const images = cardImages(visibleCard());
    if (viewer && images.includes(target)) viewer.open(images, target);
    else revealAnswer();
  });
  imagesButton.onclick = () => viewer?.open(cardImages(visibleCard()));
  masksButton.onclick = () => {
    const image = maskImage(visibleCard());
    if (!image) return;
    const {apkgMaskedImage, apkgUnmaskedImage} = image.dataset;
    image.src = image.getAttribute('src') === apkgMaskedImage ? apkgUnmaskedImage : apkgMaskedImage;
  };
  for (const [rating, button] of gradeButtons) {
    button.onclick = withError(() => grade(rating !== 'again'));
  }
  undo.onclick = withError(() => {
    if (!undo.hidden && !activeWorkspace) return updatePractice(undoAnswer);
  });
  restart.onclick = withError(async () => {
    if (saving || restart.disabled) return;
    restart.disabled = undo.disabled = true;
    try {
      await refreshCards(deckIds);
      if (dialog.open) await updatePractice(newPractice);
    } finally {
      restart.disabled = undo.disabled = false;
    }
  });
  browse.onclick = openWorkspace('browser');
  edit.onclick = openWorkspace('edit');

  function inputBlocked() {
    return !dialog.open || !!activeWorkspace || !!viewer?.dialog.open;
  }

  function commandFor(action) {
    if (inputBlocked()) return;
    if (action === 'pause') return () => dialog.close();
    if (action === 'undo') return undo.hidden ? undefined : () => undo.click();
    if (action === 'edit') return edit.hidden ? undefined : () => edit.click();
    if (action === 'reveal') return reveal.hidden ? undefined : revealAnswer;
    if (action === 'scrollUp' || action === 'scrollDown') {
      return () => frame.contentWindow?.scrollBy(0, action === 'scrollUp' ? -120 : 120);
    }
    const button = gradeButtons.get(action);
    if (button && !grades.hidden) return () => button.click();
  }

  practiceGamepads.set(dialog, {
    phase() {
      if (inputBlocked() || (reveal.hidden && grades.hidden)) return 'paused';
      return reveal.hidden ? 'answer' : 'question';
    },
    run(action) { commandFor(action)?.(); },
  });

  function actionForKey(event) {
    const key = event.key;
    if (event.ctrlKey || event.metaKey) {
      if (key.toLowerCase() === 'z') return 'undo';
      return;
    }
    if (key.toLowerCase() === 'u') return 'undo';
    if (key.toLowerCase() === 'e') return 'edit';
    if (key === ' ' || key === 'Enter') {
      if (event.target?.closest?.('button')) return;
      return reveal.hidden ? 'good' : 'reveal';
    }
    if (/^[1-4]$/.test(key)) return gradeShortcuts[Number(key) - 1];
  }

  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return;
    if (event.target?.closest?.('input, textarea, select, [contenteditable]')) return;
    if (event.repeat && event.key === 'Enter' && dialog.contains(event.target) && !inputBlocked()) {
      event.preventDefault();
      return;
    }
    const command = commandFor(actionForKey(event));
    if (!command) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) command();
  }, {capture: true, signal: keyboard.signal});

  withError(async () => {
    await refreshCards(deckIds);
    if (!dialog.open) return;
    practice = await updatePracticeSession(key, saved => {
      if (!dialog.open) return null;
      return saved ? reconcilePractice(saved, cards) : newPractice();
    });
    if (dialog.open && practice) await showCard();
  })();
  return dialog;
}
