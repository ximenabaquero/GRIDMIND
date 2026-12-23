import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TaskFilesError,
  requestDelete,
  requestOpen,
  requestUpload,
  sendToStorage,
} from "@/app/features/task-files/requestTaskFiles";

const getAccessToken = vi.hoisted(() => vi.fn());
vi.mock("@/app/db/queries/_auth", () => ({
  getAccessToken,
  NO_SESSION_ERROR: "No hay una sesión iniciada. Vuelve a iniciar sesión.",
}));

const TOKEN = "user-access-token";
const KEY = "u/0b8f6f0e-3c1d-4f6a-9a55-1f2e3d4c5b6a/c3d2e1f0-a9b8-4c7d-8e6f-5a4b3c2d1e0f/informe.pdf";
const LINK = `https://gridmind-files.s3.sa-east-1.amazonaws.com/${KEY}?X-Amz-Signature=abc123`;
const file = { id: "f1", name: "informe.pdf", size: 2048, type: "application/pdf", key: KEY, at: 1 };

const fetchMock = vi.fn<typeof fetch>();
const logged = vi.fn();
const sent = () => JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
const rejection = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => null,
    (err: unknown) => err
  );
  expect(error).toBeInstanceOf(TaskFilesError);
  return (error as Error).message;
};

describe("requestTaskFiles", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(logged);
    getAccessToken.mockResolvedValue(TOKEN);
  });

  afterEach(() => {
    // Whatever happened, the log never has the token or a signed link.
    const log = logged.mock.calls.flat().map((arg) => (arg instanceof Error ? arg.stack : JSON.stringify(arg))).join("\n");
    for (const secret of [TOKEN, "X-Amz-Signature", "abc123"]) expect(log).not.toContain(secret);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockReset();
    getAccessToken.mockReset();
    logged.mockReset();
  });

  it("asks our own route, with the session, where to send a file", async () => {
    fetchMock.mockResolvedValue(Response.json({ file, upload: { url: LINK, headers: { "Content-Type": "application/pdf" } } }));
    const ticket = await requestUpload("informe.pdf", 2048);
    expect(ticket).toEqual({ file, url: LINK, headers: { "Content-Type": "application/pdf" } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/task-files");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({ "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` });
    expect(sent()).toEqual({ action: "upload", name: "informe.pdf", size: 2048 });
  });

  it("takes the links of a bucket at Cloudflare R2 as it takes those of S3", async () => {
    const r2 = "https://gridmind-files.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/u/x/informe.pdf?X-Amz-Expires=300";
    const headers = { "Content-Type": "application/pdf", "Content-Disposition": "inline; filename=\"informe.pdf\"" };
    fetchMock.mockResolvedValue(Response.json({ file, upload: { url: r2, headers } }));
    expect(await requestUpload("informe.pdf", 2048)).toEqual({ file, url: r2, headers });
    fetchMock.mockResolvedValue(Response.json({ url: r2 }));
    expect(await requestOpen(file)).toBe(r2);
    // A bucket kept in one jurisdiction has it in its address.
    const eu = r2.replace(".r2.", ".eu.r2.");
    fetchMock.mockResolvedValue(Response.json({ url: eu }));
    expect(await requestOpen(file)).toBe(eu);
  });

  it("takes no ticket whose link isn't of the bucket, or whose file isn't one", async () => {
    const answers = [
      { file, upload: { url: "http://gridmind-files.s3.sa-east-1.amazonaws.com/x", headers: {} } },
      { file, upload: { url: "https://evil.example.com/x", headers: {} } },
      { file, upload: { url: "https://amazonaws.com.evil.example/x", headers: {} } },
      // Amazon's, but not a bucket of S3 as the server writes them.
      { file, upload: { url: "https://abc123.execute-api.us-east-1.amazonaws.com/x", headers: {} } },
      { file, upload: { url: "https://s3.sa-east-1.amazonaws.com/gridmind-files/x", headers: {} } },
      { file, upload: { url: "https://gridmind-files.s3.sa-east-1.amazonaws.com.evil.example/x", headers: {} } },
      // Cloudflare's, but not a bucket of R2 as the server writes them.
      { file, upload: { url: "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/gridmind-files/x", headers: {} } },
      { file, upload: { url: "https://gridmind-files.cuenta.r2.cloudflarestorage.com/x", headers: {} } },
      { file, upload: { url: "https://gridmind-files.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com.evil.example/x", headers: {} } },
      { file, upload: { url: "http://gridmind-files.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/x", headers: {} } },
      { file, upload: { url: "https://pub-0123456789abcdef0123456789abcdef.r2.dev/x", headers: {} } },
      { file, upload: { url: "javascript:alert(1)", headers: {} } },
      { file: { ...file, key: "https://evil.example.com/x.pdf" }, upload: { url: LINK, headers: {} } },
      { file, upload: null },
      {},
    ];
    for (const answer of answers) {
      fetchMock.mockResolvedValue(Response.json(answer));
      expect(await rejection(requestUpload("informe.pdf", 2048)), JSON.stringify(answer)).toMatch(/Algo falló con el archivo/);
    }
  });

  it("says what the server said when it refuses", async () => {
    fetchMock.mockResolvedValue(Response.json({ error: "Ese archivo pesa más de 15 MB." }, { status: 400 }));
    expect(await rejection(requestUpload("enorme.pdf", 99_999_999))).toBe("Ese archivo pesa más de 15 MB.");
    fetchMock.mockResolvedValue(Response.json({ error: "Los archivos aún no están configurados." }, { status: 503 }));
    expect(await rejection(requestOpen(file))).toBe("Los archivos aún no están configurados.");
  });

  it("has words of its own for a lost connection, an error page and a missing session", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await rejection(requestDelete(KEY))).toMatch(/No se pudo contactar al servidor/);
    fetchMock.mockResolvedValue(new Response("<html>502 Bad Gateway</html>", { status: 502 }));
    expect(await rejection(requestDelete(KEY))).toMatch(/Algo falló con el archivo/);
    getAccessToken.mockRejectedValue(new Error("No hay una sesión iniciada. Vuelve a iniciar sesión."));
    expect(await rejection(requestDelete(KEY))).toMatch(/Vuelve a iniciar sesión/);
    getAccessToken.mockRejectedValue(new Error("network"));
    expect(await rejection(requestDelete(KEY))).toMatch(/No se pudo comprobar tu sesión/);
  });

  it("asks for a link to read a file, and only takes one of the bucket", async () => {
    fetchMock.mockResolvedValue(Response.json({ url: LINK }));
    expect(await requestOpen(file)).toBe(LINK);
    expect(sent()).toEqual({ action: "open", key: KEY, name: "informe.pdf" });
    fetchMock.mockResolvedValue(Response.json({ url: "https://evil.example.com/phish" }));
    expect(await rejection(requestOpen(file))).toMatch(/Algo falló con el archivo/);
  });

  it("asks to delete a file by its key", async () => {
    fetchMock.mockResolvedValue(Response.json({ ok: true }));
    await requestDelete(KEY);
    expect(sent()).toEqual({ action: "delete", key: KEY });
  });

  it("sends the file straight to the bucket, with the headers that were signed and no session", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 200 }));
    const content = new Blob(["%PDF-1.7"]);
    await sendToStorage({ file, url: LINK, headers: { "Content-Type": "application/pdf" } }, content);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(LINK);
    expect(init?.method).toBe("PUT");
    expect(init?.headers).toEqual({ "Content-Type": "application/pdf" });
    expect(init?.body).toBe(content);
    expect(getAccessToken).not.toHaveBeenCalled();
  });

  it("tells a refused upload from one that didn't get there", async () => {
    const ticket = { file, url: LINK, headers: {} };
    fetchMock.mockResolvedValue(new Response("<Error><Code>SignatureDoesNotMatch</Code></Error>", { status: 403 }));
    expect(await rejection(sendToStorage(ticket, new Blob(["x"])))).toMatch(/no aceptó el archivo.*CORS y permisos/);
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await rejection(sendToStorage(ticket, new Blob(["x"])))).toMatch(/No se pudo subir el archivo/);
  });
});
