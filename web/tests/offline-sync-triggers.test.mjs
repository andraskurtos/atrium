import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bindSyncTriggers,
  createSyncTriggerController,
} from '../src/features/offline/syncTriggers.ts';

function setup({ online = true } = {}) {
  let isOnline = online;
  const reasons = [];
  const controller = createSyncTriggerController({
    isOnline: () => isOnline,
    runSync: (reason) => {
      reasons.push(reason);
      return Promise.resolve('ok');
    },
  });
  return {
    controller,
    reasons,
    setOnline: (value) => {
      isOnline = value;
    },
  };
}

test('boot and online triggers sync only while online', async () => {
  const online = setup({ online: true });
  assert.equal(await online.controller.trigger('boot'), true);
  assert.equal(await online.controller.handleOnline(), true);
  assert.deepEqual(online.reasons, ['boot', 'online']);

  const offline = setup({ online: false });
  assert.equal(await offline.controller.trigger('boot'), false);
  assert.equal(await offline.controller.handleOnline(), false);
  assert.deepEqual(offline.reasons, []);
});

test('visibility trigger fires only on the hidden to visible transition while online', async () => {
  const { controller, reasons, setOnline } = setup({ online: true });
  assert.equal(await controller.handleVisibilityChange('visible', 'hidden'), true);
  assert.equal(await controller.handleVisibilityChange('visible', 'visible'), false);
  assert.equal(await controller.handleVisibilityChange('hidden', 'visible'), false);
  assert.equal(await controller.handleVisibilityChange('hidden', 'hidden'), false);
  assert.equal(await controller.handleVisibilityChange('visible', null), true);
  assert.deepEqual(reasons, ['visibility', 'visibility']);

  setOnline(false);
  assert.equal(await controller.handleVisibilityChange('visible', 'hidden'), false);
  assert.equal(reasons.length, 2);
});

test('a local mutation triggers sync only while online', async () => {
  const { controller, reasons, setOnline } = setup({ online: true });
  assert.equal(await controller.handleLocalMutation(), true);
  setOnline(false);
  assert.equal(await controller.handleLocalMutation(), false);
  assert.deepEqual(reasons, ['mutation']);
});

test('manual sync now runs even when the browser reports offline', async () => {
  const { controller, reasons } = setup({ online: false });
  assert.equal(await controller.syncNow(), true);
  assert.deepEqual(reasons, ['manual']);
  assert.equal(controller.lastReason(), 'manual');
});

test('bindSyncTriggers wires online and visibility change events and cleans up', async () => {
  const { controller, reasons } = setup({ online: true });
  const windowListeners = new Map();
  const documentListeners = new Map();
  const documentTarget = { visibilityState: 'hidden' };
  const windowTarget = {
    addEventListener(type, listener) {
      windowListeners.set(type, listener);
    },
    removeEventListener(type) {
      windowListeners.delete(type);
    },
  };
  const docTarget = {
    get visibilityState() {
      return documentTarget.visibilityState;
    },
    addEventListener(type, listener) {
      documentListeners.set(type, listener);
    },
    removeEventListener(type) {
      documentListeners.delete(type);
    },
  };

  const unbind = bindSyncTriggers(controller, {
    windowTarget,
    documentTarget: docTarget,
  });

  windowListeners.get('online')();
  documentTarget.visibilityState = 'visible';
  documentListeners.get('visibilitychange')();
  // Repeated visible event does not double-trigger.
  documentListeners.get('visibilitychange')();

  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(reasons, ['online', 'visibility']);

  unbind();
  assert.equal(windowListeners.size, 0);
  assert.equal(documentListeners.size, 0);
});
