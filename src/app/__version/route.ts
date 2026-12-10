import { NextResponse } from "next/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET() {
  let sha = "";
  try {
    const metadata = JSON.parse(readFileSync(join(process.cwd(), ".deploy.json"), "utf8"));
    if (typeof metadata.sha === "string" && /^[0-9a-f]{40}$/.test(metadata.sha)) {
      sha = metadata.sha;
    }
  } catch {
    // A missing release marker fails closed with an empty SHA.
  }
  return NextResponse.json(
    { sha },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
        Pragma: "no-cache",
      },
    },
  );
}
