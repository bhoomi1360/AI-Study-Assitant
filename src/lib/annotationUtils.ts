/**
 * annotationUtils.ts
 *
 * Composites annotation canvas drawings on top of the captured screenshot.
 * The annotation canvas lives in display-space (e.g. 400×240px).
 * The screenshot may be much larger (e.g. 1920×1080px).
 *
 * Strategy (Option A — zoom=1 lockout):
 *   1. Load screenshot at native resolution.
 *   2. Draw screenshot onto an off-screen canvas at native size.
 *   3. Scale & blit the annotation canvas on top using drawImage's
 *      destination-rect overload, so strokes are magnified to native res.
 *   4. Export as PNG data URL.
 */
export async function mergeAnnotations(
  screenshotDataUrl: string,
  annotationCanvas: HTMLCanvasElement
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();

    img.onload = () => {
      const nw = img.naturalWidth;
      const nh = img.naturalHeight;

      // Off-screen canvas at full native screenshot resolution
      const offscreen = document.createElement('canvas');
      offscreen.width = nw;
      offscreen.height = nh;

      const ctx = offscreen.getContext('2d');
      if (!ctx) {
        reject(new Error('Could not get 2D canvas context'));
        return;
      }

      // 1. Draw the screenshot at native resolution
      ctx.drawImage(img, 0, 0, nw, nh);

      // 2. Composite annotation strokes scaled from display → native
      if (annotationCanvas.width > 0 && annotationCanvas.height > 0) {
        ctx.drawImage(
          annotationCanvas,
          0, 0, annotationCanvas.width, annotationCanvas.height, // src
          0, 0, nw, nh                                           // dst (scaled up)
        );
      }

      resolve(offscreen.toDataURL('image/png'));
    };

    img.onerror = () => reject(new Error('Failed to load screenshot for compositing'));
    img.src = screenshotDataUrl;
  });
}
