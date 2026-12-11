#include "sparse_engine.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdarg.h>

#define JSON_BUF_SIZE (1024 * 256)

static char g_json_buf[JSON_BUF_SIZE];
static int g_json_len = 0;

static void json_reset(void) {
    g_json_len = 0;
    g_json_buf[0] = '\0';
}

static void json_append(const char* fmt, ...) {
    if (g_json_len >= JSON_BUF_SIZE - 1) return;
    va_list args;
    va_start(args, fmt);
    int written = vsnprintf(g_json_buf + g_json_len, JSON_BUF_SIZE - g_json_len, fmt, args);
    va_end(args);
    if (written > 0) {
        g_json_len += written;
        if (g_json_len >= JSON_BUF_SIZE) g_json_len = JSON_BUF_SIZE - 1;
    }
}

static void dense_to_sparse(const int* dense, int rows, int cols, SparseMatrix* sm) {
    sm->rows = rows;
    sm->cols = cols;
    sm->numTerms = 0;
    for (int r = 0; r < rows; r++) {
        for (int c = 0; c < cols; c++) {
            int v = dense[r * cols + c];
            if (v != 0 && sm->numTerms < MAX_TERMS) {
                sm->data[sm->numTerms].row = r;
                sm->data[sm->numTerms].col = c;
                sm->data[sm->numTerms].val = v;
                sm->numTerms++;
            }
        }
    }
}

static void append_sparse_json(const char* key, const SparseMatrix* sm) {
    json_append("\"%s\":{\"rows\":%d,\"cols\":%d,\"numTerms\":%d,\"triplets\":[",
                key, sm->rows, sm->cols, sm->numTerms);
    for (int i = 0; i < sm->numTerms; i++) {
        json_append("%s[%d,%d,%d]", (i > 0 ? "," : ""),
                    sm->data[i].row, sm->data[i].col, sm->data[i].val);
    }
    json_append("]}");
}

EXPORT const char* sparse_get_last_json(void) {
    return g_json_buf;
}

EXPORT void sparse_free_result(void) {
    json_reset();
}

/* 1. Sparse Matrix Conversion (3-tuple representation) */
EXPORT const char* sparse_convert(const int* dense, int rows, int cols) {
    json_reset();
    SparseMatrix sm;
    sm.rows = rows;
    sm.cols = cols;
    sm.numTerms = 0;

    json_append("{\"operation\":\"convert\",\"steps\":[");
    int stepCount = 0;
    for (int r = 0; r < rows; r++) {
        for (int c = 0; c < cols; c++) {
            int v = dense[r * cols + c];
            if (v != 0 && sm.numTerms < MAX_TERMS) {
                sm.data[sm.numTerms].row = r;
                sm.data[sm.numTerms].col = c;
                sm.data[sm.numTerms].val = v;
                json_append("%s{\"desc\":\"Found non-zero %d at (%d, %d) -> Triplet[%d] = (%d, %d, %d)\",\"row\":%d,\"col\":%d,\"val\":%d,\"termIdx\":%d}",
                            (stepCount > 0 ? "," : ""), v, r, c, sm.numTerms, r, c, v, r, c, v, sm.numTerms);
                sm.numTerms++;
                stepCount++;
            }
        }
    }
    json_append("],");
    append_sparse_json("result", &sm);
    json_append("}");
    return g_json_buf;
}

/* 2. Simple Transpose */
EXPORT const char* sparse_simple_transpose(const int* dense, int rows, int cols) {
    json_reset();
    SparseMatrix a, b;
    dense_to_sparse(dense, rows, cols, &a);
    b.rows = a.cols;
    b.cols = a.rows;
    b.numTerms = a.numTerms;

    json_append("{\"operation\":\"simple_transpose\",");
    append_sparse_json("input", &a);
    json_append(",\"steps\":[");

    int currentB = 0;
    int stepCount = 0;
    if (a.numTerms > 0) {
        for (int c = 0; c < a.cols; c++) {
            for (int i = 0; i < a.numTerms; i++) {
                if (a.data[i].col == c) {
                    b.data[currentB].row = a.data[i].col;
                    b.data[currentB].col = a.data[i].row;
                    b.data[currentB].val = a.data[i].val;
                    json_append("%s{\"desc\":\"Col %d scan: move A[%d]=(%d,%d,%d) to B[%d]=(%d,%d,%d)\",\"srcIdx\":%d,\"dstIdx\":%d,\"fromRow\":%d,\"fromCol\":%d,\"toRow\":%d,\"toCol\":%d,\"val\":%d}",
                                (stepCount > 0 ? "," : ""), c, i, a.data[i].row, a.data[i].col, a.data[i].val,
                                currentB, b.data[currentB].row, b.data[currentB].col, b.data[currentB].val,
                                i, currentB, a.data[i].row, a.data[i].col, b.data[currentB].row, b.data[currentB].col, a.data[i].val);
                    currentB++;
                    stepCount++;
                }
            }
        }
    }
    json_append("],");
    append_sparse_json("result", &b);
    json_append("}");
    return g_json_buf;
}

/* 3. Fast Transpose */
EXPORT const char* sparse_fast_transpose(const int* dense, int rows, int cols) {
    json_reset();
    SparseMatrix a, b;
    dense_to_sparse(dense, rows, cols, &a);
    b.rows = a.cols;
    b.cols = a.rows;
    b.numTerms = a.numTerms;

    int rowTerms[MAX_DIM] = {0};
    int startingPos[MAX_DIM] = {0};

    json_append("{\"operation\":\"fast_transpose\",");
    append_sparse_json("input", &a);
    json_append(",\"steps\":[");

    int stepCount = 0;
    for (int i = 0; i < a.numTerms; i++) {
        rowTerms[a.data[i].col]++;
        json_append("%s{\"phase\":\"count\",\"desc\":\"Count col %d: rowTerms[%d] = %d\",\"col\":%d,\"count\":%d,\"srcIdx\":%d}",
                    (stepCount > 0 ? "," : ""), a.data[i].col, a.data[i].col, rowTerms[a.data[i].col], a.data[i].col, rowTerms[a.data[i].col], i);
        stepCount++;
    }

    startingPos[0] = 0;
    for (int c = 1; c < a.cols; c++) {
        startingPos[c] = startingPos[c - 1] + rowTerms[c - 1];
        json_append("%s{\"phase\":\"prefix\",\"desc\":\"startingPos[%d] = startingPos[%d] (%d) + rowTerms[%d] (%d) = %d\",\"col\":%d,\"pos\":%d}",
                    (stepCount > 0 ? "," : ""), c, c - 1, startingPos[c - 1], c - 1, rowTerms[c - 1], startingPos[c], c, startingPos[c]);
        stepCount++;
    }

    for (int i = 0; i < a.numTerms; i++) {
        int pos = startingPos[a.data[i].col]++;
        b.data[pos].row = a.data[i].col;
        b.data[pos].col = a.data[i].row;
        b.data[pos].val = a.data[i].val;
        json_append("%s{\"phase\":\"place\",\"desc\":\"Place A[%d]=(%d,%d,%d) directly at B[%d]=(%d,%d,%d)\",\"srcIdx\":%d,\"dstIdx\":%d,\"fromRow\":%d,\"fromCol\":%d,\"toRow\":%d,\"toCol\":%d,\"val\":%d}",
                    (stepCount > 0 ? "," : ""), i, a.data[i].row, a.data[i].col, a.data[i].val,
                    pos, b.data[pos].row, b.data[pos].col, b.data[pos].val,
                    i, pos, a.data[i].row, a.data[i].col, b.data[pos].row, b.data[pos].col, a.data[i].val);
        stepCount++;
    }

    json_append("],");
    append_sparse_json("result", &b);
    json_append("}");
    return g_json_buf;
}

static const char* add_or_sub(const int* denseA, int rowsA, int colsA,
                              const int* denseB, int rowsB, int colsB, int isSub) {
    json_reset();
    if (rowsA != rowsB || colsA != colsB) {
        json_append("{\"error\":\"Matrix dimensions must match for %s.\"}", isSub ? "subtraction" : "addition");
        return g_json_buf;
    }

    SparseMatrix a, b, res;
    dense_to_sparse(denseA, rowsA, colsA, &a);
    dense_to_sparse(denseB, rowsB, colsB, &b);
    res.rows = rowsA;
    res.cols = colsA;
    res.numTerms = 0;

    json_append("{\"operation\":\"%s\",", isSub ? "subtract" : "add");
    append_sparse_json("inputA", &a);
    json_append(",");
    append_sparse_json("inputB", &b);
    json_append(",\"steps\":[");

    int i = 0, j = 0, stepCount = 0;
    while (i < a.numTerms && j < b.numTerms) {
        int posA = a.data[i].row * colsA + a.data[i].col;
        int posB = b.data[j].row * colsB + b.data[j].col;
        if (posA < posB) {
            int val = a.data[i].val;
            res.data[res.numTerms++] = a.data[i];
            json_append("%s{\"desc\":\"Copy A(%d,%d)=%d (no matching B term)\",\"row\":%d,\"col\":%d,\"valA\":%d,\"valB\":0,\"res\":%d,\"idxA\":%d,\"idxB\":-1}",
                        (stepCount > 0 ? "," : ""), a.data[i].row, a.data[i].col, val, a.data[i].row, a.data[i].col, val, val, i);
            i++;
        } else if (posB < posA) {
            int val = isSub ? -b.data[j].val : b.data[j].val;
            res.data[res.numTerms].row = b.data[j].row;
            res.data[res.numTerms].col = b.data[j].col;
            res.data[res.numTerms].val = val;
            res.numTerms++;
            json_append("%s{\"desc\":\"%s B(%d,%d)=%d -> %d\",\"row\":%d,\"col\":%d,\"valA\":0,\"valB\":%d,\"res\":%d,\"idxA\":-1,\"idxB\":%d}",
                        (stepCount > 0 ? "," : ""), isSub ? "Negate" : "Copy", b.data[j].row, b.data[j].col, b.data[j].val, val,
                        b.data[j].row, b.data[j].col, b.data[j].val, val, j);
            j++;
        } else {
            int val = isSub ? (a.data[i].val - b.data[j].val) : (a.data[i].val + b.data[j].val);
            if (val != 0) {
                res.data[res.numTerms].row = a.data[i].row;
                res.data[res.numTerms].col = a.data[i].col;
                res.data[res.numTerms].val = val;
                res.numTerms++;
            }
            json_append("%s{\"desc\":\"At (%d,%d): %d %s %d = %d%s\",\"row\":%d,\"col\":%d,\"valA\":%d,\"valB\":%d,\"res\":%d,\"idxA\":%d,\"idxB\":%d}",
                        (stepCount > 0 ? "," : ""), a.data[i].row, a.data[i].col,
                        a.data[i].val, isSub ? "-" : "+", b.data[j].val, val,
                        (val == 0 ? " (cancelled)" : ""),
                        a.data[i].row, a.data[i].col, a.data[i].val, b.data[j].val, val, i, j);
            i++;
            j++;
        }
        stepCount++;
    }
    while (i < a.numTerms) {
        res.data[res.numTerms++] = a.data[i];
        json_append("%s{\"desc\":\"Copy remaining A(%d,%d)=%d\",\"row\":%d,\"col\":%d,\"valA\":%d,\"valB\":0,\"res\":%d,\"idxA\":%d,\"idxB\":-1}",
                    (stepCount > 0 ? "," : ""), a.data[i].row, a.data[i].col, a.data[i].val, a.data[i].row, a.data[i].col, a.data[i].val, a.data[i].val, i);
        i++;
        stepCount++;
    }
    while (j < b.numTerms) {
        int val = isSub ? -b.data[j].val : b.data[j].val;
        res.data[res.numTerms].row = b.data[j].row;
        res.data[res.numTerms].col = b.data[j].col;
        res.data[res.numTerms].val = val;
        res.numTerms++;
        json_append("%s{\"desc\":\"%s remaining B(%d,%d)=%d -> %d\",\"row\":%d,\"col\":%d,\"valA\":0,\"valB\":%d,\"res\":%d,\"idxA\":-1,\"idxB\":%d}",
                    (stepCount > 0 ? "," : ""), isSub ? "Negate" : "Copy", b.data[j].row, b.data[j].col, b.data[j].val, val,
                    b.data[j].row, b.data[j].col, b.data[j].val, val, j);
        j++;
        stepCount++;
    }

    json_append("],");
    append_sparse_json("result", &res);
    json_append("}");
    return g_json_buf;
}

/* 4. Addition */
EXPORT const char* sparse_add(const int* denseA, int rowsA, int colsA,
                              const int* denseB, int rowsB, int colsB) {
    return add_or_sub(denseA, rowsA, colsA, denseB, rowsB, colsB, 0);
}

/* 5. Subtraction */
EXPORT const char* sparse_subtract(const int* denseA, int rowsA, int colsA,
                                   const int* denseB, int rowsB, int colsB) {
    return add_or_sub(denseA, rowsA, colsA, denseB, rowsB, colsB, 1);
}

/* 6. Multiplication */
EXPORT const char* sparse_multiply(const int* denseA, int rowsA, int colsA,
                                   const int* denseB, int rowsB, int colsB) {
    json_reset();
    if (colsA != rowsB) {
        json_append("{\"error\":\"Columns of A (%d) must equal Rows of B (%d) for multiplication.\"}", colsA, rowsB);
        return g_json_buf;
    }

    SparseMatrix a, b, res;
    dense_to_sparse(denseA, rowsA, colsA, &a);
    dense_to_sparse(denseB, rowsB, colsB, &b);
    res.rows = rowsA;
    res.cols = colsB;
    res.numTerms = 0;

    json_append("{\"operation\":\"multiply\",");
    append_sparse_json("inputA", &a);
    json_append(",");
    append_sparse_json("inputB", &b);
    json_append(",\"steps\":[");

    int stepCount = 0;
    for (int r = 0; r < rowsA; r++) {
        for (int c = 0; c < colsB; c++) {
            int sum = 0;
            int hasContrib = 0;
            for (int i = 0; i < a.numTerms; i++) {
                if (a.data[i].row != r) continue;
                for (int j = 0; j < b.numTerms; j++) {
                    if (b.data[j].row == a.data[i].col && b.data[j].col == c) {
                        int prod = a.data[i].val * b.data[j].val;
                        sum += prod;
                        hasContrib = 1;
                        json_append("%s{\"desc\":\"C(%d,%d): A(%d,%d)=%d * B(%d,%d)=%d = %d (running sum = %d)\",\"row\":%d,\"col\":%d,\"valA\":%d,\"valB\":%d,\"prod\":%d,\"sum\":%d}",
                                    (stepCount > 0 ? "," : ""), r, c,
                                    a.data[i].row, a.data[i].col, a.data[i].val,
                                    b.data[j].row, b.data[j].col, b.data[j].val,
                                    prod, sum, r, c, a.data[i].val, b.data[j].val, prod, sum);
                        stepCount++;
                    }
                }
            }
            if (hasContrib && sum != 0 && res.numTerms < MAX_TERMS) {
                res.data[res.numTerms].row = r;
                res.data[res.numTerms].col = c;
                res.data[res.numTerms].val = sum;
                res.numTerms++;
            }
        }
    }

    json_append("],");
    append_sparse_json("result", &res);
    json_append("}");
    return g_json_buf;
}

/* 7. Search and Update */
EXPORT const char* sparse_search_update(const int* dense, int rows, int cols,
                                        int targetRow, int targetCol, int newVal, int doUpdate) {
    json_reset();
    SparseMatrix sm;
    dense_to_sparse(dense, rows, cols, &sm);

    json_append("{\"operation\":\"search_update\",");
    append_sparse_json("input", &sm);
    json_append(",\"steps\":[");

    int foundIdx = -1;
    int stepCount = 0;
    for (int i = 0; i < sm.numTerms; i++) {
        int match = (sm.data[i].row == targetRow && sm.data[i].col == targetCol);
        json_append("%s{\"desc\":\"Check Triplet[%d]=(%d,%d,%d) against (%d,%d): %s\",\"idx\":%d,\"match\":%s}",
                    (stepCount > 0 ? "," : ""), i, sm.data[i].row, sm.data[i].col, sm.data[i].val,
                    targetRow, targetCol, match ? "FOUND" : "no match", i, match ? "true" : "false");
        stepCount++;
        if (match) {
            foundIdx = i;
            break;
        }
    }

    if (doUpdate) {
        if (foundIdx >= 0) {
            if (newVal == 0) {
                for (int i = foundIdx; i < sm.numTerms - 1; i++) sm.data[i] = sm.data[i + 1];
                sm.numTerms--;
                json_append("%s{\"desc\":\"Removed (%d,%d) since new value is 0\",\"idx\":%d,\"match\":true}",
                            (stepCount > 0 ? "," : ""), targetRow, targetCol, foundIdx);
            } else {
                sm.data[foundIdx].val = newVal;
                json_append("%s{\"desc\":\"Updated Triplet[%d] at (%d,%d) to %d\",\"idx\":%d,\"match\":true}",
                            (stepCount > 0 ? "," : ""), foundIdx, targetRow, targetCol, newVal, foundIdx);
            }
        } else if (newVal != 0 && sm.numTerms < MAX_TERMS) {
            int ins = 0;
            int targetPos = targetRow * cols + targetCol;
            while (ins < sm.numTerms && (sm.data[ins].row * cols + sm.data[ins].col) < targetPos) ins++;
            for (int i = sm.numTerms; i > ins; i--) sm.data[i] = sm.data[i - 1];
            sm.data[ins].row = targetRow;
            sm.data[ins].col = targetCol;
            sm.data[ins].val = newVal;
            sm.numTerms++;
            json_append("%s{\"desc\":\"Inserted (%d,%d,%d) at Triplet[%d]\",\"idx\":%d,\"match\":false}",
                        (stepCount > 0 ? "," : ""), targetRow, targetCol, newVal, ins, ins);
        }
    }

    json_append("],\"found\":%s,", (foundIdx >= 0 ? "true" : "false"));
    append_sparse_json("result", &sm);
    json_append("}");
    return g_json_buf;
}

/* 8. Memory and Sparsity Analysis */
EXPORT const char* sparse_memory_analysis(const int* dense, int rows, int cols) {
    json_reset();
    SparseMatrix sm;
    dense_to_sparse(dense, rows, cols, &sm);

    int totalCells = rows * cols;
    int zeroCount = totalCells - sm.numTerms;
    double sparsity = totalCells > 0 ? (100.0 * zeroCount / totalCells) : 0.0;
    int denseBytes = totalCells * 4;
    int tripletBytes = (sm.numTerms + 1) * 3 * 4; /* +1 for header (rows, cols, numTerms) */

    json_append("{\"operation\":\"memory_analysis\",\"totalCells\":%d,\"nonZero\":%d,\"zeroCount\":%d,\"sparsityPct\":%.2f,\"denseBytes\":%d,\"tripletBytes\":%d,\"savedBytes\":%d,",
                totalCells, sm.numTerms, zeroCount, sparsity, denseBytes, tripletBytes, denseBytes - tripletBytes);
    append_sparse_json("result", &sm);
    json_append("}");
    return g_json_buf;
}
