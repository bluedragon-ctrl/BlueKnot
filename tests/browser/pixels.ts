import type { Page } from '@playwright/test';

/** Reads a row of colours from the visible page, each as [red, green, blue]. */
export async function coloursAt(
  page: Page,
  x: number,
  y: number,
  width: number,
): Promise<number[][]> {
  const png = (await page.screenshot()).toString('base64');
  return page.evaluate(
    async ([data, px, py, count]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('No 2D canvas');
      context.drawImage(image, 0, 0);
      const { data: values } = context.getImageData(px, py, count, 1);
      return Array.from({ length: count }, (_, i) => [...values.slice(i * 4, i * 4 + 3)]);
    },
    [png, x, y, width] as const,
  );
}
