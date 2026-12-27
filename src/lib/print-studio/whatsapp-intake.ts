import type { SupabaseClient } from '@supabase/supabase-js';
import { downloadMedia, getMediaUrl } from '@/lib/whatsapp/meta-api';
import { engineSendText } from '@/lib/flows/meta-send';
import { generateJobCode, DEFAULT_PRINT_SETTINGS } from './constants';
import { inspectPrintBuffer } from './image-pdf-processor';
import { runQualityCheckAgent } from './print-agents-runner';
import { uploadPrivatePrintFile } from './storage-helper';
import type { IncomingWhatsAppMessage } from '@/lib/whatsapp/inbound-message-parser';

/**
 * Pure parser for customer print confirmation replies (Bengali / English / Banglish).
 * Never assumes YES on ambiguous or unrelated messages.
 */
export function classifyPrintConfirmationText(
  text: string,
): 'yes_all' | 'no' | 'ambiguous' {
  const clean = text.trim().toLowerCase();
  if (!clean) return 'ambiguous';

  if (
    /^(না|না\s*ধন্যবাদ|না\s*প্রিন্ট\s*করব\s*না|প্রিন্ট\s*করবেন\s*না|প্রিন্ট\s*লাগবে\s*না|থাক|দরকার\s*নেই)(?:$|\s|[।,!?.])|^(no|nope|don'?t\s*print|cancel|na|lagbe\s*na)\b/i.test(
      clean,
    ) ||
    /প্রিন্ট\s*করার\s*দরকার\s*নেই|করব\s*না/.test(clean)
  ) {
    return 'no';
  }

  if (
    /^(হ্যাঁ|হ্যা|হাঁ|জি|জী|অবশ্যই|সবগুলো|সব|দিন|করুন|প্রিন্ট\s*করুন|হবে)(?:$|\s|[।,!?.])|^(yes|yep|yeah|ok|okay|sure|print(\s*(it|all|please))?|haan|ha|ji|sob(\s*gulo)?)\b/i.test(
      clean,
    ) ||
    /প্রিন্ট\s*করে\s*দিন|প্রিন্ট\s*চাই|পাসপোর্ট\s*ছবি\s*করব/.test(clean)
  ) {
    return 'yes_all';
  }

  return 'ambiguous';
}

export async function logPrintJobEvent(
  db: SupabaseClient,
  args: {
    accountId: string;
    printJobId: string;
    eventType: string;
    actorType:
      | 'customer'
      | 'chat_agent'
      | 'document_agent'
      | 'photo_agent'
      | 'ocr_agent'
      | 'quality_agent'
      | 'admin'
      | 'print_agent'
      | 'system';
    actorName?: string;
    fromStatus?: string | null;
    toStatus?: string | null;
    message: string;
    metadata?: Record<string, unknown>;
  },
) {
  await db.from('print_job_events').insert({
    account_id: args.accountId,
    print_job_id: args.printJobId,
    event_type: args.eventType,
    actor_type: args.actorType,
    actor_name: args.actorName ?? args.actorType,
    from_status: args.fromStatus ?? null,
    to_status: args.toStatus ?? null,
    message: args.message,
    metadata: args.metadata ?? {},
  });
}

/**
 * Handles an incoming WhatsApp media/document message (`image`, `document`, `unsupported`):
 * 1. Checks idempotency by WhatsApp message ID.
 * 2. Downloads original bytes privately from Meta Cloud API (no public bucket).
 * 3. Stores original file + inspects type, page count, dimensions & quality.
 * 4. Quality Checking Agent checks readability; if blurry/unreadable, notifies customer
 *    politely in Bengali without creating an infinite loop.
 * 5. Otherwise asks politely in Bengali whether they want to print (or all vs selected
 *    when multiple unconfirmed docs arrive together). NEVER prints without admin approval.
 */
export async function handleInboundMediaForPrintStudio(
  db: SupabaseClient,
  args: {
    accountId: string;
    conversationId: string;
    contactId: string;
    configOwnerUserId: string;
    customerName: string;
    customerPhone: string;
    accessToken: string;
    message: IncomingWhatsAppMessage;
    contentType: string;
  },
): Promise<{ createdJobId: string | null }> {
  const { message, accountId, conversationId } = args;

  const isDocument = message.type === 'document' && message.document?.id;
  const isImage = message.type === 'image' && message.image?.id;
  const isUnsupportedAttachment =
    args.contentType === 'unsupported' || (!isDocument && !isImage);

  if (!isDocument && !isImage && !isUnsupportedAttachment) {
    return { createdJobId: null };
  }

  // Only intercept actual document/image/unsupported payloads (skip plain text, audio, video, reactions)
  if (!isDocument && !isImage && args.contentType !== 'unsupported') {
    return { createdJobId: null };
  }

  const idempotencyKey = `wa:${accountId}:${message.id}`;
  const { data: existingJob } = await db
    .from('print_jobs')
    .select('id')
    .eq('idempotency_key', idempotencyKey)
    .maybeSingle();

  if (existingJob) {
    return { createdJobId: existingJob.id as string };
  }

  // Load account retention setting (default 7 days)
  const { data: acctSettings } = await db
    .from('print_settings')
    .select('retention_days')
    .eq('account_id', accountId)
    .is('print_job_id', null)
    .maybeSingle();
  const retentionDays = Number(
    acctSettings?.retention_days ?? DEFAULT_PRINT_SETTINGS.retention_days,
  );
  const retentionExpiresAt = new Date(
    Date.now() + retentionDays * 86400_000,
  ).toISOString();

  // Unsupported attachment: preserve audit row cleanly, do not silently discard
  if (isUnsupportedAttachment) {
    const { data: unsupportedJob } = await db
      .from('print_jobs')
      .insert({
        account_id: accountId,
        job_code: generateJobCode(),
        conversation_id: conversationId,
        contact_id: args.contactId,
        inbound_message_id: message.id,
        customer_name: args.customerName,
        customer_phone: args.customerPhone,
        original_message_text: `[Unsupported file: ${message.type}]`,
        job_type: 'unsupported',
        status: 'needs_manual_review',
        quality_status: 'poor_rejected',
        quality_issues: [
          `Customer sent "${message.type}" which is not directly printable. Ask for PDF, JPG, or PNG.`,
        ],
        idempotency_key: idempotencyKey,
        retention_expires_at: retentionExpiresAt,
      })
      .select('id')
      .single();

    if (unsupportedJob?.id) {
      await logPrintJobEvent(db, {
        accountId,
        printJobId: String(unsupportedJob.id),
        eventType: 'unsupported_received',
        actorType: 'quality_agent',
        toStatus: 'needs_manual_review',
        message: `Received unsupported media type (${message.type}).`,
      });
    }
    return { createdJobId: unsupportedJob?.id ? String(unsupportedJob.id) : null };
  }

  const mediaId = String(isDocument ? message.document!.id : message.image!.id);
  const declaredMime = isDocument
    ? message.document?.mime_type || 'application/pdf'
    : message.image?.mime_type || 'image/jpeg';
  const fileName = isDocument
    ? message.document?.filename || `document-${message.id.slice(-6)}.pdf`
    : `photo-${message.id.slice(-6)}.jpg`;
  const caption =
    (isDocument ? message.document?.caption : message.image?.caption) ?? '';

  // Insert downloading job placeholder
  const { data: createdJob, error: jobErr } = await db
    .from('print_jobs')
    .insert({
      account_id: accountId,
      job_code: generateJobCode(),
      conversation_id: conversationId,
      contact_id: args.contactId,
      inbound_message_id: message.id,
      customer_name: args.customerName,
      customer_phone: args.customerPhone,
      original_message_text: caption || `[${fileName}]`,
      job_type: isImage ? 'photo' : 'document',
      status: 'downloading',
      idempotency_key: idempotencyKey,
      retention_expires_at: retentionExpiresAt,
    })
    .select('id, job_code')
    .single();

  if (jobErr || !createdJob) {
    return { createdJobId: null };
  }

  const printJobId = String(createdJob.id);

  try {
    const mediaMeta = await getMediaUrl({
      mediaId,
      accessToken: args.accessToken,
    });
    const downloaded = await downloadMedia({
      downloadUrl: mediaMeta.url,
      accessToken: args.accessToken,
    });

    const buffer = downloaded.buffer;
    const mimeType = mediaMeta.mimeType || downloaded.contentType || declaredMime;
    const inspection = await inspectPrintBuffer(buffer, mimeType, fileName);

    const { path: storagePath, sha256 } = await uploadPrivatePrintFile(db, {
      accountId,
      jobId: printJobId,
      subRole: 'originals',
      fileName,
      mimeType,
      buffer,
    });

    await db.from('print_job_files').insert({
      account_id: accountId,
      print_job_id: printJobId,
      whatsapp_media_id: mediaId,
      file_role: 'original',
      file_name: fileName,
      mime_type: mimeType,
      file_size: buffer.length,
      storage_path: storagePath,
      sha256,
      page_count: inspection.pageCount,
      image_width: inspection.width,
      image_height: inspection.height,
      detected_kind: inspection.detectedKind,
      metadata: {
        estimatedDpi: inspection.estimatedDpi,
        qualityIssues: inspection.qualityIssues,
      },
    });

    // Quality check coordination (local first; optional Quality Agent vision)
    let sampleDataUrl: string | null = null;
    if (
      (inspection.detectedKind === 'photo' || inspection.detectedKind === 'document') &&
      mimeType.startsWith('image/') &&
      buffer.length <= 2 * 1024 * 1024
    ) {
      sampleDataUrl = `data:${mimeType};base64,${buffer.toString('base64')}`;
    }

    const quality = await runQualityCheckAgent(db, {
      accountId,
      printJobId,
      fileSha256: sha256,
      localIssues: inspection.qualityIssues,
      localStatus: inspection.qualityStatus,
      imageBase64DataUrl: sampleDataUrl,
    });

    const wantsPassportFromCaption = /পাসপোর্ট|passport/i.test(caption);
    const jobType =
      wantsPassportFromCaption || inspection.detectedKind === 'photo'
        ? wantsPassportFromCaption
          ? 'passport_photo'
          : 'photo'
        : inspection.detectedKind === 'unsupported'
          ? 'unsupported'
          : 'document';

    if (!quality.isReadable && quality.customerNoticeBn) {
      await db
        .from('print_jobs')
        .update({
          job_type: jobType,
          status: 'needs_manual_review',
          quality_status: quality.recommendation,
          quality_issues: quality.issues,
          updated_at: new Date().toISOString(),
        })
        .eq('id', printJobId);

      await logPrintJobEvent(db, {
        accountId,
        printJobId,
        eventType: 'quality_rejected_notified_customer',
        actorType: 'quality_agent',
        fromStatus: 'downloading',
        toStatus: 'needs_manual_review',
        message: 'Poor quality detected; Quality Agent notified Chatting Agent to request clearer file.',
        metadata: { issues: quality.issues },
      });

      // Politely notify customer via WhatsApp (only if we haven't already sent a blur notice in last 60s)
      const { data: recentPrompt } = await db
        .from('print_jobs')
        .select('id')
        .eq('account_id', accountId)
        .eq('conversation_id', conversationId)
        .eq('quality_status', 'poor_rejected')
        .gte('created_at', new Date(Date.now() - 60_000).toISOString())
        .neq('id', printJobId)
        .limit(1);

      if (!recentPrompt || recentPrompt.length === 0) {
        await engineSendText({
          accountId,
          userId: args.configOwnerUserId,
          conversationId,
          contactId: args.contactId,
          text: quality.customerNoticeBn,
          aiGenerated: true,
        }).catch(() => undefined);
      }

      return { createdJobId: printJobId };
    }

    // Check if another unconfirmed print job from this conversation was received in the last 10 mins
    const { data: existingWaiting } = await db
      .from('print_jobs')
      .select('id')
      .eq('account_id', accountId)
      .eq('conversation_id', conversationId)
      .eq('status', 'waiting_customer_confirmation')
      .neq('id', printJobId)
      .gte('created_at', new Date(Date.now() - 10 * 60_000).toISOString());

    const nowIso = new Date().toISOString();
    await db
      .from('print_jobs')
      .update({
        job_type: jobType,
        status: 'waiting_customer_confirmation',
        quality_status: quality.recommendation,
        quality_issues: quality.issues,
        confirmation_prompt_sent_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', printJobId);

    await logPrintJobEvent(db, {
      accountId,
      printJobId,
      eventType: 'media_received_asking_confirmation',
      actorType: 'chat_agent',
      fromStatus: 'downloading',
      toStatus: 'waiting_customer_confirmation',
      message: `Stored original file (${fileName}, ${inspection.pageCount} page(s)) and asked customer for print confirmation.`,
    });

    const isMultipleBatch = (existingWaiting?.length ?? 0) > 0;
    const promptText = isMultipleBatch
      ? 'আপনি একাধিক ডকুমেন্ট পাঠিয়েছেন। আপনি কি সবগুলো প্রিন্ট করতে চান, নাকি শুধু নির্দিষ্ট কোনো ফাইল প্রিন্ট করতে চান?'
      : 'আপনি যে ডকুমেন্টটি পাঠিয়েছেন, সেটি কি প্রিন্ট করতে চান?';

    // Coalesce burst uploads: only send one prompt per 8 seconds when multiple docs arrive in one burst
    const { data: recentSent } = await db
      .from('print_jobs')
      .select('id')
      .eq('account_id', accountId)
      .eq('conversation_id', conversationId)
      .neq('id', printJobId)
      .gte('confirmation_prompt_sent_at', new Date(Date.now() - 8000).toISOString())
      .limit(1);

    if (!recentSent || recentSent.length === 0) {
      await engineSendText({
        accountId,
        userId: args.configOwnerUserId,
        conversationId,
        contactId: args.contactId,
        text: promptText,
        aiGenerated: true,
      }).catch(() => undefined);
    }

    return { createdJobId: printJobId };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Media download failed';
    await db
      .from('print_jobs')
      .update({
        status: 'failed',
        failure_reason: errMsg,
        updated_at: new Date().toISOString(),
      })
      .eq('id', printJobId);

    await logPrintJobEvent(db, {
      accountId,
      printJobId,
      eventType: 'media_download_failed',
      actorType: 'system',
      fromStatus: 'downloading',
      toStatus: 'failed',
      message: errMsg,
    });
    return { createdJobId: printJobId };
  }
}

/**
 * Checks whether a customer's incoming text reply answers a pending
 * `waiting_customer_confirmation` print job.
 * - YES -> moves jobs to `ready_to_print` (or `needs_manual_review`), NEVER starts physical print automatically.
 * - NO  -> moves jobs to `cancelled`.
 */
export async function handleCustomerPrintConfirmationReply(
  db: SupabaseClient,
  args: {
    accountId: string;
    conversationId: string;
    contactId: string;
    configOwnerUserId: string;
    inboundText: string;
  },
): Promise<{ handled: boolean }> {
  const { data: waitingJobs } = await db
    .from('print_jobs')
    .select('id, job_code, job_type, quality_status')
    .eq('account_id', args.accountId)
    .eq('conversation_id', args.conversationId)
    .eq('status', 'waiting_customer_confirmation')
    .order('created_at', { ascending: false })
    .limit(10);

  if (!waitingJobs || waitingJobs.length === 0) {
    return { handled: false };
  }

  const decision = classifyPrintConfirmationText(args.inboundText);
  if (decision === 'ambiguous') {
    // Do NOT assume permission when customer didn't answer YES/NO clearly
    return { handled: false };
  }

  const nowIso = new Date().toISOString();

  if (decision === 'yes_all') {
    for (const job of waitingJobs) {
      const nextStatus =
        job.quality_status === 'needs_review' ? 'needs_manual_review' : 'ready_to_print';
      await db
        .from('print_jobs')
        .update({
          status: nextStatus,
          customer_confirmed_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', job.id);

      await logPrintJobEvent(db, {
        accountId: args.accountId,
        printJobId: String(job.id),
        eventType: 'customer_confirmed_print',
        actorType: 'customer',
        fromStatus: 'waiting_customer_confirmation',
        toStatus: nextStatus,
        message: 'Customer confirmed print via WhatsApp; queued for operator review & final admin print approval.',
      });
    }

    await engineSendText({
      accountId: args.accountId,
      userId: args.configOwnerUserId,
      conversationId: args.conversationId,
      contactId: args.contactId,
      text: 'ধন্যবাদ! আপনার ফাইলটি প্রিন্ট প্রস্তুতির জন্য গ্রহণ করা হয়েছে। আমাদের প্রতিনিধি যাচাই করে প্রিন্ট প্রস্তুত করবেন।',
      aiGenerated: true,
    }).catch(() => undefined);

    return { handled: true };
  }

  // decision === 'no'
  for (const job of waitingJobs) {
    await db
      .from('print_jobs')
      .update({
        status: 'cancelled',
        failure_reason: 'Customer chose not to print this file.',
        updated_at: nowIso,
      })
      .eq('id', job.id);

    await logPrintJobEvent(db, {
      accountId: args.accountId,
      printJobId: String(job.id),
      eventType: 'customer_declined_print',
      actorType: 'customer',
      fromStatus: 'waiting_customer_confirmation',
      toStatus: 'cancelled',
      message: 'Customer replied NO; job cancelled and NOT added to print queue.',
    });
  }

  await engineSendText({
    accountId: args.accountId,
    userId: args.configOwnerUserId,
    conversationId: args.conversationId,
    contactId: args.contactId,
    text: 'ঠিক আছে, এটি প্রিন্ট তালিকায় যোগ করা হয়নি। অন্য কোনো সাহায্য লাগলে জানাবেন।',
    aiGenerated: true,
  }).catch(() => undefined);

  return { handled: true };
}
