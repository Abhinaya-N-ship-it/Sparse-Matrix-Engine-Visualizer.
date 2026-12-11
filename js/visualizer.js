// Step-by-step Visualizer with Play, Pause, Prev, Next, Restart, and Speed controls
const Visualizer = (() => {
  let currentData = null;
  let stepIndex = 0;
  let timer = null;
  let speedMs = 800;

  function setSpeed(ms) {
    speedMs = Number(ms) || 800;
    if (timer) {
      pause();
      play();
    }
  }

  function load(data) {
    pause();
    currentData = data;
    stepIndex = 0;
    render();
  }

  function play() {
    if (!currentData || !currentData.steps || currentData.steps.length === 0) return;
    if (stepIndex >= currentData.steps.length) stepIndex = 0;
    if (timer) return;
    timer = setInterval(() => {
      if (stepIndex < currentData.steps.length) {
        stepIndex++;
        render();
      } else {
        pause();
      }
    }, speedMs);
  }

  function pause() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function next() {
    pause();
    if (!currentData || !currentData.steps) return;
    if (stepIndex < currentData.steps.length) {
      stepIndex++;
      render();
    }
  }

  function prev() {
    pause();
    if (!currentData || !currentData.steps) return;
    if (stepIndex > 0) {
      stepIndex--;
      render();
    }
  }

  function restart() {
    pause();
    stepIndex = 0;
    render();
  }

  function renderTripletTable(title, sparse, activeIdx = -1) {
    if (!sparse) return '';
    let html = `<div class="panel-box"><h4>${title} (${sparse.rows}×${sparse.cols}, ${sparse.numTerms} terms)</h4>`;
    html += `<div class="triplet-table-wrap"><table class="triplet-table"><thead><tr><th>#</th><th>Row</th><th>Col</th><th>Val</th></tr></thead><tbody>`;
    html += `<tr><td>Hdr</td><td>${sparse.rows}</td><td>${sparse.cols}</td><td>${sparse.numTerms}</td></tr>`;
    sparse.triplets.forEach(([r, c, v], idx) => {
      html += `<tr class="${idx === activeIdx ? 'active-row' : ''}"><td>${idx}</td><td>${r}</td><td>${c}</td><td>${v}</td></tr>`;
    });
    html += `</tbody></table></div></div>`;
    return html;
  }

  function render() {
    const canvas = document.getElementById('viz-canvas');
    const expl = document.getElementById('step-explanation');
    const counter = document.getElementById('step-counter');

    if (!currentData) return;
    if (currentData.error) {
      expl.textContent = currentData.error;
      counter.textContent = 'Error';
      canvas.innerHTML = '';
      return;
    }

    if (currentData.operation === 'memory_analysis') {
      counter.textContent = 'Analysis Complete';
      expl.textContent = `Sparsity: ${currentData.sparsityPct}% (${currentData.zeroCount} zeros out of ${currentData.totalCells} cells).`;
      canvas.innerHTML = `
        <div class="panel-box" style="flex:1;min-width:280px;">
          <h4>Memory &amp; Sparsity Comparison</h4>
          <p><strong>Dense 2D Array:</strong> ${currentData.denseBytes} bytes (${currentData.totalCells} × 4B)</p>
          <p><strong>3-Tuple Storage:</strong> ${currentData.tripletBytes} bytes ((${currentData.nonZero} + 1) × 12B)</p>
          <p><strong>Net Savings:</strong> ${currentData.savedBytes} bytes (${currentData.savedBytes > 0 ? '3-Tuple is smaller' : 'Dense is smaller'})</p>
        </div>
        ${renderTripletTable('3-Tuple Representation', currentData.result)}
      `;
      return;
    }

    const total = currentData.steps ? currentData.steps.length : 0;
    counter.textContent = `Step ${stepIndex} / ${total}`;

    const activeStep = stepIndex > 0 && stepIndex <= total ? currentData.steps[stepIndex - 1] : null;
    expl.textContent = activeStep ? activeStep.desc : 'Ready. Press Play or Next to step through the C algorithm.';

    let html = '';
    if (currentData.input) {
      html += renderTripletTable('Input 3-Tuple', currentData.input, activeStep ? (activeStep.srcIdx ?? activeStep.idx ?? -1) : -1);
    }
    if (currentData.inputA) {
      html += renderTripletTable('Matrix A (3-Tuple)', currentData.inputA, activeStep ? (activeStep.idxA ?? -1) : -1);
    }
    if (currentData.inputB) {
      html += renderTripletTable('Matrix B (3-Tuple)', currentData.inputB, activeStep ? (activeStep.idxB ?? -1) : -1);
    }
    if (currentData.result) {
      html += renderTripletTable('Result (3-Tuple)', currentData.result, activeStep ? (activeStep.dstIdx ?? activeStep.termIdx ?? -1) : -1);
    }
    canvas.innerHTML = html;
  }

  return { load, play, pause, next, prev, restart, setSpeed };
})();
