import type { PDFParse as PDFParseType } from 'pdf-parse';
import { ApiFailure } from './errors.js';
import { loadPdfParse } from './pdfRuntime.js';

export const PDF_MAGIC = Buffer.from('%PDF-');

/** The header must appear in the first 1024 bytes (PDF 1.7 §7.5.2 tolerance). */
export const looksLikePdf = (buf: Buffer): boolean => buf.subarray(0, 1024).includes(PDF_MAGIC);

export interface ParsedPdf {
  title?: string;
  pageCount: number;
  pages: { page: number; text: string }[];
}

const clean = (s: string) =>
  s
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

export async function parsePdf(buf: Buffer): Promise<ParsedPdf> {
  if (!looksLikePdf(buf)) throw new ApiFailure('UNSUPPORTED_CONTENT_TYPE', 'The file is not a PDF.');
  // Loaded on first use so a missing optional native dependency cannot crash server start-up.
  let PDFParse: typeof PDFParseType;
  try {
    PDFParse = await loadPdfParse();
  } catch {
    throw new ApiFailure('PDF_PARSE_FAILED', 'PDF support is unavailable on this server.');
  }
  const parser = new PDFParse({ data: new Uint8Array(buf) });
  try {
    let result: Awaited<ReturnType<PDFParseType['getText']>>;
    try {
      result = await parser.getText();
    } catch {
      throw new ApiFailure('PDF_PARSE_FAILED');
    }
    const pages = result.pages.map((p) => ({ page: p.num, text: clean(p.text) })).filter((p) => p.text.length > 0);
    if (pages.length === 0) throw new ApiFailure('PDF_NO_TEXT_LAYER');
    let title: string | undefined;
    try {
      const info = await parser.getInfo();
      const t = (info.info as { Title?: unknown } | undefined)?.Title;
      if (typeof t === 'string' && t.trim()) title = t.trim();
    } catch {
      /* metadata is optional */
    }
    return { ...(title ? { title } : {}), pageCount: result.total, pages };
  } finally {
    await parser.destroy();
  }
}
