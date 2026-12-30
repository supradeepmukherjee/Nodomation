import { limitDelivery } from "@/modules/webhooks/lib/rate-limit";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { interpolate } from "@/modules/engine/lib/template";
import { parseGithubEvent, verifyGithubSignature } from "@/modules/webhooks/lib/github";
import { parseTelegramUpdate, verifyTelegramSecret } from "@/modules/webhooks/lib/telegram";
import { getWebhookBaseUrl, isPublicWebhookUrl } from "@/modules/webhooks/lib/public-url";
import { hasGoogleCalendarScope, GOOGLE_CALENDAR_EVENTS_SCOPE, GOOGLE_CALENDAR_FULL_SCOPE } from "@/modules/auth/lib/google-scopes";
import { parseWorkflowGraph } from "@/modules/canvas/lib/parse-graph";
import { createWorkflowNode } from "@/modules/canvas/lib/create-node";
import { applyEdgeExecutionOverlay, applyNodeExecutionOverlay, mergeExecutionOverlay } from "@/modules/canvas/lib/execution-overlay";

for (const [template, expected] of [
    ["{{ a.0 }}:{{a.1}}", "false:0"],
    ["{{missing}}/{{empty.x}}/{{a.1.x}}", "//"],
    ["{{name}} {{name}}", "Ada Ada"],
    ["plain text", "plain text"],
]) {
    test("interpolate " + template, () => {
        assert.equal(interpolate(template, { a: [false, 0], empty: null, name: "Ada" }), expected);
    });
}

test("GitHub checks the original body and rejects missing or malformed signatures", () => {
    process.env.GITHUB_WEBHOOK_SECRET = "test";
    const sig = "sha256=" + createHmac("sha256", "test").update("{}").digest("hex");
    assert.ok(verifyGithubSignature("{}", sig));
    assert.ok(!verifyGithubSignature("{} ", sig));
    for (const bad of [null, "sha1=abc", "sha256=abc"]) assert.ok(!verifyGithubSignature("{}", bad));
});

test("GitHub event header takes precedence with a payload fallback", () => {
    const body = '{"event":"push","id":1}';
    assert.deepEqual(parseGithubEvent(body, "issues"), { event: "issues", id: 1 });
    assert.equal(parseGithubEvent(body, "").event, "push");
    assert.throws(() => parseGithubEvent("{", ""), SyntaxError);
});

for (const key of ["message", "edited_message", "channel_post"]) {
    test("Telegram normalizes " + key, () => {
        const raw = { [key]: { caption: "hello", chat: { id: -42 }, from: { username: "ada" } } };
        assert.deepEqual(parseTelegramUpdate(raw), {
            ignore: false, message: "hello", text: "hello", chatId: "-42", from: "ada", raw,
        });
    });
}

test("Telegram ignores bots and unsupported updates", () => {
    assert.ok(parseTelegramUpdate({}).ignore);
    assert.ok(parseTelegramUpdate({ message: { from: { is_bot: true } } }).ignore);
});

test("Telegram accepts callback data without a message", () => {
    const result = parseTelegramUpdate({ callback_query: { data: "yes", from: { first_name: "Ada" } } });
    assert.equal(result.text, "yes");
    assert.equal(result.from, "Ada");
});

test("Telegram requires the configured secret header", () => {
    process.env.TELEGRAM_WEBHOOK_SECRET = "test";
    for (const token of ["test", "wrong", ""]) {
        const headers = { "x-telegram-bot-api-secret-token": token };
        assert.equal(verifyTelegramSecret(new Request("https://example.org", { headers })), token === "test");
    }
});

test("explicit webhook URL overrides auth and app URLs", () => {
    process.env.WEBHOOK_BASE_URL = " https://example.org/ ";
    process.env.BETTER_AUTH_URL = "https://auth.example.org";
    process.env.NEXT_PUBLIC_APP_URL = "https://app.example.org";
    assert.equal(getWebhookBaseUrl(), "https://example.org");
    delete process.env.WEBHOOK_BASE_URL;
    assert.equal(getWebhookBaseUrl(), process.env.BETTER_AUTH_URL);
    delete process.env.BETTER_AUTH_URL;
    assert.equal(getWebhookBaseUrl(), process.env.NEXT_PUBLIC_APP_URL);
});

for (const url of ["", "bad", "http://example.org", "https://localhost", "https://127.0.0.1", "https://example.org"]) {
    test("webhook URL eligibility " + JSON.stringify(url), () => {
        assert.equal(isPublicWebhookUrl(url), url === "https://example.org");
    });
}

test("Calendar scopes require an exact token", () => {
    assert.ok(hasGoogleCalendarScope("email," + GOOGLE_CALENDAR_FULL_SCOPE));
    assert.ok(hasGoogleCalendarScope("openid " + GOOGLE_CALENDAR_EVENTS_SCOPE));
    assert.ok(!hasGoogleCalendarScope(GOOGLE_CALENDAR_EVENTS_SCOPE + ".readonly"));
    assert.ok(!hasGoogleCalendarScope(null));
});

test("graph parsing handles absent arrays and legacy edge types", () => {
    assert.deepEqual(parseWorkflowGraph(null, {}), { nodes: [], edges: [] });
    const edges = [{ id: "a" }, { id: "b", type: "custom" }];
    assert.deepEqual(parseWorkflowGraph([], edges).edges.map(e => e.type), ["workflow", "custom"]);
    assert.ok(!("type" in edges[0]));
});

test("stale updates cannot regress terminal states unless latest mode is requested", () => {
    const current = { a: { status: "success" }, b: { status: "error" } } as const;
    const patch = { a: { status: "pending" }, b: { status: "running" } } as const;
    assert.deepEqual(mergeExecutionOverlay(current, patch), current);
    assert.deepEqual(mergeExecutionOverlay(current, patch, "latest"), patch);
    assert.equal(current.a.status, "success");
});

test("node overlay marks pending work and clears old errors after reset", () => {
    const node = createWorkflowNode("ai", { x: 0, y: 0 });
    assert.equal(node.data.config.provider, "openai");
    assert.equal(applyNodeExecutionOverlay([node], {}, false)[0], node);
    assert.equal(applyNodeExecutionOverlay([node], {}, true)[0].data.status, "pending");
    const failed = applyNodeExecutionOverlay([node], { [node.id]: { status: "error", errorMessage: "failed" } }, true);
    assert.equal(failed[0].data.errorMessage, "failed");
    assert.deepEqual(applyNodeExecutionOverlay(failed, {}, false)[0].data.errorMessage, undefined);
});

test("edge animation follows the source and preserves unrelated styles", () => {
    const edge = { id: "e", source: "a", target: "b", style: { opacity: 0.5 } };
    const [live] = applyEdgeExecutionOverlay([edge], { a: { status: "running" } }, true);
    assert.ok(live.animated);
    assert.equal(live.style?.opacity, 0.5);
    assert.equal(applyEdgeExecutionOverlay([edge], { b: { status: "running" } }, true)[0].animated, false);
});

test("webhook verification fails closed without secrets", () => {
    delete process.env.GITHUB_WEBHOOK_SECRET;
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    assert.equal(verifyGithubSignature("{}", null), false);
    assert.equal(verifyTelegramSecret(new Request("https://example.org")), false);
});

test("delivery limits expire and are scoped per endpoint", () => {
    for (let i = 0; i < 120; i++) assert.equal(limitDelivery("a", 0), undefined);
    assert.equal(limitDelivery("a", 1)?.status, 429);
    assert.equal(limitDelivery("b", 1), undefined);
    assert.equal(limitDelivery("a", 60000), undefined);
});
