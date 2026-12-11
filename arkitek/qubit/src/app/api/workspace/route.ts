import { isValidAddress } from "@/lib/bytes";
import type { SchemeId } from "@/lib/pq";
import { IMPLEMENTED } from "@/lib/pq";
import {
  airdrop,
  createWallet,
  currentUser,
  deleteWallet,
  ensureUser,
  getWorkspace,
  logout,
  spend,
  submit,
  verifyAnchor,
} from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (error: unknown) =>
  Response.json({ error: error instanceof Error ? error.message : "Something went wrong." }, { status: 400 });

export async function GET() {
  try {
    const user = await ensureUser();
    return Response.json(await getWorkspace(user.id, user));
  } catch (error) {
    console.error(error);
    return Response.json({ error: error instanceof Error ? error.message : "Unable to load workspace." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await ensureUser();
    const body = await request.json();
    switch (body?.action) {
      case "wallet.create": {
        const scheme = (IMPLEMENTED.includes(body.scheme) ? body.scheme : "falcon-512") as SchemeId;
        const created = await createWallet({ userId: user.id, name: String(body.name ?? ""), scheme });
        return Response.json({
          mnemonic: created.mnemonic,
          address: created.wallet.address,
          workspace: await getWorkspace(user.id, user),
        });
      }
      case "wallet.delete": {
        if (!body.id) throw new Error("Wallet id is required.");
        await deleteWallet(user.id, String(body.id));
        return Response.json(await getWorkspace(user.id, user));
      }
      case "wallet.airdrop": {
        if (!body.id) throw new Error("Wallet id is required.");
        await airdrop(user.id, String(body.id), Number(body.sol) || 1);
        return Response.json(await getWorkspace(user.id, user));
      }
      case "transaction.spend": {
        const recipient = String(body.recipient ?? "").trim();
        if (!isValidAddress(recipient)) throw new Error("That is not a valid Solana address.");
        const lamports = Number(body.sol);
        if (!Number.isFinite(lamports) || lamports <= 0) throw new Error("Enter an amount greater than zero.");
        const toLamports = Math.round(lamports * 1_000_000_000);
        if (toLamports > 1_000_000_000_000) throw new Error("That is more SOL than exists.");
        await spend({ userId: user.id, walletId: String(body.walletId ?? ""), recipient, lamports: toLamports });
        return Response.json(await getWorkspace(user.id, user));
      }
      case "transaction.retry": {
        if (!body.id) throw new Error("Transaction id is required.");
        await submit(String(body.id), user.id);
        return Response.json(await getWorkspace(user.id, user));
      }
      case "transaction.verifyAnchor": {
        if (!body.id) throw new Error("Transaction id is required.");
        return Response.json({ anchor: await verifyAnchor(user.id, String(body.id)) });
      }
      case "auth.logout": {
        await logout();
        return Response.json({ ok: true });
      }
      case "session.peek": {
        const existing = await currentUser();
        return Response.json({ signedIn: Boolean(existing) });
      }
      default:
        return fail(new Error("Unknown action."));
    }
  } catch (error) {
    console.error(error);
    return fail(error);
  }
}
