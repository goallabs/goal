// Pure Conway's Game of Life engine and preset patterns (shared by SSR and browser).

export const ROWS = 28;
export const COLS = 44;

export const PRESETS = [
  { id: 'gun', label: 'Gosper Gun', description: 'Produces an endless stream of gliders across the grid.' },
  { id: 'pulsar', label: 'Pulsar', description: 'Classic symmetric period-3 oscillator.' },
  { id: 'rpentomino', label: 'R-pentomino', description: 'Five-cell Methuselah that evolves for 1,103 generations.' },
  { id: 'acorn', label: 'Acorn', description: 'Seven cells that blossom into 633 cells over 5,206 steps.' },
  { id: 'oscillators', label: 'Oscillators', description: 'Pentadecathlon, beacons, toads, and blinkers.' },
  { id: 'fleet', label: 'Spaceships', description: 'Glider squadron alongside Lightweight Spaceships.' },
];

export const BRUSHES = [
  { id: 'cell', label: 'Draw / Erase' },
  { id: 'glider', label: 'Glider' },
  { id: 'lwss', label: 'Spaceship' },
  { id: 'blinker', label: 'Blinker' },
];

const PATTERNS = {
  glider: [
    [0, 1], [1, 2], [2, 0], [2, 1], [2, 2],
  ],
  lwss: [
    [0, 1], [0, 4], [1, 0], [2, 0], [2, 4], [3, 0], [3, 1], [3, 2], [3, 3],
  ],
  blinker: [
    [0, 0], [0, 1], [0, 2],
  ],
  beacon: [
    [0, 0], [0, 1], [1, 0], [2, 3], [3, 2], [3, 3],
  ],
  toad: [
    [0, 1], [0, 2], [0, 3], [1, 0], [1, 1], [1, 2],
  ],
  rpentomino: [
    [0, 1], [0, 2], [1, 0], [1, 1], [2, 1],
  ],
  acorn: [
    [0, 1], [1, 3], [2, 0], [2, 1], [2, 4], [2, 5], [2, 6],
  ],
  pulsar: [
    [0, 2], [0, 3], [0, 4], [0, 8], [0, 9], [0, 10],
    [2, 0], [2, 5], [2, 7], [2, 12],
    [3, 0], [3, 5], [3, 7], [3, 12],
    [4, 0], [4, 5], [4, 7], [4, 12],
    [5, 2], [5, 3], [5, 4], [5, 8], [5, 9], [5, 10],
    [7, 2], [7, 3], [7, 4], [7, 8], [7, 9], [7, 10],
    [8, 0], [8, 5], [8, 7], [8, 12],
    [9, 0], [9, 5], [9, 7], [9, 12],
    [10, 0], [10, 5], [10, 7], [10, 12],
    [12, 2], [12, 3], [12, 4], [12, 8], [12, 9], [12, 10],
  ],
  pentadecathlon: [
    [0, 1], [1, 1], [2, 0], [2, 2], [3, 1], [4, 1], [5, 1], [6, 1], [7, 0], [7, 2], [8, 1], [9, 1],
  ],
  gun: [
    [0, 24],
    [1, 22], [1, 24],
    [2, 12], [2, 13], [2, 20], [2, 21], [2, 34], [2, 35],
    [3, 11], [3, 15], [3, 20], [3, 21], [3, 34], [3, 35],
    [4, 0], [4, 1], [4, 10], [4, 16], [4, 20], [4, 21],
    [5, 0], [5, 1], [5, 10], [5, 14], [5, 16], [5, 17], [5, 22], [5, 24],
    [6, 10], [6, 16], [6, 24],
    [7, 11], [7, 15],
    [8, 12], [8, 13],
  ],
};

function stamp(grid, coords, top, left, rows, cols, wrap = true) {
  for (const [dr, dc] of coords) {
    let r = top + dr;
    let c = left + dc;
    if (wrap) {
      r = ((r % rows) + rows) % rows;
      c = ((c % cols) + cols) % cols;
    } else if (r < 0 || r >= rows || c < 0 || c >= cols) continue;
    grid[r * cols + c] = 1;
  }
}

export function clearGrid(rows = ROWS, cols = COLS) {
  return new Array(rows * cols).fill(0);
}

export function randomGrid(rows = ROWS, cols = COLS, density = 0.26) {
  const out = clearGrid(rows, cols);
  for (let i = 0; i < out.length; i++) out[i] = Math.random() < density ? 1 : 0;
  return out;
}

export function createGrid(presetId = 'gun', rows = ROWS, cols = COLS) {
  const grid = clearGrid(rows, cols);
  if (presetId === 'gun') stamp(grid, PATTERNS.gun, 3, 4, rows, cols);
  else if (presetId === 'pulsar') stamp(grid, PATTERNS.pulsar, Math.floor((rows - 13) / 2), Math.floor((cols - 13) / 2), rows, cols);
  else if (presetId === 'rpentomino') stamp(grid, PATTERNS.rpentomino, Math.floor(rows / 2) - 1, Math.floor(cols / 2) - 1, rows, cols);
  else if (presetId === 'acorn') stamp(grid, PATTERNS.acorn, Math.floor(rows / 2) - 1, Math.floor(cols / 2) - 3, rows, cols);
  else if (presetId === 'oscillators') {
    stamp(grid, PATTERNS.pentadecathlon, 9, 10, rows, cols);
    stamp(grid, PATTERNS.beacon, 6, 28, rows, cols);
    stamp(grid, PATTERNS.toad, 17, 29, rows, cols);
    stamp(grid, PATTERNS.blinker, 22, 10, rows, cols);
  } else if (presetId === 'fleet') {
    stamp(grid, PATTERNS.glider, 3, 4, rows, cols);
    stamp(grid, PATTERNS.glider, 8, 12, rows, cols);
    stamp(grid, PATTERNS.glider, 14, 20, rows, cols);
    stamp(grid, PATTERNS.lwss, 5, 30, rows, cols);
    stamp(grid, PATTERNS.lwss, 18, 8, rows, cols);
  }
  return grid;
}

export function applyBrush(cells, idx, brush, value, rows = ROWS, cols = COLS, wrap = true) {
  const next = cells.slice();
  if (brush === 'cell') {
    next[idx] = value ? 1 : 0;
    return next;
  }
  const pattern = PATTERNS[brush];
  if (!pattern) return next;
  const r = Math.floor(idx / cols);
  const c = idx % cols;
  stamp(next, pattern, r, c, rows, cols, wrap);
  return next;
}

export function stepGrid(cells, rows = ROWS, cols = COLS, wrap = true) {
  const next = new Array(rows * cols);
  let born = 0;
  let died = 0;
  let alive = 0;
  for (let r = 0; r < rows; r++) {
    const rUp = r === 0 ? (wrap ? rows - 1 : -1) : r - 1;
    const rDn = r === rows - 1 ? (wrap ? 0 : -1) : r + 1;
    for (let c = 0; c < cols; c++) {
      const cLt = c === 0 ? (wrap ? cols - 1 : -1) : c - 1;
      const cRt = c === cols - 1 ? (wrap ? 0 : -1) : c + 1;
      let n = 0;
      if (rUp >= 0) {
        const off = rUp * cols;
        if (cLt >= 0 && cells[off + cLt] > 0) n++;
        if (cells[off + c] > 0) n++;
        if (cRt >= 0 && cells[off + cRt] > 0) n++;
      }
      const mid = r * cols;
      if (cLt >= 0 && cells[mid + cLt] > 0) n++;
      if (cRt >= 0 && cells[mid + cRt] > 0) n++;
      if (rDn >= 0) {
        const off = rDn * cols;
        if (cLt >= 0 && cells[off + cLt] > 0) n++;
        if (cells[off + c] > 0) n++;
        if (cRt >= 0 && cells[off + cRt] > 0) n++;
      }
      const cur = cells[mid + c];
      if (cur > 0) {
        if (n === 2 || n === 3) {
          next[mid + c] = cur < 5 ? cur + 1 : 5;
          alive++;
        } else {
          next[mid + c] = 0;
          died++;
        }
      } else if (n === 3) {
        next[mid + c] = 1;
        born++;
        alive++;
      } else {
        next[mid + c] = 0;
      }
    }
  }
  return { cells: next, born, died, alive };
}

export function countAlive(cells) {
  let n = 0;
  for (let i = 0; i < cells.length; i++) if (cells[i] > 0) n++;
  return n;
}
