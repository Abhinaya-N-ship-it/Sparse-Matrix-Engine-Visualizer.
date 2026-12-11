// Bridges the HTML/JS frontend to the C WebAssembly backend (wasm/sparse_engine.js)
const WasmBridge = (() => {
  let wasmModule = null;
  let isWasmReady = false;

  async function init() {
    const pill = document.getElementById('wasm-status-pill');
    const banner = document.getElementById('wasm-banner');
    try {
      await loadScript('wasm/sparse_engine.js');
      if (typeof SparseEngineModule === 'function') {
        wasmModule = await SparseEngineModule();
        isWasmReady = true;
        pill.textContent = 'C / WebAssembly Active';
        pill.className = 'status-pill status-wasm';
        banner.classList.add('hidden');
        return true;
      }
    } catch (e) {
      // wasm/sparse_engine.js not compiled yet (Windows Application Control blocks clang.exe)
    }
    isWasmReady = false;
    pill.textContent = 'Preview Mode (C/WASM Pending)';
    pill.className = 'status-pill status-preview';
    banner.classList.remove('hidden');
    return false;
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  function allocIntArray(arr) {
    const ptr = wasmModule._malloc(arr.length * 4);
    wasmModule.HEAP32.set(arr, ptr >> 2);
    return ptr;
  }

  function runC(fnName, denseA, rowsA, colsA, denseB = null, rowsB = 0, colsB = 0, extra = {}) {
    if (isWasmReady && wasmModule) {
      const ptrA = allocIntArray(denseA);
      let ptrB = 0;
      let resPtr = 0;
      if (denseB) ptrB = allocIntArray(denseB);

      if (fnName === 'convert') resPtr = wasmModule._sparse_convert(ptrA, rowsA, colsA);
      else if (fnName === 'simple_transpose') resPtr = wasmModule._sparse_simple_transpose(ptrA, rowsA, colsA);
      else if (fnName === 'fast_transpose') resPtr = wasmModule._sparse_fast_transpose(ptrA, rowsA, colsA);
      else if (fnName === 'add') resPtr = wasmModule._sparse_add(ptrA, rowsA, colsA, ptrB, rowsB, colsB);
      else if (fnName === 'subtract') resPtr = wasmModule._sparse_subtract(ptrA, rowsA, colsA, ptrB, rowsB, colsB);
      else if (fnName === 'multiply') resPtr = wasmModule._sparse_multiply(ptrA, rowsA, colsA, ptrB, rowsB, colsB);
      else if (fnName === 'search_update') {
        resPtr = wasmModule._sparse_search_update(ptrA, rowsA, colsA, extra.row, extra.col, extra.val, extra.doUpdate ? 1 : 0);
      } else if (fnName === 'memory_analysis') {
        resPtr = wasmModule._sparse_memory_analysis(ptrA, rowsA, colsA);
      }

      const jsonStr = wasmModule.UTF8ToString(resPtr);
      wasmModule._free(ptrA);
      if (ptrB) wasmModule._free(ptrB);
      return JSON.parse(jsonStr);
    }

    // Preview-mode trace generator matching src/sparse_engine.c JSON schema
    return previewExecute(fnName, denseA, rowsA, colsA, denseB, rowsB, colsB, extra);
  }

  function toTriplets(dense, rows, cols) {
    const triplets = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = dense[r * cols + c];
        if (v !== 0) triplets.push([r, c, v]);
      }
    }
    return { rows, cols, numTerms: triplets.length, triplets };
  }

  function previewExecute(op, denseA, rowsA, colsA, denseB, rowsB, colsB, extra) {
    const a = toTriplets(denseA, rowsA, colsA);
    const steps = [];
    if (op === 'convert') {
      a.triplets.forEach(([r, c, v], idx) => {
        steps.push({ desc: `Found non-zero ${v} at (${r}, ${c}) -> Triplet[${idx}] = (${r}, ${c}, ${v})`, row: r, col: c, val: v, termIdx: idx });
      });
      return { operation: op, steps, result: a };
    }
    if (op === 'simple_transpose') {
      const res = { rows: colsA, cols: rowsA, numTerms: a.numTerms, triplets: [] };
      for (let c = 0; c < colsA; c++) {
        a.triplets.forEach(([r, col, v], i) => {
          if (col === c) {
            const dst = res.triplets.length;
            res.triplets.push([col, r, v]);
            steps.push({ desc: `Col ${c} scan: move A[${i}]=(${r},${col},${v}) to B[${dst}]=(${col},${r},${v})`, srcIdx: i, dstIdx: dst, fromRow: r, fromCol: col, toRow: col, toCol: r, val: v });
          }
        });
      }
      return { operation: op, input: a, steps, result: res };
    }
    if (op === 'fast_transpose') {
      const rowTerms = Array(colsA).fill(0);
      const startingPos = Array(colsA).fill(0);
      a.triplets.forEach(([, c], i) => {
        rowTerms[c]++;
        steps.push({ phase: 'count', desc: `Count col ${c}: rowTerms[${c}] = ${rowTerms[c]}`, col: c, count: rowTerms[c], srcIdx: i });
      });
      for (let c = 1; c < colsA; c++) {
        startingPos[c] = startingPos[c - 1] + rowTerms[c - 1];
        steps.push({ phase: 'prefix', desc: `startingPos[${c}] = startingPos[${c - 1}] (${startingPos[c - 1]}) + rowTerms[${c - 1}] (${rowTerms[c - 1]}) = ${startingPos[c]}`, col: c, pos: startingPos[c] });
      }
      const resTriplets = Array(a.numTerms);
      a.triplets.forEach(([r, c, v], i) => {
        const pos = startingPos[c]++;
        resTriplets[pos] = [c, r, v];
        steps.push({ phase: 'place', desc: `Place A[${i}]=(${r},${c},${v}) directly at B[${pos}]=(${c},${r},${v})`, srcIdx: i, dstIdx: pos, fromRow: r, fromCol: c, toRow: c, toCol: r, val: v });
      });
      return { operation: op, input: a, steps, result: { rows: colsA, cols: rowsA, numTerms: a.numTerms, triplets: resTriplets } };
    }
    if (op === 'add' || op === 'subtract') {
      if (rowsA !== rowsB || colsA !== colsB) return { error: `Matrix dimensions must match for ${op}.` };
      const isSub = op === 'subtract';
      const b = toTriplets(denseB, rowsB, colsB);
      const res = { rows: rowsA, cols: colsA, numTerms: 0, triplets: [] };
      let i = 0, j = 0;
      while (i < a.numTerms && j < b.numTerms) {
        const posA = a.triplets[i][0] * colsA + a.triplets[i][1];
        const posB = b.triplets[j][0] * colsB + b.triplets[j][1];
        if (posA < posB) {
          const [r, c, v] = a.triplets[i];
          res.triplets.push([r, c, v]);
          steps.push({ desc: `Copy A(${r},${c})=${v} (no matching B term)`, row: r, col: c, valA: v, valB: 0, res: v, idxA: i, idxB: -1 });
          i++;
        } else if (posB < posA) {
          const [r, c, v] = b.triplets[j];
          const val = isSub ? -v : v;
          res.triplets.push([r, c, val]);
          steps.push({ desc: `${isSub ? 'Negate' : 'Copy'} B(${r},${c})=${v} -> ${val}`, row: r, col: c, valA: 0, valB: v, res: val, idxA: -1, idxB: j });
          j++;
        } else {
          const [r, c, vA] = a.triplets[i];
          const vB = b.triplets[j][2];
          const val = isSub ? vA - vB : vA + vB;
          if (val !== 0) res.triplets.push([r, c, val]);
          steps.push({ desc: `At (${r},${c}): ${vA} ${isSub ? '-' : '+'} ${vB} = ${val}${val === 0 ? ' (cancelled)' : ''}`, row: r, col: c, valA: vA, valB: vB, res: val, idxA: i, idxB: j });
          i++; j++;
        }
      }
      while (i < a.numTerms) {
        const [r, c, v] = a.triplets[i];
        res.triplets.push([r, c, v]);
        steps.push({ desc: `Copy remaining A(${r},${c})=${v}`, row: r, col: c, valA: v, valB: 0, res: v, idxA: i, idxB: -1 });
        i++;
      }
      while (j < b.numTerms) {
        const [r, c, v] = b.triplets[j];
        const val = isSub ? -v : v;
        res.triplets.push([r, c, val]);
        steps.push({ desc: `${isSub ? 'Negate' : 'Copy'} remaining B(${r},${c})=${v} -> ${val}`, row: r, col: c, valA: 0, valB: v, res: val, idxA: -1, idxB: j });
        j++;
      }
      res.numTerms = res.triplets.length;
      return { operation: op, inputA: a, inputB: b, steps, result: res };
    }
    if (op === 'multiply') {
      if (colsA !== rowsB) return { error: `Columns of A (${colsA}) must equal Rows of B (${rowsB}) for multiplication.` };
      const b = toTriplets(denseB, rowsB, colsB);
      const res = { rows: rowsA, cols: colsB, numTerms: 0, triplets: [] };
      for (let r = 0; r < rowsA; r++) {
        for (let c = 0; c < colsB; c++) {
          let sum = 0, hasContrib = false;
          for (const [ar, ac, av] of a.triplets) {
            if (ar !== r) continue;
            for (const [br, bc, bv] of b.triplets) {
              if (br === ac && bc === c) {
                const prod = av * bv;
                sum += prod;
                hasContrib = true;
                steps.push({ desc: `C(${r},${c}): A(${ar},${ac})=${av} * B(${br},${bc})=${bv} = ${prod} (running sum = ${sum})`, row: r, col: c, valA: av, valB: bv, prod, sum });
              }
            }
          }
          if (hasContrib && sum !== 0) res.triplets.push([r, c, sum]);
        }
      }
      res.numTerms = res.triplets.length;
      return { operation: op, inputA: a, inputB: b, steps, result: res };
    }
    if (op === 'search_update') {
      let foundIdx = -1;
      for (let i = 0; i < a.triplets.length; i++) {
        const [r, c, v] = a.triplets[i];
        const match = (r === extra.row && c === extra.col);
        steps.push({ desc: `Check Triplet[${i}]=(${r},${c},${v}) against (${extra.row},${extra.col}): ${match ? 'FOUND' : 'no match'}`, idx: i, match });
        if (match) { foundIdx = i; break; }
      }
      const res = JSON.parse(JSON.stringify(a));
      if (extra.doUpdate) {
        if (foundIdx >= 0) {
          if (extra.val === 0) {
            res.triplets.splice(foundIdx, 1);
            steps.push({ desc: `Removed (${extra.row},${extra.col}) since new value is 0`, idx: foundIdx, match: true });
          } else {
            res.triplets[foundIdx][2] = extra.val;
            steps.push({ desc: `Updated Triplet[${foundIdx}] at (${extra.row},${extra.col}) to ${extra.val}`, idx: foundIdx, match: true });
          }
        } else if (extra.val !== 0) {
          const targetPos = extra.row * colsA + extra.col;
          let ins = 0;
          while (ins < res.triplets.length && (res.triplets[ins][0] * colsA + res.triplets[ins][1]) < targetPos) ins++;
          res.triplets.splice(ins, 0, [extra.row, extra.col, extra.val]);
          steps.push({ desc: `Inserted (${extra.row},${extra.col},${extra.val}) at Triplet[${ins}]`, idx: ins, match: false });
        }
        res.numTerms = res.triplets.length;
      }
      return { operation: op, input: a, steps, found: foundIdx >= 0, result: res };
    }
    if (op === 'memory_analysis') {
      const totalCells = rowsA * colsA;
      const zeroCount = totalCells - a.numTerms;
      const sparsityPct = totalCells > 0 ? Number(((100 * zeroCount) / totalCells).toFixed(2)) : 0;
      const denseBytes = totalCells * 4;
      const tripletBytes = (a.numTerms + 1) * 3 * 4;
      return {
        operation: op, totalCells, nonZero: a.numTerms, zeroCount, sparsityPct,
        denseBytes, tripletBytes, savedBytes: denseBytes - tripletBytes, result: a, steps: []
      };
    }
    return { error: 'Unknown operation' };
  }

  return { init, runC };
})();
