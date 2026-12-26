import assert from "node:assert/strict";
import { test } from "node:test";
import { createDemoState } from "../js/demo-data.js";
import { createCloudLedger } from "../js/cloud-ledger.js";

test("a stale cloud save reports a conflict and includes the original dates and amounts", async () => {
  const state = { ...createDemoState(), mode: "private" };
  const client = createCloudLedger({ url: "https://example.supabase.co", publishableKey: "sb_publishable_test" },
    async (url, options) => {
      assert.equal(new URL(url).searchParams.get("revision"), "eq.7");
      assert.equal(options.method, "PATCH");
      assert.equal(options.headers.Authorization, "Bearer owner-session");
      const { revision, payload } = JSON.parse(options.body);
      assert.equal(revision, 8);
      assert.deepEqual(payload.history, state.history);
      return Response.json([]);
    });
  await assert.rejects(client.save("owner-session", 7, state), /其他分頁/);
});

test("first upload requires a private ledger", async () => {
  const client = createCloudLedger({ url: "https://example.supabase.co", publishableKey: "sb_publishable_test" },
    async () => assert.fail("demo data should never be uploaded"));
  await assert.rejects(client.save("owner-session", 0, createDemoState()), /私人帳本/);
});
