import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EmbeddedSessionRequestError,
  SehaCareEmbedClient,
} from "../src/client/index.js";

describe("browser SehaCareEmbedClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses a same-origin endpoint and never sends a tenant key", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ sessionUrl: "https://app.example.com/en/embed/session/token" }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const client = new SehaCareEmbedClient();

    await expect(
      client.startSession({ userIdentity: "visitor", initAgent: "triage" }),
    ).resolves.toEqual({
      sessionUrl: "https://app.example.com/en/embed/session/token",
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:3000/api/seha-care/session",
      expect.objectContaining({
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        redirect: "error",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userIdentity: "visitor", initAgent: "triage" }),
      }),
    );
    expect(fetchMock.mock.calls[0]?.[1]?.headers).not.toHaveProperty("x-tenant-api-key");
  });

  it("sends organization headers and top-level JSON fields to the host endpoint", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ sessionUrl: "https://app.example.com/en/embed/session/token" }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const client = new SehaCareEmbedClient();

    await client.startSession({
      initAgent: "knowledge",
      language: "ar",
      headers: {
        "Content-Type": "text/plain",
        "X-Organization-Id": "clinic-12",
      },
      body: {
        organizationContext: { appointmentId: "booking-4821", tags: ["returning"] },
        initAgent: "unsupported-body-value",
        userIdentity: "body-value-must-not-override",
        language: "en",
      },
    });

    const request = fetchMock.mock.calls[0]?.[1];
    expect(request?.headers).toEqual({
      "content-type": "application/json",
      "x-organization-id": "clinic-12",
    });
    expect(request?.redirect).toBe("error");
    expect(JSON.parse(String(request?.body))).toEqual({
      organizationContext: { appointmentId: "booking-4821", tags: ["returning"] },
      initAgent: "knowledge",
      language: "ar",
    });
  });

  it("strips language from custom JSON when the typed option is omitted", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ sessionUrl: "https://app.example.com/en/embed/session/token" }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await new SehaCareEmbedClient().startSession({ body: { language: "en" } });

    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({});
  });

  it.each(["EN", "en-US", "", null])("rejects invalid language %s before fetching", async (language) => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      new SehaCareEmbedClient().startSession({ language: language as never }),
    ).rejects.toThrow("language must be en or ar");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([null, [], "value", 42])("rejects a non-object custom body before fetching: %s", async (body) => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      new SehaCareEmbedClient().startSession({ body: body as unknown as Record<string, unknown> }),
    ).rejects.toThrow("Session body must be a JSON object");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a body that cannot be serialized as JSON", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const body: Record<string, unknown> = {};
    body.circular = body;

    await expect(new SehaCareEmbedClient().startSession({ body })).rejects.toThrow(
      "Session body must be JSON-serializable",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects HTTP errors without exposing response content", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response("sensitive backend response", { status: 401 }),
      ),
    );

    await expect(new SehaCareEmbedClient().startSession()).rejects.toMatchObject({
      name: "EmbeddedSessionRequestError",
      status: 401,
      message: "Embedded session request failed with HTTP 401",
    });
  });

  it("sends a cross-origin request without browser cookies", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ sessionUrl: "https://app.example.com/en/embed/session/token" }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const client = new SehaCareEmbedClient("https://api.partner.example/session");

    await client.startSession({ headers: { Authorization: "Bearer test-token" } });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.partner.example/session",
      expect.objectContaining({
        credentials: "same-origin",
        headers: {
          authorization: "Bearer test-token",
          "content-type": "application/json",
        },
      }),
    );
  });

  it("accepts an explicit same-origin endpoint", () => {
    const client = new SehaCareEmbedClient("http://localhost:3000/custom/session");
    expect(client).toBeInstanceOf(SehaCareEmbedClient);
  });

  it("rejects malformed session response payloads", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json({})));

    await expect(new SehaCareEmbedClient().startSession()).rejects.toBeInstanceOf(
      EmbeddedSessionRequestError,
    );
  });
});
