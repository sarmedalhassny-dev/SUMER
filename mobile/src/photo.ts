import { ImageManipulator, SaveFormat } from "expo-image-manipulator";

/** Shrinks a camera photo to a JPEG of at most `maxWidth` pixels so uploads stay small and fast. */
export async function compressPhoto(uri: string, maxWidth = 1280): Promise<string> {
  const context = ImageManipulator.manipulate(uri);
  context.resize({ width: maxWidth });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: 0.72, format: SaveFormat.JPEG });
  return saved.uri;
}
