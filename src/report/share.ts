import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

const A4 = { width: 595, height: 842 };

export async function shareReport(html: string, name: string) {
  const { uri } = await Print.printToFileAsync({ html, ...A4, margins: { top: 0, right: 0, bottom: 0, left: 0 } });
  let shared = uri;
  try {
    const target = new File(Paths.cache, `${name.replace(/[^\w-]+/g, '-')}.pdf`);
    if (target.exists) target.delete();
    new File(uri).moveSync(target);
    shared = target.uri;
  } catch {}
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing isn’t available on this phone.');
  await Sharing.shareAsync(shared, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: name });
}

export async function printReport(html: string) {
  await Print.printAsync({ html, ...A4 });
}
