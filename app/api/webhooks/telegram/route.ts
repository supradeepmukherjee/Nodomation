import { limitDelivery } from "@/modules/webhooks/lib/rate-limit";
import { invalidBody, parseObject } from "@/modules/webhooks/lib/body";
import {
    findActiveWorkflowsByTrigger,
    startActiveTriggerWorkflows,
} from "@/modules/webhooks/lib/dispatch";
import {
    parseTelegramUpdate,
    verifyTelegramSecret,
} from "@/modules/webhooks/lib/telegram";
import { getWebhookBaseUrl, isPublicWebhookUrl } from "@/modules/webhooks/lib/public-url";

export async function GET() {
    const active = await findActiveWorkflowsByTrigger("telegram-trigger");
    const baseUrl = getWebhookBaseUrl();
    const registeredUrl = isPublicWebhookUrl(baseUrl) ? baseUrl + "/api/webhooks/telegram" : null;
    return Response.json({
        ok: true,
        listening: active.length > 0,
        activeWorkflows: active.length,
        registeredUrl,
    });
}

export async function POST(request: Request) {
    if (!verifyTelegramSecret(request)) {
        return Response.json({ error: "Invalid Telegram secret" }, { status: 401 });
    }

    const update = parseObject(await request.text());
    if (!update) return invalidBody();
    const payload = parseTelegramUpdate(update);

    if (payload.ignore) {
        return Response.json({ ok: true, ignored: true }, { status: 200 });
    }

    const limited = limitDelivery("telegram");
    if (limited) return limited;
    const started = await startActiveTriggerWorkflows("telegram-trigger", "TELEGRAM", {
        message: payload.message,
        text: payload.text,
        chatId: payload.chatId,
        from: payload.from,
        raw: payload.raw,
    });

    return Response.json(
        { ok: true, started: started.executionIds.length, ...started },
        { status: 200 },
    );
}