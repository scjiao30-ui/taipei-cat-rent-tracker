import { parseImportedJson } from "./storage.js";

export function createCloudLedger({ url, publishableKey }, request = fetch) {
  const base = new URL(url);
  if (base.protocol !== "https:" || !base.hostname.endsWith(".supabase.co")
      || !publishableKey.startsWith("sb_publishable_")) {
    throw new Error("請配置 Supabase 專案網址及 publishable key");
  }

  async function call(path, { token, method = "GET", body } = {}) {
    const response = await request(new URL(path, base), {
      method,
      cache: "no-store",
      redirect: "error",
      headers: {
        apikey: publishableKey,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { "Content-Type": "application/json", Prefer: "return=representation" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 401) throw new Error("登入失敗或登入已到期，請重新登入");
    if (response.status === 409) throw new Error("帳本已由其他分頁建立，請重新讀取");
    if (!response.ok) throw new Error(`雲端操作失敗（${response.status}）`);
    return response.json();
  }

  return {
    async signIn(email, password) {
      const { access_token: token } = await call("/auth/v1/token?grant_type=password", {
        method: "POST", body: { email, password },
      });
      if (!token) throw new Error("登入失敗");
      const [membership] = await call("/rest/v1/rent_tracker_access?select=role", { token });
      if (!["owner", "viewer"].includes(membership?.role)) throw new Error("此帳號尚未取得帳本權限");
      return { token, role: membership.role };
    },
    async load(token) {
      const [row] = await call("/rest/v1/rent_tracker_ledger?id=eq.1&select=revision,payload", { token });
      return row ? { revision: row.revision, state: parseImportedJson(JSON.stringify(row.payload)) } : null;
    },
    async save(token, revision, state) {
      const payload = parseImportedJson(JSON.stringify(state));
      if (payload.mode !== "private") throw new Error("請先匯入私人帳本");
      const [row] = await call(revision
        ? `/rest/v1/rent_tracker_ledger?id=eq.1&revision=eq.${revision}&select=revision`
        : "/rest/v1/rent_tracker_ledger?select=revision", {
        token, method: revision ? "PATCH" : "POST",
        body: { ...(revision ? {} : { id: 1 }), revision: revision + 1, payload },
      });
      if (!row) throw new Error("帳本已由其他分頁更新。請先匯出草稿，再重新登入讀取最新版本");
      return row.revision;
    },
  };
}
