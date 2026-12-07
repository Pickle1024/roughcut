export function apiLog(route: string, method: string, status: number, note?: string): void {
  console.log(`[api] ${method} ${route} ${status}${note ? ` ${note}` : ""}`);
}
