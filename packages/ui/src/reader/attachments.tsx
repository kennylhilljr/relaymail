import type { Attachment, Message } from '@relaymail/mail-core';
import { Download, File, FileImage, FileSpreadsheet, FileText, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import { useRuntime } from '../app/runtime-context';
import { base64ToBlob } from '../lib/files';
import { formatSize } from '../lib/format';

export function fileIcon({ name, mimeType }: Pick<Attachment, 'name' | 'mimeType'>): LucideIcon {
  if (mimeType.startsWith('image/')) return FileImage;
  if (/\.(?:xlsx?|csv|numbers|ods)$/i.test(name)) return FileSpreadsheet;
  if (/\.(?:pdf|docx?|pages|txt|md|odt)$/i.test(name)) return FileText;
  return File;
}

/** The files of a message. Pictures that already show in its text are left out. */
export function Attachments({ message }: { message: Message }) {
  const { engine, platform } = useRuntime();
  const files = message.attachments.filter(
    ({ contentId }) => contentId === null || !message.html?.includes(`cid:${contentId}`),
  );
  if (files.length === 0) return null;

  const save = async (file: Attachment) => {
    try {
      const base64 = await engine.attachment(message, file);
      await platform.saveFile(file.name, base64ToBlob(base64, file.mimeType));
      // Browsers show their own downloads.
      if (platform.kind === 'macos') toast.success(`${file.name} is in your Downloads folder`);
    } catch (error) {
      toast.error(`${file.name} could not be saved. ${error instanceof Error ? error.message : ''}`);
    }
  };
  return (
    <ul aria-label="Attachments" className="mt-4 flex flex-wrap gap-2">
      {files.map((file) => {
        const Icon = fileIcon(file);
        return (
          <li key={file.id} className="min-w-0">
            <button
              type="button"
              onClick={() => void save(file)}
              className="group flex h-10 max-w-72 items-center gap-2.5 rounded-lg border bg-card px-3 text-left hover:bg-accent"
            >
              <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 truncate font-medium">{file.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{formatSize(file.size)}</span>
              <Download
                className="size-3.5 shrink-0 text-muted-foreground group-hover:text-foreground"
                aria-label="Download"
              />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
