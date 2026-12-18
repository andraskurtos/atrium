import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, '..');
const swPath = path.join(webRoot, 'public/push-sw.js');

function loadServiceWorker() {
  const source = readFileSync(swPath, 'utf8');
  const listeners = {};
  const notifications = [];
  const openedWindows = [];
  let windowClients = [];
  const context = {
    URL,
    console,
    self: {
      location: { origin: 'https://atrium.test' },
      addEventListener(type, handler) {
        listeners[type] = handler;
      },
      registration: {
        async showNotification(title, options) {
          notifications.push({ title, options });
        },
      },
      clients: {
        async matchAll() {
          return windowClients;
        },
        async openWindow(url) {
          openedWindows.push(url);
        },
      },
    },
  };
  vm.runInNewContext(source, context, { filename: 'push-sw.js' });
  return {
    listeners,
    notifications,
    openedWindows,
    setClients(next) {
      windowClients = next;
    },
  };
}

async function dispatchPush(sw, data) {
  let waited;
  sw.listeners.push({
    data,
    waitUntil(promise) {
      waited = promise;
    },
  });
  assert.ok(waited, 'push handler must call event.waitUntil');
  await waited;
}

async function dispatchClick(sw, notificationData) {
  let waited;
  let closed = false;
  sw.listeners.notificationclick({
    notification: {
      data: notificationData,
      close() {
        closed = true;
      },
    },
    waitUntil(promise) {
      waited = promise;
    },
  });
  assert.ok(waited, 'notificationclick handler must call event.waitUntil');
  await waited;
  return { closed };
}

test('service worker registers push and notificationclick handlers', () => {
  const sw = loadServiceWorker();
  assert.equal(typeof sw.listeners.push, 'function');
  assert.equal(typeof sw.listeners.notificationclick, 'function');
});

test('push handler shows a notification with a safe deep-link payload', async () => {
  const sw = loadServiceWorker();
  await dispatchPush(sw, {
    json: () => ({
      title: 'Study next',
      body: '3 items due for review',
      url: '/',
      tag: 'study-next',
    }),
  });

  assert.equal(sw.notifications.length, 1);
  assert.equal(sw.notifications[0].title, 'Study next');
  assert.equal(sw.notifications[0].options.body, '3 items due for review');
  assert.equal(sw.notifications[0].options.tag, 'study-next');
  assert.equal(sw.notifications[0].options.data.url, '/');
});

test('push handler preserves per-item tags so distinct notifications do not collapse', async () => {
  const sw = loadServiceWorker();
  await dispatchPush(sw, {
    json: () => ({ title: 'Deadline', body: 'HW 1 due', url: '/', tag: 'deadline:item-1:2026-05-10T08:00' }),
  });
  await dispatchPush(sw, {
    json: () => ({ title: 'Deadline', body: 'HW 2 due', url: '/', tag: 'deadline:item-2:2026-05-10T08:00' }),
  });

  assert.equal(sw.notifications.length, 2);
  const tags = sw.notifications.map((entry) => entry.options.tag);
  assert.equal(new Set(tags).size, 2);
  assert.ok(tags.every((tag) => typeof tag === 'string' && tag.length > 0));
});

test('push handler falls back to plain text payloads and defaults missing titles', async () => {
  const sw = loadServiceWorker();
  await dispatchPush(sw, {
    json: () => {
      throw new Error('not json');
    },
    text: () => 'Plain body',
  });

  assert.equal(sw.notifications.length, 1);
  assert.equal(sw.notifications[0].title, 'Atrium');
  assert.equal(sw.notifications[0].options.body, 'Plain body');
  assert.equal(sw.notifications[0].options.data.url, '/');
});

test('notificationclick focuses an existing client and navigates to the mapped hash route', async () => {
  const sw = loadServiceWorker();
  const client = {
    url: 'https://atrium.test/#account',
    focused: false,
    navigatedTo: null,
    async focus() {
      this.focused = true;
      return this;
    },
    async navigate(url) {
      this.navigatedTo = url;
    },
  };
  sw.setClients([client]);

  const { closed } = await dispatchClick(sw, { url: '#university' });
  assert.equal(closed, true);
  assert.equal(client.focused, true);
  assert.equal(client.navigatedTo, 'https://atrium.test/#university');
  assert.equal(sw.openedWindows.length, 0);
});

test('notificationclick skips foreign-origin clients and focuses a same-origin window', async () => {
  const sw = loadServiceWorker();
  const foreign = {
    url: 'https://evil.example/#account',
    focused: false,
    navigatedTo: null,
    async focus() {
      this.focused = true;
      return this;
    },
    async navigate(url) {
      this.navigatedTo = url;
    },
  };
  const sameOrigin = {
    url: 'https://atrium.test/',
    focused: false,
    navigatedTo: null,
    async focus() {
      this.focused = true;
      return this;
    },
    async navigate(url) {
      this.navigatedTo = url;
    },
  };
  sw.setClients([foreign, sameOrigin]);

  await dispatchClick(sw, { url: '/#email' });
  assert.equal(foreign.focused, false);
  assert.equal(foreign.navigatedTo, null);
  assert.equal(sameOrigin.focused, true);
  assert.equal(sameOrigin.navigatedTo, 'https://atrium.test/#email');
  assert.equal(sw.openedWindows.length, 0);
});

test('notificationclick focuses without navigating when the client is already on the route', async () => {
  const sw = loadServiceWorker();
  const client = {
    url: 'https://atrium.test/',
    focused: false,
    navigatedTo: null,
    async focus() {
      this.focused = true;
      return this;
    },
    async navigate(url) {
      this.navigatedTo = url;
    },
  };
  sw.setClients([client]);

  await dispatchClick(sw, { url: '/' });
  assert.equal(client.focused, true);
  assert.equal(client.navigatedTo, null);
  assert.equal(sw.openedWindows.length, 0);
});

test('notificationclick opens a new window when nothing is focused and blocks external URLs', async () => {
  const sw = loadServiceWorker();
  sw.setClients([]);

  await dispatchClick(sw, { url: '/#email' });
  assert.deepEqual(sw.openedWindows, ['https://atrium.test/#email']);

  await dispatchClick(sw, { url: 'https://evil.example/phish' });
  assert.deepEqual(sw.openedWindows, ['https://atrium.test/#email', 'https://atrium.test/']);
});

test('notificationclick falls back to the Today dashboard for external URLs on an existing client', async () => {
  const sw = loadServiceWorker();
  const client = {
    url: 'https://atrium.test/#university',
    focused: false,
    navigatedTo: null,
    async focus() {
      this.focused = true;
      return this;
    },
    async navigate(url) {
      this.navigatedTo = url;
    },
  };
  sw.setClients([client]);

  await dispatchClick(sw, { url: 'https://evil.example/phish' });
  assert.equal(client.focused, true);
  assert.equal(client.navigatedTo, 'https://atrium.test/');
  assert.equal(sw.openedWindows.length, 0);
});

test('vite-plugin-pwa imports the push service worker handlers', () => {
  const config = readFileSync(path.join(webRoot, 'vite.config.ts'), 'utf8');
  assert.ok(config.includes("importScripts: ['push-sw.js']"), 'workbox.importScripts must include push-sw.js');
});
