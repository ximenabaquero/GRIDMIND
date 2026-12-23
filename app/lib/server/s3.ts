import { createHash, createHmac } from "node:crypto";

// Signed links to one object of a bucket (AWS Signature Version 4, "presigned URLs"). The
// bucket is at AWS S3 or at Cloudflare R2, which speaks the same protocol at another address.
// Server only: it reads the bucket's secret key, which must never reach the browser. The
// browser gets a link that works for one object, one action and a few minutes.
//
// Written here, with node:crypto, so the app takes no new dependency for three kinds of
// link. The algorithm is checked in the tests against the example AWS publishes.

export interface S3Config {
  bucket: string;
  /** "auto" at Cloudflare R2. */
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Only when the bucket is at Cloudflare R2: the host of the account's S3 address,
   *  "<account id>.r2.cloudflarestorage.com". Without it the bucket is at AWS. */
  endpoint?: string;
  /** Only for the tests: the host of AWS's published example. */
  host?: string;
}

// Without dots: with one, the bucket's address doesn't match AWS's certificate.
const BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;
// R2's S3 address: the account's id and, for a bucket kept in one jurisdiction, its name ("eu").
const R2_ENDPOINT = /^[a-f0-9]{32}(\.[a-z]{2,10})?\.r2\.cloudflarestorage\.com$/;
/** The region every bucket of R2 is signed for. */
const R2_REGION = "auto";

/** The host in S3_ENDPOINT, however it was copied: with or without "https://", with the
 *  bucket's name before or after it. Null when it isn't an address of R2. */
function endpointOf(value: string, bucket: string): string | null {
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    const host = url.hostname.startsWith(`${bucket}.`) ? url.hostname.slice(bucket.length + 1) : url.hostname;
    return R2_ENDPOINT.test(host) ? host : null;
  } catch {
    return null;
  }
}

export type S3ConfigResult = { ok: true; config: S3Config } | { ok: false; reason: "missing" | "invalid" };

/** The bucket and its key from the server's environment. The names don't start with AWS_:
 *  some hosts keep those for themselves. With S3_ENDPOINT the bucket is at Cloudflare R2,
 *  and S3_REGION isn't read: R2 has one region, "auto". */
export function readS3Config(env: Record<string, string | undefined> = process.env): S3ConfigResult {
  const bucket = env.S3_BUCKET?.trim();
  const address = env.S3_ENDPOINT?.trim();
  const region = address ? R2_REGION : env.S3_REGION?.trim();
  const accessKeyId = env.S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY?.trim();
  if (!bucket || !region || !accessKeyId || !secretAccessKey) return { ok: false, reason: "missing" };
  if (!BUCKET.test(bucket) || /\s/.test(accessKeyId) || /\s/.test(secretAccessKey)) return { ok: false, reason: "invalid" };
  if (address) {
    const endpoint = endpointOf(address, bucket);
    if (!endpoint) return { ok: false, reason: "invalid" };
    return { ok: true, config: { bucket, region, accessKeyId, secretAccessKey, endpoint } };
  }
  if (!REGION.test(region)) return { ok: false, reason: "invalid" };
  // China's regions live at another address (amazonaws.com.cn): a link built here wouldn't reach them.
  if (region.startsWith("cn-")) return { ok: false, reason: "invalid" };
  return { ok: true, config: { bucket, region, accessKeyId, secretAccessKey } };
}

export interface SignedLink {
  method: "GET" | "PUT" | "DELETE";
  /** The object, without a leading "/". */
  key: string;
  /** Seconds the link works for. */
  expires: number;
  /** Headers the request must carry exactly as given, besides the host. */
  headers?: Record<string, string>;
  /** Other parameters of the request, such as response-content-disposition. */
  query?: Record<string, string>;
  now?: Date;
}

/** RFC 3986: everything but letters, digits, "-", "_", "." and "~". */
const encode = (text: string) =>
  encodeURIComponent(text).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const hmac = (key: string | Buffer, text: string) => createHmac("sha256", key).update(text, "utf8").digest();

/** The bucket's own address: its name before the host, at AWS and at R2 alike. */
export function hostOf(config: S3Config): string {
  if (config.host) return config.host;
  return config.endpoint ? `${config.bucket}.${config.endpoint}` : `${config.bucket}.s3.${config.region}.amazonaws.com`;
}

/** A link that lets whoever has it do `method` on `key`, and nothing else, until it expires. */
export function signedLink(config: S3Config, { method, key, expires, headers = {}, query = {}, now = new Date() }: SignedLink): string {
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, ""); // 20130524T000000Z
  const day = stamp.slice(0, 8);
  const scope = `${day}/${config.region}/s3/aws4_request`;
  const host = hostOf(config);

  const signed = Object.entries({ ...headers, host })
    .map(([name, value]) => [name.toLowerCase(), String(value).trim().replace(/\s+/g, " ")] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const signedNames = signed.map(([name]) => name).join(";");

  const parameters: Record<string, string> = {
    ...query,
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${config.accessKeyId}/${scope}`,
    "X-Amz-Date": stamp,
    "X-Amz-Expires": String(Math.min(604_800, Math.max(1, Math.round(expires)))),
    "X-Amz-SignedHeaders": signedNames,
  };
  const queryText = Object.entries(parameters)
    .map(([name, value]) => [encode(name), encode(value)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, value]) => `${name}=${value}`)
    .join("&");
  const path = `/${key.split("/").map(encode).join("/")}`;

  const request = [
    method,
    path,
    queryText,
    ...signed.map(([name, value]) => `${name}:${value}`),
    "",
    signedNames,
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256(request)].join("\n");
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${config.secretAccessKey}`, day), config.region), "s3"), "aws4_request");
  const signature = hmac(signingKey, toSign).toString("hex");

  return `https://${host}${path}?${queryText}&X-Amz-Signature=${signature}`;
}
