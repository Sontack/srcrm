import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  notifyAdminsPrintApprovalReady,
  resolveApprovalNotificationSettings,
  triggerAutoPrintIfEligible,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from '@/lib/print-studio/portal-service';
import { requireRole, toErrorResponse } from '@/lib/auth/account';

/**
 * POST /api/print-studio/payments/verify
 * Handles BOTH:
 * 1) Admin manual approval / payment verification for Static QR & Cash at Shop orders.
 * 2) Customer Razorpay callback verification (HMAC-SHA256 signature verified against DB secret — NEVER trusts client click alone).
 * 3) Razorpay Server Webhook (`x-razorpay-signature` verified against webhook secret).
 */
export async function POST(request: Request) {
  const db = supabaseAdmin();
  const rzpWebhookSig = request.headers.get('x-razorpay-signature');

  // 1) Server-to-Server Razorpay Webhook
  if (rzpWebhookSig) {
    const rawBody = await request.text();
    const payload = JSON.parse(rawBody || '{}') as {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id?: string;
            order_id?: string;
            amount?: number;
            notes?: { print_job_id?: string; account_id?: string };
          };
        };
      };
    };

    const entity = payload.payload?.payment?.entity;
    const jobId = entity?.notes?.print_job_id;
    const accountId = entity?.notes?.account_id;
    if (!jobId || !accountId) {
      return NextResponse.json({ ok: true, ignored: true });
    }

    const { data: portal } = await db
      .from('print_portal_settings')
      .select('payment_webhook_secret_encrypted, approval_notification_settings')
      .eq('account_id', accountId)
      .maybeSingle();

    if (
      !portal?.payment_webhook_secret_encrypted ||
      !verifyRazorpayWebhookSignature({
        rawBody,
        signatureHeader: rzpWebhookSig,
        webhookSecretEncrypted: String(portal.payment_webhook_secret_encrypted),
      })
    ) {
      return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 });
    }

    if (payload.event === 'payment.captured' || payload.event === 'order.paid') {
      const paidInr = Number(((entity?.amount ?? 0) / 100).toFixed(2));
      const nowIso = new Date().toISOString();
      const { data: updatedJob } = await db
        .from('print_jobs')
        .update({
          payment_status: 'paid',
          paid_amount_inr: paidInr,
          payment_reference: String(entity?.id ?? entity?.order_id ?? ''),
          payment_verified_at: nowIso,
          // Always stop at Admin Approval Pending — NEVER auto-print without explicit Admin click
          workflow_stage: 'approval_pending',
          status: 'waiting_admin_approval',
          updated_at: nowIso,
        })
        .eq('id', jobId)
        .eq('account_id', accountId)
        .select('job_code, customer_name, package_name, service_name, job_type, copies')
        .maybeSingle();

      await db.from('print_payment_events').insert({
        account_id: accountId,
        print_job_id: jobId,
        event_type: 'gateway_webhook_verified_paid',
        payment_mode: 'online',
        provider: 'razorpay',
        amount_inr: paidInr,
        provider_payment_id: entity?.id ?? null,
        provider_order_id: entity?.order_id ?? null,
        signature_verified: true,
        notes: `Verified via Razorpay webhook (${payload.event}). Sent to CRM Admin Approval Queue.`,
      });

      const notifSettings = resolveApprovalNotificationSettings(portal.approval_notification_settings);
      if (notifSettings.notifyOnPaidOrder && updatedJob) {
        await notifyAdminsPrintApprovalReady(db, {
          accountId,
          jobId,
          jobCode: String(updatedJob.job_code),
          customerName: String(updatedJob.customer_name || 'Customer'),
          packageLabel: String(
            updatedJob.package_name || updatedJob.service_name || updatedJob.job_type,
          ),
          copies: Number(updatedJob.copies || 1),
          paymentStatus: 'paid',
          estimatedAmountInr: paidInr,
        });
      }
    }

    return NextResponse.json({ ok: true });
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  // 2) Customer Razorpay Checkout Callback Signature Verification
  if (body.action === 'verify_razorpay_callback') {
    const jobId = String(body.printJobId ?? '');
    const orderId = String(body.razorpayOrderId ?? '');
    const paymentId = String(body.razorpayPaymentId ?? '');
    const signature = String(body.razorpaySignature ?? '');

    if (!jobId || !orderId || !paymentId || !signature) {
      return NextResponse.json({ error: 'Missing payment verification parameters.' }, { status: 400 });
    }

    const { data: job } = await db
      .from('print_jobs')
      .select('id, account_id, job_code, customer_name, package_name, service_name, job_type, copies, estimated_amount_inr')
      .eq('id', jobId)
      .maybeSingle();

    if (!job) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

    const { data: portal } = await db
      .from('print_portal_settings')
      .select('payment_gateway_secret_encrypted, approval_notification_settings')
      .eq('account_id', job.account_id)
      .maybeSingle();

    if (
      !portal?.payment_gateway_secret_encrypted ||
      !verifyRazorpayPaymentSignature({
        orderId,
        paymentId,
        signature,
        keySecretEncrypted: String(portal.payment_gateway_secret_encrypted),
      })
    ) {
      await db.from('print_payment_events').insert({
        account_id: job.account_id,
        print_job_id: job.id,
        event_type: 'gateway_signature_failed',
        payment_mode: 'online',
        provider: 'razorpay',
        provider_payment_id: paymentId,
        provider_order_id: orderId,
        signature_verified: false,
        notes: 'Signature check failed — order NOT marked paid.',
      });
      return NextResponse.json(
        { error: 'Payment signature could not be verified. Order remains unpaid.' },
        { status: 400 },
      );
    }

    const nowIso = new Date().toISOString();
    await db
      .from('print_jobs')
      .update({
        payment_status: 'paid',
        paid_amount_inr: job.estimated_amount_inr,
        payment_reference: paymentId,
        payment_verified_at: nowIso,
        // Keep in Approval Pending until Admin explicitly clicks Approve & Print
        workflow_stage: 'approval_pending',
        status: 'waiting_admin_approval',
        updated_at: nowIso,
      })
      .eq('id', job.id);

    await db.from('print_payment_events').insert({
      account_id: job.account_id,
      print_job_id: job.id,
      event_type: 'gateway_signature_verified_paid',
      payment_mode: 'online',
      provider: 'razorpay',
      amount_inr: job.estimated_amount_inr,
      provider_payment_id: paymentId,
      provider_order_id: orderId,
      signature_verified: true,
      notes: 'HMAC-SHA256 verified Razorpay payment. Awaiting explicit Admin Print Approval.',
    });

    const notifSettings = resolveApprovalNotificationSettings(portal.approval_notification_settings);
    if (notifSettings.notifyOnPaidOrder) {
      await notifyAdminsPrintApprovalReady(db, {
        accountId: String(job.account_id),
        jobId: String(job.id),
        jobCode: String(job.job_code),
        customerName: String(job.customer_name || 'Customer'),
        packageLabel: String(job.package_name || job.service_name || job.job_type),
        copies: Number(job.copies || 1),
        paymentStatus: 'paid',
        estimatedAmountInr: Number(job.estimated_amount_inr || 0),
      });
    }

    return NextResponse.json({
      verified: true,
      paymentStatus: 'paid',
      workflowStage: 'approval_pending',
    });
  }

  // 3) Admin Manual Verification / Cash Approval / Hold / Reject
  try {
    const { supabase, accountId, userId } = await requireRole('admin');
    const jobId = String(body.printJobId ?? '');
    const decision = String(body.decision ?? ''); // 'approve_paid_and_queue' | 'approve_paid_only' | 'hold' | 'reject'

    if (!jobId || !['approve_paid_and_queue', 'approve_paid_only', 'hold', 'reject'].includes(decision)) {
      return NextResponse.json({ error: 'Valid printJobId and admin decision are required.' }, { status: 400 });
    }

    const { data: job } = await supabase
      .from('print_jobs')
      .select('*')
      .eq('account_id', accountId)
      .eq('id', jobId)
      .maybeSingle();

    if (!job) return NextResponse.json({ error: 'Print job not found' }, { status: 404 });

    const nowIso = new Date().toISOString();

    if (decision === 'reject') {
      await supabase
        .from('print_jobs')
        .update({
          workflow_stage: 'rejected',
          status: 'cancelled',
          payment_status: job.payment_status === 'paid' ? 'paid' : 'failed',
          failure_reason: String(body.reason ?? 'Rejected by administrator'),
          updated_at: nowIso,
        })
        .eq('id', jobId);

      await supabase.from('print_payment_events').insert({
        account_id: accountId,
        print_job_id: jobId,
        event_type: 'admin_rejected_order',
        payment_mode: job.payment_mode,
        provider: 'manual',
        actor_user_id: userId,
        notes: String(body.reason ?? 'Rejected by administrator'),
      });

      return NextResponse.json({ ok: true, status: 'rejected' });
    }

    if (decision === 'hold') {
      await supabase
        .from('print_jobs')
        .update({
          workflow_stage: 'approval_pending',
          status: 'waiting_admin_approval',
          updated_at: nowIso,
        })
        .eq('id', jobId);
      return NextResponse.json({ ok: true, status: 'approval_pending' });
    }

    // Admin manually verified Static QR / Cash collection
    await supabase
      .from('print_jobs')
      .update({
        payment_status: 'paid',
        paid_amount_inr: Number(body.paidAmountInr ?? job.estimated_amount_inr ?? 0),
        payment_verified_at: nowIso,
        payment_verified_by: userId,
        workflow_stage: 'approved',
        status: 'ready_to_print',
        admin_approved_by: userId,
        admin_approved_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', jobId);

    await supabase.from('print_payment_events').insert({
      account_id: accountId,
      print_job_id: jobId,
      event_type:
        job.payment_mode === 'cash' ? 'admin_cash_collected_approved' : 'admin_qr_payment_verified',
      payment_mode: job.payment_mode || 'cash',
      provider: 'admin_verified',
      amount_inr: Number(body.paidAmountInr ?? job.estimated_amount_inr ?? 0),
      signature_verified: true,
      actor_user_id: userId,
      notes: String(body.notes ?? 'Verified and approved by administrator.'),
    });

    if (decision === 'approve_paid_and_queue') {
      const qRes = await triggerAutoPrintIfEligible(db, {
        accountId,
        printJobId: jobId,
        actorUserId: userId,
        reason: 'Admin verified payment & approved automatic print queue.',
      });
      return NextResponse.json({ ok: true, status: 'queued', queueResult: qRes });
    }

    return NextResponse.json({ ok: true, status: 'approved' });
  } catch (err) {
    return toErrorResponse(err);
  }
}
