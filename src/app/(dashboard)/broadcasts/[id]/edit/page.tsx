'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { BroadcastEditForm } from '@/components/broadcasts/broadcast-edit-form';
import type { Broadcast, CustomField, MessageTemplate } from '@/types';

export default function BroadcastEditPage() {
  const params = useParams();
  const router = useRouter();
  const broadcastId = params.id as string;

  const [broadcast, setBroadcast] = useState<Broadcast | null>(null);
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [customFields, setCustomFields] = useState<CustomField[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const supabase = createClient();
        const [bcRes, tplRes, cfRes] = await Promise.all([
          fetch(`/api/whatsapp/broadcast/${broadcastId}`),
          supabase
            .from('message_templates')
            .select('*')
            .eq('status', 'APPROVED')
            .eq('is_archived', false)
            .order('created_at', { ascending: false }),
          supabase.from('custom_fields').select('*').order('field_name'),
        ]);

        const bcJson = await bcRes.json().catch(() => ({}));
        if (!bcRes.ok || !bcJson.broadcast) {
          throw new Error(bcJson.error || 'Broadcast not found');
        }

        if (!active) return;
        setBroadcast(bcJson.broadcast as Broadcast);
        setTemplates((tplRes.data ?? []) as MessageTemplate[]);
        setCustomFields((cfRes.data ?? []) as CustomField[]);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : 'Failed to load broadcast',
        );
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [broadcastId]);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !broadcast) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-3">
        <p className="text-sm text-red-400">{error ?? 'Broadcast not found'}</p>
        <Button variant="outline" onClick={() => router.push('/broadcasts')}>
          Back to Broadcasts
        </Button>
      </div>
    );
  }

  return (
    <BroadcastEditForm
      initialBroadcast={broadcast}
      approvedTemplates={templates}
      customFields={customFields}
    />
  );
}
