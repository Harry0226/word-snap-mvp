/* The build includes hashes of the complete learning shell, not student data. */
importScripts("./offline-build.js");
const { version, shell, packs, clips, stages, delta } = self.OFFLINE_BUILD;
const base = self.registration.scope;
const prefix = "word-snap:" + base + ":";
const shellName = prefix + "shell:" + version;
const audioName = prefix + "audio";
const url = (path) => new URL(path, base).href;
const packUrl = (id) => url("offline-audio/" + id + ".bin?h=" + packs[id].hash);
const completeKey = url("offline-audio/installed");
const ids = Object.keys(packs);
const total = ids.reduce((sum, id) => sum + packs[id].bytes, 0);

async function matchesHash(response, hash) {
  const buffer = await response.clone().arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
  return Array.from(digest, b => b.toString(16).padStart(2, "0")).join("") === hash;
}

async function verified(url, hash) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error("HTTP " + response.status);
  if (!await matchesHash(response, hash)) throw new Error("integrity");
  return response;
}

async function cacheShell(previous) {
  const cache = await caches.open(shellName);
  const files = Object.keys(shell);
  const existing = new Set((await cache.keys()).map(r => r.url));
  async function next() {
    while (files.length) {
      const path = files.shift();
      if (existing.has(url(path))) continue;
      // Hash reuse keeps unchanged textbooks, dictionary files and code local during updates.
      const cached = previous && await previous.match(url(path));
      if (cached?.ok && !cached.redirected && await matchesHash(cached, shell[path])) {
        await cache.put(url(path), cached);
        continue;
      }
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
  return { type: "offline:status", version, total, loaded, clips, stages, audioName, completeKey,
    files: ids.map(id => ({ url: packUrl(id), ...packs[id] })),
    shellReady: Object.keys(shell).every(file => shellKeys.has(url(file))) };
}

async function broadcast() {
  const info = await snapshot();
  for (const client of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) {
    if (client.url.startsWith(base)) client.postMessage(info);
  }
}

async function upgradeAudio(cache) {
  const saved = new Set((await cache.keys()).map(request => request.url));
  for (const id of ids) {
    const key = packUrl(id);
    if (!saved.has(key)) await cache.put(key, await verified(key, packs[id].hash));
  }
  await cache.put(completeKey, new Response(version));
}

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const oldName = (await caches.keys()).find(name => name.startsWith(prefix + "shell:") && name !== shellName);
    const previous = oldName && await caches.open(oldName);
    await cacheShell(previous);
    // A failed upgrade must leave the installed app and its pronunciation pack usable.
    const cache = await caches.open(audioName);
    if (await cache.match(completeKey)) await upgradeAudio(cache);
    // Pre-listening clients cannot surface the release banner. Switch on their next navigation
    // without reloading a running lesson. Later releases still use explicit activation.
    if (previous && await previous.match(url("index.html")) && !await previous.match(url("listening.js"))) {
      await self.skipWaiting();
    }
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

// Recorded pairs are optional. Keep only requested clips, separate from the
// official install. Cache full responses so subsequent Range probes work offline.
async function serveBai(request, path) {
  const catalog = path.endsWith(".json");
  const key = url(path);
  const cache = await caches.open(prefix + "bai-v1").catch(() => null);
  let cached = await cache?.match(key);
  if (catalog || !cached) {
    try {
      const live = await fetch(key, { cache: catalog ? "no-store" : "default" });
      if (live.status !== 200) return live;
      if (catalog) {
        const data = await live.clone().json();
        if (data.version !== 1 || !Array.isArray(data.en) || !Array.isArray(data.zh)) throw Error("catalog");
      } else if (live.headers.get("Content-Type")?.includes("text/html")) {
        return new Response(null, { status: 404 });
      }
      if (cache) await cache.put(key, live.clone()).catch(() => {});
      cached = live;
    } catch (error) {
      if (!cached) throw error;
      // A saved catalog by itself cannot prove that a whole lesson is playable.
      const data = await cached.json();
      const saved = new Set((await cache.keys()).map(request => request.url));
      for (const lang of ["en", "zh"]) {
        data[lang] = data[lang].filter(id => saved.has(url("audio/bai-v1/" + lang + "/" + id + ".mp3")));
      }
      return new Response(JSON.stringify({ ...data, cachedOnly: true }), {
        headers: { "Content-Type": "application/json" }
      });
    }
  }
  return catalog ? cached : audioResponse(await cached.arrayBuffer(), request.headers.get("range"));
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || !request.url.startsWith(base)) return;
  const path = request.url.slice(base.length).split("?")[0] || "index.html";
  if (/^audio\/bai-v1\/(?:catalog\.json|(?:en|zh)\/[0-9a-f]{16}\.mp3)$/.test(path)) {
    event.respondWith(serveBai(request, path));
    return;
  }
  const audio = /^audio\/en-gb-v1\/([0-9a-f]{16}\.mp3)$/.exec(path);
  if (!audio && !Object.hasOwn(shell, path)) return;
  event.respondWith(serve(request, path, audio));
});
