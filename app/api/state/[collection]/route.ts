import { NextRequest, NextResponse } from "next/server";
import { requireWriteAuth } from "@/lib/server/auth";
import {
  STATE_COLLECTIONS,
  getState,
  isStateCollection,
  persistenceInfo,
  setState,
} from "@/lib/server/stateStore";

/**
 * Estado persistido do painel por coleção (whitelist em stateStore).
 *
 * GET  /api/state/<collection>          → { collection, value, persistence }
 * PUT  /api/state/<collection> { value } → grava (escrita protegida)
 * POST idem ao PUT.
 *
 * Leitura aberta; escrita passa por requireWriteAuth (aberta enquanto
 * PANEL_ADMIN_TOKEN não estiver setada). `persistence` diz honestamente se
 * o estado é durável (KV) ou efêmero local.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function invalidCollection(collection: string) {
  return NextResponse.json(
    {
      error: `Coleção inválida: "${collection}".`,
      collections: [...STATE_COLLECTIONS],
    },
    { status: 400 },
  );
}

function errorResponse(e: unknown, fallback: string) {
  const status = (e as { status?: number })?.status ?? 500;
  return NextResponse.json(
    { error: e instanceof Error ? e.message : fallback },
    { status },
  );
}

export async function GET(
  _request: NextRequest,
  { params }: { params: { collection: string } },
) {
  if (!isStateCollection(params.collection)) return invalidCollection(params.collection);
  try {
    const value = await getState(params.collection, null);
    return NextResponse.json({
      collection: params.collection,
      value,
      persistence: persistenceInfo(),
    });
  } catch (e) {
    return errorResponse(e, "Não foi possível ler o estado.");
  }
}

async function writeState(
  request: NextRequest,
  params: { collection: string },
) {
  const denied = requireWriteAuth(request);
  if (denied) return denied;
  if (!isStateCollection(params.collection)) return invalidCollection(params.collection);
  try {
    const body: unknown = await request.json();
    // Contrato: { value }. Tolerância: corpo sem a chave "value" (array,
    // primitivo ou objeto de configuração) é tratado como o próprio valor.
    const value =
      body !== null &&
      typeof body === "object" &&
      !Array.isArray(body) &&
      Object.prototype.hasOwnProperty.call(body, "value")
        ? (body as { value: unknown }).value
        : body;
    const result = await setState(params.collection, value);
    return NextResponse.json({
      ok: true,
      collection: params.collection,
      value,
      persistence: { ...persistenceInfo(), ...result },
    });
  } catch (e) {
    if (e instanceof SyntaxError) {
      return NextResponse.json(
        { error: "Corpo inválido: esperado JSON { value }." },
        { status: 400 },
      );
    }
    return errorResponse(e, "Não foi possível gravar o estado.");
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: { collection: string } },
) {
  return writeState(request, params);
}

export async function POST(
  request: NextRequest,
  { params }: { params: { collection: string } },
) {
  return writeState(request, params);
}
