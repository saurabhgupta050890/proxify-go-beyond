import { type ConvertErrorCode, toMarkdownBytes } from "@firecrawl/anydoc";

import { DocumentParseError } from "@/lib/agents/errors";

export const ALLOWED_RESUME_EXTENSIONS = new Set([
  ".pdf",
  ".doc",
  ".docx",
  ".md",
  ".txt",
]);

const TEXT_EXTENSIONS = new Set([".md", ".txt"]);
const MAX_MARKDOWN_CHARS = 100_000;

export function getFileExtension(filename: string): string {
  const dot = filename.lastIndexOf(".");
  if (dot === -1) return "";
  return filename.slice(dot).toLowerCase();
}

function getAnydocErrorCode(error: unknown): ConvertErrorCode | string | undefined {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

function mapAnydocError(error: unknown): DocumentParseError {
  const code = getAnydocErrorCode(error);
  switch (code) {
    case "needsOcr":
      return new DocumentParseError(
        "This PDF appears to be scanned or image-only with no selectable text. Export a text-based PDF or paste the text directly."
      );
    case "encrypted":
      return new DocumentParseError(
        "This document is password-protected or encrypted. Upload an unlocked copy."
      );
    case "unsupported":
      return new DocumentParseError(
        "Unsupported or corrupted document format. Accepted formats: .pdf, .doc, .docx, .md, .txt."
      );
    case "malformed":
    case "missingPart":
    case "resourceLimit":
      return new DocumentParseError(
        "Could not read the uploaded document structure. Try re-exporting it as .pdf, .docx, or .txt."
      );
    default:
      return new DocumentParseError(
        "Could not convert the uploaded document to Markdown. Try exporting it as .pdf, .docx, or .txt."
      );
  }
}

/**
 * Converts an uploaded resume (.pdf, .doc, .docx, .md, .txt) into clean
 * GitHub-Flavored Markdown locally via @firecrawl/anydoc before passing it to
 * the Gemini skill extraction agent.
 */
export async function convertUploadedResumeToMarkdown(
  file: File
): Promise<string> {
  const ext = getFileExtension(file.name);
  if (!ALLOWED_RESUME_EXTENSIONS.has(ext)) {
    throw new DocumentParseError(
      "Unsupported file format. Accepted formats: .pdf, .doc, .docx, .md, or .txt."
    );
  }

  let markdown: string;

  if (TEXT_EXTENSIONS.has(ext)) {
    markdown = await file.text();
  } else {
    const buffer = Buffer.from(await file.arrayBuffer());
    try {
      markdown = await toMarkdownBytes(buffer, null, { ocr: "reject" });
    } catch (error) {
      throw mapAnydocError(error);
    }
  }

  const trimmed = markdown.trim();
  if (!trimmed) {
    throw new DocumentParseError(
      "No readable text was found in the uploaded file."
    );
  }

  return trimmed.length > MAX_MARKDOWN_CHARS
    ? trimmed.slice(0, MAX_MARKDOWN_CHARS)
    : trimmed;
}
