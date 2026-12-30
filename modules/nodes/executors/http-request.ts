import { publicRequest } from "./public-http";
import { interpolate } from "@/modules/engine/lib/template";

export async function runHttpRequest(config: Record<string, string>, item: Record<string, unknown>) {
    const url = interpolate(config.url ?? "", item);
    const method = config.method ?? "GET";
    const body =
        method !== "GET" && config.body
            ? interpolate(config.body, item)
            : undefined;

    const res = await publicRequest(url, method, body);

    const data = res.status === 204 ? null : await res.json();
    return { ...item, data, status: res.status };
}