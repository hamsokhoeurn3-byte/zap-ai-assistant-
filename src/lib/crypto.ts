import crypto from "crypto";

function getEncryptionKey(): Buffer {
  const secret = (process.env.TOKEN_ENCRYPTION_KEY || process.env.AUTH_SECRET || "").trim();
  if (secret.length < 32) {
    throw new Error(
      "AUTH_SECRET (or TOKEN_ENCRYPTION_KEY) must be at least 32 characters to encrypt integration tokens."
    );
  }
  return crypto.createHash("sha256").update(secret).digest();
}

export function encryptToken(plainText: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptToken(payload: string): string {
  const parts = payload.split(":");
  if (parts.length !== 3) {
    throw new Error("Stored integration token format is invalid.");
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivB64, "base64")
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}
