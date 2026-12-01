import { Router } from 'express';
import multer from 'multer';
import { MAX_PDF_BYTES, MAX_WEB_BYTES, WebIntakeRequestSchema, type PdfIntakeResponse, type WebIntakeResponse } from '../../shared/api.js';
import { ApiFailure, route } from '../lib/errors.js';
import { extractArticle } from '../lib/article.js';
import { parsePdf } from '../lib/pdf.js';
import { safeFetch, type SafeFetchOptions } from '../lib/safeFetch.js';

export interface IntakeDeps {
  fetch?: Pick<SafeFetchOptions, 'lookup' | 'dispatcherFor' | 'timeoutMs'>;
}

const HTML_TYPES = ['text/html', 'application/xhtml+xml'];

export function intakeRouter(deps: IntakeDeps = {}): Router {
  const r = Router();

  r.post(
    '/web',
    route(async (req, res) => {
      const body = WebIntakeRequestSchema.safeParse(req.body);
      if (!body.success) throw new ApiFailure('INVALID_INPUT', 'Send JSON with a "url" field.');
      const page = await safeFetch(body.data.url, { maxBytes: MAX_WEB_BYTES, accept: HTML_TYPES, ...deps.fetch });
      const html = new TextDecoder('utf-8', { fatal: false }).decode(page.body);
      const article = extractArticle(html, page.url);
      const out: WebIntakeResponse = { ok: true, url: page.url, ...article };
      res.json(out);
    }),
  );

  // Memory storage only: uploads are never written to disk and are released after parsing.
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PDF_BYTES, files: 1, fields: 4, parts: 6 } });
  r.post(
    '/pdf',
    upload.single('file'),
    route(async (req, res) => {
      const file = req.file;
      if (!file || file.size === 0) throw new ApiFailure('INVALID_INPUT', 'Attach a PDF file in the "file" field.');
      const parsed = await parsePdf(file.buffer);
      const out: PdfIntakeResponse = { ok: true, ...parsed };
      res.json(out);
    }),
  );

  return r;
}
