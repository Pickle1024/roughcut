import { apiLog } from "@/lib/log";
import { verifyEditor } from "@/lib/auth";
import { findVersionWithProject, serveVersionFile } from "@/lib/version-file";

type RouteProps = {
  params: Promise<{ id: string }>;
};

export async function GET(request: Request, { params }: RouteProps): Promise<Response> {
  const { id } = await params;
  if (!(await verifyEditor(request))) {
    apiLog("/api/versions/:id/file", "GET", 401);
    return new Response("unauthorized", { status: 401 });
  }
  const version = await findVersionWithProject(id);
  if (!version) {
    apiLog("/api/versions/:id/file", "GET", 404);
    return new Response("not found", { status: 404 });
  }
  const response = await serveVersionFile(version, request.headers.get("range"));
  apiLog("/api/versions/:id/file", "GET", response.status, version.deliverable.format.toLowerCase());
  return response;
}
