#!/usr/bin/env node
// v6.6 black-screen regression gate (Rule P5: verify the ARTIFACT, not the source).
// The v6.5 glslLoader guarded its import.meta.glob call behind a `typeof` check that the
// bundler never rewrites — the check evaluated false in every browser, shadowing the
// inlined shader strings and throwing "Unable to load shader" at module load (pure black
// page). All headless gates stayed green because tsx/Node used the node:fs fallback.
// This gate boots the BUILT bundle in a DOM harness and asserts the module survives:
//   1. >= 17 inline '// SERVES:' markers  (glsl content really inlined into the bundle)
//   2. no residual 'import.meta.glob' text (the glob call really transformed)
//   3. boot smoke: evaluating the bundle never throws a shader-load error and reaches
//      app construction (canvas created), in a jsdom window with stubbed WebGL.
import { JSDOM, VirtualConsole } from 'jsdom';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(here, '../dist/index.html');

function fail(msg) {
  console.error('VERIFY_BUNDLE FAIL: ' + msg);
  process.exit(1);
}

if (!fs.existsSync(distPath)) fail('dist/index.html not found — run `vite build` first');
const html = fs.readFileSync(distPath, 'utf8');

// --- static gates ---
const servesCount = (html.match(/\/\/ SERVES:/g) || []).length;
if (servesCount < 17) fail(`only ${servesCount} inline '// SERVES:' markers — shader sources not inlined (need >= 17)`);
if (html.includes('import.meta.glob')) fail('residual "import.meta.glob" in bundle — glob call was not transformed');

const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)]
  .filter((m) => m[2].length > 1000)
  .map((m) => m[2].replace(/import\.meta/g, '({url:"https://example.invalid/"})'));
if (!scripts.length) fail('no inline bundle script found in dist/index.html');

// --- boot smoke (jsdom + stubbed WebGL) ---
const logs = [];
const vc = new VirtualConsole();
vc.on('jsdomError', (e) => logs.push('JSDOM.ERROR ' + String((e && e.message) || e).slice(0, 300)));
vc.on('error', (...a) => logs.push('CONSOLE.ERROR ' + a.map(String).join(' ').slice(0, 300)));

function fakeGL() {
  const base = {
    getParameter: () => 4096,
    getExtension: () => null,
    getContextAttributes: () => ({ antialias: true, alpha: true }),
    getShaderPrecisionFormat: () => ({ rangeMin: 127, rangeMax: 127, precision: 23 }),
    createShader: () => ({}), createProgram: () => ({}), createBuffer: () => ({}),
    createTexture: () => ({}), createFramebuffer: () => ({}), createRenderbuffer: () => ({}),
    createVertexArray: () => ({}), createSampler: () => ({}),
    getProgramParameter: () => true, getShaderParameter: () => true,
    getProgramInfoLog: () => '', getShaderInfoLog: () => '',
    getUniformLocation: () => ({}), getAttribLocation: () => 0,
    getActiveUniform: () => ({ name: 'u', size: 1, type: 5126 }),
    getActiveAttrib: () => ({ name: 'a', size: 1, type: 5126 }),
    getUniformBlockIndex: () => 0,
    checkFramebufferStatus: () => 36053,
    getError: () => 0,
    isContextLost: () => false,
  };
  return new Proxy(base, { get: (t, k) => (k in t ? t[k] : () => undefined) });
}

const dom = new JSDOM(html.replace(/<script([^>]*)>[\s\S]*?<\/script>/g, '<script></script>'), {
  runScripts: 'dangerously',
  pretendToBeVisual: true,
  url: 'https://commandman4.github.io/my-ai-game/',
  virtualConsole: vc,
  beforeParse(w) {
    w.HTMLCanvasElement.prototype.getContext = function (type) {
      if (String(type).includes('webgl') || String(type).includes('experimental')) return fakeGL();
      return null;
    };
    w.addEventListener('error', (e) => logs.push('WINDOW.ERROR ' + String((e && e.message) || e).slice(0, 300)));
    w.addEventListener('unhandledrejection', (e) => logs.push('UNHANDLED ' + String(e && e.reason && (e.reason.message || e.reason)).slice(0, 300)));
  },
});

setTimeout(() => {
  for (const code of scripts) {
    try { dom.window.eval(code); }
    catch (e) { logs.push('SCRIPT THREW ' + String((e && e.message) || e).slice(0, 300)); }
  }
}, 50);

setTimeout(() => {
  const joined = logs.join('\n');
  if (/Unable to load shader/i.test(joined)) fail('boot threw a shader-load error:\n' + joined);
  if (/SCRIPT THREW/.test(joined)) fail('bundle script threw at boot:\n' + joined);
  const canvas = dom.window.document.querySelector('canvas');
  if (!canvas) fail('boot never created a canvas — app construction did not start:\n' + (joined || '(no logs)'));
  console.log(`VERIFY_BUNDLE PASS: ${servesCount} inline SERVES markers, glob transformed, boot smoke reached canvas creation`);
  process.exit(0);
}, 8000);
