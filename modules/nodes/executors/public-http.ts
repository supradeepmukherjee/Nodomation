import { lookup } from "node:dns";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import { Agent, fetch } from "undici";

function isPublic(address: string) {
    return ipaddr.process(address).range() === "unicast";
}

// Validate the actual connection address, including after DNS changes.
const dispatcher = new Agent({
    maxResponseSize: 5 * 1024 * 1024,
    connect: {
        lookup(host, options, callback) {
            lookup(host, { ...options, all: true }, (error, addresses) => {
                if (error) return callback(error, "", 0);
                const allowed = addresses.filter(({ address }) => isPublic(address));
                if (!allowed.length) return callback(new Error("Private destination blocked"), "", 0);
                if (options.all) return callback(null, allowed);
                callback(null, allowed[0].address, allowed[0].family);
            });
        },
    },
});

export function publicRequest(url: string, method: string, body?: string) {
    const target = new URL(url);
    const host = target.hostname.replace(/^\[|\]$/g, "");
    if (!["http:", "https:"].includes(target.protocol) || target.username || target.password ||
        (isIP(host) && !isPublic(host))) {
        throw new Error("Expected a public HTTP or HTTPS destination");
    }
    return fetch(target.href, {
        dispatcher, method, body,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        redirect: "error",
        signal: AbortSignal.timeout(15000),
    });
}
