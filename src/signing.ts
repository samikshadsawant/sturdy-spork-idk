import {
  generateKeyPairSync,
  sign,
  verify,
  type KeyObject
} from "node:crypto";

export interface SignedBody<T> {
  taskId: string;
  nonce: string;
  payload: T;
}

export interface SignedRequest<T> extends SignedBody<T> {
  signature: string;
}

export interface SignedReply<T> extends SignedBody<T> {
  signature: string;
}

export class ProtocolError extends Error {}
export class InvalidReplyError extends ProtocolError {}

export function createAgentIdentity() {
  const keys = generateKeyPairSync("ed25519");
  return {
    publicKey: keys.publicKey.export({ type: "spki", format: "pem" }).toString(),
    signReply<T>(body: SignedBody<T>): SignedReply<T> {
      return {
        ...body,
        signature: sign(null, Buffer.from(JSON.stringify(body)), keys.privateKey).toString("base64")
      };
    }
  };
}

export function createSignedRequest<T>(
  body: SignedBody<T>,
  privateKey: KeyObject
): SignedRequest<T> {
  return {
    ...body,
    signature: sign(null, Buffer.from(JSON.stringify(body)), privateKey).toString("base64")
  };
}

export function verifyEnvelope<T>(
  envelope: SignedRequest<T> | SignedReply<T>,
  publicKey: string
): boolean {
  const { signature, ...body } = envelope;
  return verify(
    null,
    Buffer.from(JSON.stringify(body)),
    publicKey,
    Buffer.from(signature, "base64")
  );
}

export function verifiedReplyPayload<T>(
  reply: SignedReply<T>,
  publicKey: string,
  taskId: string,
  nonce: string
): T {
  if (!verifyEnvelope(reply, publicKey)) {
    throw new InvalidReplyError("Reply signature is invalid.");
  }
  if (reply.taskId !== taskId) {
    throw new InvalidReplyError("Reply taskId does not match the request.");
  }
  if (reply.nonce !== nonce) {
    throw new InvalidReplyError("Reply nonce does not match the request.");
  }
  return reply.payload;
}
