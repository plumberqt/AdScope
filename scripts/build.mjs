import { build } from "vite";
import react from "@vitejs/plugin-react";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, "..");
const distDir = resolve(rootDir, "dist");
const publicDir = resolve(rootDir, "public");
const isWatch = process.argv.includes("--watch");

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function createAdScopeIconPng(size) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.24;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      const dx = Math.max(0, Math.abs(x + 0.5 - cx) - (size / 2 - radius));
      const dy = Math.max(0, Math.abs(y + 0.5 - cy) - (size / 2 - radius));
      const cornerDist = Math.hypot(dx, dy);

      if (cornerDist > radius) {
        raw[px] = raw[px + 1] = raw[px + 2] = raw[px + 3] = 0;
        continue;
      }

      const t = (x + y) / (2 * size);
      let r = Math.round(14 + t * 18);
      let g = Math.round(18 + t * 25);
      let b = Math.round(35 + t * 48);
      const a = cornerDist > radius - 1 ? Math.round((radius - cornerDist) * 255) : 255;

      // Radar / Scope concentric ring + inner pulse dot
      const dCenter = Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5);
      if (Math.abs(dCenter - 0.28) < 0.065) {
        r = 56;
        g = 189;
        b = 248;
      } else if (dCenter < 0.11) {
        r = 52;
        g = 211;
        b = 153;
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const compressed = deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function ensureIcons() {
  const iconsDir = resolve(publicDir, "icons");
  mkdirSync(iconsDir, { recursive: true });
  for (const size of [16, 32, 48, 128]) {
    const target = resolve(iconsDir, `icon${size}.png`);
    if (!existsSync(target)) {
      writeFileSync(target, createAdScopeIconPng(size));
    }
  }
}

async function buildSingleEntry(entry, outName, format, globalName, useReact = false) {
  await build({
    configFile: false,
    root: rootDir,
    plugins: useReact ? [react()] : [],
    define: {
      "process.env.NODE_ENV": JSON.stringify("production"),
    },
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: false,
      minify: "esbuild",
      watch: isWatch ? {} : null,
      lib: {
        entry: resolve(rootDir, entry),
        formats: [format],
        name: globalName,
        fileName: () => outName,
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  });
}

async function runBuild() {
  ensureIcons();
  if (existsSync(distDir)) {
    rmSync(distDir, { recursive: true, force: true });
  }
  mkdirSync(distDir, { recursive: true });
  cpSync(publicDir, distDir, { recursive: true });

  // 1. Background service worker (ESM)
  await buildSingleEntry("src/background/index.ts", "service-worker.js", "es", undefined, false);

  // 2. MAIN-world hooks (lightweight IIFE)
  await buildSingleEntry("src/content/hooks/meta-main.ts", "meta-main.js", "iife", "AdScopeMetaHook", false);
  await buildSingleEntry("src/content/hooks/google-main.ts", "google-main.js", "iife", "AdScopeGoogleHook", false);

  // 3. Isolated content script panels (React + Shadow DOM IIFE)
  await buildSingleEntry("src/content/panels/meta-panel.tsx", "meta-panel.js", "iife", "AdScopeMetaPanel", true);
  await buildSingleEntry("src/content/panels/google-panel.tsx", "google-panel.js", "iife", "AdScopeGooglePanel", true);

  // 4. Extension HTML pages (popup, swipe, offscreen)
  await build({
    configFile: false,
    root: resolve(rootDir, "src/pages"),
    plugins: [react()],
    base: "./",
    define: {
      "process.env.NODE_ENV": JSON.stringify("production"),
    },
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: false,
      minify: "esbuild",
      watch: isWatch ? {} : null,
      rollupOptions: {
        input: {
          popup: resolve(rootDir, "src/pages/popup.html"),
          swipe: resolve(rootDir, "src/pages/swipe.html"),
          offscreen: resolve(rootDir, "src/pages/offscreen.html"),
        },
        output: {
          entryFileNames: "[name].js",
          chunkFileNames: "chunks/[name]-[hash].js",
          assetFileNames: "assets/[name]-[hash][extname]",
        },
      },
    },
  });
}

runBuild().catch((err) => {
  console.error(err);
  process.exit(1);
});
