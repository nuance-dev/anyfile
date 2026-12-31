import type { Meta } from '../../core/types.ts';

export default [
  { id: 'graph6', name: 'Undirected graph (graph6)', ext: ['g6'], group: 'data', magic: [{ is: "'>>graph6<<" }] },
  { id: 'sparse6', name: 'Sparse graph (sparse6)', ext: ['s6'], group: 'data', magic: [{ is: "'>>sparse6<<" }] },
  { id: 'digraph6', name: 'Directed graph (digraph6)', ext: ['d6'], group: 'data', magic: [{ is: "'>>digraph6<<" }] },
] satisfies Meta[];
