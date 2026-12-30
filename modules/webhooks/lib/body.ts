export function parseObject(raw: string): Record<string, unknown> | null {
    try {
        const value = JSON.parse(raw);
        return value && typeof value === "object" && !Array.isArray(value) ? value : null;
    } catch {
        return null;
    }
}

export function invalidBody() {
    return Response.json({ error: "Expected a JSON object" }, { status: 400 });
}
