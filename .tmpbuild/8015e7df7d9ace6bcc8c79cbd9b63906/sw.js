import {clientsClaim as workbox_core_clientsClaim} from 'D:/Works/stg-game/node_modules/workbox-core/clientsClaim.mjs';
import {precacheAndRoute as workbox_precaching_precacheAndRoute} from 'D:/Works/stg-game/node_modules/workbox-precaching/precacheAndRoute.mjs';
import {cleanupOutdatedCaches as workbox_precaching_cleanupOutdatedCaches} from 'D:/Works/stg-game/node_modules/workbox-precaching/cleanupOutdatedCaches.mjs';
import {registerRoute as workbox_routing_registerRoute} from 'D:/Works/stg-game/node_modules/workbox-routing/registerRoute.mjs';
import {NavigationRoute as workbox_routing_NavigationRoute} from 'D:/Works/stg-game/node_modules/workbox-routing/NavigationRoute.mjs';
import {createHandlerBoundToURL as workbox_precaching_createHandlerBoundToURL} from 'D:/Works/stg-game/node_modules/workbox-precaching/createHandlerBoundToURL.mjs';/**
 * Welcome to your Workbox-powered service worker!
 *
 * You'll need to register this file in your web app.
 * See https://goo.gl/nhQhGp
 *
 * The rest of the code is auto-generated. Please don't update this file
 * directly; instead, make changes to your Workbox build configuration
 * and re-run your build process.
 * See https://goo.gl/2aRDsh
 */




self.skipWaiting();
workbox_core_clientsClaim();
/**
 * The precacheAndRoute() method efficiently caches and responds to
 * requests for URLs in the manifest.
 * See https://goo.gl/S9QRab
 */
workbox_precaching_precacheAndRoute([
  {
    "url": "registerSW.js",
    "revision": "402b66900e731ca748771b6fc5e7a068"
  },
  {
    "url": "manifest.json",
    "revision": "01c937c3e0ddb2d0e7066626367ab5f3"
  },
  {
    "url": "index.html",
    "revision": "ead7f7f12fc7fc499bc9646d329100c2"
  },
  {
    "url": "icon.svg",
    "revision": "ba3235ca48308cc8058c9e79e3a0e5da"
  },
  {
    "url": "icon-maskable-512.png",
    "revision": "c4c536ab34ad63877bbc672c2ac32df6"
  },
  {
    "url": "icon-512.png",
    "revision": "83bcdcaa59b1b7194fc869d961af9d3a"
  },
  {
    "url": "icon-192.png",
    "revision": "3dbd363e34115e94c2bef1ec426ad8da"
  },
  {
    "url": "assets/index-ByrIp_cA.js",
    "revision": null
  },
  {
    "url": "assets/index-B2xUOfYj.css",
    "revision": null
  },
  {
    "url": "icon-192.png",
    "revision": "3dbd363e34115e94c2bef1ec426ad8da"
  },
  {
    "url": "icon-512.png",
    "revision": "83bcdcaa59b1b7194fc869d961af9d3a"
  },
  {
    "url": "icon-maskable-512.png",
    "revision": "c4c536ab34ad63877bbc672c2ac32df6"
  },
  {
    "url": "icon.svg",
    "revision": "ba3235ca48308cc8058c9e79e3a0e5da"
  },
  {
    "url": "manifest.json",
    "revision": "01c937c3e0ddb2d0e7066626367ab5f3"
  }
], {});
workbox_precaching_cleanupOutdatedCaches();workbox_routing_registerRoute(new workbox_routing_NavigationRoute(workbox_precaching_createHandlerBoundToURL("index.html")));


