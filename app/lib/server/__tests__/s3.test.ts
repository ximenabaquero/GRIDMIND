import { describe, expect, it } from "vitest";
import { hostOf, readS3Config, signedLink } from "@/app/lib/server/s3";
import type { S3Config } from "@/app/lib/server/s3";

// The example of AWS's own documentation ("Authenticating Requests: Using Query Parameters",
// Signature Version 4). They are not anybody's keys: written in two halves only so a scanner
// of secrets doesn't stop on a documentation example.
const EXAMPLE: S3Config = {
  bucket: "examplebucket",
  region: "us-east-1",
  accessKeyId: "AKIA" + "IOSFODNN7EXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG" + "/bPxRfiCYEXAMPLEKEY",
  host: "examplebucket.s3.amazonaws.com",
};
const THEN = new Date("2013-05-24T00:00:00Z");

const config: S3Config = { bucket: "gridmind-files", region: "sa-east-1", accessKeyId: "TESTKEYID", secretAccessKey: "test-secret" };
const parametersOf = (link: string) => new URL(link).searchParams;

describe("signedLink", () => {
  it("signs AWS's published example exactly as AWS does", () => {
    const link = signedLink(EXAMPLE, { method: "GET", key: "test.txt", expires: 86400, now: THEN });
    expect(link).toBe(
      "https://examplebucket.s3.amazonaws.com/test.txt" +
        "?X-Amz-Algorithm=AWS4-HMAC-SHA256" +
        `&X-Amz-Credential=${EXAMPLE.accessKeyId}%2F20130524%2Fus-east-1%2Fs3%2Faws4_request` +
        "&X-Amz-Date=20130524T000000Z" +
        "&X-Amz-Expires=86400" +
        "&X-Amz-SignedHeaders=host" +
        "&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"
    );
  });

  // The three kinds of link the app asks for, against values worked out apart: by a second
  // program written only for that (Python's hashlib and urllib), which also gives AWS's
  // published example. Not AWS's own answers: no link here was ever sent to AWS.
  it("signs an upload, an open and a delete as a second implementation does", () => {
    expect(
      signedLink(config, {
        method: "PUT",
        key: "u/a/b/informe.pdf",
        expires: 300,
        headers: { "Content-Type": "application/pdf", "Content-Length": "2048" },
        now: THEN,
      })
    ).toBe(
      "https://gridmind-files.s3.sa-east-1.amazonaws.com/u/a/b/informe.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=TESTKEYID%2F20130524%2Fsa-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=300&X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost&X-Amz-Signature=2cb31b87a28acfa3056833f136d65748940a88ef34c2625dd5be775d34dfb951"
    );
    expect(
      signedLink(config, {
        method: "GET",
        key: "u/a/b/mi informe (1) ñ.pdf",
        expires: 300,
        query: {
          "response-content-disposition": "inline; filename=\"informe a_o.pdf\"; filename*=UTF-8''informe%20a%C3%B1o.pdf",
          "response-content-type": "text/plain; charset=utf-8",
        },
        now: THEN,
      })
    ).toBe(
      "https://gridmind-files.s3.sa-east-1.amazonaws.com/u/a/b/mi%20informe%20%281%29%20%C3%B1.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=TESTKEYID%2F20130524%2Fsa-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=300&X-Amz-SignedHeaders=host&response-content-disposition=inline%3B%20filename%3D%22informe%20a_o.pdf%22%3B%20filename%2A%3DUTF-8%27%27informe%2520a%25C3%25B1o.pdf&response-content-type=text%2Fplain%3B%20charset%3Dutf-8&X-Amz-Signature=0c7ac5d4dcff5bd92953c59d0357fb41c9ba288106c5fbaf1baaa503eb86c61a"
    );
    expect(signedLink(config, { method: "DELETE", key: "u/a/b/informe.pdf", expires: 60, now: THEN })).toBe(
      "https://gridmind-files.s3.sa-east-1.amazonaws.com/u/a/b/informe.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=TESTKEYID%2F20130524%2Fsa-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=60&X-Amz-SignedHeaders=host&X-Amz-Signature=077cdd185225541f570cb8e553616ba7ccb3eeafd86195b311f4720df94c3c33"
    );
  });

  it("points at the bucket in its region, over https", () => {
    const link = new URL(signedLink(config, { method: "GET", key: "u/a/b/informe.pdf", expires: 300 }));
    expect(link.protocol).toBe("https:");
    expect(link.host).toBe("gridmind-files.s3.sa-east-1.amazonaws.com");
    expect(link.pathname).toBe("/u/a/b/informe.pdf");
    expect(hostOf(config)).toBe(link.host);
  });

  it("signs the headers an upload must carry, in order: another size or type gets another signature", () => {
    const link = signedLink(config, {
      method: "PUT",
      key: "u/a/b/informe.pdf",
      expires: 300,
      headers: { "Content-Type": "application/pdf", "Content-Length": "2048" },
      now: THEN,
    });
    expect(parametersOf(link).get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host");
    const other = signedLink(config, {
      method: "PUT",
      key: "u/a/b/informe.pdf",
      expires: 300,
      headers: { "Content-Type": "application/pdf", "Content-Length": "4096" },
      now: THEN,
    });
    expect(parametersOf(other).get("X-Amz-Signature")).not.toBe(parametersOf(link).get("X-Amz-Signature"));
    const word = signedLink(config, {
      method: "PUT",
      key: "u/a/b/informe.pdf",
      expires: 300,
      headers: { "Content-Type": "application/msword", "Content-Length": "2048" },
      now: THEN,
    });
    expect(parametersOf(word).get("X-Amz-Signature")).not.toBe(parametersOf(link).get("X-Amz-Signature"));
  });

  it("gives a different signature to each action, object and moment", () => {
    const sign = (change: object) =>
      parametersOf(signedLink(config, { method: "GET", key: "u/a/b/x.pdf", expires: 300, now: THEN, ...change })).get("X-Amz-Signature");
    const base = sign({});
    expect(base).toMatch(/^[0-9a-f]{64}$/);
    expect(sign({})).toBe(base);
    expect(sign({ method: "DELETE" })).not.toBe(base);
    expect(sign({ key: "u/a/b/y.pdf" })).not.toBe(base);
    expect(sign({ expires: 60 })).not.toBe(base);
    expect(sign({ now: new Date("2013-05-24T00:00:01Z") })).not.toBe(base);
  });

  it("writes the other parameters and odd characters as AWS expects them", () => {
    const link = signedLink(config, {
      method: "GET",
      key: "u/a/b/mi informe (1).pdf",
      expires: 300,
      query: { "response-content-disposition": 'inline; filename="informe.pdf"' },
    });
    expect(link).toContain("/u/a/b/mi%20informe%20%281%29.pdf?");
    expect(link).toContain("response-content-disposition=inline%3B%20filename%3D%22informe.pdf%22");
    // In the order AWS sorts them: by name, capitals first.
    expect(link.indexOf("X-Amz-SignedHeaders")).toBeLessThan(link.indexOf("response-content-disposition"));
  });

  it("never lets a link last more than a week, nor less than a second", () => {
    expect(parametersOf(signedLink(config, { method: "GET", key: "k", expires: 9_999_999 })).get("X-Amz-Expires")).toBe("604800");
    expect(parametersOf(signedLink(config, { method: "GET", key: "k", expires: 0 })).get("X-Amz-Expires")).toBe("1");
  });

  it("never puts the secret key in the link", () => {
    expect(signedLink(config, { method: "GET", key: "k", expires: 300 })).not.toContain(config.secretAccessKey);
  });
});

describe("readS3Config", () => {
  const env = { S3_BUCKET: "gridmind-files", S3_REGION: "sa-east-1", S3_ACCESS_KEY_ID: "TESTKEYID", S3_SECRET_ACCESS_KEY: "test-secret" };

  it("reads the bucket and its key", () => {
    expect(readS3Config(env)).toEqual({ ok: true, config });
    expect(readS3Config({ ...env, S3_BUCKET: " gridmind-files \n" })).toEqual({ ok: true, config });
  });

  it("says so when any of the four is missing", () => {
    for (const name of Object.keys(env)) {
      expect(readS3Config({ ...env, [name]: undefined }), name).toEqual({ ok: false, reason: "missing" });
      expect(readS3Config({ ...env, [name]: "  " }), name).toEqual({ ok: false, reason: "missing" });
    }
  });

  it("takes no bucket or region that could send the link somewhere else", () => {
    const bad = [
      { S3_BUCKET: "mi.bucket" },
      { S3_BUCKET: "Mayusculas" },
      { S3_BUCKET: "evil.example.com/x" },
      { S3_REGION: "sa-east-1.evil.example.com" },
      { S3_REGION: "en cualquier parte" },
      { S3_ACCESS_KEY_ID: "con espacio" },
      { S3_SECRET_ACCESS_KEY: "con\tespacio" },
      // China's regions answer at another address.
      { S3_REGION: "cn-north-1" },
    ];
    for (const change of bad) expect(readS3Config({ ...env, ...change }), JSON.stringify(change)).toEqual({ ok: false, reason: "invalid" });
  });
});

// Cloudflare R2 speaks S3's protocol at its own address, with one region for every bucket.
describe("a bucket at Cloudflare R2", () => {
  // Nobody's account: an id of the right shape.
  const ACCOUNT = "0123456789abcdef0123456789abcdef";
  const ENDPOINT = `${ACCOUNT}.r2.cloudflarestorage.com`;
  const r2: S3Config = { bucket: "gridmind-files", region: "auto", accessKeyId: "TESTKEYID", secretAccessKey: "test-secret", endpoint: ENDPOINT };
  const env = { S3_BUCKET: "gridmind-files", S3_ENDPOINT: `https://${ENDPOINT}`, S3_ACCESS_KEY_ID: "TESTKEYID", S3_SECRET_ACCESS_KEY: "test-secret" };

  it("reads its address, and needs no region", () => {
    expect(readS3Config(env)).toEqual({ ok: true, config: r2 });
  });

  it("reads the address however it was copied from Cloudflare", () => {
    const copies = [
      `https://${ENDPOINT}/`,
      ENDPOINT,
      // As the bucket's own page shows it, with the bucket after it or before it.
      `https://${ENDPOINT}/gridmind-files`,
      `https://gridmind-files.${ENDPOINT}`,
      `  HTTPS://${ENDPOINT.toUpperCase()}  `,
    ];
    for (const copy of copies) expect(readS3Config({ ...env, S3_ENDPOINT: copy }), copy).toEqual({ ok: true, config: r2 });
  });

  it("keeps the jurisdiction of a bucket that has one", () => {
    const eu = `${ACCOUNT}.eu.r2.cloudflarestorage.com`;
    expect(readS3Config({ ...env, S3_ENDPOINT: `https://${eu}` })).toEqual({ ok: true, config: { ...r2, endpoint: eu } });
    expect(hostOf({ ...r2, endpoint: eu })).toBe(`gridmind-files.${eu}`);
  });

  it("signs for R2's one region whatever S3_REGION says", () => {
    for (const region of ["us-east-1", "sa-east-1", "weur", "cualquiera"]) {
      expect(readS3Config({ ...env, S3_REGION: region }), region).toEqual({ ok: true, config: r2 });
    }
  });

  it("is a bucket at AWS again when the address is left empty", () => {
    expect(readS3Config({ ...env, S3_ENDPOINT: "   " })).toEqual({ ok: false, reason: "missing" });
    expect(readS3Config({ ...env, S3_ENDPOINT: "", S3_REGION: "sa-east-1" })).toEqual({ ok: true, config });
  });

  it("says so when the bucket or a key is missing", () => {
    for (const name of ["S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"]) {
      expect(readS3Config({ ...env, [name]: undefined }), name).toEqual({ ok: false, reason: "missing" });
    }
  });

  it("takes no address that isn't one of R2's", () => {
    const bad = [
      `http://${ENDPOINT}`,
      "https://evil.example.com",
      `https://${ENDPOINT}.evil.example`,
      `https://evil.example/${ENDPOINT}`,
      "https://r2.cloudflarestorage.com",
      "https://cuenta.r2.cloudflarestorage.com",
      `https://${ENDPOINT}:8443`,
      `https://usuario:clave@${ENDPOINT}`,
      `https://otro-bucket.${ENDPOINT}`,
      "s3.sa-east-1.amazonaws.com",
      "no es una dirección",
    ];
    for (const address of bad) {
      expect(readS3Config({ ...env, S3_ENDPOINT: address }), address).toEqual({ ok: false, reason: "invalid" });
    }
    expect(readS3Config({ ...env, S3_BUCKET: "mi.bucket" })).toEqual({ ok: false, reason: "invalid" });
  });

  it("points at the bucket's own address, over https", () => {
    expect(hostOf(r2)).toBe(`gridmind-files.${ENDPOINT}`);
    const link = new URL(signedLink(r2, { method: "GET", key: "u/a/b/informe.pdf", expires: 300 }));
    expect(link.protocol).toBe("https:");
    expect(link.host).toBe(`gridmind-files.${ENDPOINT}`);
    expect(link.pathname).toBe("/u/a/b/informe.pdf");
    expect(link.searchParams.get("X-Amz-Credential")).toMatch(/^TESTKEYID\/\d{8}\/auto\/s3\/aws4_request$/);
  });

  // Reference links from the second implementation (Python's standard library), with R2's
  // address and region. Not R2's own answers: no link here was ever sent to Cloudflare.
  it("signs an upload, an open and a delete as a second implementation does", () => {
    expect(
      signedLink(r2, {
        method: "PUT",
        key: "u/a/b/informe.pdf",
        expires: 300,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Length": "2048",
          "Content-Disposition": "inline; filename=\"informe a_o.pdf\"; filename*=UTF-8''informe%20a%C3%B1o.pdf",
        },
        now: THEN,
      })
    ).toBe(
      "https://gridmind-files.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/u/a/b/informe.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=TESTKEYID%2F20130524%2Fauto%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=300&X-Amz-SignedHeaders=content-disposition%3Bcontent-length%3Bcontent-type%3Bhost&X-Amz-Signature=75c846da28529efeae7d99b5e41461a93def68065619793900d07e9a3c1f9875"
    );
    expect(signedLink(r2, { method: "GET", key: "u/a/b/informe.pdf", expires: 300, now: THEN })).toBe(
      "https://gridmind-files.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/u/a/b/informe.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=TESTKEYID%2F20130524%2Fauto%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=300&X-Amz-SignedHeaders=host&X-Amz-Signature=0bf045a4ea937133bfa1a5cc4ed7790acefabebc6fc2d39d996be4eba5c37d8a"
    );
    expect(signedLink(r2, { method: "DELETE", key: "u/a/b/informe.pdf", expires: 60, now: THEN })).toBe(
      "https://gridmind-files.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/u/a/b/informe.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=TESTKEYID%2F20130524%2Fauto%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=60&X-Amz-SignedHeaders=host&X-Amz-Signature=91168e754c99c5b75e5762a5a9c2bb97c0b79797190677b921b4f9a58341101e"
    );
  });
});
