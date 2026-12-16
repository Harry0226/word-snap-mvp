/* The build includes hashes of the complete learning shell, not student data. */
importScripts("./offline-build.js");
const { version, shell, packs, clips, stages } = self.OFFLINE_BUILD;
const base = self.registration.scope;
const prefix = "word-snap:" + base + ":";
const shellName = prefix + "shell:" + version;
const audioName = prefix + "audio";
const url = (path) => new URL(path, base).href;
const packUrl = (id) => url("offline-audio/" + id + ".bin?h=" + packs[id].hash);
const completeKey = url("offline-audio/installed");
const ids = Object.keys(packs);
const total = ids.reduce((sum, id) => sum + packs[id].bytes, 0);
let job = null;
let controller;
let lastError = "";

async function verified(url, hash, signal) {
  const response = await fetch(url, { cache: "no-store", signal });
  if (!response.ok) throw new Error("HTTP " + response.status);
  const buffer = await response.clone().arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
  if (Array.from(digest, b => b.toString(16).padStart(2, "0")).join("") !== hash) {
    throw new Error("integrity");
  }
  return response;
}

async function cacheShell() {
  const cache = await caches.open(shellName);
  const files = Object.keys(shell);
  const existing = new Set((await cache.keys()).map(r => r.url));
  async function next() {
    while (files.length) {
      const path = files.shift();
      if (existing.has(url(path))) continue;
      // Cloudflare redirects /index.html to /. Redirected responses cannot serve offline navigations.
      const source = path === "index.html" ? base : url(path);
      const response = await verified(source + "?offline=" + version, shell[path]);
      await cache.put(url(path), response);
    }
  }
  await Promise.all(Array.from({ length: 5 }, next));
}

async function snapshot() {
  const shellKeys = new Set((await (await caches.open(shellName)).keys()).map(r => r.url));
  const audioKeys = new Set((await (await caches.open(audioName)).keys()).map(r => r.url));
  const loaded = ids.reduce((sum, id) => sum + (audioKeys.has(packUrl(id)) ? packs[id].bytes : 0), 0);
  return { type: "offline:status", version, total, loaded, clips, stages, busy: Boolean(job),
    shellReady: Object.keys(shell).every(file => shellKeys.has(url(file))), error: lastError };
}

async function broadcast() {
  const info = await snapshot();
  for (const client of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) {
    if (client.url.startsWith(base)) client.postMessage(info);
  }
}

async function download(signal, notify, singleBatch = false) {
  const cache = await caches.open(audioName);
  const saved = new Set((await cache.keys()).map(request => request.url));
  const missing = ids.filter(id => !saved.has(packUrl(id)));
  // Keep each foreground request short even when a complete download takes minutes.
  const batch = singleBatch ? missing.slice(0, 3) : missing;
  async function savePack(id) {
    const key = packUrl(id);
    const response = await verified(key, packs[id].hash, signal);
    if (signal.aborted) return;
    await cache.put(key, response);
    if (notify) await broadcast();
  }
  for (let i = 0; i < batch.length && !signal.aborted; i += 3) {
    const results = await Promise.allSettled(batch.slice(i, i + 3).map(savePack));
    const failed = results.find(result => result.status === "rejected");
    if (failed) throw failed.reason;
  }
  if (!signal.aborted && batch.length === missing.length) await cache.put(completeKey, new Response(version));
}

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    await cacheShell();
    // A failed upgrade must leave the installed app and its pronunciation pack usable.
    const cache = await caches.open(audioName);
    if (await cache.match(completeKey)) await download(new AbortController().signal, false);
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    const keep = new Set([...ids.map(packUrl), completeKey]);
    const cache = await caches.open(audioName);
    for (const key of await cache.keys()) if (!keep.has(key.url)) await cache.delete(key);
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix + "shell:") && name !== shellName) await caches.delete(name);
    }
    await broadcast();
  })());
});

self.addEventListener("message", event => {
  if (!event.source?.url?.startsWith(base)) return;
  switch (event.data?.type) {
    case "offline:activate":
      event.waitUntil(self.skipWaiting());
      break;
    case "offline:status":
      event.waitUntil(snapshot().then(info => event.source.postMessage(info)));
      break;
    case "offline:pause":
      controller?.abort();
      if (!job) event.waitUntil(broadcast());
      break;
    case "offline:batch":
    case "offline:download":
      if (!job) {
        controller = new AbortController();
        lastError = "";
        job = (async () => {
          await broadcast();
          await cacheShell();
          await download(controller.signal, true, event.data.type === "offline:batch");
        })().catch(error => {
          if (controller.signal.aborted) return;
          lastError = error.name === "QuotaExceededError" ? "space" : "network";
        }).finally(() => {
          job = null;
          return broadcast();
        });
      }
      event.waitUntil(job);
      break;
  }
});

// Each package has a small length-prefixed directory followed by unchanged MP3 bytes.
const recent = new Map();
async function readPack(id) {
  if (recent.has(id)) return recent.get(id);
  const entry = await (await caches.open(audioName)).match(packUrl(id));
  if (!entry) return null;
  const bytes = await entry.arrayBuffer();
  const start = 4 + new DataView(bytes).getUint32(0);
  const sizes = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, start - 4)));
  const index = new Map();
  let offset = start;
  for (const [file, length] of Object.entries(sizes)) {
    index.set(file, [offset, offset + length]);
    offset += length;
  }
  if (recent.size >= 3) recent.delete(recent.keys().next().value);
  const pack = { index, bytes };
  recent.set(id, pack);
  return pack;
}

function audioResponse(bytes, range) {
  const size = bytes.byteLength;
  const headers = { "Content-Type": "audio/mpeg", "Accept-Ranges": "bytes", "Content-Length": String(size) };
  if (!range) return new Response(bytes, { headers });
  // Safari probes the first two bytes before requesting the rest of a track.
  const match = /^bytes=(\d*)-(\d*)$/i.exec(range);
  if (!match || (!match[1] && !match[2])) return new Response(bytes, { headers });
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + size } });
  headers["Content-Length"] = String(end - start + 1);
  headers["Content-Range"] = "bytes " + start + "-" + end + "/" + size;
  return new Response(bytes.slice(start, end + 1), { status: 206, headers });
}

async function serve(request, file, audio) {
  const range = request.headers.get("range");
  if (audio) {
    const pack = await readPack(audio[1][0]);
    const positions = pack?.index.get(audio[1]);
    if (positions) return audioResponse(pack.bytes.slice(...positions), range);
  } else {
    const hit = await (await caches.open(shellName)).match(url(file));
    if (hit) return file === "audio/unlock.mp3" ? audioResponse(await hit.arrayBuffer(), range) : hit;
  }
  return fetch(request);
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || !request.url.startsWith(base)) return;
  const path = request.url.slice(base.length).split("?")[0] || "index.html";
  const audio = /^audio\/en-gb-v1\/([0-9a-f]{16}\.mp3)$/.exec(path);
  if (!audio && !Object.hasOwn(shell, path)) return;
  event.respondWith(serve(request, path, audio));
});
