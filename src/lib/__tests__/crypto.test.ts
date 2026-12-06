import assert from "node:assert/strict";
import test from "node:test";
import { decryptData, encryptFile } from "../crypto";

test("file encryption encrypts and decrypts file bytes with AES-GCM", async () => {
    const original = new TextEncoder().encode("confidential test contents");
    const encrypted = await encryptFile(new File([original], "note.txt", { type: "text/plain" }), "correct horse battery staple");
    const recovered = await decryptData(
      await encrypted.encryptedData.arrayBuffer(),
      "correct horse battery staple",
      Buffer.from(encrypted.salt).toString("base64"),
      Buffer.from(encrypted.iv).toString("base64"),
    );

    assert.deepEqual(new Uint8Array(await recovered.arrayBuffer()), original);
});

test("file encryption rejects a tampered ciphertext", async () => {
    const encrypted = await encryptFile(new File(["contents"], "note.txt"), "a passphrase");
    const bytes = new Uint8Array(await encrypted.encryptedData.arrayBuffer());
    bytes[0] ^= 1;

    await assert.rejects(decryptData(
      bytes.buffer,
      "a passphrase",
      Buffer.from(encrypted.salt).toString("base64"),
      Buffer.from(encrypted.iv).toString("base64"),
    ));
});

test("file encryption uses fresh salt and IV values for each file", async () => {
    const first = await encryptFile(new File(["same"], "a.txt"), "password");
    const second = await encryptFile(new File(["same"], "b.txt"), "password");

    assert.equal(Buffer.from(first.salt).equals(Buffer.from(second.salt)), false);
    assert.equal(Buffer.from(first.iv).equals(Buffer.from(second.iv)), false);
});
