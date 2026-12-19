import { describe, expect, test } from "bun:test"
import { VercelTokenPassAuthPlugin, _test } from "./index.mjs"

describe("parseCreditsResponse", () => {
  test("parses $5 Token Pass with 5-hour window, monthly allowance, and AI Gateway balance", () => {
    const out = _test.parseCreditsResponse({
      balance: "38.57",
      total_used: "4.50",
      token_pass: {
        granted: "5",
        remaining: "3.75",
        resets_at: "2027-01-01T00:00:00.000Z",
        window: {
          limit: "1",
          used: "0.25",
          started_at: "2026-12-19T05:00:00.000Z",
          resets_at: "2026-12-19T10:00:00.000Z",
        },
      },
    })

    expect(out.plan).toBe("Token Pass")
    expect(out.signIn).toBe("renewed")
    expect(out.until).toBe("2027-01-01T00:00:00.000Z")
    expect(out.windows).toHaveLength(3)

    expect(out.windows[0]).toEqual({
      name: "5 hours",
      used: 25,
      span: 5 * 3600,
      display: "$0.25 / $1.00",
      resetsAt: "2026-12-19T10:00:00.000Z",
    })
    expect(out.windows[1]).toEqual({
      name: "Monthly",
      used: 25,
      span: 30 * 24 * 3600,
      display: "$3.75 left of $5",
      resetsAt: "2027-01-01T00:00:00.000Z",
    })
    expect(out.windows[2]).toEqual({
      name: "AI Gateway credits",
      display: "$38.57 (fallback off)",
      aside: true,
    })
  })

  test("handles 5-hour window float precision, clamping, and unstarted idle state", () => {
    expect(_test.clampUsedPercent(0.29, 1)).toBe(29)
    expect(_test.clampUsedPercent(1.2, 1)).toBe(100)
    expect(_test.clampUsedPercent(-0.5, 1)).toBe(0)
    expect(_test.clampUsedPercent(0.5, 0)).toBeNull()

    const idle = _test.parseCreditsResponse({
      balance: "0",
      token_pass: {
        granted: "5",
        remaining: "5",
        resets_at: "2027-01-01T00:00:00.000Z",
        window: { limit: "1", used: "0", started_at: null, resets_at: null },
      },
    })
    expect(idle.windows).toHaveLength(2)
    expect(idle.windows[0]).toEqual({
      name: "5 hours",
      used: 0,
      span: 5 * 3600,
      display: "$0.00 / $1.00 (idle)",
    })
    expect(idle.windows[1].used).toBe(0)
  })

  test("parses Token Pass Plus ($20/mo, no 5-hour window)", () => {
    const out = _test.parseCreditsResponse({
      balance: "0",
      token_pass: {
        granted: "20",
        remaining: "18",
        resets_at: "2027-01-01T00:00:00.000Z",
        window: null,
      },
    })
    expect(out.plan).toBe("Token Pass Plus")
    expect(out.windows).toHaveLength(1)
    expect(out.windows[0]).toEqual({
      name: "Monthly",
      used: 10,
      span: 30 * 24 * 3600,
      display: "$18.00 left of $20",
      resetsAt: "2027-01-01T00:00:00.000Z",
    })
  })

  test("hides 5-hour window when monthly credit is exhausted (0 or negative)", () => {
    for (const remaining of ["0", "-0.15"]) {
      const out = _test.parseCreditsResponse({
        balance: "0",
        token_pass: {
          granted: "5",
          remaining,
          resets_at: "2027-01-01T00:00:00.000Z",
          window: { limit: "1", used: "0.5", resets_at: "2026-12-19T10:00:00.000Z" },
        },
      })
      expect(out.windows).toHaveLength(1)
      expect(out.windows[0].name).toBe("Monthly")
      expect(out.windows[0].used).toBe(100)
      expect(out.windows[0].display).toBe("used up ($5)")
    }
  })

  test("handles legacy /v1/credits response without granted field", () => {
    const active = _test.parseCreditsResponse({
      balance: "10",
      token_pass: { remaining: "4.20", resets_at: "2027-01-01T00:00:00.000Z" },
    })
    expect(active.windows[0]).toEqual({
      name: "Monthly",
      used: 0,
      span: 30 * 24 * 3600,
      display: "$4.20 left",
      resetsAt: "2027-01-01T00:00:00.000Z",
      aside: true,
    })

    const depleted = _test.parseCreditsResponse({
      balance: "0",
      token_pass: { remaining: "0", resets_at: "2027-01-01T00:00:00.000Z" },
    })
    expect(depleted.windows[0].used).toBe(100)
    expect(depleted.windows[0].aside).toBeUndefined()
  })

  test("returns error with balance when team has no active Token Pass", () => {
    const out = _test.parseCreditsResponse({ balance: "38.57", token_pass: null })
    expect(out.error).toContain("No active Vercel Token Pass")
    expect(out.balance).toBe("$38.57")
    expect(out.windows).toEqual([])
    expect(out.signIn).toBe("renewed")
  })

  test("marks Token Pass windows aside when fallback is enabled and balance > 0", () => {
    const out = _test.parseCreditsResponse(
      {
        balance: "25.00",
        token_pass: {
          granted: "5",
          remaining: "2.5",
          resets_at: "2027-01-01T00:00:00.000Z",
          window: { limit: "1", used: "0.5", resets_at: "2026-12-19T10:00:00.000Z" },
        },
      },
      { allowCreditFallback: true },
    )
    expect(out.windows.every((w) => w.aside === true)).toBe(true)
    expect(out.windows[2].display).toBe("$25.00 (fallback on)")
  })

  test("rejects malformed amounts and terminal escape strings safely", () => {
    expect(_test.parseCreditAmount("\u001b[2K")).toBeNull()
    expect(_test.parseCreditAmount("1.2.3")).toBeNull()
    expect(_test.parseIsoTime("soon\u001b[2K")).toBeUndefined()
    const out = _test.parseCreditsResponse({
      token_pass: {
        granted: "bad",
        remaining: "\u001b]52;c;aGk=\u0007",
        resets_at: "2027-01-01T00:00:00.000Z",
        window: { limit: "1.2.3", used: "bad", resets_at: "bad" },
      },
    })
    expect(out.windows).toHaveLength(1)
    expect(out.windows[0].display).toBe("balance unavailable")
  })
})

describe("prepareRequest", () => {
  test("sets Bearer auth, strips x-api-key, and injects providerOptions.gateway.only = ['token-pass']", async () => {
    const prepared = await _test.prepareRequest(
      "https://ai-gateway.vercel.sh/v1/responses",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": "stale",
          "content-length": "99",
        },
        body: JSON.stringify({
          model: "zai/glm-5.3",
          input: "hi",
          providerOptions: { gateway: { caching: "auto" } },
        }),
      },
      "vck_test_secret",
      { strictTokenPass: true },
    )

    expect(prepared.headers.get("authorization")).toBe("Bearer vck_test_secret")
    expect(prepared.headers.get("x-api-key")).toBeNull()
    expect(prepared.headers.get("content-length")).toBeNull()

    const body = JSON.parse(prepared.body)
    expect(body.providerOptions).toEqual({
      gateway: { caching: "auto", only: ["token-pass"] },
    })
  })

  test("preserves caller's explicit gateway.only or gateway.order", async () => {
    const prepared = await _test.prepareRequest(
      "https://ai-gateway.vercel.sh/v1/responses",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: "zai/glm-5.3",
          input: "hi",
          providerOptions: { gateway: { order: ["token-pass", "zai"] } },
        }),
      },
      "vck_test",
      { strictTokenPass: true },
    )
    const body = JSON.parse(prepared.body)
    expect(body.providerOptions.gateway).toEqual({ order: ["token-pass", "zai"] })
  })

  test("does not inject gateway.only when strictTokenPass is false", async () => {
    const raw = JSON.stringify({ model: "zai/glm-5.3", input: "hi" })
    const prepared = await _test.prepareRequest(
      "https://ai-gateway.vercel.sh/v1/responses",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: raw,
      },
      "vck_test",
      { strictTokenPass: false },
    )
    expect(prepared.body).toBe(raw)
  })
})

describe("VercelTokenPassAuthPlugin", () => {
  test("config registers all 8 featured models on OpenResponses (@ai-sdk/openai)", async () => {
    const plugin = await VercelTokenPassAuthPlugin({}, { baseURL: "https://mock.vercel.test" })
    const cfg = {}
    await plugin.config(cfg)

    const p = cfg.provider["vercel-token-pass"]
    expect(p.name).toBe("Vercel Token Pass")
    expect(p.npm).toBe("@ai-sdk/openai")
    expect(p.api).toBe("https://mock.vercel.test/v1")
    expect(Object.keys(p.models)).toHaveLength(8)
    for (const [id, model] of Object.entries(p.models)) {
      expect(id.endsWith("-fast")).toBe(false)
      expect(model.provider.npm).toBe("@ai-sdk/openai")
      expect(model.provider.api).toBe("https://mock.vercel.test/v1")
    }
  })

  test("models() enriches featured models from /v1/models and filters out non-featured and -fast models", async () => {
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          object: "list",
          data: [
            {
              id: "zai/glm-5.3",
              name: "GLM 5.3 Live",
              context_window: 1000000,
              max_tokens: 500000,
              temperature: true,
              tags: ["reasoning", "tool-use"],
              modalities: { input: ["text"], output: ["text"] },
              reasoning_options: [{ type: "effort", values: ["low", "high", "max"] }],
              pricing: { input: "0.0000014", output: "0.0000044", input_cache_read: "0.00000014" },
              released: 1787011200,
            },
            { id: "zai/glm-5.3-fast", name: "GLM 5.3 Fast", context_window: 1000000, max_tokens: 100000 },
            { id: "anthropic/claude-opus-5", name: "Claude Opus 5", context_window: 1000000, max_tokens: 64000 },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )

    const plugin = await VercelTokenPassAuthPlugin({}, { baseURL: "https://mock.vercel.test/v1", fetch: mockFetch })
    const models = await plugin.auth.models(async () => ({ type: "api", key: "vck_test" }))

    expect(Object.keys(models)).toHaveLength(8)
    expect(models["zai/glm-5.3-fast"]).toBeUndefined()
    expect(models["anthropic/claude-opus-5"]).toBeUndefined()
    expect(models["zai/glm-5.3"].name).toBe("GLM 5.3 Live")
    expect(models["zai/glm-5.3"].limit).toEqual({ context: 1_000_000, output: 500_000 })
    expect(models["zai/glm-5.3"].cost).toEqual({ input: 1.4, output: 4.4, cache: { read: 0.14, write: 0 } })
    expect(models["zai/glm-5.3"].api.npm).toBe("@ai-sdk/openai")
  })

  test("loader honors magpie allowCreditFallback option and marks 401 as expired", async () => {
    let fallbackEnabled = false
    const seenBodies = []
    let nextStatus = 200

    const mockFetch = async (_url, init) => {
      seenBodies.push(JSON.parse(init.body))
      return new Response(JSON.stringify({ id: "resp_1" }), {
        status: nextStatus,
        headers: { "Content-Type": "application/json" },
      })
    }

    const plugin = await VercelTokenPassAuthPlugin(
      { magpie: { option: (_id, key) => (key === "allowCreditFallback" ? fallbackEnabled : false) } },
      { baseURL: "https://mock.vercel.test/v1", fetch: mockFetch },
    )

    const loaded = await plugin.auth.loader(async () => ({ type: "api", key: "vck_123" }))
    await loaded.fetch("https://mock.vercel.test/v1/responses", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "zai/glm-5.3", input: "hello" }),
    })
    expect(seenBodies[0].providerOptions).toEqual({ gateway: { only: ["token-pass"] } })

    fallbackEnabled = true
    nextStatus = 401
    const res401 = await loaded.fetch("https://mock.vercel.test/v1/responses", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "zai/glm-5.3", input: "hello" }),
    })
    expect(seenBodies[1].providerOptions).toBeUndefined()
    expect(res401.headers.get("x-magpie-sign-in")).toBe("expired")
  })

  test("usage() marks 401 expired and 500 kept", async () => {
    let status = 401
    const plugin = await VercelTokenPassAuthPlugin(
      {},
      {
        baseURL: "https://mock.vercel.test/v1",
        fetch: async () => new Response(JSON.stringify({ error: { message: "bad key" } }), { status }),
      },
    )

    const u401 = await plugin.auth.usage(async () => ({ type: "api", key: "vck_bad" }))
    expect(u401.signIn).toBe("expired")
    expect(u401.error).toContain("rejected")

    status = 503
    const u503 = await plugin.auth.usage(async () => ({ type: "api", key: "vck_ok" }))
    expect(u503.signIn).toBe("kept")
    expect(u503.error).toContain("503")
  })
})
