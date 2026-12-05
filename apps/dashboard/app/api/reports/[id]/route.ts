import { readReport } from "../../../../lib/reports";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const report = await readReport(id);
  if (!report) return Response.json({ error: "not_found" }, { status: 404 });
  return Response.json(report);
}
