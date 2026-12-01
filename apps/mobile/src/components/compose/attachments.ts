export interface StagedAttachment {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  contentBase64: string;
}

/**
 * Total raw attachment bytes per message. Matches the backend's MAX_TOTAL_ATTACHMENT_BYTES
 * (20 MiB); send/draft routes accept 30 MiB bodies to cover base64 inflation.
 */
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

export async function readUriAsBase64(uri: string): Promise<string> {
  const response = await fetch(uri);
  const blob = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.onloadend = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('Could not read the selected file.'));
        return;
      }
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

export interface FileBadge {
  label: string;
  color: string;
}

export function fileBadgeOf(filename: string): FileBadge {
  const dot = filename.lastIndexOf('.');
  const ext = dot >= 0 ? filename.slice(dot + 1).toLowerCase() : '';
  if (ext === 'pdf') return { label: 'PDF', color: '#F4212E' };
  if (['doc', 'docx', 'rtf', 'txt', 'md'].includes(ext)) return { label: ext.toUpperCase().slice(0, 4), color: '#1D9BF0' };
  if (['xls', 'xlsx', 'csv'].includes(ext)) return { label: ext.toUpperCase().slice(0, 4), color: '#00BA7C' };
  if (['ppt', 'pptx', 'key'].includes(ext)) return { label: ext.toUpperCase().slice(0, 4), color: '#FF7A00' };
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic'].includes(ext)) return { label: 'IMG', color: '#71767B' };
  if (['zip', 'rar', '7z', 'gz'].includes(ext)) return { label: 'ZIP', color: '#71767B' };
  return { label: ext ? ext.toUpperCase().slice(0, 4) : 'FILE', color: '#71767B' };
}
