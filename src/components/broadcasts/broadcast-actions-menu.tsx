'use client';

import Link from 'next/link';
import {
  Archive,
  ArchiveRestore,
  BarChart3,
  Copy,
  Eye,
  MoreVertical,
  Pencil,
  Play,
  RotateCcw,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { hasActiveDeliveryLock } from '@/lib/whatsapp/broadcast-delivery-lease';
import type { Broadcast } from '@/types';

interface BroadcastActionsMenuProps {
  broadcast: Broadcast;
  onDuplicate: (broadcast: Broadcast) => void;
  onSendNow: (broadcast: Broadcast) => void;
  onRetryFailed: (broadcast: Broadcast) => void;
  onResumePending?: (broadcast: Broadcast) => void;
  onArchiveToggle: (broadcast: Broadcast) => void;
  onDeleteRequest: (broadcast: Broadcast) => void;
  busy?: boolean;
}

export function BroadcastActionsMenu({
  broadcast,
  onDuplicate,
  onSendNow,
  onRetryFailed,
  onResumePending,
  onArchiveToggle,
  onDeleteRequest,
  busy = false,
}: BroadcastActionsMenuProps) {
  const isSending = broadcast.status === 'sending';
  const isInFlight = hasActiveDeliveryLock(broadcast);
  const canLaunch =
    (broadcast.status === 'draft' || broadcast.status === 'scheduled') &&
    !broadcast.is_archived;
  const canRetryFailed =
    (broadcast.failed_count ?? 0) > 0 && !isSending && !isInFlight;
  const canResume = isSending && !isInFlight && Boolean(onResumePending);
  const editLabel =
    broadcast.status === 'draft' || broadcast.status === 'scheduled'
      ? 'Edit / Modify'
      : 'Modify / Save Copy';
  const blockUnsafeMutation = isSending || isInFlight;

  return (
    <div
      className="flex items-center justify-end"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={busy}
              aria-label={`Actions for ${broadcast.name}`}
              data-testid={`broadcast-actions-trigger-${broadcast.id}`}
              className="h-8 w-8 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
            />
          }
        >
          <MoreVertical className="h-4 w-4" />
        </DropdownMenuTrigger>

        <DropdownMenuContent
          align="end"
          sideOffset={6}
          className="w-56 border-border bg-popover p-1.5 shadow-xl"
        >
          <DropdownMenuItem className="cursor-pointer rounded-md p-0">
            <Link
              href={`/broadcasts/${broadcast.id}`}
              className="flex w-full items-center gap-2.5 px-2.5 py-1.5 text-sm"
            >
              <Eye className="h-4 w-4 text-muted-foreground" />
              <span>View Details</span>
            </Link>
          </DropdownMenuItem>

          <DropdownMenuItem className="cursor-pointer rounded-md p-0">
            <Link
              href={`/broadcasts/${broadcast.id}/edit`}
              className="flex w-full items-center gap-2.5 px-2.5 py-1.5 text-sm"
            >
              <Pencil className="h-4 w-4 text-muted-foreground" />
              <span>{editLabel}</span>
            </Link>
          </DropdownMenuItem>

          <DropdownMenuItem
            onClick={() => onDuplicate(broadcast)}
            className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm"
          >
            <Copy className="h-4 w-4 text-muted-foreground" />
            <span>Duplicate Broadcast</span>
          </DropdownMenuItem>

          {canLaunch && (
            <DropdownMenuItem
              onClick={() => onSendNow(broadcast)}
              className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-primary"
            >
              <Send className="h-4 w-4" />
              <span>Send Now</span>
            </DropdownMenuItem>
          )}

          {canResume && onResumePending && (
            <DropdownMenuItem
              onClick={() => onResumePending(broadcast)}
              className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-amber-400"
            >
              <Play className="h-4 w-4" />
              <span>Resume Sending</span>
            </DropdownMenuItem>
          )}

          <DropdownMenuSeparator className="my-1" />

          <DropdownMenuItem className="cursor-pointer rounded-md p-0">
            <Link
              href={`/broadcasts/${broadcast.id}?tab=all#recipients`}
              className="flex w-full items-center gap-2.5 px-2.5 py-1.5 text-sm"
            >
              <Users className="h-4 w-4 text-muted-foreground" />
              <span>View Recipients</span>
            </Link>
          </DropdownMenuItem>

          <DropdownMenuItem className="cursor-pointer rounded-md p-0">
            <Link
              href={`/broadcasts/${broadcast.id}?tab=delivery#recipients`}
              className="flex w-full items-center gap-2.5 px-2.5 py-1.5 text-sm"
            >
              <BarChart3 className="h-4 w-4 text-emerald-500" />
              <span>View Delivery Report</span>
            </Link>
          </DropdownMenuItem>

          <DropdownMenuItem className="cursor-pointer rounded-md p-0">
            <Link
              href={`/broadcasts/${broadcast.id}?tab=read#recipients`}
              className="flex w-full items-center gap-2.5 px-2.5 py-1.5 text-sm"
            >
              <BarChart3 className="h-4 w-4 text-sky-500" />
              <span>View Read Report</span>
            </Link>
          </DropdownMenuItem>

          {canRetryFailed && (
            <DropdownMenuItem
              onClick={() => onRetryFailed(broadcast)}
              className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-amber-500"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Retry Failed ({broadcast.failed_count})</span>
            </DropdownMenuItem>
          )}

          <DropdownMenuSeparator className="my-1" />

          <DropdownMenuItem
            disabled={blockUnsafeMutation}
            onClick={() => onArchiveToggle(broadcast)}
            className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm"
          >
            {broadcast.is_archived ? (
              <>
                <ArchiveRestore className="h-4 w-4 text-muted-foreground" />
                <span>Restore Broadcast</span>
              </>
            ) : (
              <>
                <Archive className="h-4 w-4 text-muted-foreground" />
                <span>Archive Broadcast</span>
              </>
            )}
          </DropdownMenuItem>

          <DropdownMenuItem
            disabled={blockUnsafeMutation}
            onClick={() => onDeleteRequest(broadcast)}
            className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-destructive focus:text-destructive"
          >
            <Trash2 className="h-4 w-4" />
            <span>
              {blockUnsafeMutation
                ? 'Delete Unavailable (Sending)'
                : 'Delete Broadcast'}
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
