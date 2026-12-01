import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { blockTarget, unblockTarget } from '@/lib/inbox/blocking'

/**
 * GET /api/inbox/blocked
 * List all blocked numbers and contacts for the caller's account.
 */
export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const { data, error } = await supabase
      .from('blocked_numbers')
      .select('*, contact:contacts(id, name, phone, company, wa_username)')
      .eq('account_id', accountId)
      .order('blocked_at', { ascending: false })

    if (error) {
      // Graceful fallback if migration 066 hasn't been applied yet on a staging DB
      if (error.code === 'PGRST205' || error.code === '42P01') {
        return NextResponse.json({ blockedNumbers: [], schemaPending: true })
      }
      throw new Error(error.message)
    }

    return NextResponse.json({ blockedNumbers: data ?? [] })
  } catch (error) {
    return toErrorResponse(error)
  }
}

/**
 * POST /api/inbox/blocked
 * Block a phone number, contact, or conversation.
 */
export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => ({}))) as {
      phone?: string
      contactId?: string
      conversationId?: string
      waUserId?: string
      reason?: string
    }

    if (!body.phone?.trim() && !body.contactId && !body.conversationId && !body.waUserId) {
      return NextResponse.json(
        { error: 'Provide a phone number, contact, or conversation to block' },
        { status: 400 },
      )
    }

    const result = await blockTarget(supabaseAdmin(), accountId, userId, {
      phone: body.phone,
      contactId: body.contactId,
      conversationId: body.conversationId,
      waUserId: body.waUserId,
      reason: body.reason,
    })

    return NextResponse.json({ success: true, result })
  } catch (error) {
    return toErrorResponse(error)
  }
}

/**
 * DELETE /api/inbox/blocked
 * Unblock a phone number / contact / conversation and restore conversation to Open.
 */
export async function DELETE(request: Request) {
  try {
    const { accountId, userId } = await requireRole('agent')
    const url = new URL(request.url)
    const body = (await request.json().catch(() => ({}))) as {
      blockId?: string
      phone?: string
      contactId?: string
      conversationId?: string
    }

    const blockId = body.blockId || url.searchParams.get('blockId') || undefined
    const phone = body.phone || url.searchParams.get('phone') || undefined
    const contactId = body.contactId || url.searchParams.get('contactId') || undefined
    const conversationId =
      body.conversationId || url.searchParams.get('conversationId') || undefined

    if (!blockId && !phone && !contactId && !conversationId) {
      return NextResponse.json(
        { error: 'Provide blockId, phone, contactId, or conversationId to unblock' },
        { status: 400 },
      )
    }

    const result = await unblockTarget(supabaseAdmin(), accountId, userId, {
      blockId,
      phone,
      contactId,
      conversationId,
    })

    return NextResponse.json({ success: true, result })
  } catch (error) {
    return toErrorResponse(error)
  }
}
