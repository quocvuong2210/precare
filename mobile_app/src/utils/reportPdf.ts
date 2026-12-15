import { fromByteArray } from 'base64-js';
import { File, Paths } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { Platform } from 'react-native';

const PDF_MIME_TYPE = 'application/pdf';

export type ReportShareOutcome = 'shared' | 'saved' | 'cancelled';

export type ReportPdf = {
  share: (title: string) => Promise<ReportShareOutcome>;
  dispose: () => void;
};

async function savePdfViaAndroidSaf(pdf: ArrayBuffer, filename: string): Promise<ReportShareOutcome> {
  const { StorageAccessFramework } = LegacyFileSystem;
  let initialUri: string | undefined;
  try {
    initialUri = StorageAccessFramework.getUriForDirectoryInRoot('Download');
  } catch {
    initialUri = undefined;
  }

  const permissions = await StorageAccessFramework.requestDirectoryPermissionsAsync(initialUri);
  if (!permissions.granted) {
    return 'cancelled';
  }

  const baseName = filename.replace(/\.pdf$/i, '');
  const safUri = await StorageAccessFramework.createFileAsync(
    permissions.directoryUri,
    baseName,
    PDF_MIME_TYPE,
  );
  await StorageAccessFramework.writeAsStringAsync(
    safUri,
    fromByteArray(new Uint8Array(pdf)),
    { encoding: 'base64' },
  );
  return 'saved';
}

export function prepareReportPdf(pdf: ArrayBuffer, filename: string): ReportPdf {
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([pdf], { type: PDF_MIME_TYPE }));
    return {
      share: async () => {
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.click();
        return 'saved';
      },
      dispose: () => URL.revokeObjectURL(url),
    };
  }

  let disposed = false;
  let cachedFile: File | null = null;
  let legacyUri: string | null = null;

  const ensureCacheUri = async (): Promise<string> => {
    if (disposed) throw new Error('Report is no longer open');

    try {
      if (!cachedFile) {
        cachedFile = new File(Paths.cache, filename);
      }
      if (!cachedFile.exists) {
        cachedFile.write(new Uint8Array(pdf));
      }
      return cachedFile.uri;
    } catch {
      // Fallback to legacy cacheDirectory API if modern File/Paths fails on this runtime.
      if (!legacyUri) {
        const dir = LegacyFileSystem.cacheDirectory;
        if (!dir) throw new Error('Cache directory is unavailable');
        const targetUri = `${dir}${filename}`;
        await LegacyFileSystem.writeAsStringAsync(
          targetUri,
          fromByteArray(new Uint8Array(pdf)),
          { encoding: 'base64' },
        );
        legacyUri = targetUri;
      }
      return legacyUri;
    }
  };

  return {
    share: async (title) => {
      try {
        if (await isAvailableAsync()) {
          const uri = await ensureCacheUri();
          await shareAsync(uri, { dialogTitle: title, mimeType: PDF_MIME_TYPE, UTI: 'com.adobe.pdf' });
          return 'shared';
        }
      } catch (shareError) {
        if (Platform.OS !== 'android') {
          throw shareError;
        }
        // On Android, fall back to Storage Access Framework so users can save directly to Downloads/Documents.
        return savePdfViaAndroidSaf(pdf, filename);
      }

      if (Platform.OS === 'android') {
        return savePdfViaAndroidSaf(pdf, filename);
      }
      throw new Error('File sharing is unavailable');
    },
    dispose: () => {
      disposed = true;
      try {
        if (cachedFile?.exists) cachedFile.delete();
      } catch {
        // Ignore cache cleanup failures.
      }
      if (legacyUri) {
        void LegacyFileSystem.deleteAsync(legacyUri, { idempotent: true }).catch(() => undefined);
      }
    },
  };
}
