// Client-side Google Drive API & Google Picker helper (uses in-memory OAuth access token only)

export interface GoogleDriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
  iconLink?: string;
}

interface GooglePickerDocument {
  id: string;
  name: string;
  mimeType: string;
  url?: string;
  sizeBytes?: number;
}

interface GooglePickerResponse {
  action: string;
  docs?: GooglePickerDocument[];
}

declare global {
  interface Window {
    gapi?: {
      load: (apiName: string, callback: () => void) => void;
    };
    google?: {
      picker?: {
        PickerBuilder: new () => {
          addView: (view: unknown) => unknown;
          setOAuthToken: (token: string) => unknown;
          setCallback: (cb: (data: GooglePickerResponse) => void) => unknown;
          setOrigin: (origin: string) => unknown;
          build: () => { setVisible: (visible: boolean) => void };
        };
        ViewId: {
          DOCS: unknown;
          FOLDERS: unknown;
          DOCUMENTS: unknown;
        };
        Action: {
          PICKED: string;
          CANCEL: string;
        };
      };
    };
  }
}

let pickerScriptPromise: Promise<void> | null = null;

function ensureGooglePickerLoaded(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('Browser required.'));
  if (window.google?.picker) return Promise.resolve();
  if (!pickerScriptPromise) {
    pickerScriptPromise = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(
        'script[src="https://apis.google.com/js/api.js"]'
      );
      const onLoaded = () => {
        if (!window.gapi) {
          reject(new Error('Google API script loaded without window.gapi.'));
          return;
        }
        window.gapi.load('picker', () => {
          if (window.google?.picker) {
            resolve();
          } else {
            reject(new Error('Google Picker module did not initialize.'));
          }
        });
      };

      if (existing) {
        if (window.gapi) {
          onLoaded();
        } else {
          existing.addEventListener('load', onLoaded, { once: true });
          existing.addEventListener('error', () => reject(new Error('Failed to load Google Picker script.')), {
            once: true,
          });
        }
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://apis.google.com/js/api.js';
      script.async = true;
      script.defer = true;
      script.onload = onLoaded;
      script.onerror = () => reject(new Error('Failed to load Google API script.'));
      document.head.appendChild(script);
    });
  }
  return pickerScriptPromise;
}

/**
 * Open the official Google Picker widget using the in-memory OAuth access token.
 * Uses ancestorOrigins for iframe compatibility and NO developer key.
 */
export async function openGoogleDrivePicker(
  accessToken: string
): Promise<GoogleDriveFileItem | null> {
  await ensureGooglePickerLoaded();
  const pickerApi = window.google?.picker;
  if (!pickerApi) {
    throw new Error('Google Picker is unavailable.');
  }

  return new Promise<GoogleDriveFileItem | null>((resolve) => {
    const pickerOrigin =
      window.location.ancestorOrigins && window.location.ancestorOrigins.length > 0
        ? window.location.ancestorOrigins[window.location.ancestorOrigins.length - 1]
        : window.location.origin;

    const builder = new pickerApi.PickerBuilder();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const picker = (builder as any)
      .addView(pickerApi.ViewId.DOCS)
      .setOAuthToken(accessToken)
      .setOrigin(pickerOrigin)
      .setCallback((data: GooglePickerResponse) => {
        if (data.action === pickerApi.Action.PICKED && data.docs && data.docs.length > 0) {
          const picked = data.docs[0];
          resolve({
            id: picked.id,
            name: picked.name,
            mimeType: picked.mimeType,
            size: picked.sizeBytes ? String(picked.sizeBytes) : undefined,
            webViewLink: picked.url,
          });
        } else if (data.action === pickerApi.Action.CANCEL) {
          resolve(null);
        }
      })
      .build();

    picker.setVisible(true);
  });
}

export async function listGoogleDriveFiles(
  accessToken: string,
  searchQuery = ''
): Promise<GoogleDriveFileItem[]> {
  const qParts = ['trashed = false'];
  if (searchQuery.trim()) {
    const escaped = searchQuery.trim().replace(/'/g, "\\'");
    qParts.push(`name contains '${escaped}'`);
  }
  const url = new URL('https://www.googleapis.com/drive/v3/files');
  url.searchParams.set('pageSize', '25');
  url.searchParams.set('orderBy', 'modifiedTime desc');
  url.searchParams.set('q', qParts.join(' and '));
  url.searchParams.set('fields', 'files(id,name,mimeType,size,modifiedTime,webViewLink,iconLink)');

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = (await res.json().catch(() => ({}))) as {
    files?: GoogleDriveFileItem[];
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(data.error?.message || `Google Drive request failed (${res.status}).`);
  }
  return data.files || [];
}

export async function downloadGoogleDriveTextFile(
  accessToken: string,
  file: GoogleDriveFileItem
): Promise<string> {
  // Google Docs/Slides/Sheets require export endpoint; standard files use alt=media
  let url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`;
  if (file.mimeType === 'application/vnd.google-apps.document') {
    url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}/export?mimeType=text/plain`;
  } else if (file.mimeType === 'application/vnd.google-apps.spreadsheet') {
    url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}/export?mimeType=text/csv`;
  } else if (file.mimeType === 'application/vnd.google-apps.presentation') {
    url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}/export?mimeType=text/plain`;
  }

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Could not download "${file.name}" from Google Drive (${res.status}).`);
  }
  return await res.text();
}

export async function uploadTextFileToGoogleDrive(
  accessToken: string,
  filename: string,
  content: string,
  mimeType = 'text/plain'
): Promise<GoogleDriveFileItem> {
  const boundary = `linuxvm_${Date.now().toString(36)}`;
  const metadata = JSON.stringify({ name: filename, mimeType });
  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${boundary}`,
    `Content-Type: ${mimeType}`,
    '',
    content,
    `--${boundary}--`,
  ].join('\r\n');

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );
  const data = (await res.json().catch(() => ({}))) as GoogleDriveFileItem & {
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(data.error?.message || `Failed to save "${filename}" to Google Drive.`);
  }
  return data;
}

export async function deleteGoogleDriveFile(
  accessToken: string,
  fileId: string
): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok && res.status !== 204) {
    throw new Error(`Failed to delete file from Google Drive (${res.status}).`);
  }
}
