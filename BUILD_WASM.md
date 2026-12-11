# WebAssembly Build Instructions (Emscripten)

This project uses **Emscripten (`emcc`)** to compile the C sparse matrix backend into WebAssembly (`wasm/`), which is loaded by the HTML/CSS/JavaScript frontend.

---

## 1. Required Dependencies & Setup

- **Git** (for cloning `emsdk`)
- **Python 3** (required by Emscripten)
- **Emscripten SDK (`emsdk`)** installed in `C:\emsdk`

### Initial Setup
```bat
git clone https://github.com/emscripten-core/emsdk.git C:\emsdk
C:\emsdk\emsdk.bat install latest
C:\emsdk\emsdk.bat activate latest
```

Before running `emcc` in any new terminal session, load the environment:
```bat
C:\emsdk\emsdk_env.bat
```

---

## 2. C Backend Files

- `src/test_wasm.c` — Minimal toolchain verification test (`add_numbers`)
- `src/sparse_engine.h` — Data structures and exported function declarations (to be implemented after toolchain verification)
- `src/sparse_engine.c` — Complete C implementation of all sparse matrix operations and step-by-step trace generation (to be implemented after toolchain verification)

---

## 3. Compile the Test Program

Once `C:\emsdk\upstream\bin\clang.exe` (and `C:\emsdk`) is approved in Windows Application Control, run:

```bat
C:\emsdk\emsdk_env.bat
emcc src/test_wasm.c -o wasm/test_wasm.js ^
  -s EXPORTED_FUNCTIONS="[_add_numbers]" ^
  -s MODULARIZE=1 ^
  -s EXPORT_NAME=TestModule
```

Expected output:
- `wasm/test_wasm.js`
- `wasm/test_wasm.wasm`

---

## 4. Compile the Complete C Backend

Once `src/sparse_engine.c` is implemented, compile it with:

```bat
C:\emsdk\emsdk_env.bat
emcc src/sparse_engine.c -o wasm/sparse_engine.js ^
  -O2 ^
  -s WASM=1 ^
  -s MODULARIZE=1 ^
  -s EXPORT_NAME=SparseEngineModule ^
  -s EXPORTED_FUNCTIONS="[_malloc,_free,_sparse_convert,_sparse_simple_transpose,_sparse_fast_transpose,_sparse_add,_sparse_subtract,_sparse_multiply,_sparse_search_update,_sparse_memory_analysis,_sparse_get_last_json,_sparse_free_result]" ^
  -s EXPORTED_RUNTIME_METHODS="['ccall','cwrap','UTF8ToString','stringToUTF8','lengthBytesUTF8']" ^
  -s ALLOW_MEMORY_GROWTH=1
```

Expected output:
- `wasm/sparse_engine.js`
- `wasm/sparse_engine.wasm`

---

## 5. Running and Testing in a Browser

WebAssembly (`.wasm`) files **cannot** be loaded directly via `file://` due to browser CORS restrictions. Serve the project over a local HTTP server from `d:\DSA_mini_project`:

```bat
python -m http.server 8000
```

Then open in a browser:
- `http://localhost:8000/index.html`

To verify `wasm/test_wasm.js` in the browser console (or a test HTML page):
```js
TestModule().then((mod) => {
  console.log("2 + 3 =", mod._add_numbers(2, 3)); // Expected: 5
});
```

---

## 6. Common Compilation & Debugging Errors

- **`[WinError 4551] An Application Control policy has blocked this file` (`clang.exe`)**
  - **Cause**: Windows Smart App Control / WDAC is blocking unsigned executables in `C:\emsdk`.
  - **Fix**: Obtain administrator approval to allow `C:\emsdk`, or compile on an unrestricted/approved machine (Option B) and copy `wasm/*.js` and `wasm/*.wasm` into `d:\DSA_mini_project\wasm\`.

- **`Fetch API cannot load file:///.../sparse_engine.wasm` / CORS error**
  - **Cause**: Opening `index.html` directly with `file://`.
  - **Fix**: Always serve the project via `python -m http.server 8000` (or another local HTTP server).

- **`Module._function_name is not a function`**
  - **Cause**: Function missing `EMSCRIPTEN_KEEPALIVE` in C or missing `_`-prefixed name in `-s EXPORTED_FUNCTIONS`.
  - **Fix**: Ensure the C function has `EMSCRIPTEN_KEEPALIVE` and is listed in `EXPORTED_FUNCTIONS` with a leading underscore.

- **`ccall` / `UTF8ToString` is not defined**
  - **Cause**: Runtime methods not exported in newer Emscripten versions.
  - **Fix**: Include them in `-s EXPORTED_RUNTIME_METHODS="['ccall','cwrap','UTF8ToString','stringToUTF8','lengthBytesUTF8']"`.
