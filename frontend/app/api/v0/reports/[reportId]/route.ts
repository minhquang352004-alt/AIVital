import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "../../../auth/_auth";
import { getHealthReport } from "../../_store";

type Context = { params: Promise<{ reportId: string }> };

export async function GET(_request: Request, context: Context) {
  const { reportId } = await context.params;
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  const report = await getHealthReport(user.id, reportId);
  if (!report) return NextResponse.json({ error: { code: "REPORT_NOT_FOUND", message: "Report was not found" } }, { status: 404 });
  return NextResponse.json({ report });
}
