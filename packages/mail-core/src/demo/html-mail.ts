/** Table layouts with inline styles, the way real newsletters and receipts are built. */

const shell = (rows: string, background: string, font: string) =>
  `<!doctype html><html><head><style>a { color: inherit; }</style></head><body style="margin:0;background:${background}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;color:#222222;font-family:${font};border-radius:8px">${rows}</table>
</td></tr></table></body></html>`;

const row = (content: string, style = '') =>
  `<tr><td style="padding:12px 32px;${style}">${content}</td></tr>`;

export interface Newsletter {
  name: string;
  accent: string;
  image: { src: string; alt: string };
  intro: string;
  stories: readonly { title: string; text: string }[];
}

export function newsletterHtml({ name, accent, image, intro, stories }: Newsletter): string {
  return shell(
    [
      row(`<h1 style="margin:16px 0 0;font-size:28px;color:${accent}">${name}</h1>`),
      row(
        `<img src="${image.src}" alt="${image.alt}" width="536" style="width:100%;height:auto;border-radius:6px">`,
      ),
      row(`<p style="font-size:16px;line-height:1.6">${intro}</p>`),
      ...stories.map(({ title, text }) =>
        row(
          `<h2 style="margin:0 0 6px;font-size:19px">${title}</h2><p style="margin:0;font-size:15px;line-height:1.6">${text}</p>`,
          'border-top:1px solid #e6e2da;',
        ),
      ),
      row(
        `<p style="font-size:12px;color:#777777">You get this because you signed up at ${name}. <a href="https://example.com/unsubscribe">Unsubscribe</a></p><img src="https://track.example/open.gif" width="1" height="1" alt="">`,
      ),
    ].join(''),
    '#f3f1ec',
    'Georgia,serif',
  );
}

export interface Receipt {
  title: string;
  intro: string;
  lines: readonly (readonly [label: string, value: string])[];
  total: string;
}

export function receiptHtml({ title, intro, lines, total }: Receipt): string {
  const line = (label: string, value: string, bold = '') =>
    `<tr><td style="padding:8px 0;border-top:1px solid #eeeeee;${bold}">${label}</td><td align="right" style="padding:8px 0;border-top:1px solid #eeeeee;${bold}">${value}</td></tr>`;
  return shell(
    [
      row(
        `<h1 style="margin:16px 0 0;font-size:22px">${title}</h1><p style="font-size:14px;line-height:1.6">${intro}</p>`,
      ),
      row(
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px">${lines
          .map(([label, value]) => line(label, value))
          .join('')}${line('Total', total, 'font-weight:bold;')}</table>`,
        'padding-bottom:28px;',
      ),
    ].join(''),
    '#f6f7f9',
    'Helvetica,Arial,sans-serif',
  );
}
