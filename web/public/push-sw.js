/* Atrium PWA push handlers.
 * Imported into the generated Workbox service worker via vite-plugin-pwa
 * `workbox.importScripts` so the generated precache/runtime SW stays intact.
 * In dev it is registered directly as the service worker (no fetch handling).
 */
(function () {
  'use strict';

  self.addEventListener('install', function () {
    if (typeof self.skipWaiting === 'function') {
      self.skipWaiting();
    }
  });

  self.addEventListener('activate', function (event) {
    if (self.clients && typeof self.clients.claim === 'function') {
      event.waitUntil(self.clients.claim());
    }
  });

  function resolveTargetUrl(rawUrl) {
    var origin = self.location.origin;
    if (typeof rawUrl !== 'string' || rawUrl.length === 0) {
      return origin + '/';
    }
    try {
      if (rawUrl.charAt(0) === '#') {
        return origin + '/' + rawUrl;
      }
      var resolved =
        rawUrl.charAt(0) === '/' ? new URL(rawUrl, origin + '/') : new URL(rawUrl);
      if (resolved.origin === origin) {
        return resolved.href;
      }
    } catch (err) {
      return origin + '/';
    }
    return origin + '/';
  }

  function isSameOrigin(rawUrl) {
    if (typeof rawUrl !== 'string' || rawUrl.length === 0) {
      return false;
    }
    try {
      return new URL(rawUrl, self.location.origin).origin === self.location.origin;
    } catch (err) {
      return false;
    }
  }

  self.addEventListener('push', function (event) {
    var payload = {};
    if (event.data) {
      try {
        payload = event.data.json();
      } catch (err) {
        try {
          payload = { body: event.data.text() };
        } catch (textErr) {
          payload = {};
        }
      }
    }

    var title =
      payload && typeof payload.title === 'string' && payload.title ? payload.title : 'Atrium';
    var options = {
      body: payload && typeof payload.body === 'string' ? payload.body : '',
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      data: {
        url: payload && typeof payload.url === 'string' ? payload.url : '/',
      },
    };
    if (payload && typeof payload.tag === 'string' && payload.tag) {
      options.tag = payload.tag;
    }

    event.waitUntil(self.registration.showNotification(title, options));
  });

  self.addEventListener('notificationclick', function (event) {
    event.notification.close();
    var data = event.notification.data || {};
    var targetUrl = resolveTargetUrl(data.url);

    event.waitUntil(
      (async function () {
        var clientList = await self.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        });
        for (var i = 0; i < clientList.length; i += 1) {
          var client = clientList[i];
          if (!isSameOrigin(client.url)) {
            continue;
          }
          if ("focus" in client) {
            try {
              var focused = await client.focus();
              var target = focused || client;
              if (target.url !== targetUrl && "navigate" in target) {
                await target.navigate(targetUrl);
              }
              return;
            } catch (err) {
              // Fall through to the next client or a new window.
            }
          }
        }
        if (self.clients.openWindow) {
          await self.clients.openWindow(targetUrl);
        }
      })()
    );
  });
})();
