import EditorProjectView from "./editor-view";

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditorProjectView projectId={id} />;
}
