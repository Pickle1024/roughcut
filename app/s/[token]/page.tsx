import ClientShareView from "./client-view";

export default async function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <ClientShareView token={token} />;
}
