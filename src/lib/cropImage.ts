export interface PixelCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Extracts a cropped region from an image data URL using the Canvas API.
 * Preserves the original image resolution for maximum quality.
 *
 * @param imageSrc  - Full data URL of the source image
 * @param pixelCrop - Pixel coordinates of the crop region (from react-easy-crop)
 * @returns A PNG data URL of the cropped  region
 */
export async function getCroppedImg(
  imageSrc: string,
  pixelCrop: PixelCrop
): Promise<string> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener('load', () => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');

      if (!ctx) {
        reject(new Error('Could not get 2D canvas context'));
        return;
      }

      // Set canvas dimensions to the cropped area size
      canvas.width = pixelCrop.width;
      canvas.height = pixelCrop.height;

      // Draw only the selected region onto the canvas
      ctx.drawImage(
        image,
        pixelCrop.x,      // source x
        pixelCrop.y,      // source y
        pixelCrop.width,  // source width
        pixelCrop.height, // source height
        0,                // dest x
        0,                // dest y
        pixelCrop.width,  // dest width
        pixelCrop.height  // dest height
      );

      resolve(canvas.toDataURL('image/png'));
    });

    image.addEventListener('error', () => {
      reject(new Error('Failed to load image for cropping'));
    });

    image.src = imageSrc;
  });
}
