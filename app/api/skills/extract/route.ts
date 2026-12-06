import { after, NextResponse } from "next/server";

export const maxDuration = 900;

import {
  ALLOWED_RESUME_EXTENSIONS,
  convertUploadedResumeToMarkdown,
  getFileExtension,
} from "@/lib/agents/document-parser";
import { DocumentParseError } from "@/lib/agents/errors";
import {
  enqueueResumeExtractionJob,
  enqueueTextExtractionJob,
} from "@/lib/agents/runner";

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10MB

export async function POST(request: Request) {
  try {
    const contentType = request.headers.get("content-type") ?? "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");

      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: "Resume file is required." },
          { status: 400 }
        );
      }

      const ext = getFileExtension(file.name);
      if (!ALLOWED_RESUME_EXTENSIONS.has(ext)) {
        return NextResponse.json(
          {
            error:
              "Unsupported file format. Accepted formats: .pdf, .doc, .docx, .md, .txt.",
          },
          { status: 400 }
        );
      }

      if (file.size === 0 || file.size > MAX_FILE_BYTES) {
        return NextResponse.json(
          { error: "File must be non-empty and under 10 MB." },
          { status: 400 }
        );
      }

      let markdown: string;
      try {
        markdown = await convertUploadedResumeToMarkdown(file);
      } catch (error) {
        if (error instanceof DocumentParseError) {
          return NextResponse.json({ error: error.message }, { status: 400 });
        }
        throw error;
      }

      const job = await enqueueResumeExtractionJob(
        {
          name: file.name,
          mimeType: file.type || "application/octet-stream",
          size: file.size,
          textContent: markdown,
        },
        (task) => after(task)
      );

      return NextResponse.json({ job }, { status: 202 });
    }

    const body = (await request.json()) as { mode?: string; text?: string };
    const text = body.text?.trim() ?? "";

    if (!text) {
      return NextResponse.json(
        { error: "Please enter a skill description or paste your resume text." },
        { status: 400 }
      );
    }

    const job = await enqueueTextExtractionJob(text, (task) => after(task));
    return NextResponse.json({ job }, { status: 202 });
  } catch {
    return NextResponse.json(
      { error: "Unable to queue skill extraction job." },
      { status: 400 }
    );
  }
}
