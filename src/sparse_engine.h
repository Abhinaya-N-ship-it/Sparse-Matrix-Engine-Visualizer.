#ifndef SPARSE_ENGINE_H
#define SPARSE_ENGINE_H

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#define EXPORT EMSCRIPTEN_KEEPALIVE
#else
#define EXPORT
#endif

#define MAX_TERMS 1024
#define MAX_DIM   32

typedef struct {
    int row;
    int col;
    int val;
} Triplet;

typedef struct {
    int rows;
    int cols;
    int numTerms;
    Triplet data[MAX_TERMS];
} SparseMatrix;

EXPORT const char* sparse_convert(const int* dense, int rows, int cols);
EXPORT const char* sparse_simple_transpose(const int* dense, int rows, int cols);
EXPORT const char* sparse_fast_transpose(const int* dense, int rows, int cols);
EXPORT const char* sparse_add(const int* denseA, int rowsA, int colsA, const int* denseB, int rowsB, int colsB);
EXPORT const char* sparse_subtract(const int* denseA, int rowsA, int colsA, const int* denseB, int rowsB, int colsB);
EXPORT const char* sparse_multiply(const int* denseA, int rowsA, int colsA, const int* denseB, int rowsB, int colsB);
EXPORT const char* sparse_search_update(const int* dense, int rows, int cols, int targetRow, int targetCol, int newVal, int doUpdate);
EXPORT const char* sparse_memory_analysis(const int* dense, int rows, int cols);
EXPORT const char* sparse_get_last_json(void);
EXPORT void sparse_free_result(void);

#endif /* SPARSE_ENGINE_H */
