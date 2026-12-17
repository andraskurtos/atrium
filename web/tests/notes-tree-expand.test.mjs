import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  expandTreeNode,
  isTreeNodeExpanded,
  toggleTreeNode,
} from '../src/features/notes/notesTreeExpand.ts';

test('isTreeNodeExpanded falls back to defaultOpen when key is absent', () => {
  const expanded = {};
  assert.equal(isTreeNodeExpanded(expanded, 'section:general'), true);
  assert.equal(isTreeNodeExpanded(expanded, 'section:events', false), false);
});

test('isTreeNodeExpanded honours stored false and true values', () => {
  const expanded = { 'section:general': false, 'uni:course:c1': true };
  assert.equal(isTreeNodeExpanded(expanded, 'section:general'), false);
  assert.equal(isTreeNodeExpanded(expanded, 'uni:course:c1', false), true);
});

test('expandTreeNode sets a node to expanded without mutating the input', () => {
  const expanded = { other: false };
  const next = expandTreeNode(expanded, 'folder-1');
  assert.deepEqual(next, { other: false, 'folder-1': true });
  assert.deepEqual(expanded, { other: false });
  assert.notEqual(next, expanded);
});

test('toggleTreeNode flips against defaultOpen and preserves other nodes', () => {
  const expanded = { other: false };
  const opened = toggleTreeNode(expanded, 'folder-1', false);
  assert.deepEqual(opened, { other: false, 'folder-1': true });
  const closed = toggleTreeNode(opened, 'folder-1', false);
  assert.deepEqual(closed, { other: false, 'folder-1': false });
  const defaultOpenToggle = toggleTreeNode({}, 'section:general', true);
  assert.deepEqual(defaultOpenToggle, { 'section:general': false });
});
