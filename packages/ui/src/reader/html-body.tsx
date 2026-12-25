import { displayName, isForward, type Message } from '@relaymail/mail-core';
import { useQuery } from '@tanstack/react-query';
import { ImageOff } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useFolders } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { isImage } from '../lib/files';
import { cleanMailHtml, frameDocument } from '../lib/mail-html';
import { updateSettings, useSettings } from '../state/settings';
import { useIsDark } from '../state/theme';
import { MailFrame } from './mail-frame';

const NO_IMAGES: ReadonlyMap<string, string> = new Map();

/** Pictures that came with the message, by content id. Undefined while they load. */
function useInlineImages(message: Message): ReadonlyMap<string, string> | undefined {
  const { engine } = useRuntime();
  const files = message.attachments.filter((file) => file.contentId !== null && isImage(file.mimeType));
  const { data, isError } = useQuery({
    queryKey: ['inline-images', message.id],
    enabled: files.length > 0,
    queryFn: async () => {
      const load = async (file: (typeof files)[number]) => {
        const base64 = await engine.attachment(message, file);
        return [file.contentId ?? '', `data:${file.mimeType};base64,${base64}`] as const;
      };
      return new Map(await Promise.all(files.map(load)));
    },
  });
  return files.length === 0 || isError ? NO_IMAGES : data;
}

export function HtmlBody({ message, html }: { message: Message; html: string }) {
  const isDark = useIsDark();
  const sender = message.from.email.toLowerCase();
  // Anyone can write a trusted address into the From line. The provider moves most of those messages to Spam.
  const isSpam = useFolders().get(message.folderId)?.role === 'spam';
  const isTrusted = useSettings(
    ({ remoteImages, trustedSenders }) => remoteImages === 'show' || trustedSenders.includes(sender),
  );
  const [isAllowed, setIsAllowed] = useState(false);
  const showRemote = isAllowed || (isTrusted && !isSpam);
  const inlineImages = useInlineImages(message);
  const mail = useMemo(
    () =>
      inlineImages &&
      cleanMailHtml(html, { showRemote, inlineImages, isForward: isForward(message.subject) }),
    [html, showRemote, inlineImages, message.subject],
  );
  const source = useMemo(
    () => mail && frameDocument(mail, { dark: isDark, showRemote }),
    [mail, isDark, showRemote],
  );
  if (!mail || !source) return <div aria-busy className="h-40" />;

  const alwaysShow = () =>
    updateSettings({ trustedSenders: [...useSettings.getState().trustedSenders, sender] });
  return (
    <>
      {mail.hasRemote && !showRemote && (
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-muted px-3 py-2 text-xs">
          <ImageOff className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-48 flex-1">
            Pictures are hidden, because loading them tells the sender that you opened this.
          </span>
          <button
            type="button"
            className="font-medium text-link hover:underline"
            onClick={() => setIsAllowed(true)}
          >
            Show pictures
          </button>
          {!isSpam && (
            <button type="button" className="font-medium text-link hover:underline" onClick={alwaysShow}>
              Always show from {message.from.email}
            </button>
          )}
        </div>
      )}
      <MailFrame
        key={source}
        id={message.id}
        title={`Message from ${displayName(message.from)}`}
        source={source}
        className={mail.plain ? undefined : 'rounded-md bg-white'}
      />
    </>
  );
}

/** HTML without a message around it, such as the text under a reply. Nothing is loaded for it. */
export function HtmlPreview({ id, title, html }: { id: string; title: string; html: string }) {
  const isDark = useIsDark();
  const source = useMemo(() => {
    const mail = cleanMailHtml(html, { showRemote: false, inlineImages: NO_IMAGES });
    return frameDocument({ ...mail, plain: true }, { dark: isDark, showRemote: false });
  }, [html, isDark]);
  return <MailFrame key={source} id={id} title={title} source={source} />;
}
