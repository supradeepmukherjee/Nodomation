/** Manual trigger — passes test JSON into the workflow */
export async function runManualTrigger(config: Record<string, string>, item: Record<string, unknown>) {
    if (config.testJson?.trim()) {
        return JSON.parse(config.testJson);
    }
    return item ?? { message: "hello" };
}