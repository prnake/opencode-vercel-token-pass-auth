const ID = "vercel-token-pass"
const PROVIDER_NAME = "Vercel Token Pass"

const DEFAULT_BASE_URL = "https://ai-gateway.vercel.sh/v1"
const RESPONSES_NPM = "@ai-sdk/openai"
const REQUEST_TIMEOUT_MS = 20_000
const FALLBACK_OPTION = "allowCreditFallback"

const SIGNED_OUT = "Vercel API key was rejected; sign in again."

// Official Vercel Token Pass featured models (as of 2026-12-17):
// https://vercel.com/docs/ai-gateway/token-pass/models-and-routing
// Non-featured models and -fast variants are excluded because Token Pass does not cover them.
const FEATURED_MODELS = [
  {
    id: "moonshotai/kimi-k3",
    name: "Kimi K3",
    context: 1_000_000,
    output: 131_072,
    temperature: false,
    reasoning: true,
    efforts: ["low", "high", "max"],
    modalities: { input: ["text", "image", "pdf", "video"], output: ["text"] },
    cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 0 },
  },
  {
    id: "moonshotai/kimi-k3.1-pro",
    name: "Kimi K3.1 Pro",
    context: 1_000_000,
    output: 262_144,
    temperature: true,
    reasoning: true,
    efforts: ["low", "high", "max"],
    modalities: { input: ["text", "image"], output: ["text"] },
    cost: { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 0 },
  },
  {
    id: "zai/glm-5.3",
    name: "GLM 5.3",
    context: 1_000_000,
    output: 1_000_000,
    temperature: true,
    reasoning: true,
    efforts: ["low", "high", "max"],
    modalities: { input: ["text"], output: ["text"] },
    cost: { input: 1.4, output: 4.4, cacheRead: 0.14, cacheWrite: 0 },
  },
  {
    id: "zai/glm-5.3-flash",
    name: "GLM 5.3 Flash",
    context: 1_000_000,
    output: 131_000,
    temperature: true,
    reasoning: true,
    efforts: ["low", "high", "max"],
    modalities: { input: ["text", "image", "video"], output: ["text"] },
    cost: { input: 0.15, output: 0.5, cacheRead: 0.03, cacheWrite: 0 },
  },
  {
    id: "deepseek/deepseek-v4.1-flash",
    name: "DeepSeek V4.1 Flash",
    context: 1_048_576,
    output: 32_768,
    temperature: true,
    reasoning: true,
    efforts: ["none", "low", "high", "max"],
    modalities: { input: ["text", "image", "pdf"], output: ["text"] },
    cost: { input: 0.15, output: 0.6, cacheRead: 0.003, cacheWrite: 0 },
  },
  {
    id: "deepseek/deepseek-v4.1-flash-1017",
    name: "DeepSeek V4.1 Flash 1017",
    context: 1_048_576,
    output: 262_144,
    temperature: true,
    reasoning: true,
    efforts: ["none", "low", "high", "max"],
    modalities: { input: ["text", "image", "pdf"], output: ["text"] },
    cost: { input: 0.15, output: 0.6, cacheRead: 0.003, cacheWrite: 0 },
  },
  {
    id: "deepseek/deepseek-v4.1-flash-1214",
    name: "DeepSeek V4.1 Flash 1214",
    context: 1_048_576,
    output: 262_144,
    temperature: true,
    reasoning: true,
    efforts: ["none", "low", "high", "max"],
    modalities: { input: ["text", "image", "pdf"], output: ["text"] },
    cost: { input: 0.15, output: 0.6, cacheRead: 0.003, cacheWrite: 0 },
  },
  {
    id: "amazon/ergo-1.0",
    name: "Amazon Ergo 1.0",
    context: 1_048_576,
    output: 131_072,
    temperature: true,
    reasoning: true,
    efforts: ["low", "medium", "high", "xhigh", "max"],
    modalities: { input: ["text"], output: ["text"] },
    cost: { input: 1, output: 3, cacheRead: 0.03, cacheWrite: 1.25 },
  },
]

const FEATURED_BY_ID = new Map(FEATURED_MODELS.map((m) => [m.id, m]))

function normalizeBaseUrl(raw) {
  const s = typeof raw === "string" ? raw.trim() : ""
  if (!s) return DEFAULT_BASE_URL
  const trimmed = s.replace(/\/+$/, "")
  return /\/v1$/i.test(trimmed) ? trimmed : `${trimmed}/v1`
}

function gatewayBaseUrl(options) {
  return normalizeBaseUrl(process.env.VERCEL_AI_GATEWAY_URL || options?.baseURL)
}

function variantsFromEfforts(efforts) {
  if (!Array.isArray(efforts) || efforts.length === 0) return {}
  const out = {}
  for (const effort of efforts) {
    if (typeof effort === "string" && effort.trim()) {
      out[effort.trim()] = { reasoningEffort: effort.trim() }
    }
  }
  return out
}

function modalityFlags(modalities) {
  const input = Array.isArray(modalities?.input) ? modalities.input : ["text"]
  const has = (k) => input.includes(k)
  return {
    text: true,
    image: has("image"),
    audio: has("audio"),
    video: has("video"),
    pdf: has("pdf") || has("file"),
  }
}

function configModel(m, base) {
  const flags = modalityFlags(m.modalities)
  const inputs = ["text"]
  if (flags.image) inputs.push("image")
  if (flags.pdf) inputs.push("pdf")
  if (flags.audio) inputs.push("audio")
  if (flags.video) inputs.push("video")
  const hasAttachment = flags.image || flags.pdf || flags.audio || flags.video
  return {
    name: m.name,
    provider: { npm: RESPONSES_NPM, api: base },
    limit: { context: m.context, output: m.output },
    ...(hasAttachment ? { attachment: true, modalities: { input: inputs, output: ["text"] } } : {}),
    ...(m.reasoning ? { reasoning: true, variants: variantsFromEfforts(m.efforts) } : {}),
    ...(m.cost
      ? {
          cost: {
            input: m.cost.input,
            output: m.cost.output,
            cache_read: m.cost.cacheRead ?? 0,
            cache_write: m.cost.cacheWrite ?? 0,
          },
        }
      : {}),
    tool_call: true,
  }
}

function runtimeModel(m, base) {
  const flags = modalityFlags(m.modalities)
  const hasAttachment = flags.image || flags.pdf || flags.audio || flags.video
  const cost = m.cost ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
  return {
    id: m.id,
    providerID: ID,
    name: m.name,
    api: { id: m.id, url: base, npm: RESPONSES_NPM },
    status: "active",
    headers: {},
    options: {},
    cost: {
      input: cost.input ?? 0,
      output: cost.output ?? 0,
      cache: { read: cost.cacheRead ?? 0, write: cost.cacheWrite ?? 0 },
    },
    limit: { context: m.context, output: m.output },
    capabilities: {
      temperature: m.temperature !== false,
      reasoning: !!m.reasoning,
      attachment: hasAttachment,
      toolcall: true,
      input: flags,
      output: { text: true, image: false, audio: false, video: false, pdf: false },
      interleaved: false,
    },
    release_date: m.releaseDate ?? "",
    variants: variantsFromEfforts(m.efforts),
  }
}

function perTokenToPerMillion(raw, fallback = 0) {
  if (raw === undefined || raw === null || raw === "") return fallback
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) return fallback
  return Math.round(n * 1_000_000 * 10_000) / 10_000
}

function extractEfforts(entry, fallback) {
  const opts = Array.isArray(entry?.reasoning_options) ? entry.reasoning_options : []
  const effortOpt = opts.find((o) => o?.type === "effort" && Array.isArray(o.values) && o.values.length > 0)
  if (effortOpt) {
    const vals = effortOpt.values.filter((v) => typeof v === "string" && v.trim()).map((v) => v.trim())
    if (vals.length > 0) return vals
  }
  return fallback
}

function mergeCatalogEntry(seed, entry) {
  if (!entry || typeof entry !== "object") return seed
  const context =
    typeof entry.context_window === "number" && Number.isFinite(entry.context_window) && entry.context_window > 0
      ? entry.context_window
      : seed.context
  const rawOutput =
    typeof entry.max_tokens === "number" && Number.isFinite(entry.max_tokens) && entry.max_tokens > 0
      ? entry.max_tokens
      : seed.output
  const output = context > 0 && rawOutput > 0 ? Math.min(rawOutput, context) : rawOutput

  const modalities =
    entry.modalities && Array.isArray(entry.modalities.input) && entry.modalities.input.length > 0
      ? {
          input: entry.modalities.input.filter((x) => typeof x === "string"),
          output: Array.isArray(entry.modalities.output) ? entry.modalities.output : ["text"],
        }
      : seed.modalities

  const tags = Array.isArray(entry.tags) ? entry.tags : []
  const reasoning = tags.length > 0 ? tags.includes("reasoning") || seed.reasoning : seed.reasoning
  const efforts = extractEfforts(entry, seed.efforts)

  const pricing = entry.pricing && typeof entry.pricing === "object" ? entry.pricing : null
  const cost = pricing
    ? {
        input: perTokenToPerMillion(pricing.input, seed.cost.input),
        output: perTokenToPerMillion(pricing.output, seed.cost.output),
        cacheRead: perTokenToPerMillion(pricing.input_cache_read, seed.cost.cacheRead),
        cacheWrite: perTokenToPerMillion(pricing.input_cache_write, seed.cost.cacheWrite),
      }
    : seed.cost

  const releaseDate =
    typeof entry.released === "number" && Number.isFinite(entry.released) && entry.released > 0
      ? new Date(entry.released * 1000).toISOString().slice(0, 10)
      : ""

  return {
    ...seed,
    name: typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : seed.name,
    context,
    output,
    temperature: typeof entry.temperature === "boolean" ? entry.temperature : seed.temperature,
    reasoning,
    efforts,
    modalities,
    cost,
    releaseDate,
  }
}

function bearerToken(auth) {
  if (!auth || typeof auth !== "object") return ""
  if (auth.type === "api" && typeof auth.key === "string") return auth.key.trim()
  if (auth.type === "oauth" && typeof auth.access === "string") return auth.access.trim()
  return ""
}

// Plain decimal validation matching vercel-labs/fx/src/usage/token_pass.zig
function parseCreditAmount(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value !== "string") return null
  const text = value.trim()
  if (!text || text.length > 32) return null
  if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(text)) return null
  const n = Number(text)
  return Number.isFinite(n) ? n : null
}

function parseIsoTime(value) {
  if (typeof value !== "string") return undefined
  const text = value.trim()
  if (!text || text.length > 40) return undefined
  if (!/^[0-9TZ:.\-+]+$/.test(text)) return undefined
  const ms = Date.parse(text)
  if (!Number.isFinite(ms) || ms <= 0) return undefined
  return new Date(ms).toISOString()
}

function formatUsd(amount) {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return "$0.00"
  const safe = Math.max(0, amount)
  return `$${safe.toFixed(2)}`
}

function formatGrantUsd(amount) {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return "$0.00"
  const safe = Math.max(0, amount)
  if (Math.abs(safe - Math.round(safe)) < 1e-9 && safe < 1e15) {
    return `$${Math.round(safe)}`
  }
  return `$${safe.toFixed(2)}`
}

function clampUsedPercent(used, limit) {
  if (typeof used !== "number" || typeof limit !== "number") return null
  if (!Number.isFinite(used) || !Number.isFinite(limit) || !(limit > 0)) return null
  const raw = (Math.max(0, used) / limit) * 100
  if (!Number.isFinite(raw)) return null
  // Small epsilon nudge avoids float representation artifacts like 28.999999999999996 for 0.29 / 1.
  const rounded = Math.round((raw + 1e-9) * 100) / 100
  return Math.max(0, Math.min(100, rounded))
}

function inferPlanName(granted, hasWindow) {
  if (granted !== null) {
    if (granted >= 20) return "Token Pass Plus"
    if (granted > 5.01 && !hasWindow) return "Token Pass Plus"
  }
  if (!hasWindow && granted !== null && granted > 5) return "Token Pass Plus"
  return "Token Pass"
}

function parseCreditsResponse(payload, { allowCreditFallback = false } = {}) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { error: "Unexpected response from Vercel AI Gateway /v1/credits.", windows: [], signIn: "kept" }
  }

  const balanceNum = parseCreditAmount(payload.balance)
  const balanceText = balanceNum !== null ? formatUsd(balanceNum) : undefined

  const tp = payload.token_pass
  if (tp === null || tp === undefined) {
    return {
      error: "No active Vercel Token Pass found on this team.",
      windows: [],
      ...(balanceText ? { balance: balanceText } : {}),
      signIn: "renewed",
    }
  }
  if (typeof tp !== "object" || Array.isArray(tp)) {
    return { error: "Unexpected token_pass payload from /v1/credits.", windows: [], signIn: "kept" }
  }

  const granted = parseCreditAmount(tp.granted)
  const remaining = parseCreditAmount(tp.remaining)
  const monthlyResetsAt = parseIsoTime(tp.resets_at)
  const monthlyUsedUp = remaining !== null && remaining <= 0

  const rawWin = tp.window && typeof tp.window === "object" && !Array.isArray(tp.window) ? tp.window : null
  const hasWindow = rawWin !== null
  const plan = inferPlanName(granted, hasWindow)

  // When fallback to AI Gateway credits is enabled and there is positive balance,
  // Token Pass limits do not hard-block requests, so mark windows aside only in that case.
  const softCaps = allowCreditFallback && balanceNum !== null && balanceNum > 0
  const windows = []

  // 1. 5-hour fixed window (present on $5 Token Pass; hidden once monthly allowance is used up).
  if (rawWin && !monthlyUsedUp) {
    const winLimit = parseCreditAmount(rawWin.limit)
    const winUsed = parseCreditAmount(rawWin.used)
    const winResetsAt = parseIsoTime(rawWin.resets_at)
    const pct = clampUsedPercent(winUsed, winLimit)
    if (pct !== null) {
      const clampedUsed = Math.max(0, winUsed)
      const notStarted = !winResetsAt && clampedUsed <= 0
      const display = notStarted
        ? `$0.00 / ${formatUsd(winLimit)} (idle)`
        : `${formatUsd(clampedUsed)} / ${formatUsd(winLimit)}`
      windows.push({
        name: "5 hours",
        used: pct,
        span: 5 * 3600,
        display,
        ...(winResetsAt ? { resetsAt: winResetsAt } : {}),
        ...(softCaps ? { aside: true } : {}),
      })
    } else if (winLimit !== null || winResetsAt) {
      windows.push({
        name: "5 hours",
        used: 0,
        span: 5 * 3600,
        display: "unavailable",
        ...(winResetsAt ? { resetsAt: winResetsAt } : {}),
        aside: true,
      })
    }
  }

  // 2. Monthly Token Pass allowance.
  if (granted !== null && granted > 0 && remaining !== null) {
    const clampedLeft = Math.max(0, remaining)
    const spent = Math.max(0, granted - clampedLeft)
    const pct = monthlyUsedUp ? 100 : clampUsedPercent(spent, granted) ?? 0
    const display = monthlyUsedUp
      ? `used up (${formatGrantUsd(granted)})`
      : `${formatUsd(clampedLeft)} left of ${formatGrantUsd(granted)}`
    windows.push({
      name: "Monthly",
      used: pct,
      span: 30 * 24 * 3600,
      display,
      ...(monthlyResetsAt ? { resetsAt: monthlyResetsAt } : {}),
      ...(softCaps ? { aside: true } : {}),
    })
  } else if (remaining !== null) {
    // Older gateway replies that omit `granted`: still report exhaustion or remaining dollars.
    const clampedLeft = Math.max(0, remaining)
    windows.push({
      name: "Monthly",
      used: monthlyUsedUp ? 100 : 0,
      span: 30 * 24 * 3600,
      display: monthlyUsedUp ? "used up" : `${formatUsd(clampedLeft)} left`,
      ...(monthlyResetsAt ? { resetsAt: monthlyResetsAt } : {}),
      ...(!monthlyUsedUp || softCaps ? { aside: true } : {}),
    })
  } else if (monthlyResetsAt) {
    windows.push({
      name: "Monthly",
      used: 0,
      span: 30 * 24 * 3600,
      display: "balance unavailable",
      resetsAt: monthlyResetsAt,
      aside: true,
    })
  }

  // 3. Regular AI Gateway Credits balance (informational aside when > 0).
  if (balanceNum !== null && balanceNum > 0) {
    windows.push({
      name: "AI Gateway credits",
      display: allowCreditFallback ? `${formatUsd(balanceNum)} (fallback on)` : `${formatUsd(balanceNum)} (fallback off)`,
      aside: true,
    })
  }

  return {
    plan,
    windows,
    ...(monthlyResetsAt ? { until: monthlyResetsAt } : {}),
    signIn: "renewed",
  }
}

async function fetchJsonSafe(res) {
  const text = await res.text()
  if (!text) return { data: null, text: "" }
  try {
    return { data: JSON.parse(text), text }
  } catch {
    return { data: null, text }
  }
}

async function prepareRequest(input, init, token, { strictTokenPass = true } = {}) {
  const req = input instanceof Request ? input : null
  const url = req ? req.url : input instanceof URL ? input.href : String(input)
  const method = (init?.method ?? req?.method ?? "POST").toUpperCase()
  const headers = new Headers(init?.headers ?? req?.headers)

  headers.delete("x-api-key")
  headers.set("authorization", `Bearer ${token}`)

  let body = init?.body
  if (body === undefined && req && method !== "GET" && method !== "HEAD") {
    body = await req.clone().arrayBuffer()
  }

  const ct = (headers.get("content-type") ?? "").toLowerCase()
  if (strictTokenPass && method === "POST" && ct.includes("application/json") && body !== undefined && body !== null) {
    let text
    if (typeof body === "string") text = body
    else if (body instanceof ArrayBuffer) text = new TextDecoder().decode(body)
    else if (ArrayBuffer.isView(body)) text = new TextDecoder().decode(body)

    if (typeof text === "string" && text.trim().startsWith("{")) {
      try {
        const parsed = JSON.parse(text)
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const existingPo =
            parsed.providerOptions && typeof parsed.providerOptions === "object" && !Array.isArray(parsed.providerOptions)
              ? parsed.providerOptions
              : {}
          const existingGw =
            existingPo.gateway && typeof existingPo.gateway === "object" && !Array.isArray(existingPo.gateway)
              ? existingPo.gateway
              : {}
          const hasExplicitRouting =
            (Array.isArray(existingGw.only) && existingGw.only.length > 0) ||
            (Array.isArray(existingGw.order) && existingGw.order.length > 0)

          if (!hasExplicitRouting) {
            parsed.providerOptions = {
              ...existingPo,
              gateway: {
                ...existingGw,
                only: ["token-pass"],
              },
            }
            body = JSON.stringify(parsed)
            headers.delete("content-length")
          }
        }
      } catch {}
    }
  }

  return { url, method, headers, body }
}

function withSignInHeader(res, state) {
  if (!state) return res
  const headers = new Headers(res.headers)
  headers.set("X-Magpie-Sign-In", state)
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  })
}

export async function VercelTokenPassAuthPlugin({ magpie } = {}, options = {}) {
  const fetchImpl = typeof options?.fetch === "function" ? options.fetch : fetch
  const allowFallback = () =>
    magpie?.option?.(ID, FALLBACK_OPTION) === true || options?.allowCreditFallback === true

  return {
    auth: {
      provider: ID,
      methods: [
        {
          type: "api",
          label: "Vercel Token Pass / AI Gateway API key (vck_…)",
          placeholder: "vck_…",
        },
      ],
      options: [
        {
          key: FALLBACK_OPTION,
          label: "Allow fallback to AI Gateway credits",
          description:
            "Off by default: requests pass providerOptions.gateway.only = [\"token-pass\"] so standard AI Gateway keys never silently spend AI Gateway credit balance on errors or exhaustion. Turn on to allow automatic failover to paid AI Gateway credits.",
          labels: {
            zh: "允许回落至 AI Gateway 余额",
            "zh-TW": "允許回落至 AI Gateway 餘額",
          },
          descriptions: {
            zh: "默认关闭：请求会自动附带 providerOptions.gateway.only = [\"token-pass\"]，即使用普通 AI Gateway Key 也不会在额度用尽或节点报错时静默扣费。开启后允许自动回落至付费 AI Gateway 余额。",
            "zh-TW": "預設關閉：請求會自動附帶 providerOptions.gateway.only = [\"token-pass\"]，即使用一般 AI Gateway Key 也不會在額度用盡或節點報錯時靜默扣費。開啟後允許自動回落至付費 AI Gateway 餘額。",
          },
        },
      ],
      async loader(getAuth) {
        const auth = await getAuth()
        const initialToken = bearerToken(auth)
        if (!initialToken) return {}

        const base = gatewayBaseUrl(options)
        return {
          apiKey: initialToken,
          baseURL: base,
          async fetch(input, init) {
            const current = await getAuth()
            const token = bearerToken(current) || initialToken
            if (!token) {
              return new Response(JSON.stringify({ error: { message: SIGNED_OUT, type: "authentication_error" } }), {
                status: 401,
                headers: {
                  "Content-Type": "application/json",
                  "X-Magpie-Sign-In": "expired",
                },
              })
            }

            const prepared = await prepareRequest(input, init, token, {
              strictTokenPass: !allowFallback(),
            })
            const res = await fetchImpl(prepared.url, {
              method: prepared.method,
              headers: prepared.headers,
              body: prepared.body,
              signal: init?.signal,
            })
            if (res.status === 401) return withSignInHeader(res, "expired")
            return res
          },
        }
      },
      async models(getAuth) {
        const base = gatewayBaseUrl(options)
        const auth = typeof getAuth === "function" ? await getAuth() : null
        const token = bearerToken(auth)

        const byId = new Map()
        try {
          const headers = { Accept: "application/json" }
          if (token) headers.Authorization = `Bearer ${token}`
          const res = await fetchImpl(`${base}/models`, {
            headers,
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          })
          if (res.ok) {
            const { data } = await fetchJsonSafe(res)
            const list = Array.isArray(data?.data) ? data.data : []
            for (const entry of list) {
              if (entry && typeof entry.id === "string" && FEATURED_BY_ID.has(entry.id)) {
                byId.set(entry.id, entry)
              }
            }
          }
        } catch {}

        const out = {}
        for (const seed of FEATURED_MODELS) {
          const merged = mergeCatalogEntry(seed, byId.get(seed.id))
          out[seed.id] = runtimeModel(merged, base)
        }
        return out
      },
      async usage(getAuth) {
        const auth = await getAuth()
        const token = bearerToken(auth)
        if (!token) return { error: "Vercel Token Pass is not signed in.", windows: [], signIn: "kept" }

        const base = gatewayBaseUrl(options)
        let res
        try {
          res = await fetchImpl(`${base}/credits`, {
            method: "GET",
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: "application/json",
            },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          })
        } catch (e) {
          return {
            error: `Failed to reach Vercel AI Gateway /v1/credits: ${e instanceof Error ? e.message : String(e)}`,
            windows: [],
            signIn: "kept",
          }
        }

        const { data, text } = await fetchJsonSafe(res)
        if (res.status === 401) {
          return { error: SIGNED_OUT, windows: [], signIn: "expired" }
        }
        if (!res.ok) {
          const detail = data?.error?.message || data?.message || text.slice(0, 240) || `HTTP ${res.status}`
          return { error: `Vercel /v1/credits failed (${res.status}): ${detail}`, windows: [], signIn: "kept" }
        }

        return parseCreditsResponse(data, { allowCreditFallback: allowFallback() })
      },
    },
    async config(config) {
      const base = gatewayBaseUrl(options)
      config.provider ??= {}
      const existing = config.provider[ID] ?? {}
      const models = {}
      for (const m of FEATURED_MODELS) {
        models[m.id] = configModel(m, base)
      }
      config.provider[ID] = {
        ...existing,
        name: existing.name ?? PROVIDER_NAME,
        npm: RESPONSES_NPM,
        api: base,
        models: {
          ...models,
          ...(existing.models ?? {}),
        },
      }
    },
  }
}

export const _test = {
  ID,
  PROVIDER_NAME,
  DEFAULT_BASE_URL,
  RESPONSES_NPM,
  FEATURED_MODELS,
  FALLBACK_OPTION,
  normalizeBaseUrl,
  parseCreditAmount,
  parseIsoTime,
  clampUsedPercent,
  inferPlanName,
  parseCreditsResponse,
  mergeCatalogEntry,
  prepareRequest,
}
