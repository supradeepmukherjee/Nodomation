// Per-process backstop for accepted deliveries. Use an edge limit across replicas.
const windows = new Map<string, { expires: number; count: number }>();

export function limitDelivery(key: string, now = Date.now()) {
    let entry = windows.get(key);
    if (!entry || entry.expires <= now) {
        if (windows.size >= 10000) {
            for (const [id, window] of windows) {
                if (window.expires <= now) windows.delete(id);
            }
            if (windows.size >= 10000) return retry(60);
        }
        entry = { expires: now + 60000, count: 0 };
        windows.set(key, entry);
    }
    if (++entry.count > 120) return retry(Math.ceil((entry.expires - now) / 1000));
}

function retry(seconds: number) {
    return Response.json({ error: "Too many deliveries" }, {
        status: 429, headers: { "Retry-After": String(seconds) },
    });
}
