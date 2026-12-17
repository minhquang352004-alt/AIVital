import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "../../auth/_auth";
import { listMeasurements } from "../_store";

export async function GET(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  const url = new URL(request.url);
  const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("page_size") ?? 20) || 20));
  const from = url.searchParams.get("from") || undefined;
  const to = url.searchParams.get("to") || undefined;
  const items = await listMeasurements(user.id, { limit: pageSize + 1, offset: (page - 1) * pageSize, from, to });
  const hasNext = items.length > pageSize;
  const visible = hasNext ? items.slice(0, pageSize) : items;
  return NextResponse.json({ items: visible, page, page_size: pageSize, total: visible.length + (page - 1) * pageSize + (hasNext ? 1 : 0), has_next: hasNext });
}
