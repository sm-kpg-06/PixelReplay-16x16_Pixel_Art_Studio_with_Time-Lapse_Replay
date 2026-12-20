(() => {
  const GRID_SIZE = 16;
  const CELL_COUNT = GRID_SIZE * GRID_SIZE;
  const STORAGE_KEY = 'pixelreplay_state_v1';

  const PALETTE = [
    '#38bdf8', '#22d3ee', '#34d399', '#a3e635',
    '#facc15', '#fb923c', '#f87171', '#f472b6',
    '#a78bfa', '#ffffff', '#94a3b8', '#0f172a',
  ];

  let gridState = new Array(CELL_COUNT).fill(null); 
  const undoStack = [];
  let redoStack = [];

  let activeTool = 'brush'; 
  let currentColor = PALETTE[0];
  let isDrawing = false;
  const activeStrokeMap = new Map(); 

  let isReplaying = false;
  let replaySpeed = 1;
  let replayTimer = null;
  let replaySteps = [];
  let replayCursor = 0;

  const gridEl = document.getElementById('pixel-grid');
  const paletteGridEl = document.getElementById('palette-grid');
  const colorPickerEl = document.getElementById('color-picker');

  const btnUndo = document.getElementById('btn-undo');
  const btnRedo = document.getElementById('btn-redo');
  const btnReplay = document.getElementById('btn-replay');
  const btnClear = document.getElementById('btn-clear');
  const btnExportPng = document.getElementById('btn-export-png');

  const statUndoEl = document.getElementById('stat-undo');
  const statRedoEl = document.getElementById('stat-redo');
  const statusTextEl = document.getElementById('status-text');

  const toolButtons = Array.from(document.querySelectorAll('.tool-btn'));
  const speedButtons = Array.from(document.querySelectorAll('.speed-btn'));
  const cells = [];

  function buildGrid() {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < CELL_COUNT; i++) {
      const cell = document.createElement('div');
      cell.className = 'pixel-cell';
      cell.dataset.index = String(i);
      cell.setAttribute('role', 'gridcell');
      cells.push(cell);
      frag.appendChild(cell);
    }
    gridEl.appendChild(frag);
  }

  function buildPalette() {
    const frag = document.createDocumentFragment();
    PALETTE.forEach((hex, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `swatch${idx === 0 ? ' active' : ''}`;
      btn.style.backgroundColor = hex;
      btn.dataset.color = hex;
      btn.title = hex;
      btn.addEventListener('click', () => selectColor(hex));
      frag.appendChild(btn);
    });
    paletteGridEl.appendChild(frag);
  }

  function selectColor(hex) {
    currentColor = hex;
    colorPickerEl.value = hex;
    if (activeTool === 'eraser') {
      setTool('brush');
    }
    for (const sw of paletteGridEl.querySelectorAll('.swatch')) {
      sw.classList.toggle('active', sw.dataset.color.toLowerCase() === hex.toLowerCase());
    }
  }

  function setTool(tool) {
    activeTool = tool;
    for (const btn of toolButtons) {
      btn.classList.toggle('active', btn.dataset.tool === tool);
    }
  }

  function setStatus(msg) {
    statusTextEl.textContent = msg;
  }

  function applyCellColor(index, color) {
    gridState[index] = color;
    cells[index].style.backgroundColor = color || '';
  }

  function renderFullGrid() {
    for (let i = 0; i < CELL_COUNT; i++) {
      cells[i].style.backgroundColor = gridState[i] || '';
    }
  }

  function updateHistoryUI() {
    statUndoEl.textContent = String(undoStack.length);
    statRedoEl.textContent = String(redoStack.length);
    btnUndo.disabled = isReplaying || undoStack.length === 0;
    btnRedo.disabled = isReplaying || redoStack.length === 0;
    btnReplay.disabled = isReplaying || undoStack.length === 0;
    btnExportPng.disabled = isReplaying;
    for (const btn of toolButtons) {
      btn.disabled = isReplaying;
    }
  }

  function saveState() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          gridState,
          undoStack,
          redoStack,
        })
      );
    } catch {

    }
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.gridState) && parsed.gridState.length === CELL_COUNT) {
        gridState = parsed.gridState;
      }
      if (Array.isArray(parsed.undoStack)) {
        undoStack.push(...parsed.undoStack);
      }
      if (Array.isArray(parsed.redoStack)) {
        redoStack = parsed.redoStack;
      }
      renderFullGrid();
      setStatus('Restored saved artwork');
    } catch {

    }
  }

  function recordAction(action) {
    undoStack.push(action);
    redoStack = [];
    updateHistoryUI();
    saveState();
  }

  function undo() {
    if (isReplaying || undoStack.length === 0) return;
    const action = undoStack.pop();
    redoStack.push(action);
    for (let i = action.changes.length - 1; i >= 0; i--) {
      const ch = action.changes[i];
      applyCellColor(ch.index, ch.oldColor);
    }
    updateHistoryUI();
    saveState();
    setStatus(`Undo (${undoStack.length} left)`);
  }

  function redo() {
    if (isReplaying || redoStack.length === 0) return;
    const action = redoStack.pop();
    undoStack.push(action);
    for (let i = 0; i < action.changes.length; i++) {
      const ch = action.changes[i];
      applyCellColor(ch.index, ch.newColor);
    }
    updateHistoryUI();
    saveState();
    setStatus(`Redo (${redoStack.length} left)`);
  }

  function paintCell(index) {
    if (index < 0 || index >= CELL_COUNT) return;
    const nextColor = activeTool === 'eraser' ? null : currentColor;
    const currentCellColor = gridState[index];

    if (currentCellColor === nextColor && !activeStrokeMap.has(index)) return;

    if (!activeStrokeMap.has(index)) {
      activeStrokeMap.set(index, {
        index,
        oldColor: currentCellColor,
        newColor: nextColor,
      });
    } else {
      activeStrokeMap.get(index).newColor = nextColor;
    }

    applyCellColor(index, nextColor);
  }

  function finishStroke() {
    if (!isDrawing) return;
    isDrawing = false;

    const changes = Array.from(activeStrokeMap.values()).filter(
      (ch) => ch.oldColor !== ch.newColor
    );
    activeStrokeMap.clear();

    if (changes.length > 0) {
      recordAction({ type: 'stroke', changes });
      setStatus(`Painted ${changes.length} pixel(s)`);
    }
  }

  function floodFill(startIndex, fillColor) {
    const targetColor = gridState[startIndex];
    if (targetColor === fillColor) return;

    const queue = [startIndex];
    const visited = new Set([startIndex]);
    const changes = [];

    while (queue.length > 0) {
      const idx = queue.shift();
      const oldColor = gridState[idx];
      if (oldColor !== targetColor) continue;

      changes.push({ index: idx, oldColor, newColor: fillColor });
      applyCellColor(idx, fillColor);

      const x = idx % GRID_SIZE;
      const y = Math.floor(idx / GRID_SIZE);

      const neighbors = [];
      if (x > 0) neighbors.push(idx - 1);
      if (x < GRID_SIZE - 1) neighbors.push(idx + 1);
      if (y > 0) neighbors.push(idx - GRID_SIZE);
      if (y < GRID_SIZE - 1) neighbors.push(idx + GRID_SIZE);

      for (const n of neighbors) {
        if (!visited.has(n) && gridState[n] === targetColor) {
          visited.add(n);
          queue.push(n);
        }
      }
    }

    if (changes.length > 0) {
      recordAction({ type: 'stroke', changes });
      setStatus(`Bucket filled ${changes.length} pixel(s)`);
    }
  }

  gridEl.addEventListener('pointerdown', (e) => {
    if (isReplaying || e.button !== 0) return;
    const cell = e.target.closest('.pixel-cell');
    if (!cell) return;

    const index = Number.parseInt(cell.dataset.index, 10);
    if (activeTool === 'bucket') {
      floodFill(index, currentColor);
      return;
    }

    isDrawing = true;
    activeStrokeMap.clear();
    paintCell(index);
  });

  gridEl.addEventListener('pointermove', (e) => {
    if (!isDrawing || isReplaying) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const cell = el ? el.closest('.pixel-cell') : null;
    if (!cell || !gridEl.contains(cell)) return;

    const index = Number.parseInt(cell.dataset.index, 10);
    paintCell(index);
  });

  window.addEventListener('pointerup', finishStroke);
  window.addEventListener('pointercancel', finishStroke);

  function getStepDelayMs() {
    if (replaySpeed === 4) return 18;
    if (replaySpeed === 2) return 40;
    return 80;
  }

  function stopReplay(restoreFull = false) {
    if (replayTimer !== null) {
      clearTimeout(replayTimer);
      replayTimer = null;
    }
    isReplaying = false;
    gridEl.classList.remove('replaying');
    if (restoreFull) {
      renderFullGrid();
    }
    updateHistoryUI();
  }

  function startReplay() {
    if (isReplaying || undoStack.length === 0) return;

    replaySteps = [];
    for (const action of undoStack) {
      for (const ch of action.changes) {
        replaySteps.push({ index: ch.index, color: ch.newColor });
      }
    }

    if (replaySteps.length === 0) return;

    isReplaying = true;
    isDrawing = false;
    activeStrokeMap.clear();
    replayCursor = 0;

    gridEl.classList.add('replaying');
    updateHistoryUI();

    for (let i = 0; i < CELL_COUNT; i++) {
      cells[i].style.backgroundColor = '';
    }

    setStatus(`Replaying (${replaySpeed}x)...`);
    scheduleNextReplayStep();
  }

  function scheduleNextReplayStep() {
    if (!isReplaying) return;

    if (replayCursor >= replaySteps.length) {
      stopReplay(true);
      setStatus('Replay complete');
      return;
    }

    const step = replaySteps[replayCursor++];
    cells[step.index].style.backgroundColor = step.color || '';

    replayTimer = setTimeout(scheduleNextReplayStep, getStepDelayMs());
  }

  function clearBoard() {
    if (isReplaying) {
      stopReplay(false);
    }
    isDrawing = false;
    activeStrokeMap.clear();
    gridState.fill(null);
    undoStack.length = 0;
    redoStack = [];
    renderFullGrid();
    updateHistoryUI();
    saveState();
    setStatus('Board cleared');
  }

  function exportPng() {
    const offscreen = document.createElement('canvas');
    offscreen.width = 256;
    offscreen.height = 256;
    const ctx = offscreen.getContext('2d');
    const scale = 16;

    for (let i = 0; i < CELL_COUNT; i++) {
      const color = gridState[i];
      if (!color) continue;
      const x = (i % GRID_SIZE) * scale;
      const y = Math.floor(i / GRID_SIZE) * scale;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, scale, scale);
    }

    const a = document.createElement('a');
    a.href = offscreen.toDataURL('image/png');
    a.download = 'pixelreplay.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setStatus('Exported pixelreplay.png');
  }

  for (const btn of toolButtons) {
    btn.addEventListener('click', () => setTool(btn.dataset.tool));
  }

  for (const btn of speedButtons) {
    btn.addEventListener('click', () => {
      replaySpeed = Number(btn.dataset.speed) || 1;
      for (const b of speedButtons) {
        b.classList.toggle('active', b === btn);
      }
      if (isReplaying) {
        setStatus(`Replaying (${replaySpeed}x)...`);
      }
    });
  }

  colorPickerEl.addEventListener('input', () => selectColor(colorPickerEl.value));
  btnUndo.addEventListener('click', undo);
  btnRedo.addEventListener('click', redo);
  btnReplay.addEventListener('click', startReplay);
  btnClear.addEventListener('click', clearBoard);
  btnExportPng.addEventListener('click', exportPng);

  document.addEventListener('keydown', (e) => {
    if (isReplaying) return;
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;

    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
      e.preventDefault();
      redo();
    }
  });

  buildGrid();
  buildPalette();
  loadState();
  updateHistoryUI();
})();
