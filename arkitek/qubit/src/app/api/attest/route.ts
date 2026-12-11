import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, ready } from "@/db";
import { wallets } from "@/db/schema";
import { toBase64 } from "@/lib/bytes";
import { messageClaim, attestSpend, verifyAttestation } from "@/lib/keys";
import { DOMAINS, footprint, type SchemeId } from "@/lib/pq";
import { ensureUser } from "@/lib/store";
import { open } from "@/lib/vault";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Signature lab: sign an arbitrary message with a wallet's post-quantum key,
 * verify the result, and report what the signature would cost a transaction.
 *
 * The message is domain-separated from spends, so a lab signature can never be
 * replayed as a spend authorisation.
 */
export async function POST(request: Request) {
  try {
    const user = await ensureUser();
    const body = await request.json();
    const message = String(body.message ?? "");
    if (!message.trim()) return Response.json({ error: "Enter a message to attest." }, { status: 400 });
    if (message.length > 2000) return Response.json({ error: "Keep the message under 2,000 characters." }, { status: 400 });

    await ready();
    const [wallet] = await db
      .select()
      .from(wallets)
      .where(and(eq(wallets.id, String(body.walletId ?? "")), eq(wallets.userId, user.id)))
      .limit(1);
    if (!wallet) return Response.json({ error: "Wallet not found." }, { status: 404 });

    const scheme = wallet.pqScheme as SchemeId;
    const claim = messageClaim(DOMAINS.message, wallet.address, message, randomUUID());
    const attestation = attestSpend(claim, scheme, open(wallet.pqSecretSealed));
    const valid = verifyAttestation(claim, attestation.signature, wallet.pqPublicKey, scheme);

    return Response.json({
      scheme,
      signature: attestation.signature,
      signatureBytes: attestation.bytes,
      publicKey: wallet.pqPublicKey,
      address: wallet.address,
      claim,
      valid,
      footprint: footprint(scheme, attestation.bytes),
      tamperCheck: verifyAttestation({ ...claim, recipient: `${message} ` }, attestation.signature, wallet.pqPublicKey, scheme),
      publicKeyBytes: Buffer.from(wallet.pqPublicKey, "base64").length,
      signatureB64: toBase64(Buffer.from(attestation.signature, "base64")),
    });
  } catch (error) {
    console.error(error);
    return Response.json({ error: error instanceof Error ? error.message : "Unable to attest." }, { status: 500 });
  }
}
