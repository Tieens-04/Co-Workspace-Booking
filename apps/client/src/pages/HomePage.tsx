import React, { useMemo } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useSmoothScroll } from '@/components/editorial/useSmoothScroll';
import { AmenitiesBlock } from '../components/landing/AmenitiesBlock';
import { BookingSteps } from '../components/landing/BookingSteps';
import { ClosingCta } from '../components/landing/ClosingCta';
import { FeaturedSpaces } from '../components/landing/FeaturedSpaces';
import { Hero } from '../components/landing/Hero';
import { PrinciplesRow } from '../components/landing/PrinciplesRow';
import { useLandingRooms } from '../components/landing/useLandingRooms';
import { usePageTitle } from '../hooks/usePageTitle';

/** Query keys the room explorer used to read on "/" before it moved to "/rooms". */
const LEGACY_EXPLORER_KEYS = ['page', 'capacity', 'minPrice', 'maxPrice', 'amenityIds'];

/**
 * Landing page. Old explorer deep links such as "/?capacity=4&page=2" are forwarded to
 * "/rooms" with the same query so bookmarks keep working.
 */
export const HomePage: React.FC = () => {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  if (LEGACY_EXPLORER_KEYS.some((key) => params.has(key))) {
    return <Navigate to={{ pathname: '/rooms', search: location.search }} replace />;
  }

  return <Landing />;
};

/** Split out so a legacy redirect never fires the landing API calls. */
function Landing() {
  usePageTitle('Trang chủ');
  const { rooms: fetchedRooms, status, retry } = useLandingRooms();
  // Showcase rooms people can book first; maintenance rooms still appear (with their badge) after.
  const rooms = useMemo(
    () =>
      [...fetchedRooms].sort(
        (a, b) => Number(a.status === 'MAINTENANCE') - Number(b.status === 'MAINTENANCE'),
      ),
    [fetchedRooms],
  );
  const heroRoom = rooms.find((room) => Boolean(room.coverImage));

  // Inertial wheel scrolling on this long landing page.
  useSmoothScroll();

  return (
    <div>
      <Hero room={heroRoom} status={status} />
      <PrinciplesRow />
      <FeaturedSpaces rooms={rooms} status={status} onRetry={retry} />
      <AmenitiesBlock />
      <BookingSteps />
      <ClosingCta />
    </div>
  );
}
