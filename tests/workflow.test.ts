import * as undici from "undici";
import { test, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import { createWorkflowNode } from "@/modules/canvas/lib/create-node";
import { WORKFLOW_TEMPLATES, buildWorkflowTemplate } from "@/modules/workflows/lib/templates";
import { getNode } from "@/modules/nodes/lib";

// tsx uses CommonJS for this package. Install doubles before loading server modules.
// Node runs this file in its own process, isolating the cache and environment.
function stub(path: string, exports: unknown) {
    const id = require.resolve(path);
    const replacement = new Module(id);
    replacement.exports = exports;
    replacement.loaded = true;
    require.cache[id] = replacement;
}

function assertFields(actual: unknown, expected: Record<string, unknown>) {
    assert.ok(actual && typeof actual === "object");
    for (const [key, value] of Object.entries(expected)) {
        assert.deepEqual(Reflect.get(actual, key), value);
    }
}

function queryMock<T>(handler: () => Promise<T>) {
    return mock.fn<(query: unknown) => Promise<T>>(handler);
}

stub("undici", { ...undici, fetch: (url: string, init: RequestInit) => globalThis.fetch(url, init) });

const create = queryMock(async () => ({ id: "run" }));
const update = queryMock(async () => ({}));
const publish = mock.fn<(id: string, event: { status: string }) => Promise<void>>(async () => {});
const send = queryMock(async () => {});
const workflow = {
    findFirst: queryMock(async (): Promise<unknown> => null),
    findMany: queryMock(async () => []),
    updateMany: queryMock(async () => ({})),
    deleteMany: queryMock(async () => ({})),
    create: queryMock(async () => ({ id: "new" })),
};
stub("@/lib/db", { workflow, execution: { create, update }, executionStep: { create, update } });
stub("@/modules/inngest/realtime/publish-node-status", { publishNodeStatus: publish });
stub("@/modules/inngest/client", { inngest: { send } });
stub("@/modules/inngest/events", { workflowTriggered: { create: (data: unknown) => data } });
stub("@/modules/auth/actions", { requireAuth: async () => ({ id: "owner" }) });
stub("@/modules/auth/lib/google-calendar", { getGoogleCalendarAccessToken: async (id: string) => "token-" + id });
stub("next/cache", { revalidatePath: () => {} });
const redirect = mock.fn<(path: string) => void>(() => {});
stub("next/navigation", { redirect });
class Model {
    async invoke(prompt: string) { return { content: "Answer: " + prompt }; }
}
stub("@langchain/openai", { ChatOpenAI: Model });
stub("@langchain/google-genai", { ChatGoogleGenerativeAI: Model });

const loadModule = require;
const { compileWorkflow }: typeof import("@/modules/engine/lib/compile-workflow") = loadModule("@/modules/engine/lib/compile-workflow");
const { runNode }: typeof import("@/modules/nodes/executors") = loadModule("@/modules/nodes/executors");
const actions: typeof import("@/modules/workflows/actions") = loadModule("@/modules/workflows/actions");
const webhook: typeof import("@/app/api/webhooks/[workflowId]/route") = loadModule("@/app/api/webhooks/[workflowId]/route");

beforeEach(() => {
    for (const fn of [create, update, publish, send, redirect, ...Object.values(workflow)]) fn.mock.resetCalls();
    workflow.findFirst.mock.mockImplementation(async () => null);
    globalThis.fetch = async () => { throw new Error("Unexpected network request"); };
    for (const key of ["NOTION_TOKEN", "TELEGRAM_BOT_TOKEN", "GITHUB_TOKEN", "NOTION_PARENT_PAGE_ID"]) delete process.env[key];
});

function node(type: string, config: Record<string, string> = {}) {
    const result = createWorkflowNode(type, { x: 0, y: 0 });
    result.data.config = config;
    return result;
}

for (const template of WORKFLOW_TEMPLATES) {
    test(template.id + " builds a connected, compilable graph with fresh IDs", () => {
        const { nodes, edges } = buildWorkflowTemplate(template.id);
        const ids = new Set(nodes.map(n => n.id));
        assert.equal(ids.size, nodes.length);
        assert.ok(buildWorkflowTemplate(template.id).nodes.every(n => !ids.has(n.id)));
        for (const n of nodes) assert.ok(getNode(n.data.nodeType));
        const triggers = nodes.filter(n => n.data.nodeType.endsWith("-trigger"));
        assert.equal(triggers.length, 1);
        const seen = new Set([triggers[0].id]);
        for (const id of seen) {
            for (const e of edges) if (e.source === id) seen.add(e.target);
        }
        assert.deepEqual(seen, ids);
        compileWorkflow(nodes, edges, "run", "owner");
    });
}

test("unknown templates and graphs without triggers are rejected", () => {
    assert.throws(() => buildWorkflowTemplate("unknown"), /Unknown workflow template/);
    assert.throws(() => compileWorkflow([node("ai")], [], "run", "owner"), /needs a trigger/);
});

for (const [type, input, expected, other] of [
    ["if", "high", "true", "false"], ["if", "low", "false", "true"],
    ["switch", "high", "urgent", "default"], ["switch", "low", "default", "urgent"],
]) {
    test(type + " executes only branch " + expected, async () => {
        const start = node("manual-trigger");
        const route = node(type, { field: "info.priority", value: "high", cases: "bad line\nhigh: urgent" });
        const chosen = node("set-fields", { fields: "result: got: {{info.priority}}\ninvalid\n:skip" });
        const skipped = node("unknown");
        const graph = compileWorkflow([start, route, chosen, skipped], [
            { id: "1", source: start.id, target: route.id },
            { id: "2", source: route.id, sourceHandle: expected, target: chosen.id },
            { id: "3", source: route.id, sourceHandle: other, target: skipped.id },
        ], "run", "owner");
        const info = { priority: input };
        const result = await graph.invoke({ item: { info } });
        assert.deepEqual(result.item, { info, result: "got: " + input });
        assert.deepEqual(Object.keys(result.nodeResults).sort(), [start.id, chosen.id].sort());
        assert.deepEqual(publish.mock.calls.map(c => c.arguments[1].status), ["running", "success", "running", "success", "running", "success"]);
    });
}

test("executor failure marks both step and execution as errors and propagates", async () => {
    const graph = compileWorkflow([node("manual-trigger", { testJson: "{" })], [], "run", "owner");
    await assert.rejects(graph.invoke({ item: {} }), SyntaxError);
    assert.equal(update.mock.callCount(), 2);
    for (const call of update.mock.calls) assert.equal((call.arguments[0] as { data: { status: string } }).data.status, "ERROR");
    assert.equal(publish.mock.calls.at(-1)?.arguments[1].status, "error");
});

for (const type of ["telegram-trigger", "webhook-trigger", "github-trigger", "manual-trigger"]) {
    test(type + " handles examples, malformed JSON and live input", async () => {
        const config = { testJson: '{"id":1}' };
        assertFields(await runNode(type, config, {}), { id: 1 });
        assertFields(await runNode(type, config, { id: 2 }), { id: type === "manual-trigger" ? 1 : 2 });
        await assert.rejects(runNode(type, { testJson: "{" }, {}), SyntaxError);
    });
}

test("GitHub trigger flattens nested issue fields", async () => {
    const input = { repository: { full_name: "org/project" }, sender: { login: "ada" }, issue: { title: "bug", html_url: "link" } };
    assertFields(await runNode("github-trigger", {}, input), { repository: "org/project", sender: "ada", title: "bug", url: "link" });
});

for (const provider of ["openai", "google"]) {
    test(provider + " interpolates prompts and exposes both output names", async () => {
        const result = await runNode("ai", { provider, prompt: "{{question}}" }, { question: "why" });
        assert.deepEqual(result, { question: "why", summary: "Answer: why", response: "Answer: why" });
    });
}

for (const [type, error] of [
    ["telegram-send", /TELEGRAM_BOT_TOKEN/], ["notion-create-page", /NOTION_TOKEN/],
    ["github-create-issue", /GITHUB_TOKEN/], ["google-calendar-event", /workflow owner/],
    ["unknown", /No executor/],
] as const) {
    test(type + " rejects missing prerequisites", async () => {
        await assert.rejects(runNode(type, {}, {}), error);
    });
}

const context = { params: Promise.resolve({ workflowId: "w" }) };
for (const status of [404, 400, 401, 202]) {
    test("webhook POST returns " + status + " and only enqueues accepted requests", async () => {
        const nodes = status === 400 ? [] : [node("webhook-trigger", { secret: "key" })];
        workflow.findFirst.mock.mockImplementation(async () => status === 404 ? null : { nodes });
        const req = new Request("https://example.org", {
            method: "POST", body: '{"id":7}', headers: { "x-webhook-secret": status === 401 ? "wrong" : "key" },
        });
        const response = await webhook.POST(req, context);
        assert.equal(response.status, status);
        assert.deepEqual(workflow.findFirst.mock.calls[0].arguments[0], { where: { id: "w", active: true } });
        assert.equal(create.mock.callCount(), status === 202 ? 1 : 0);
        assert.equal(send.mock.callCount(), status === 202 ? 1 : 0);
        if (status === 202) {
            assert.deepEqual(await response.json(), { executionId: "run" });
            assert.deepEqual(send.mock.calls[0].arguments[0], { executionId: "run", workflowId: "w", trigger: "WEBHOOK", input: { id: 7 } });
        }
    });
}

test("workflow reads and writes are scoped to the authenticated owner", async () => {
    await actions.getWorkflows();
    await actions.getWorkflow("w");
    await actions.renameWorkflow("w", "  ");
    await actions.saveWorkflowGraph("w", [], []);
    await actions.toggleActive("w", false);
    await actions.deleteWorkflow("w");
    assertFields(workflow.findMany.mock.calls[0].arguments[0], { where: { userId: "owner" } });
    const where = { id: "w", userId: "owner" };
    assert.deepEqual(workflow.findFirst.mock.calls[0].arguments[0], { where });
    assert.deepEqual(workflow.deleteMany.mock.calls[0].arguments[0], { where });
    assert.deepEqual(workflow.updateMany.mock.calls.map(c => c.arguments[0]), [
        { where, data: { name: "Untitled workflow" } },
        { where, data: { nodes: [], edges: [] } },
        { where, data: { active: false } },
    ]);
});

test("creating a blank workflow redirects to its editor", async () => {
    await actions.createWorkflow();
    assert.deepEqual(workflow.create.mock.calls[0].arguments[0], { data: { name: "Untitled workflow", userId: "owner", nodes: [], edges: [] } });
    assert.deepEqual(redirect.mock.calls[0].arguments, ["/workflows/new"]);
});

test("manual run rejects inaccessible workflows before enqueueing", async () => {
    await assert.rejects(actions.triggerWorkflow("w"), /Workflow not found/);
    assert.deepEqual(workflow.findFirst.mock.calls[0].arguments[0], { where: { id: "w", userId: "owner" } });
    assert.equal(create.mock.callCount(), 0);
    assert.equal(send.mock.callCount(), 0);
});

function captureRequest(response: object, status = 200) {
    const requests: Request[] = [];
    globalThis.fetch = async (url, init) => {
        requests.push(new Request(url, init));
        return Response.json(response, { status });
    };
    return requests;
}

test("HTTP GET omits the body and preserves non-success JSON responses", async () => {
    const requests = captureRequest({ reason: "missing" }, 404);
    const result = await runNode("http-request", { url: "https://example.org/{{id}}", body: "ignored" }, { id: 7 });
    assert.deepEqual(result, { id: 7, data: { reason: "missing" }, status: 404 });
    assert.equal(requests[0].url, "https://example.org/7");
    assert.equal(requests[0].method, "GET");
    assert.equal(requests[0].body, null);
});

test("HTTP POST interpolates JSON fields", async () => {
    const requests = captureRequest({});
    await runNode("http-request", { method: "POST", url: "https://example.org", body: '{"id":{{id}}}' }, { id: 4 });
    assert.equal(requests[0].headers.get("content-type"), "application/json");
    assert.deepEqual(await requests[0].json(), { id: 4 });
});

test("Telegram replies to the incoming chat and returns the message ID", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "fake";
    const requests = captureRequest({ ok: true, result: { message_id: 9 } });
    const input = { chatId: 123, name: "Ada" };
    const result = await runNode("telegram-send", { message: "Hi {{name}}" }, input);
    assert.deepEqual(await requests[0].json(), { chat_id: "123", text: "Hi Ada" });
    assert.deepEqual(result, { ...input, ok: true, messageId: 9 });
});

test("GitHub creates issues in the interpolated repository", async () => {
    process.env.GITHUB_TOKEN = "fake";
    const requests = captureRequest({ number: 3, html_url: "link", title: "bug" });
    const result = await runNode("github-create-issue", { repo: "org/{{project}}", title: "bug" }, { project: "app" });
    assert.equal(requests[0].url, "https://api.github.com/repos/org/app/issues");
    assert.equal(requests[0].headers.get("authorization"), "Bearer fake");
    assert.deepEqual(await requests[0].json(), { title: "bug", body: "" });
    assert.deepEqual(result, { project: "app", number: 3, title: "bug", url: "link" });
});

for (const size of [0, 2000, 2001]) {
    test("Notion splits " + size + " characters without losing text", async () => {
        process.env.NOTION_TOKEN = "fake";
        process.env.NOTION_PARENT_PAGE_ID = "parent";
        const requests = captureRequest({ id: "page", url: "link" });
        const content = "x".repeat(size);
        const result = await runNode("notion-create-page", { content, title: "a".repeat(2001) }, {});
        const body = await requests[0].json();
        assert.equal(body.parent.page_id, "parent");
        assert.equal(body.properties.title.title[0].text.content.length, 2000);
        assert.equal(body.children.length, Math.ceil(size / 2000));
        let joined = "";
        for (const child of body.children) {
            const text = child.paragraph.rich_text[0].text.content;
            assert.ok(text.length <= 2000);
            joined += text;
        }
        assert.equal(joined, content);
        assert.deepEqual(result, { id: "page", url: "link" });
    });
}

test("Calendar sends dates and uses the workflow owner's token", async () => {
    const requests = captureRequest({ id: "event", htmlLink: "link" });
    const start = "2026-01-01T12:00:00Z";
    const end = "2026-01-01T13:00:00Z";
    const result = await runNode("google-calendar-event", { start, end, title: "{{name}}" }, { name: "Demo" }, { userId: "owner" });
    assert.equal(requests[0].headers.get("authorization"), "Bearer token-owner");
    assert.deepEqual(await requests[0].json(), { summary: "Demo", start: { dateTime: start }, end: { dateTime: end } });
    assert.deepEqual(result, { name: "Demo", id: "event", htmlLink: "link" });
});

for (const type of ["google-calendar-event", "telegram-send", "notion-create-page", "github-create-issue"]) {
    test(type + " surfaces provider errors", async () => {
        process.env.TELEGRAM_BOT_TOKEN = process.env.NOTION_TOKEN = process.env.GITHUB_TOKEN = "fake";
        captureRequest({ message: "denied", description: "denied", error: { message: "denied" } }, 403);
        await assert.rejects(runNode(type, { chatId: "1", parentId: "p", repo: "a/b" }, {}, { userId: "owner" }), /denied/);
    });
}

for (const body of ["{", "", "null", "[]", "42", '{"id":7}']) {
    test("webhook PUT validates " + JSON.stringify(body), async () => {
        workflow.findFirst.mock.mockImplementation(async () => ({ nodes: [node("webhook-trigger")] }));
        const response = await webhook.PUT(new Request("https://example.org", { method: "PUT", body }), context);
        const valid = body.includes("id");
        assert.equal(response.status, valid ? 202 : 400);
        assert.equal(create.mock.callCount(), Number(valid));
        assert.equal(send.mock.callCount(), Number(valid));
    });
}

test("dispatch failure closes the execution", async () => {
    workflow.findFirst.mock.mockImplementation(async () => ({ nodes: [node("webhook-trigger")] }));
    send.mock.mockImplementationOnce(async () => { throw new Error("offline"); });
    await assert.rejects(webhook.POST(new Request("https://example.org", { method: "POST", body: "{}" }), context), /offline/);
    const query = update.mock.calls[0].arguments[0] as { data: { finishedAt: Date } };
    assertFields(query, { where: { id: "run" } });
    assertFields(query.data, { status: "ERROR" });
    assert.ok(query.data.finishedAt instanceof Date);
});

for (const url of ["http://127.1", "http://[::1]", "http://[::ffff:192.168.1.2]", "http://169.254.169.254", "file:///private"]) {
    test("HTTP blocks " + url, async () => {
        await assert.rejects(runNode("http-request", { url }, {}), /public HTTP/);
    });
}
