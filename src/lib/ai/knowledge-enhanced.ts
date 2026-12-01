import type { SupabaseClient } from '@supabase/supabase-js'
import type { AiConfig } from './types'
import { retrieveKnowledge } from './knowledge'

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
 * - Excludes internal `_ai_skill*` storage records and `discontinued` documents.
 * - For compact knowledge bases (<= 30 active chunks), returns ALL active
 *   chunks grouped contiguously by document & chunk_index so complete service
 *   lists (e.g. items 01–59), rules, documents, and owner info are 100% intact.
 * - Falls back cleanly to `retrieveKnowledge()` for larger KBs or mocked clients.
 */
export async function retrieveKnowledgeWithDetails(
  db: SupabaseClient,
  accountId: string,
  config: Pick<AiConfig, 'embeddingsApiKey'>,
  queryText: string,
  opts: { k?: number } = {},
): Promise<KnowledgeRetrievalResult> {
  const k = opts.k ?? 24
  const query = queryText.trim()
  if (!query || k <= 0) return { excerpts: [], documentTitles: [] }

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
              !d.category?.startsWith('_ai_skill') &&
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
            return { excerpts: groupedExcerpts, documentTitles: usedTitles }
          }
        }

        // Direct document fallback if chunks haven't been created yet for a compact KB
        if (allActiveChunks.length === 0 && docs.length <= 15) {
          return {
            excerpts: docs.map(
              (doc) =>
                `[${doc.title} | Category: ${doc.category || 'general'}]\n${doc.content.trim()}`,
            ),
            documentTitles: docs.map((d) => d.title),
          }
        }
      }
    }
  } catch (err) {
    console.warn('[ai knowledge] detailed retrieval fallback to standard retrieveKnowledge:', err)
  }

  const excerpts = await retrieveKnowledge(db, accountId, config, query, k)
  return {
    excerpts,
    documentTitles: excerpts.length > 0 ? ['Knowledge Base Match'] : [],
  }
}
