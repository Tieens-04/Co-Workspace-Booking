import { VIETNAM_OFFSET_MS, VIETNAM_TIMEZONE } from './booking-time.util.js';
import { generateSeriesOccurrences } from './booking-series.util.js';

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
    `TZID:${VIETNAM_TIMEZONE}`,
    `X-LIC-LOCATION:${VIETNAM_TIMEZONE}`,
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
    `DTSTART;TZID=${VIETNAM_TIMEZONE}:${formatIcsVietnamDateTime(start)}`,
    `DTEND;TZID=${VIETNAM_TIMEZONE}:${formatIcsVietnamDateTime(end)}`,
    `SEQUENCE:${sequence}`,
    `STATUS:${status}`,
    `SUMMARY:${escapeIcsText(`[Co-Space] ${input.roomName} (${input.bookingCode})`)}`,
    `DESCRIPTION:${escapeIcsText(descriptionLines.join('\n'))}`,
  ];

  if (trimmedAddress) {
    lines.push(`LOCATION:${escapeIcsText(trimmedAddress)}`);
  }

  appendParticipantHeaders(lines, input);

  lines.push('END:VEVENT', 'END:VCALENDAR');

  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

export interface BookingSeriesIcsSession {
  bookingId: string;
  bookingCode: string;
  seriesIndex: number;
  roomId: string;
  roomName: string;
  startTime: Date | string;
  endTime: Date | string;
  status: 'CONFIRMED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';
}

export interface BookingSeriesIcsInput {
  seriesId: string;
  roomId: string;
  roomName: string;
  intervalWeeks: number;
  requestedOccurrences: number;
  anchorStartTime: Date | string;
  anchorEndTime: Date | string;
  sessions: readonly BookingSeriesIcsSession[];
  address?: string | null;
  method: IcsMethod;
  sequence: number;
  organizerEmail?: string;
  organizerName?: string;
  attendeeEmail?: string;
  attendeeName?: string;
  dtStamp?: Date;
}

function appendParticipantHeaders(
  lines: string[],
  input: Pick<
    BookingIcsInput,
    'method' | 'organizerEmail' | 'organizerName' | 'attendeeEmail' | 'attendeeName'
  >,
): void {
  if (input.method !== 'REQUEST' && input.method !== 'CANCEL') return;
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

/** Builds an RFC 5545/5546 VCALENDAR string with RRULE, EXDATE, and RECURRENCE-ID overrides for a series. */
export function buildBookingSeriesIcs(input: BookingSeriesIcsInput): string {
  const cleanSeriesId = stripAllControlChars(input.seriesId);
  if (!cleanSeriesId) {
    throw new Error('Invalid ICS seriesId');
  }

  const anchorStart = parseValidDate(input.anchorStartTime);
  const anchorEnd = parseValidDate(input.anchorEndTime);
  if (anchorEnd.getTime() <= anchorStart.getTime()) {
    throw new Error('Invalid ICS time range');
  }

  const sequence = Math.max(0, Math.floor(input.sequence));
  const dtStamp = formatIcsUtcDateTime(input.dtStamp ?? new Date());
  const uid = `booking-series-${cleanSeriesId}@co-space.local`;
  const trimmedAddress = input.address?.trim() ?? '';
  const cadenceLabel = input.intervalWeeks === 2 ? 'Mỗi 2 tuần' : 'Hằng tuần';

  const expectedOccurrences = generateSeriesOccurrences(
    anchorStart,
    anchorEnd,
    input.intervalWeeks,
    input.requestedOccurrences,
  );
  const sessionByIndex = new Map<number, BookingSeriesIcsSession>();
  for (const session of input.sessions) {
    sessionByIndex.set(session.seriesIndex, session);
  }

  const exdates: string[] = [];
  const overrides: Array<{ session: BookingSeriesIcsSession; expectedStart: Date }> = [];
  const activeLines: string[] = [];

  for (const occ of expectedOccurrences) {
    const session = sessionByIndex.get(occ.seriesIndex);
    if (!session || session.status === 'CANCELLED') {
      if (input.method !== 'CANCEL') {
        exdates.push(formatIcsVietnamDateTime(occ.startDate));
      }
      continue;
    }

    const sStart = parseValidDate(session.startTime);
    const sEnd = parseValidDate(session.endTime);
    activeLines.push(`Buổi ${occ.seriesIndex}: ${session.bookingCode} (${session.roomName})`);

    if (
      input.method !== 'CANCEL' &&
      (sStart.getTime() !== occ.startDate.getTime() ||
        sEnd.getTime() !== occ.endDate.getTime() ||
        session.roomId !== input.roomId)
    ) {
      overrides.push({ session, expectedStart: occ.startDate });
    }
  }

  const masterDescription = [
    `Lịch định kỳ (${cadenceLabel}, ${input.requestedOccurrences} buổi)`,
    `Phòng mặc định: ${input.roomName}`,
    ...(trimmedAddress ? [`Địa chỉ: ${trimmedAddress}`] : []),
    ...activeLines,
  ];

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Co-Space Working//Booking Calendar//VI',
    'CALSCALE:GREGORIAN',
    `METHOD:${input.method}`,
    'BEGIN:VTIMEZONE',
    `TZID:${VIETNAM_TIMEZONE}`,
    `X-LIC-LOCATION:${VIETNAM_TIMEZONE}`,
    'BEGIN:STANDARD',
    'TZOFFSETFROM:+0700',
    'TZOFFSETTO:+0700',
    'TZNAME:+07',
    'DTSTART:19700101T000000',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART;TZID=${VIETNAM_TIMEZONE}:${formatIcsVietnamDateTime(anchorStart)}`,
    `DTEND;TZID=${VIETNAM_TIMEZONE}:${formatIcsVietnamDateTime(anchorEnd)}`,
    `RRULE:FREQ=WEEKLY;INTERVAL=${input.intervalWeeks};COUNT=${input.requestedOccurrences}`,
    `SEQUENCE:${sequence}`,
    `STATUS:${input.method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`,
    `SUMMARY:${escapeIcsText(`[Co-Space] Lịch định kỳ - ${input.roomName} (${cadenceLabel})`)}`,
    `DESCRIPTION:${escapeIcsText(masterDescription.join('\n'))}`,
  ];

  if (exdates.length > 0) {
    lines.push(`EXDATE;TZID=${VIETNAM_TIMEZONE}:${exdates.join(',')}`);
  }
  if (trimmedAddress) {
    lines.push(`LOCATION:${escapeIcsText(trimmedAddress)}`);
  }
  appendParticipantHeaders(lines, input);
  lines.push('END:VEVENT');

  for (const { session, expectedStart } of overrides) {
    const sStart = parseValidDate(session.startTime);
    const sEnd = parseValidDate(session.endTime);
    if (sEnd.getTime() <= sStart.getTime()) continue;
    const overrideDesc = [
      `Mã đặt phòng: ${session.bookingCode} (Buổi ${session.seriesIndex}/${input.requestedOccurrences})`,
      `Phòng: ${session.roomName}`,
      ...(trimmedAddress ? [`Địa chỉ: ${trimmedAddress}`] : []),
    ];
    lines.push(
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `RECURRENCE-ID;TZID=${VIETNAM_TIMEZONE}:${formatIcsVietnamDateTime(expectedStart)}`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;TZID=${VIETNAM_TIMEZONE}:${formatIcsVietnamDateTime(sStart)}`,
      `DTEND;TZID=${VIETNAM_TIMEZONE}:${formatIcsVietnamDateTime(sEnd)}`,
      `SEQUENCE:${sequence}`,
      'STATUS:CONFIRMED',
      `SUMMARY:${escapeIcsText(`[Co-Space] ${session.roomName} (${session.bookingCode})`)}`,
      `DESCRIPTION:${escapeIcsText(overrideDesc.join('\n'))}`,
    );
    if (trimmedAddress) {
      lines.push(`LOCATION:${escapeIcsText(trimmedAddress)}`);
    }
    appendParticipantHeaders(lines, input);
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

export function buildSeriesCalendarIcsResult(
  series: {
    id: string;
    room: { id: string; name: string };
    intervalWeeks: number;
    requestedOccurrences: number;
    anchorStartTime: Date | string;
    anchorEndTime: Date | string;
    bookings: ReadonlyArray<{
      id: string;
      bookingCode: string;
      seriesIndex?: number | null;
      room: { id: string; name: string };
      startTime: Date | string;
      endTime: Date | string;
      status: BookingSeriesIcsSession['status'];
    }>;
  },
  address: string | null | undefined,
  sequence: number,
  dtStamp: Date,
): { filename: string; content: string } {
  const content = buildBookingSeriesIcs({
    seriesId: series.id,
    roomId: series.room.id,
    roomName: series.room.name,
    intervalWeeks: series.intervalWeeks,
    requestedOccurrences: series.requestedOccurrences,
    anchorStartTime: series.anchorStartTime,
    anchorEndTime: series.anchorEndTime,
    sessions: series.bookings.map((b, idx) => ({
      bookingId: b.id,
      bookingCode: b.bookingCode,
      seriesIndex: b.seriesIndex ?? idx + 1,
      roomId: b.room.id,
      roomName: b.room.name,
      startTime: b.startTime,
      endTime: b.endTime,
      status: b.status,
    })),
    address,
    method: 'PUBLISH',
    sequence,
    dtStamp,
  });
  return {
    filename: sanitizeIcsFilename(`series-${series.id.slice(0, 8)}`),
    content,
  };
}
