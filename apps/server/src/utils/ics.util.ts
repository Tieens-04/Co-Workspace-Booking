const VIETNAM_TZID = 'Asia/Ho_Chi_Minh';
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const ICS_MAX_OCTETS = 75;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_EXCEPT_NEWLINE = /[\x00-\x09\x0B\x0C\x0E-\x1F\x7F]/g;
// eslint-disable-next-line no-control-regex
const ALL_CONTROL_CHARS = /[\x00-\x1F\x7F]/g;

type IcsMethod = 'PUBLISH' | 'REQUEST' | 'CANCEL';

export interface BookingIcsInput {
  bookingId: string;
  bookingCode: string;
  roomName: string;
  startTime: Date | string;
  endTime: Date | string;
  address?: string | null;
  method: IcsMethod;
  sequence: number;
  organizerEmail?: string;
  organizerName?: string;
  attendeeEmail?: string;
  attendeeName?: string;
  dtStamp?: Date;
}

function parseValidDate(input: Date | string): Date {
  const date = input instanceof Date ? input : new Date(input);
  if (!Number.isFinite(date.getTime())) {
    throw new Error('Invalid ICS date');
  }
  return date;
}

function formatUtcComponents(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}` +
    `${pad(date.getUTCMonth() + 1)}` +
    `${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  );
}

/** Formats a timestamp as Vietnam wall-clock YYYYMMDDTHHMMSS for TZID=Asia/Ho_Chi_Minh. */
export function formatIcsVietnamDateTime(dateInput: Date | string): string {
  const date = parseValidDate(dateInput);
  return formatUtcComponents(new Date(date.getTime() + VIETNAM_OFFSET_MS));
}

/** Formats a timestamp in UTC as YYYYMMDDTHHMMSSZ (used for DTSTAMP). */
export function formatIcsUtcDateTime(dateInput: Date | string): string {
  return `${formatUtcComponents(parseValidDate(dateInput))}Z`;
}

/** Escapes TEXT property values per RFC 5545 §3.3.11 and strips control characters to block injection. */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL_CHARS_EXCEPT_NEWLINE, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

/** Sanitizes and quotes an RFC 5545 parameter value (e.g. CN) so newlines/quotes cannot break syntax. */
export function escapeIcsParamValue(value: string): string {
  const sanitized = value.replace(ALL_CONTROL_CHARS, '').replace(/"/g, "'");
  return `"${sanitized}"`;
}

function stripAllControlChars(value: string): string {
  return value.replace(ALL_CONTROL_CHARS, '').trim();
}

/** Folds an ICS content line at <= 75 UTF-8 octets on code-point boundaries (RFC 5545 §3.1). */
export function foldIcsLine(line: string): string {
  if (Buffer.byteLength(line, 'utf8') <= ICS_MAX_OCTETS) {
    return line;
  }

  const lines: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const ch of line) {
    const chBytes = Buffer.byteLength(ch, 'utf8');
    if (currentBytes + chBytes > ICS_MAX_OCTETS) {
      lines.push(current);
      current = ` ${ch}`;
      currentBytes = 1 + chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }

  if (current.length > 0) {
    lines.push(current);
  }
  return lines.join('\r\n');
}

export function sanitizeIcsFilename(bookingCode: string): string {
  const safeBase = bookingCode.replace(/[^A-Za-z0-9_-]/g, '_');
  return `${safeBase || 'booking'}.ics`;
}

/** Builds an RFC 5545/5546 VCALENDAR string for a Co-Space booking without external dependencies. */
export function buildBookingIcs(input: BookingIcsInput): string {
  const cleanBookingId = stripAllControlChars(input.bookingId);
  if (!cleanBookingId) {
    throw new Error('Invalid ICS bookingId');
  }

  const start = parseValidDate(input.startTime);
  const end = parseValidDate(input.endTime);
  if (end.getTime() <= start.getTime()) {
    throw new Error('Invalid ICS time range');
  }

  const sequence = Math.max(0, Math.floor(input.sequence));
  const status = input.method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED';
  const trimmedAddress = input.address?.trim() ?? '';

  const descriptionLines = [
    `Mã đặt phòng: ${input.bookingCode}`,
    `Phòng: ${input.roomName}`,
    ...(trimmedAddress ? [`Địa chỉ: ${trimmedAddress}`] : []),
  ];

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Co-Space Working//Booking Calendar//VI',
    'CALSCALE:GREGORIAN',
    `METHOD:${input.method}`,
    'BEGIN:VTIMEZONE',
    `TZID:${VIETNAM_TZID}`,
    `X-LIC-LOCATION:${VIETNAM_TZID}`,
    'BEGIN:STANDARD',
    'TZOFFSETFROM:+0700',
    'TZOFFSETTO:+0700',
    'TZNAME:+07',
    'DTSTART:19700101T000000',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    `UID:booking-${cleanBookingId}@co-space.local`,
    `DTSTAMP:${formatIcsUtcDateTime(input.dtStamp ?? new Date())}`,
    `DTSTART;TZID=${VIETNAM_TZID}:${formatIcsVietnamDateTime(start)}`,
    `DTEND;TZID=${VIETNAM_TZID}:${formatIcsVietnamDateTime(end)}`,
    `SEQUENCE:${sequence}`,
    `STATUS:${status}`,
    `SUMMARY:${escapeIcsText(`[Co-Space] ${input.roomName} (${input.bookingCode})`)}`,
    `DESCRIPTION:${escapeIcsText(descriptionLines.join('\n'))}`,
  ];

  if (trimmedAddress) {
    lines.push(`LOCATION:${escapeIcsText(trimmedAddress)}`);
  }

  if (input.method === 'REQUEST' || input.method === 'CANCEL') {
    const cleanOrganizer = input.organizerEmail ? stripAllControlChars(input.organizerEmail) : '';
    if (cleanOrganizer) {
      const organizerCn = escapeIcsParamValue(input.organizerName?.trim() || 'Co-Space Working');
      lines.push(`ORGANIZER;CN=${organizerCn}:mailto:${cleanOrganizer}`);
    }

    const cleanAttendee = input.attendeeEmail ? stripAllControlChars(input.attendeeEmail) : '';
    if (cleanAttendee) {
      const attendeeCn = escapeIcsParamValue(input.attendeeName?.trim() || cleanAttendee);
      lines.push(`ATTENDEE;CN=${attendeeCn};RSVP=FALSE:mailto:${cleanAttendee}`);
    }
  }

  lines.push('END:VEVENT', 'END:VCALENDAR');

  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}
