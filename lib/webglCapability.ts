let cachedSoftwareWebGL: boolean | null = null;

/**
 * Probes WebGL2 once per browser session to detect software rasterizers (SwiftShader, llvmpipe, etc.)
 * without leaking throwaway WebGL contexts on every 3D viewport mount.
 */
export function isSoftwareWebGL(): boolean {
  if (cachedSoftwareWebGL !== null) {
    return cachedSoftwareWebGL;
  }
  if (typeof document === 'undefined') {
    cachedSoftwareWebGL = true;
    return cachedSoftwareWebGL;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) {
      cachedSoftwareWebGL = true;
      return cachedSoftwareWebGL;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedSoftwareWebGL = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return cachedSoftwareWebGL;
  } catch {
    cachedSoftwareWebGL = true;
    return cachedSoftwareWebGL;
  }
}
