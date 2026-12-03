/**
 * File type icon, size and date formatting for the Files tab.
 */

import React from 'react';
import { View } from 'react-native';
import type { FileItem, FileKind } from '../../lib/api-files';
import { IconArchive, IconFile, IconFileText, IconImage, IconSheet, IconSlides } from '../calendar/icons';
import { MONTHS, isSameDay } from '../calendar/dates';

const KIND_COLOR: Record<FileKind, string> = {
  image: '#8764B8',
  pdf: '#C50F1F',
  document: '#0F6CBD',
  spreadsheet: '#107C10',
  presentation: '#D83B01',
  archive: '#69797E',
  other: '#69797E',
};

export function FileTypeIcon(props: { kind: FileKind; size?: number }): React.ReactElement {
  const size = props.size ?? 40;
  const color = KIND_COLOR[props.kind] ?? KIND_COLOR.other;
  const Icon =
    props.kind === 'image'
      ? IconImage
      : props.kind === 'pdf' || props.kind === 'document'
        ? IconFileText
        : props.kind === 'spreadsheet'
          ? IconSheet
          : props.kind === 'presentation'
            ? IconSlides
            : props.kind === 'archive'
              ? IconArchive
              : IconFile;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: 8,
        backgroundColor: `${color}22`,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon size={Math.round(size * 0.5)} color={color} />
    </View>
  );
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function formatFileDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  if (isSameDay(d, now)) {
    const h = d.getHours();
    return `${h % 12 === 0 ? 12 : h % 12}:${String(d.getMinutes()).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
  }
  const month = MONTHS[d.getMonth()]!.slice(0, 3);
  return d.getFullYear() === now.getFullYear() ? `${month} ${d.getDate()}` : `${month} ${d.getDate()}, ${d.getFullYear()}`;
}

export function senderLabel(file: FileItem): string {
  if (file.direction === 'sent') return 'You';
  return file.from?.name || file.from?.address || 'Unknown sender';
}
