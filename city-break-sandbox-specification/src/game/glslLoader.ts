// Dual Vite + Node/tsx raw GLSL source loader for City Break v6.5 /shaders/*.glsl
// In Vite: vite-plugin-singlefile bundles every static `?raw` string inline with 0 external URLs.
// In Node/tsx headless scripts: falls back cleanly via dynamic node:fs read from `/shaders/` if needed.

function loadShaderSource(relPath: string, viteInline?: string): string {
  if (typeof viteInline === 'string' && viteInline.length > 0 && !viteInline.endsWith('.glsl')) {
    return viteInline;
  }
  // Headless Node / tsx fallback (only executed when bundler did not inline ?raw)
  const req = (globalThis as any).process?.getBuiltinModule;
  if (typeof req === 'function') {
    const fs = req('node:fs');
    const path = req('node:path');
    const url = req('node:url');
    const dir = path.dirname(url.fileURLToPath(import.meta.url));
    return fs.readFileSync(path.resolve(dir, '../../shaders', relPath), 'utf8');
  }
  throw new Error(`Unable to load shader ${relPath}`);
}

// Vite replaces `import.meta.glob('../../shaders/**/*.glsl', ...)` at build time with a
// literal object of inlined strings. IMPORTANT: do NOT guard the call behind
// `typeof import.meta.glob === 'function'` — the typeof check itself is NOT rewritten by
// the bundler, evaluates to "undefined" in the browser, and permanently shadows the
// inlined object (v6.6 black-screen root cause). Call it directly and catch: Vite
// rewrites the call syntactically (build + dev), while tsx/Node throws and falls back.
let _viteGlob: Record<string, string> = {};
try {
  _viteGlob =
    (import.meta as any).glob('../../shaders/**/*.glsl', { query: '?raw', import: 'default', eager: true }) || {};
} catch {
  _viteGlob = {}; // headless Node / tsx: use the node:fs fallback above
}

function getGlsl(relPath: string): string {
  const key = `../../shaders/${relPath}`;
  return loadShaderSource(relPath, _viteGlob[key]);
}

export const SHARED_GLSL          = getGlsl('shared.glsl');
export const BRDF_GLSL            = getGlsl('brdf.glsl');
export const HEAT_GLSL            = getGlsl('heat.glsl');
export const FIELD_GLSL           = getGlsl('field.glsl');
export const CONC_GLSL            = getGlsl('conc.glsl');
export const MASN_GLSL            = getGlsl('masn.glsl');
export const STEL_GLSL            = getGlsl('stel.glsl');
export const GLAS_GLSL            = getGlsl('glas.glsl');
export const TMBR_GLSL            = getGlsl('tmbr.glsl');
export const DUST_GLSL            = getGlsl('dust.glsl');
export const EMBR_GLSL            = getGlsl('embr.glsl');
export const DECA_GLSL            = getGlsl('deca.glsl');
export const SKY_GLSL             = getGlsl('sky.glsl');
export const POST_GRADE_GLSL      = getGlsl('post/grade.glsl');
export const POST_BLOOM_UP_GLSL   = getGlsl('post/bloom_up.glsl');
export const POST_BLOOM_DOWN_GLSL = getGlsl('post/bloom_down.glsl');
export const POST_UPSAMPLE_GLSL   = getGlsl('post/upsample.glsl');
