document.addEventListener('DOMContentLoaded', async () => {
  await WasmBridge.init();

  // --- Navigation ---
  const pages = document.querySelectorAll('.page');
  const navSteps = document.querySelectorAll('.nav-step');

  function showPage(pageId) {
    pages.forEach(p => p.classList.toggle('active', p.id === pageId));
    navSteps.forEach(b => b.classList.toggle('active', b.dataset.page === pageId));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  navSteps.forEach(btn => btn.addEventListener('click', () => showPage(btn.dataset.page)));
  document.querySelectorAll('[data-goto]').forEach(btn => {
    btn.addEventListener('click', () => showPage(btn.dataset.goto));
  });

  // --- Page 3: Explore Sparse Matrix ---
  const sparsitySlider = document.getElementById('explore-sparsity');
  const sparsityVal = document.getElementById('explore-sparsity-val');
  const exploreDense = document.getElementById('explore-dense-grid');
  const exploreTriplets = document.getElementById('explore-triplet-table');
  const exploreStats = document.getElementById('explore-stats');

  function renderExplore() {
    const pct = Number(sparsitySlider.value);
    sparsityVal.textContent = `${pct}%`;
    const size = 5;
    const total = size * size;
    const dense = [];
    const triplets = [];

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const isZero = Math.random() * 100 < pct;
        const val = isZero ? 0 : Math.floor(Math.random() * 9) + 1;
        dense.push(val);
        if (val !== 0) triplets.push([r, c, val]);
      }
    }

    exploreDense.style.gridTemplateColumns = `repeat(${size}, 44px)`;
    exploreDense.innerHTML = dense.map(v =>
      `<div class="m-cell ${v === 0 ? 'zero' : 'nonzero'}">${v}</div>`
    ).join('');

    let tHtml = `<table class="triplet-table"><thead><tr><th>Row</th><th>Col</th><th>Val</th></tr></thead><tbody>`;
    tHtml += `<tr><td>${size}</td><td>${size}</td><td>${triplets.length}</td></tr>`;
    triplets.forEach(([r, c, v]) => { tHtml += `<tr><td>${r}</td><td>${c}</td><td>${v}</td></tr>`; });
    tHtml += `</tbody></table>`;
    exploreTriplets.innerHTML = tHtml;

    const denseBytes = total * 4;
    const tripletBytes = (triplets.length + 1) * 12;
    exploreStats.innerHTML = `
      <span>Non-Zero: ${triplets.length} / ${total}</span>
      <span>Dense Memory: ${denseBytes} B</span>
      <span>3-Tuple Memory: ${tripletBytes} B</span>
      <span>Savings: ${denseBytes - tripletBytes} B</span>
    `;
  }

  sparsitySlider.addEventListener('input', renderExplore);
  document.getElementById('btn-explore-regen').addEventListener('click', renderExplore);
  renderExplore();

  // --- Page 4: Matrix Input ---
  function buildEditableGrid(containerId, rows, cols, sample = null) {
    const el = document.getElementById(containerId);
    el.style.gridTemplateColumns = `repeat(${cols}, 46px)`;
    let html = '';
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const val = sample && sample[r] && sample[r][c] !== undefined ? sample[r][c] : 0;
        html += `<input type="number" data-r="${r}" data-c="${c}" value="${val}" />`;
      }
    }
    el.innerHTML = html;
  }

  function readGrid(containerId, rows, cols) {
    const inputs = document.querySelectorAll(`#${containerId} input`);
    const arr = new Int32Array(rows * cols);
    inputs.forEach((inp, idx) => { arr[idx] = Number(inp.value) || 0; });
    return arr;
  }

  const sampleA = [
    [0, 0, 3, 0],
    [0, 5, 0, 0],
    [2, 0, 0, 7],
    [0, 0, 0, 0]
  ];
  const sampleB = [
    [0, 4, 0, 0],
    [0, 2, 0, 0],
    [0, 0, 6, 0],
    [1, 0, 0, 0]
  ];

  buildEditableGrid('grid-input-a', 4, 4, sampleA);
  buildEditableGrid('grid-input-b', 4, 4, sampleB);

  document.getElementById('btn-resize-a').addEventListener('click', () => {
    const r = Math.min(8, Math.max(1, Number(document.getElementById('rowsA').value) || 4));
    const c = Math.min(8, Math.max(1, Number(document.getElementById('colsA').value) || 4));
    buildEditableGrid('grid-input-a', r, c);
  });
  document.getElementById('btn-resize-b').addEventListener('click', () => {
    const r = Math.min(8, Math.max(1, Number(document.getElementById('rowsB').value) || 4));
    const c = Math.min(8, Math.max(1, Number(document.getElementById('colsB').value) || 4));
    buildEditableGrid('grid-input-b', r, c);
  });
  document.getElementById('btn-sample-a').addEventListener('click', () => {
    document.getElementById('rowsA').value = 4;
    document.getElementById('colsA').value = 4;
    buildEditableGrid('grid-input-a', 4, 4, sampleA);
  });
  document.getElementById('btn-sample-b').addEventListener('click', () => {
    document.getElementById('rowsB').value = 4;
    document.getElementById('colsB').value = 4;
    buildEditableGrid('grid-input-b', 4, 4, sampleB);
  });
  document.getElementById('btn-clear-a').addEventListener('click', () => {
    const r = Number(document.getElementById('rowsA').value) || 4;
    const c = Number(document.getElementById('colsA').value) || 4;
    buildEditableGrid('grid-input-a', r, c);
  });
  document.getElementById('btn-clear-b').addEventListener('click', () => {
    const r = Number(document.getElementById('rowsB').value) || 4;
    const c = Number(document.getElementById('colsB').value) || 4;
    buildEditableGrid('grid-input-b', r, c);
  });

  // --- Page 5: Operations Workspace ---
  let activeOp = 'convert';
  const opBtns = document.querySelectorAll('.op-btn');
  const suParams = document.getElementById('search-update-params');

  opBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      opBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      activeOp = btn.dataset.op;
      suParams.classList.toggle('hidden', activeOp !== 'search_update');
    });
  });

  document.getElementById('btn-run-op').addEventListener('click', () => {
    const rA = Number(document.getElementById('rowsA').value) || 4;
    const cA = Number(document.getElementById('colsA').value) || 4;
    const rB = Number(document.getElementById('rowsB').value) || 4;
    const cB = Number(document.getElementById('colsB').value) || 4;
    const denseA = readGrid('grid-input-a', rA, cA);
    const denseB = readGrid('grid-input-b', rB, cB);
    const extra = {
      row: Number(document.getElementById('su-row').value) || 0,
      col: Number(document.getElementById('su-col').value) || 0,
      val: Number(document.getElementById('su-val').value) || 0,
      doUpdate: document.getElementById('su-do-update').checked
    };
    const result = WasmBridge.runC(activeOp, denseA, rA, cA, denseB, rB, cB, extra);
    Visualizer.load(result);
  });

  document.getElementById('btn-play').addEventListener('click', () => Visualizer.play());
  document.getElementById('btn-pause').addEventListener('click', () => Visualizer.pause());
  document.getElementById('btn-next').addEventListener('click', () => Visualizer.next());
  document.getElementById('btn-prev').addEventListener('click', () => Visualizer.prev());
  document.getElementById('btn-restart').addEventListener('click', () => Visualizer.restart());
  document.getElementById('viz-speed').addEventListener('change', (e) => Visualizer.setSpeed(e.target.value));
});
