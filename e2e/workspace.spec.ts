import { expect, test } from "@playwright/test";
import { serializeSignedCookie } from "better-call";
import { Client } from "pg";
import { randomUUID } from "node:crypto";
import { fixture } from "./fixture";

test("private pages redirect and both sign-in options render", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/sign-in/);
    for (const provider of ["Google", "GitHub"]) {
        await expect(page.getByText("Continue with " + provider, { exact: true })).toBeVisible();
    }
});

test("API rejects missing sessions, unsigned events and invalid Telegram JSON", async ({ request }) => {
    expect((await request.get("/api/realtime-token")).status()).toBe(401);
    for (const provider of ["telegram", "github"]) {
        expect((await request.post("/api/webhooks/" + provider, { data: {} })).status()).toBe(401);
    }
    expect((await request.post("/api/webhooks/telegram", {
        headers: { "x-telegram-bot-api-secret-token": fixture.TELEGRAM_WEBHOOK_SECRET }, data: "{",
    })).status()).toBe(400);
});

test("canvas persists a manual trigger and rejects expired sessions", async ({ page, baseURL }) => {
    const db = new Client({ connectionString: fixture.DATABASE_URL });
    await db.connect();
    const id = randomUUID();
    try {
        await db.query('INSERT INTO "user" (id,name,email,"updatedAt") VALUES ($1,$2,$3,now())', [id, "Tester", id + "@example.org"]);
        await db.query('INSERT INTO "session" (id,token,"userId","expiresAt","updatedAt") VALUES ($1,$1,$1,$2,now())', [id, new Date(Date.now() + 3600000)]);
        await db.query('INSERT INTO "Workflow" (id,name,"userId","updatedAt") VALUES ($1,$2,$1,now())', [id, "Browser test"]);
        const name = "better-auth.session_token";
        const cookie = await serializeSignedCookie(name, id, fixture.BETTER_AUTH_SECRET);
        await page.context().addCookies([{ name, value: cookie.split(";")[0].slice(name.length + 1), url: baseURL! }]);
        await page.goto("/workflows/" + id);
        await page.getByText("Quick start: Manual Trigger").click({ timeout: 8000 });
        await expect(page.locator(".react-flow__node")).toHaveCount(1);
        await expect.poll(async () => (await db.query('SELECT nodes FROM "Workflow" WHERE id=$1', [id])).rows[0].nodes.length).toBe(1);
        await page.reload();
        await expect(page.locator(".react-flow__node")).toHaveCount(1);
        await page.locator(".react-flow__node").focus();
        await page.keyboard.press("Enter");
        await page.keyboard.press("Delete");
        await expect(page.getByText("Quick start: Manual Trigger")).toBeVisible();
        await expect.poll(async () => (await db.query('SELECT nodes FROM "Workflow" WHERE id=$1', [id])).rows[0].nodes.length).toBe(0);
        await db.query('UPDATE "session" SET "expiresAt"=$2 WHERE id=$1', [id, new Date(0)]);
        await page.goto("/");
        await expect(page).toHaveURL(/sign-in/);
    } finally {
        await db.query('DELETE FROM "user" WHERE id=$1', [id]);
        await db.end();
    }
});

test("PUT dispatches a connected two-node workflow through Inngest", async ({ request }) => {
    const db = new Client({ connectionString: fixture.DATABASE_URL });
    await db.connect();
    const id = randomUUID();
    const nodes = [
        { id: "start", data: { label: "Webhook", nodeType: "webhook-trigger", config: { secret: id } } },
        { id: "map", data: { label: "Map", nodeType: "set-fields", config: { fields: "result: Hello {{name}}" } } },
    ];
    try {
        await db.query('INSERT INTO "user" (id,name,email,"updatedAt") VALUES ($1,$2,$3,now())', [id, "Tester", id + "@example.org"]);
        await db.query('INSERT INTO "Workflow" (id,name,"userId","updatedAt",active,nodes,edges) VALUES ($1,$2,$1,now(),true,$3,$4)',
            [id, "Webhook test", JSON.stringify(nodes), JSON.stringify([{ id: "edge", source: "start", target: "map" }])]);
        const response = await request.put("/api/webhooks/" + id, {
            headers: { "x-webhook-secret": id }, data: { name: "Ada" },
        });
        expect(response.status()).toBe(202);
        const { executionId } = await response.json();
        const execution = async () => (await db.query('SELECT status,data FROM "Execution" WHERE id=$1', [executionId])).rows[0];
        await expect.poll(execution, { timeout: 15000 }).toMatchObject({ status: "SUCCESS", data: { result: "Hello Ada" } });
        const steps = await db.query('SELECT status FROM "ExecutionStep" WHERE "executionId"=$1', [executionId]);
        expect(steps.rows).toEqual([{ status: "SUCCESS" }, { status: "SUCCESS" }]);
    } finally {
        await db.query('DELETE FROM "user" WHERE id=$1', [id]);
        await db.end();
    }
});
