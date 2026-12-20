# PixelReplay — 16×16 Pixel Art Studio with Time-Lapse Replay

A pure Vanilla HTML5, CSS3, and ES6+ JavaScript 16×16 DOM-grid pixel art studio featuring event-delegated click-and-drag painting, a branching Undo/Redo stack, `localStorage` persistence, Flood Fill, PNG export, and animated Time-Lapse Replay.

## Features

- **16×16 CSS Grid & Event Delegation (`index.html`, `styles.css`, `js/app.js`)**:
  - Single `#pixel-grid` container (`grid-template-columns: repeat(16, 1fr)`) with delegated `pointerdown` / `pointermove` and window-level `pointerup` / `pointercancel` handlers.
  - Supports **Brush**, **Eraser**, **Bucket (Flood Fill)**, 12-color palette, custom `<input type="color">`, and **Export PNG**.
- **Branching Undo / Redo (`Ctrl+Z` / `Ctrl+Y`, `Cmd+Z` / `Cmd+Shift+Z`)**:
  - Groups each continuous drag stroke (or bucket fill) into a single reversible action and clears `redoStack` whenever a new edit is made after undoing.
- **Time-Lapse Replay (`1x`, `2x`, `4x`)**:
  - Clears the board visually and animates every recorded action chronologically while disabling user edits during playback.
- **Persistence**:
  - Auto-saves `gridState`, `undoStack`, and `redoStack` to `localStorage` (`pixelreplay_state_v1`).

## Demo Screen Recordings

https://github.com/user-attachments/assets/405a048a-0bf2-4728-b57c-d19335b81605

https://github.com/user-attachments/assets/2da661c5-c232-4e24-8889-be0b9df4439b

## Running Locally

Open `index.html` directly in your browser, or serve the repository root over HTTP:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000/`.

## Project Structure

```text
.
├── index.html          # Studio toolbar, tool/color panel, and 16×16 CSS Grid
├── styles.css          # Dark-mode studio layout and active tool/swatch states
├── README.md           # Documentation & architecture Q&A
└── js/
    └── app.js          # Event delegation, Undo/Redo stacks, Flood Fill, PNG export & Replay
```

---

## Architecture Q&A

### Question 01
> *When I drag across 5 cells in one go, what exact data are you pushing to `undoStack`? And if my mouse moves over the same cell twice during that drag, how do you make sure you don't overwrite its original color?*

When you drag across 5 cells in one continuous stroke, `finishStroke()` in `js/app.js` pushes **one stroke object** onto `undoStack`:

```js
{
  type: 'stroke',
  changes: [
    { index: 18, oldColor: null, newColor: '#38bdf8' },
    { index: 19, oldColor: null, newColor: '#38bdf8' },
    { index: 20, oldColor: '#ffffff', newColor: '#38bdf8' },
    { index: 21, oldColor: null, newColor: '#38bdf8' },
    { index: 22, oldColor: null, newColor: '#38bdf8' }
  ]
}
```

**Preventing `oldColor` from being overwritten if the pointer revisits a cell during the same drag:**
During a drag, `paintCell(index)` records edits in `activeStrokeMap` (a `Map` keyed by `cellIndex`):
```js
if (!activeStrokeMap.has(index)) {
  activeStrokeMap.set(index, {
    index,
    oldColor: currentCellColor,
    newColor: nextColor,
  });
} else {
  activeStrokeMap.get(index).newColor = nextColor;
}
```
Because `activeStrokeMap.has(index)` is already `true` on the second visit to that cell, `oldColor` is **never** overwritten — only `newColor` is updated. When `pointerup` fires, `finishStroke()` commits `Array.from(activeStrokeMap.values()).filter(ch => ch.oldColor !== ch.newColor)` via `recordAction(...)`, ensuring Undo restores every cell to its true pre-drag color.

---

### Question 02
> *For the replay feature, are you reading from `undoStack` or a separate log? Show me what happens in your code if I change the speed or hit Clear Board while a replay is running.*

Replay reads directly from **`undoStack`** in chronological order (`0` to `undoStack.length - 1`), so undone mistakes are not replayed and the animation matches the current artwork. In `startReplay()`, each stroke's `changes` array is flattened into `replaySteps` (`{ index, color }[]`), the cells are visually cleared without mutating `gridState` or `undoStack`, and `scheduleNextReplayStep()` steps through `replaySteps`.

1. **Changing speed (`1x`, `2x`, `4x`) mid-replay**:
   - The `.speed-btn` click listener updates `replaySpeed` (`1`, `2`, or `4`).
   - `scheduleNextReplayStep()` calls `getStepDelayMs()` dynamically on every step (`1x → 80ms`, `2x → 40ms`, `4x → 18ms`), so the new speed takes effect **immediately on the very next scheduled pixel** without restarting the replay.
2. **Hitting Clear Board mid-replay**:
   - `clearBoard()` checks `if (isReplaying) stopReplay(false);`:
     - `stopReplay(false)` calls `clearTimeout(replayTimer)`, sets `replayTimer = null`, sets `isReplaying = false`, removes `.replaying` from `#pixel-grid`, and re-enables toolbar controls.
   - `clearBoard()` then resets `isDrawing = false`, clears `activeStrokeMap`, fills `gridState` with `null`, empties `undoStack` and `redoStack`, re-renders the blank grid, and saves the empty state to `localStorage`.
