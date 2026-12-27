import type { SupabaseClient } from '@supabase/supabase-js'
import type { AiConfig } from './types'
import { retrieveKnowledge } from './knowledge'
import { buildLiveServiceCatalogExcerpts } from './service-documents-store'

export interface KnowledgeRetrievalResult {
  excerpts: string[]
  documentTitles: string[]
}

interface ActiveKbDoc {
  id: string
  title: string
  category: string
  content: string
  metadata?: Record<string, unknown> | null
  updated_at: string
}

/**
 * Enhanced Knowledge Base retrieval used by the Skill Execution Engine.
 * - Prepends live DB-managed Service Documents & WhatsApp Reply Templates
 *   from `ai_service_catalog` + `ai_reply_templates` as single source of truth.
 * - Excludes internal `_ai_skill*` storage records and `discontinued` documents.
 * - For compact knowledge bases (<= 30 active chunks), returns ALL active
 *   chunks grouped contiguously by document & chunk_index so complete service
 *   lists, rules, documents, and owner info are 100% intact.
 * - Falls back cleanly to `retrieveKnowledge()` for larger KBs or mocked clients.
 */
export async function retrieveKnowledgeWithDetails(
  db: SupabaseClient,
  accountId: string,
  config: Pick<AiConfig, 'embeddingsApiKey'>,
  queryText: string,
  opts: { k?: number; activeServiceHint?: string | null } = {},
): Promise<KnowledgeRetrievalResult> {
  const k = opts.k ?? 24
  const query = queryText.trim()
  if (!query || k <= 0) return { excerpts: [], documentTitles: [] }

  let liveCatalog: KnowledgeRetrievalResult = { excerpts: [], documentTitles: [] }
  try {
    liveCatalog = await buildLiveServiceCatalogExcerpts(
      db,
      accountId,
      query,
      opts.activeServiceHint,
    )
  } catch (err) {
    console.warn('[ai knowledge] live service catalog lookup skipped:', err)
  }

  const mergeWithLiveCatalog = (
    excerpts: string[],
    documentTitles: string[],
  ): KnowledgeRetrievalResult => ({
    excerpts: [...liveCatalog.excerpts, ...excerpts],
    documentTitles: Array.from(
      new Set([...liveCatalog.documentTitles, ...documentTitles]),
    ),
  })

  try {
    const docQuery = db
      .from('ai_knowledge_documents')
      .select('id, title, category, content, metadata, updated_at')
      .eq('account_id', accountId)

    if (typeof (docQuery as unknown as { order?: unknown }).order === 'function') {
      const docRes = await docQuery.order('updated_at', { ascending: false })

      const docs = Array.isArray(docRes?.data)
        ? (docRes.data as ActiveKbDoc[]).filter(
            (d) =>
              d &&
              typeof d.id === 'string' &&
              typeof d.title === 'string' &&
              !d.category?.startsWith('_ai_') &&
              !d.metadata?.discontinued,
          )
        : []

      if (docs.length > 0) {
        const docMap = new Map(docs.map((d) => [d.id, d]))
        const chunkQuery = db
          .from('ai_knowledge_chunks')
          .select('id, document_id, chunk_index, content')
          .eq('account_id', accountId)

        const chunkRes =
          typeof (chunkQuery as unknown as { order?: unknown }).order === 'function'
            ? await chunkQuery.order('chunk_index', { ascending: true })
            : null

        const allActiveChunks = Array.isArray(chunkRes?.data)
          ? chunkRes.data.filter((c) => docMap.has(c.document_id) && c.content?.trim())
          : []

        // Compact KB fast-path: preserve 100% recall across all active KB docs in contiguous order
        if (allActiveChunks.length > 0 && allActiveChunks.length <= 30) {
          const groupedExcerpts: string[] = []
          const usedTitles: string[] = []

          for (const doc of docs) {
            const docChunks = allActiveChunks
              .filter((c) => c.document_id === doc.id)
              .sort((a, b) => a.chunk_index - b.chunk_index)
            if (docChunks.length === 0) continue

            usedTitles.push(doc.title)
            const mergedContent = docChunks.map((c) => c.content.trim()).join('\n\n')
            groupedExcerpts.push(
              `[${doc.title} | Category: ${doc.category || 'general'}]\n${mergedContent}`,
            )
          }

          if (groupedExcerpts.length > 0) {
            return mergeWithLiveCatalog(groupedExcerpts, usedTitles)
          }
        }

        // Direct document fallback if chunks haven't been created yet for a compact KB
        if (allActiveChunks.length === 0 && docs.length <= 15) {
          return mergeWithLiveCatalog(
            docs.map(
              (doc) =>
                `[${doc.title} | Category: ${doc.category || 'general'}]\n${doc.content.trim()}`,
            ),
            docs.map((d) => d.title),
          )
        }
      }
    }
  } catch (err) {
    console.warn('[ai knowledge] detailed retrieval fallback to standard retrieveKnowledge:', err)
  }

  const excerpts = await retrieveKnowledge(db, accountId, config, query, k)
  return mergeWithLiveCatalog(
    excerpts,
    excerpts.length > 0 ? ['Knowledge Base Match'] : [],
  )
}
