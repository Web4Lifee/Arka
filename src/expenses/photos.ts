import { Directory, File, Paths } from 'expo-file-system';

// The app folder moves when iOS updates the app, so only the file name is stored.
const folder = () => new Directory(Paths.document, 'receipts');

export function photoUri(name: string): string {
  return new File(folder(), name).uri;
}

export function keepPhoto(uri: string): string | undefined {
  try {
    const dir = folder();
    dir.create({ idempotent: true, intermediates: true });
    const ext = uri.match(/\.(jpe?g|png|heic|webp)$/i)?.[0].toLowerCase() ?? '.jpg';
    const name = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}${ext}`;
    new File(uri).copySync(new File(dir, name));
    return name;
  } catch {
    return undefined;
  }
}

export function dropPhoto(name?: string) {
  if (!name) return;
  try {
    const file = new File(folder(), name);
    if (file.exists) file.delete();
  } catch {}
}

export function dropAllPhotos() {
  try {
    const dir = folder();
    if (dir.exists) dir.delete();
  } catch {}
}
