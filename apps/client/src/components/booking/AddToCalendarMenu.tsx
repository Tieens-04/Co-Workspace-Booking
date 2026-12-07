import React, { useEffect, useRef, useState } from 'react';
import { CalendarPlus, ChevronDown, Download, ExternalLink, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { useSiteConfig } from '../../hooks/useSiteConfig';
import { useToast } from '../../hooks/useToast';
import { bookingApi } from '../../services/booking.api';
import type { BookingResult } from '../../types/booking';
import { isAbortError, readBlobErrorMessage, saveBlob } from '../../utils/blob';
import { buildGoogleCalendarUrl } from '../../utils/calendar';

export interface AddToCalendarMenuProps {
  booking: Pick<BookingResult, 'id' | 'bookingCode' | 'room' | 'startTime' | 'endTime' | 'status'>;
  className?: string;
}

export const AddToCalendarMenu: React.FC<AddToCalendarMenuProps> = ({ booking, className }) => {
  const { contact } = useSiteConfig();
  const { showToast } = useToast();
  const [isDownloading, setIsDownloading] = useState(false);
  const inFlightRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      inFlightRef.current = false;
    };
  }, []);

  useEffect(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    inFlightRef.current = false;
    setIsDownloading(false);
  }, [booking.id]);

  if (booking.status !== 'CONFIRMED') {
    return null;
  }

  const googleUrl = buildGoogleCalendarUrl(booking, contact.address);
  const canDownloadIcs = Boolean(booking.id);
  if (!googleUrl && !canDownloadIcs) {
    return null;
  }

  const handleDownloadIcs = async () => {
    if (!canDownloadIcs || inFlightRef.current) return;
    inFlightRef.current = true;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsDownloading(true);
    try {
      const blob = await bookingApi.downloadBookingIcs(booking.id, controller.signal);
      if (controller.signal.aborted) return;
      const safeName = booking.bookingCode.replace(/[^A-Za-z0-9_-]/g, '_') || 'booking';
      saveBlob(blob, `${safeName}.ics`);
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return;
      showToast(
        await readBlobErrorMessage(err, 'Không thể tải file lịch. Vui lòng thử lại.'),
        'error',
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        inFlightRef.current = false;
        if (mountedRef.current) {
          setIsDownloading(false);
        }
      }
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={isDownloading}
          className={cn('min-h-11 gap-2', className)}
          data-testid="add-to-calendar-btn"
        >
          <span className="inline-flex items-center gap-2">
            {isDownloading ? (
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            ) : (
              <CalendarPlus aria-hidden="true" className="size-4" />
            )}
            <span>Thêm vào lịch</span>
          </span>
          <ChevronDown aria-hidden="true" className="size-4 opacity-70" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {googleUrl && (
          <DropdownMenuItem asChild>
            <a
              href={googleUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="add-to-google-calendar-link"
            >
              <ExternalLink aria-hidden="true" />
              Google Calendar
            </a>
          </DropdownMenuItem>
        )}
        {canDownloadIcs && (
          <DropdownMenuItem
            disabled={isDownloading}
            onSelect={() => void handleDownloadIcs()}
            data-testid="download-ics-item"
          >
            <Download aria-hidden="true" />
            Tải file .ics
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
