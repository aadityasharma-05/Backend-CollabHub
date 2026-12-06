import path from 'path';
import pdfParse from 'pdf-parse/lib/pdf-parse.js';
import mammoth from 'mammoth';

export const SUPPORTED_EXTENSIONS = ['.pdf', '.docx', '.txt', '.md', '.csv', '.json'];

const clean = (text = '') => text
    .replace(/\r\n?/g, '\n')
    .replace(/(\w)-\n(\w)/g, '$1$2')      // re-join words hyphenated across lines
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

// Same text layout as pdf-parse's default renderer, but we keep each page separately
// so answers can cite page numbers.
async function extractPdf(buffer) {
    const pages = [];
    const pagerender = async (pageData) => {
        const content = await pageData.getTextContent({ normalizeWhitespace: false, disableCombineTextItems: false });
        let lastY;
        let text = '';
        for (const item of content.items) {
            if (lastY === item.transform[5] || lastY === undefined) {
                text += item.str;
            } else {
                text += '\n' + item.str;
            }
            lastY = item.transform[5];
        }
        pages.push(text);
        return text;
    };
    await pdfParse(buffer, { pagerender });
    return pages.map((text, i) => ({ page: i + 1, text: clean(text) })).filter((p) => p.text);
}

/**
 * Returns [{ page, text }]. `page` is null for formats without pages.
 */
export async function extractText(buffer, filename) {
    const ext = path.extname(filename || '').toLowerCase();
    if (!SUPPORTED_EXTENSIONS.includes(ext)) {
        const err = new Error(`Unsupported file type "${ext || 'unknown'}". Use: ${SUPPORTED_EXTENSIONS.join(', ')}`);
        err.status = 400;
        throw err;
    }

    let pages;
    if (ext === '.pdf') {
        pages = await extractPdf(buffer);
    } else if (ext === '.docx') {
        const { value } = await mammoth.extractRawText({ buffer });
        pages = [{ page: null, text: clean(value) }];
    } else {
        pages = [{ page: null, text: clean(buffer.toString('utf8')) }];
    }

    const total = pages.reduce((n, p) => n + p.text.length, 0);
    if (total < 20) {
        const err = new Error('No readable text found in this file (scanned PDFs need OCR first).');
        err.status = 422;
        throw err;
    }
    return { pages, pageCount: ext === '.pdf' ? pages.length : 0, characters: total };
}
