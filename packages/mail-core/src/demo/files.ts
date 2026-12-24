import type { Attachment } from '../schemas';

function toBase64(text: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}

/** The smallest PDF that opens everywhere: one page with one line of text. */
function pdf(title: string): string {
  const drawing = `BT /F1 18 Tf 72 720 Td (${title.replace(/[()\\]/g, '')}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${drawing.length} >>\nstream\n${drawing}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let file = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = file.length;
    file += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  const size = objects.length + 1;
  return `${file}xref\n0 ${size}\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${file.length}\n%%EOF\n`;
}

const MIME_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  csv: 'text/csv',
  ics: 'text/calendar',
};

export function mimeTypeOf(name: string): string {
  return MIME_TYPES[name.split('.').at(-1)?.toLowerCase() ?? ''] ?? 'application/octet-stream';
}

/** Demo attachments are made on request, so nothing large has to ship with the app. Returns base64. */
export function demoFile({ name, mimeType }: Pick<Attachment, 'name' | 'mimeType'>): string {
  if (mimeType === 'application/pdf') return toBase64(pdf(`${name} (demo file)`));
  if (mimeType === 'text/csv') {
    return toBase64(
      'region,on_time_percent,shipments\nNorth Sea,96.4,18240\nMediterranean,94.9,12110\nGulf,88.1,10950\n',
    );
  }
  if (mimeType === 'text/calendar') {
    return toBase64('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//RelayMail//Demo//EN\r\nEND:VCALENDAR\r\n');
  }
  return toBase64(`${name} is a demo file.\n`);
}
