import { NextResponse } from "next/server";
import insights from "@/data/insights.json";

export async function GET() {
  return NextResponse.json(insights);
}
