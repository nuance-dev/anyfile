#ifndef RING_BUFFER_H
#define RING_BUFFER_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

/* A queue that never allocates. The capacity must be a power of two. */
typedef struct {
    uint8_t *data;
    size_t mask;
    volatile size_t head, tail;
} ring_t;

void ring_init(ring_t *r, uint8_t *data, size_t capacity);
bool ring_put(ring_t *r, uint8_t byte);
bool ring_get(ring_t *r, uint8_t *byte);

static inline size_t ring_count(const ring_t *r) {
    return (r->head - r->tail) & r->mask;
}

#endif
