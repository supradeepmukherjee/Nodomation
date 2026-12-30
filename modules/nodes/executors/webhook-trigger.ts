/** Webhook trigger — live POST body on Execution.data; testJson for Run */
export async function runWebhookTrigger(config: Record<string, string>, item: Record<string, unknown>) {
    const empty = !item || Object.keys(item).length === 0;
    if (empty && config.testJson?.trim()) {
        return JSON.parse(config.testJson);
    }
    return item ?? {};
}