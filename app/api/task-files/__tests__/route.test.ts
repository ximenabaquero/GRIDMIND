import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { MAX_FILE_BYTES } from "@/app/lib/taskFiles";
import { POST } from "@/app/api/task-files/route";

const getUser = vi.hoisted(() => vi.fn());
vi.mock("@supabase/supabase-js", async (importActual) => ({
  ...(await importActual<typeof import("@supabase/supabase-js")>()),
  createClient: vi.fn(() => ({ auth: { getUser } })),
}));

const TOKEN = "user-access-token";
const SECRET = "test-secret-of-the-bucket";
const ME = "0b8f6f0e-3c1d-4f6a-9a55-1f2e3d4c5b6a";
const OTHER = "7d1c2b3a-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const FILE = "c3d2e1f0-a9b8-4c7d-8e6f-5a4b3c2d1e0f";
const MY_KEY = `u/${ME}/${FILE}/informe.pdf`;
const HOST = "gridmind-files.s3.sa-east-1.amazonaws.com";

const fetchMock = vi.fn<typeof fetch>();
const logged = vi.fn();

function send(payload: unknown, headers: Record<string, string> = { Authorization: `Bearer ${TOKEN}` }) {
  return POST(
    new Request("http://localhost/api/task-files", {
      method: "POST",
      headers,
      body: typeof payload === "string" ? payload : JSON.stringify(payload),
    })
  );
}
const upload = (name: string, size: number) => send({ action: "upload", name, size });
const user = (extra: object = {}) => ({
  data: { user: { id: ME, email: "Yo@Example.com", email_confirmed_at: "2026-12-01T00:00:00Z", ...extra } },
  error: null,
});

/** Every failure answers { error } with one short sentence or two in Spanish: no JSON, no stack. */
async function expectError(response: Response, status: number, message: RegExp) {
  expect(response.status).toBe(status);
  const json = await response.json();
  expect(Object.keys(json)).toEqual(["error"]);
  expect(json.error).toMatch(message);
  expect(json.error).not.toMatch(/[{}<>]|Error|\bat /);
  expect(json.error.length).toBeLessThan(140);
}

describe("POST /api/task-files", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    vi.stubEnv("S3_BUCKET", "gridmind-files");
    vi.stubEnv("S3_REGION", "sa-east-1");
    vi.stubEnv("S3_ACCESS_KEY_ID", "TESTKEYID");
    vi.stubEnv("S3_SECRET_ACCESS_KEY", SECRET);
    vi.stubEnv("S3_ALLOWED_EMAILS", "yo@example.com");
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(logged);
    getUser.mockResolvedValue(user());
  });

  afterEach(() => {
    // Whatever happened, the log never has the token, the bucket's key or a signed link.
    const log = logged.mock.calls.flat().map((arg) => (arg instanceof Error ? arg.stack : JSON.stringify(arg))).join("\n");
    for (const secret of [TOKEN, SECRET, "X-Amz-Signature"]) expect(log).not.toContain(secret);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockReset();
    getUser.mockReset();
    logged.mockReset();
  });

  describe("session", () => {
    it("401 without a token, without even asking Supabase", async () => {
      for (const headers of [{}, { Authorization: "" }, { Authorization: "Bearer " }, { Authorization: `Basic ${TOKEN}` }]) {
        await expectError(await send({ action: "open", key: MY_KEY }, headers as Record<string, string>), 401, /sesión no es válida/);
      }
      expect(getUser).not.toHaveBeenCalled();
    });

    it("401 with a token Supabase doesn't accept", async () => {
      getUser.mockResolvedValue({ data: { user: null }, error: new AuthApiError("invalid JWT", 403, "bad_jwt") });
      await expectError(await upload("informe.pdf", 100), 401, /Vuelve a iniciar sesión/);
      expect(getUser).toHaveBeenCalledWith(TOKEN);
    });

    it("503, not 401, when Supabase can't be asked: signing in again wouldn't help", async () => {
      getUser.mockResolvedValue({ data: { user: null }, error: new AuthRetryableFetchError("fetch failed", 0) });
      await expectError(await upload("informe.pdf", 100), 503, /No se pudo comprobar tu sesión/);
      getUser.mockRejectedValue(new Error("boom"));
      await expectError(await upload("informe.pdf", 100), 503, /No se pudo comprobar tu sesión/);
    });

    it("401 when the user's id couldn't be a folder of the bucket", async () => {
      for (const id of ["user-1", `${ME}/../${OTHER}`, "", ME.toUpperCase()]) {
        getUser.mockResolvedValue(user({ id }));
        await expectError(await upload("informe.pdf", 100), 401, /sesión no es válida/);
      }
    });
  });

  describe("storage", () => {
    it("503 with what is missing when the bucket isn't connected yet", async () => {
      vi.stubEnv("S3_SECRET_ACCESS_KEY", undefined);
      await expectError(await upload("informe.pdf", 100), 503, /falta conectar el bucket/);
      await expectError(await send({ action: "open", key: MY_KEY }), 503, /falta conectar/);
    });

    it("503 when the bucket or the region isn't a name of S3", async () => {
      vi.stubEnv("S3_REGION", "sa-east-1.example.com");
      await expectError(await upload("informe.pdf", 100), 503, /revisa el bucket, su dirección o región y sus claves/);
      expect(logged.mock.calls.flat().join(" ")).toMatch(/S3_ variable is not valid/);
    });

    it("is for nobody until S3_ALLOWED_EMAILS says who: the bucket is paid by whoever runs the app", async () => {
      for (const value of [undefined, "", "  ", " , ,"]) {
        vi.stubEnv("S3_ALLOWED_EMAILS", value);
        await expectError(await upload("informe.pdf", 100), 503, /qué cuentas pueden guardarlos \(S3_ALLOWED_EMAILS\)/);
        await expectError(await send({ action: "open", key: MY_KEY }), 503, /S3_ALLOWED_EMAILS/);
        await expectError(await send({ action: "delete", key: MY_KEY }), 503, /S3_ALLOWED_EMAILS/);
      }
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("is for the accounts S3_ALLOWED_EMAILS names, and for no other", async () => {
      vi.stubEnv("S3_ALLOWED_EMAILS", " otra@example.com , YO@example.com ");
      expect((await upload("informe.pdf", 100)).status).toBe(200);
      vi.stubEnv("S3_ALLOWED_EMAILS", "otra@example.com");
      await expectError(await upload("informe.pdf", 100), 403, /no tiene permiso/);
      await expectError(await send({ action: "open", key: MY_KEY }), 403, /no tiene permiso/);
      await expectError(await send({ action: "delete", key: MY_KEY }), 403, /no tiene permiso/);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("is for every account only when S3_ALLOWED_EMAILS says so with a *", async () => {
      vi.stubEnv("S3_ALLOWED_EMAILS", "*");
      expect((await upload("informe.pdf", 100)).status).toBe(200);
      getUser.mockResolvedValue(user({ email: "cualquiera@example.com" }));
      expect((await upload("informe.pdf", 100)).status).toBe(200);
      getUser.mockResolvedValue(user({ email: undefined }));
      expect((await upload("informe.pdf", 100)).status).toBe(200);
    });

    it("doesn't take an email nobody confirmed as being on the list", async () => {
      vi.stubEnv("S3_ALLOWED_EMAILS", "yo@example.com");
      getUser.mockResolvedValue(user({ email_confirmed_at: null }));
      await expectError(await upload("informe.pdf", 100), 403, /no tiene permiso/);
      getUser.mockResolvedValue(user({ email: undefined }));
      await expectError(await upload("informe.pdf", 100), 403, /no tiene permiso/);
    });
  });

  describe("body", () => {
    it("400 for what isn't a request of this route", async () => {
      for (const payload of ["not json", "[]", "null", {}, { action: "list" }, { action: "upload" }, { action: "upload", name: "a.pdf", size: "10" }]) {
        await expectError(await send(payload), 400, /solicitud no es válida/);
      }
    });

    it("413 for a body far larger than any of its requests", async () => {
      await expectError(await send({ action: "open", key: MY_KEY, name: "x".repeat(3000) }), 413, /solicitud no es válida/);
    });
  });

  describe("upload", () => {
    it("answers the file as the task will keep it and a link to send it straight to the bucket", async () => {
      const response = await upload("Informe final.pdf", 2048);
      expect(response.status).toBe(200);
      const { file, upload: target } = await response.json();
      expect(file).toEqual({
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        name: "Informe final.pdf",
        size: 2048,
        type: "application/pdf",
        key: expect.stringMatching(new RegExp(`^u/${ME}/[0-9a-f-]{36}/Informe_final\\.pdf$`)),
        at: expect.any(Number),
      });
      expect(file.key).toContain(`/${file.id}/`);
      // What the bucket keeps with the file: its type, and that a browser shows it, under its name.
      expect(target.headers).toEqual({
        "Content-Type": "application/pdf",
        "Content-Disposition": "inline; filename=\"Informe final.pdf\"; filename*=UTF-8''Informe%20final.pdf",
      });
      const link = new URL(target.url);
      expect(link.protocol).toBe("https:");
      expect(link.host).toBe(HOST);
      expect(link.pathname).toBe(`/${file.key}`);
      // The size, the type and the name are signed: the bucket takes no other.
      expect(link.searchParams.get("X-Amz-SignedHeaders")).toBe("content-disposition;content-length;content-type;host");
      expect(link.searchParams.get("X-Amz-Expires")).toBe("300");
      expect(link.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
      expect(JSON.stringify({ file, target })).not.toContain(SECRET);
      // The file goes from the browser to S3: this server sends nothing.
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("keeps with each file how it is to be opened: shown or saved, and a text as text", async () => {
      const headersOf = async (name: string) => (await (await upload(name, 10)).json()).upload.headers;
      expect(await headersOf("acta.docx")).toEqual({
        "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": "attachment; filename=\"acta.docx\"; filename*=UTF-8''acta.docx",
      });
      expect(await headersOf("notas.txt")).toEqual({
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": "inline; filename=\"notas.txt\"; filename*=UTF-8''notas.txt",
      });
      expect((await headersOf("datos.csv"))["Content-Disposition"]).toMatch(/^attachment/);
      expect((await headersOf("foto.PNG"))["Content-Disposition"]).toMatch(/^inline/);
    });

    it("writes the name in a header any browser can send: plain letters, one space at a time", async () => {
      const { upload: target } = await (await upload("Año  2026   “final”.pdf", 10)).json();
      const disposition: string = target.headers["Content-Disposition"];
      expect(disposition).toMatch(/^[\x20-\x7e]+$/);
      expect(disposition).not.toMatch(/ {2}/);
      expect(disposition).toBe("inline; filename=\"A_o 2026 _final_.pdf\"; filename*=UTF-8''A%C3%B1o%202026%20%E2%80%9Cfinal%E2%80%9D.pdf");
    });

    it("gives two files with the same name a place each", async () => {
      const first = (await (await upload("notas.txt", 10)).json()).file;
      const second = (await (await upload("notas.txt", 10)).json()).file;
      expect(first.key).not.toBe(second.key);
    });

    it("keeps a name with folders or odd characters out of the key", async () => {
      const { file } = await (await upload("..\\..\\secretos/Año 2026 (versión final)\u0000.PDF", 10)).json();
      expect(file.name).toBe("Año 2026 (versión final).PDF");
      expect(file.type).toBe("application/pdf");
      expect(file.key).toMatch(new RegExp(`^u/${ME}/[0-9a-f-]{36}/Ano_2026_version_final\\.pdf$`));
    });

    it("400 with the reason for a file that can't be attached", async () => {
      await expectError(await upload("virus.exe", 100), 400, /tipo de archivo no se puede adjuntar/);
      await expectError(await upload("pagina.html", 100), 400, /tipo de archivo/);
      await expectError(await upload("dibujo.svg", 100), 400, /tipo de archivo/);
      await expectError(await upload("sin-extension", 100), 400, /tipo de archivo/);
      await expectError(await upload("vacio.pdf", 0), 400, /está vacío/);
      await expectError(await upload("enorme.pdf", MAX_FILE_BYTES + 1), 400, /más de 15 MB/);
      await expectError(await upload("medio.pdf", 10.5), 400, /solicitud no es válida/);
      expect((await upload("justo.pdf", MAX_FILE_BYTES)).status).toBe(200);
    });
  });

  describe("open", () => {
    it("answers a link that only reads that file, for a few minutes", async () => {
      const response = await send({ action: "open", key: MY_KEY, name: "Informe año 2026.pdf" });
      expect(response.status).toBe(200);
      const json = await response.json();
      expect(Object.keys(json)).toEqual(["url"]);
      const link = new URL(json.url);
      expect(link.host).toBe(HOST);
      expect(link.pathname).toBe(`/${MY_KEY}`);
      expect(link.searchParams.get("X-Amz-Expires")).toBe("300");
      expect(link.searchParams.get("X-Amz-SignedHeaders")).toBe("host");
      expect(link.searchParams.get("response-content-type")).toBe("application/pdf");
      expect(link.searchParams.get("response-content-disposition")).toBe(
        "inline; filename=\"Informe a_o 2026.pdf\"; filename*=UTF-8''Informe%20a%C3%B1o%202026.pdf"
      );
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("tells the browser to keep no copy of an answer, since it may carry a link", async () => {
      expect((await send({ action: "open", key: MY_KEY })).headers.get("cache-control")).toBe("no-store");
      expect((await upload("informe.pdf", 100)).headers.get("cache-control")).toBe("no-store");
      expect((await send({ action: "open", key: "x" })).headers.get("cache-control")).toBe("no-store");
    });

    it("downloads what a browser can't show, and serves a text as text", async () => {
      const word = new URL((await (await send({ action: "open", key: `u/${ME}/${FILE}/acta.docx` })).json()).url);
      expect(word.searchParams.get("response-content-disposition")).toMatch(/^attachment; filename="acta\.docx"/);
      const text = new URL((await (await send({ action: "open", key: `u/${ME}/${FILE}/notas.txt` })).json()).url);
      expect(text.searchParams.get("response-content-type")).toBe("text/plain; charset=utf-8");
    });

    it("downloads a file a browser could show when that is what was asked", async () => {
      const link = new URL((await (await send({ action: "open", key: MY_KEY, download: true })).json()).url);
      expect(link.searchParams.get("response-content-disposition")).toMatch(/^attachment; filename="informe\.pdf"/);
      expect(link.searchParams.get("response-content-type")).toBe("application/pdf");
      // Only a plain yes counts.
      const shown = new URL((await (await send({ action: "open", key: MY_KEY, download: "no" })).json()).url);
      expect(shown.searchParams.get("response-content-disposition")).toMatch(/^inline/);
    });

    it("takes the type from the stored file, whatever name the request gives", async () => {
      const link = new URL((await (await send({ action: "open", key: `u/${ME}/${FILE}/acta.docx`, name: "pagina.pdf" })).json()).url);
      expect(link.searchParams.get("response-content-type")).toMatch(/wordprocessingml/);
      expect(link.searchParams.get("response-content-disposition")).toMatch(/^attachment/);
    });

    it("never saves a file under another extension than the one it was stored with", async () => {
      const disposition = async (key: string, name?: unknown) =>
        new URL((await (await send({ action: "open", key, name })).json()).url).searchParams.get("response-content-disposition");
      const stored = "attachment; filename=\"acta.docx\"; filename*=UTF-8''acta.docx";
      for (const name of ["pagina.pdf", "Factura.exe", "login.html", "acta", "acta.docx.exe", "", 42, "\ud800.docx"]) {
        expect(await disposition(`u/${ME}/${FILE}/acta.docx`, name), String(name)).toBe(stored);
      }
      // The same kind of file keeps the name the user gave it, whatever its case.
      expect(await disposition(`u/${ME}/${FILE}/acta.docx`, "Acta FINAL.DOCX")).toBe(
        "attachment; filename=\"Acta FINAL.DOCX\"; filename*=UTF-8''Acta%20FINAL.DOCX"
      );
      // Quotes, a folder and half a character never break the header.
      expect(await disposition(MY_KEY, 'C:\\x\\a"b;c%\ud83d.pdf')).toBe("inline; filename=\"a_b;c%.pdf\"; filename*=UTF-8''a%22b%3Bc%25.pdf");
    });

    it("403 for a file of somebody else, or a key that isn't one of this app", async () => {
      const keys = [
        `u/${OTHER}/${FILE}/informe.pdf`,
        `u/${ME}/../${OTHER}/${FILE}/informe.pdf`,
        `u/${ME}/${FILE}/../../${OTHER}/x.pdf`,
        `u/${ME}/${FILE}/a/b.pdf`,
        `u/${ME}/informe.pdf`,
        `/u/${ME}/${FILE}/informe.pdf`,
        `u/${ME}/${FILE}/informe.pdf?versionId=1`,
        `u/${ME}/${FILE}/`,
        `u/${ME}/${FILE}/..`,
        `u/${ME}/${FILE}/.`,
        `u/${ME}/${FILE}/informe`,
        `u/${ME}/${FILE}/informe.PDF`,
        "",
        42,
        null,
      ];
      for (const key of keys) await expectError(await send({ action: "open", key }), 403, /no es de tu cuenta/);
      for (const key of keys) await expectError(await send({ action: "delete", key }), 403, /no es de tu cuenta/);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("delete", () => {
    it("deletes that file from the bucket, with a link nobody else sees", async () => {
      fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
      const response = await send({ action: "delete", key: MY_KEY });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(init?.method).toBe("DELETE");
      // Never sent on to another address.
      expect(init?.redirect).toBe("manual");
      const link = new URL(String(url));
      expect(link.host).toBe(HOST);
      expect(link.pathname).toBe(`/${MY_KEY}`);
      expect(link.searchParams.get("X-Amz-Expires")).toBe("60");
    });

    it("502 when the bucket isn't there or is somewhere else: nothing was deleted", async () => {
      // S3 answers 204 for a file that was already gone; a 404 is a bucket that doesn't exist.
      fetchMock.mockResolvedValue(new Response("<Error><Code>NoSuchBucket</Code></Error>", { status: 404 }));
      await expectError(await send({ action: "delete", key: MY_KEY }), 502, /No se pudo borrar el archivo/);
      expect(logged.mock.calls.flat().join(" ")).toMatch(/HTTP 404, NoSuchBucket/);
      fetchMock.mockResolvedValue(new Response("<Error><Code>PermanentRedirect</Code></Error>", { status: 301 }));
      await expectError(await send({ action: "delete", key: MY_KEY }), 502, /No se pudo borrar el archivo/);
      expect(logged.mock.calls.flat().join(" ")).toMatch(/HTTP 301, PermanentRedirect/);
    });

    it("502 when S3 refuses or doesn't answer, with only its error code in the log", async () => {
      fetchMock.mockResolvedValue(new Response("<Error><Code>AccessDenied</Code><Message>no</Message></Error>", { status: 403 }));
      await expectError(await send({ action: "delete", key: MY_KEY }), 502, /No se pudo borrar el archivo/);
      expect(logged.mock.calls.flat().join(" ")).toMatch(/HTTP 403, AccessDenied/);
      fetchMock.mockRejectedValue(new TypeError("fetch failed"));
      await expectError(await send({ action: "delete", key: MY_KEY }), 502, /No se pudo borrar el archivo/);
    });
  });

  // The same three answers when the bucket is at Cloudflare R2: another address, one region.
  describe("with the bucket at Cloudflare R2", () => {
    // Nobody's account: an id of the right shape.
    const R2_HOST = "gridmind-files.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com";

    beforeEach(() => {
      vi.stubEnv("S3_ENDPOINT", "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com");
      vi.stubEnv("S3_REGION", "");
    });

    it("sends the upload to the bucket's address at R2, signed for its one region", async () => {
      const response = await upload("Informe final.pdf", 2048);
      expect(response.status).toBe(200);
      const { file, upload: target } = await response.json();
      const link = new URL(target.url);
      expect(link.protocol).toBe("https:");
      expect(link.host).toBe(R2_HOST);
      expect(link.pathname).toBe(`/${file.key}`);
      expect(link.searchParams.get("X-Amz-Credential")).toMatch(/^TESTKEYID\/\d{8}\/auto\/s3\/aws4_request$/);
      expect(link.searchParams.get("X-Amz-SignedHeaders")).toBe("content-disposition;content-length;content-type;host");
      expect(target.headers).toEqual({
        "Content-Type": "application/pdf",
        "Content-Disposition": "inline; filename=\"Informe final.pdf\"; filename*=UTF-8''Informe%20final.pdf",
      });
      expect(JSON.stringify({ file, target })).not.toContain(SECRET);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("opens the file as it was kept: the link asks R2 for nothing R2 doesn't document", async () => {
      for (const body of [{ key: MY_KEY, name: "Informe año 2026.pdf" }, { key: MY_KEY, download: true }, { key: `u/${ME}/${FILE}/acta.docx` }]) {
        const response = await send({ action: "open", ...body });
        expect(response.status).toBe(200);
        const json = await response.json();
        expect(Object.keys(json)).toEqual(["url"]);
        const link = new URL(json.url);
        expect(link.host).toBe(R2_HOST);
        expect(link.pathname).toBe(`/${body.key}`);
        expect(link.searchParams.get("X-Amz-Expires")).toBe("300");
        expect(link.searchParams.get("X-Amz-SignedHeaders")).toBe("host");
        expect([...link.searchParams.keys()].filter((name) => !name.startsWith("X-Amz-"))).toEqual([]);
      }
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("still opens only the caller's own files", async () => {
      await expectError(await send({ action: "open", key: `u/${OTHER}/${FILE}/informe.pdf` }), 403, /no es de tu cuenta/);
    });

    it("deletes at R2's address", async () => {
      fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
      expect(await (await send({ action: "delete", key: MY_KEY })).json()).toEqual({ ok: true });
      const [url, init] = fetchMock.mock.calls[0];
      expect(init?.method).toBe("DELETE");
      expect(init?.redirect).toBe("manual");
      const link = new URL(String(url));
      expect(link.host).toBe(R2_HOST);
      expect(link.pathname).toBe(`/${MY_KEY}`);
    });

    it("503 when the address isn't one of R2's, without sending anything anywhere", async () => {
      vi.stubEnv("S3_ENDPOINT", "https://evil.example.com");
      await expectError(await upload("informe.pdf", 100), 503, /no están bien configurados/);
      await expectError(await send({ action: "delete", key: MY_KEY }), 503, /no están bien configurados/);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
