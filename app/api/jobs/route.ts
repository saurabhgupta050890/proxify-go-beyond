import { connection, NextResponse } from "next/server";

import { getJobs } from "@/lib/store";

export async function GET() {
  await connection();
  const jobs = await getJobs();
  return NextResponse.json({ jobs });
}
