import { defineConfig } from "@playwright/test";
import { fixture } from "./e2e/fixture";

export default defineConfig({
    testDir: "./e2e",
    workers: 1,
    use: { baseURL: fixture.BETTER_AUTH_URL, channel: process.env.PLAYWRIGHT_CHANNEL },
    webServer: [{
        command: "npm run start -- -H 127.0.0.1 -p 3198",
        url: fixture.BETTER_AUTH_URL + "/sign-in",
        env: fixture,
    }, {
        command: "inngest dev --host 127.0.0.1 --port 18288 --no-discovery --poll-interval 1 -u " + fixture.BETTER_AUTH_URL + "/api/inngest",
        url: fixture.INNGEST_BASE_URL + "/health",
        stdout: "ignore",
        stderr: "ignore",
    }],
});
