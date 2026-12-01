import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { runAccountKnowledgeAudit } from '@/lib/ai/kb-audit'

export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const report = await runAccountKnowledgeAudit(supabase, accountId)
    return NextResponse.json(report)
  } catch (err) {
    return toErrorResponse(err)
  }
}
